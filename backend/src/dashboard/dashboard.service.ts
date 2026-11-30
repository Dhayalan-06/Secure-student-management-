import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserRole } from '../users/user.entity';
import { SCHEDULE_JOIN } from '../hallticket/hallticket.service';

// Fee due dates are calendar dates; "today" follows the campus time zone,
// matching the rule FeesService applies when a fee is created.
const TODAY = `(NOW() AT TIME ZONE 'Asia/Kolkata')::date`;
const DUE_SOON_DAYS = 7;

const num = (value: unknown) => Number(value ?? 0);

function materialTotals(rows: any[] | null) {
  if (!rows) return null;
  const byType = Object.fromEntries(rows.map((row) => [row.type, num(row.count)]));
  return { notes: byType.note ?? 0, pyq: byType.pyq ?? 0, model: byType.model ?? 0 };
}

@Injectable()
export class DashboardService {
  constructor(private readonly dataSource: DataSource) {}

  /** Runs a query on tables created by optional SQL migrations; a missing table means "no data". */
  private async optional(sql: string, params: unknown[] = []): Promise<any[] | null> {
    try {
      return await this.dataSource.query(sql, params);
    } catch (error: any) {
      if (error?.code === '42P01' || error?.code === '42703') return null;
      throw error;
    }
  }

  async summary(user: any) {
    const [students] = await this.dataSource.query(
      `SELECT COUNT(*) AS total,
              COUNT(*) FILTER (WHERE registration_number IS NULL OR BTRIM(registration_number) = '') AS "missingRegistration",
              COUNT(*) FILTER (WHERE user_id IS NULL) AS "noAccount",
              COUNT(DISTINCT department_id) AS departments
       FROM students`,
    );
    const base = {
      generatedAt: new Date().toISOString(),
      students: {
        total: num(students.total),
        missingRegistration: num(students.missingRegistration),
        noAccount: num(students.noAccount),
        departments: num(students.departments),
      },
      materials: materialTotals(await this.optional(
        'SELECT material_type AS type, COUNT(*) AS count FROM course_materials GROUP BY material_type',
      )),
    };
    if (user.role !== UserRole.ADMIN) return base;

    const [fees] = await this.dataSource.query(
      `SELECT COUNT(*) FILTER (WHERE status = 'PENDING') AS pending,
              COALESCE(SUM(amount) FILTER (WHERE status = 'PENDING'), 0) AS "pendingAmount",
              COUNT(*) FILTER (WHERE status = 'PENDING' AND due_date < ${TODAY}) AS overdue,
              COALESCE(SUM(amount) FILTER (WHERE status = 'PENDING' AND due_date < ${TODAY}), 0) AS "overdueAmount",
              COUNT(*) FILTER (WHERE status = 'PENDING' AND due_date BETWEEN ${TODAY} AND ${TODAY} + ${DUE_SOON_DAYS}) AS "dueSoon",
              COALESCE(SUM(amount) FILTER (WHERE status = 'PENDING' AND due_date BETWEEN ${TODAY} AND ${TODAY} + ${DUE_SOON_DAYS}), 0) AS "dueSoonAmount",
              COUNT(*) FILTER (WHERE status = 'PAID') AS paid,
              COALESCE(SUM(amount) FILTER (WHERE status = 'PAID'), 0) AS "paidAmount"
       FROM fee_transactions`,
    );
    const upcomingDues = await this.dataSource.query(
      `SELECT f.id, f.description, f.amount, TO_CHAR(f.due_date, 'YYYY-MM-DD') AS "dueDate",
              (f.due_date < ${TODAY}) AS overdue, s.id AS "studentId", s.name AS "studentName"
       FROM fee_transactions f JOIN students s ON s.id = f.student_id
       WHERE f.status = 'PENDING'
       ORDER BY f.due_date ASC, f.id ASC LIMIT 6`,
    );
    // A student-semester is a draft while any of its entered marks are unpublished
    // (saving a correction returns the whole semester to draft).
    const results = await this.optional(
      `SELECT COUNT(*) FILTER (WHERE NOT published) AS draft, COUNT(*) FILTER (WHERE published) AS published
       FROM (SELECT sm.student_id, sub.semester, BOOL_AND(sm.published) AS published
             FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id
             GROUP BY sm.student_id, sub.semester) terms`,
    );
    // Imported marksheets (student_marks) are shown to students as released results, exactly as
    // ResultsService.statuses/lookup treat them, so they count toward released student-semesters.
    const released = results && await this.optional(
      `SELECT COUNT(*) AS released FROM (
         SELECT sm.student_id, sub.semester FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id
         GROUP BY sm.student_id, sub.semester HAVING BOOL_AND(sm.published)
         UNION
         SELECT st.id, m.sem_no FROM students st JOIN student_marks m ON m.reg_no = st.registration_number
       ) terms`,
    );
    // Session timetables come from exam_timetable (the same join HallticketService uses), and the
    // template counts only when the newest upload is an image the PDF renderer accepts.
    const halltickets = await this.optional(
      `SELECT (SELECT COUNT(*) FROM exam_sessions) AS sessions,
              (SELECT COUNT(*) FROM hall_tickets) AS issued,
              (SELECT COUNT(*) FROM exam_sessions es WHERE NOT EXISTS
                 (SELECT 1 FROM hall_tickets ht WHERE ht.exam_session_id = es.id)) AS "sessionsWithoutTickets",
              (SELECT COUNT(*) FROM exam_sessions es WHERE NOT EXISTS
                 (SELECT 1 ${SCHEDULE_JOIN} WHERE d.id = es.department_id AND et.semester = es.semester)) AS "sessionsWithoutTimetable",
              COALESCE((SELECT LOWER(file_path) ~ '\\.(jpe?g|png)$' FROM hall_ticket_templates ORDER BY id DESC LIMIT 1), FALSE)
                AS "templateConfigured"`,
    );
    const feeEvents = `
      SELECT 'fee-paid' AS kind, f.paid_at AS at, s.name AS "studentName", f.description AS detail, f.amount AS amount
      FROM fee_transactions f JOIN students s ON s.id = f.student_id WHERE f.paid_at IS NOT NULL
      UNION ALL
      SELECT 'fee-added', f.created_at, s.name, f.description, f.amount
      FROM fee_transactions f JOIN students s ON s.id = f.student_id`;
    const activity = await this.optional(
      `SELECT * FROM (${feeEvents}
         UNION ALL
         SELECT 'result-published', MAX(sm.published_at), s.name, 'Semester ' || sub.semester, NULL
         FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id JOIN students s ON s.id = sm.student_id
         WHERE sm.published_at IS NOT NULL GROUP BY s.id, s.name, sub.semester
         UNION ALL
         SELECT 'hallticket-issued', ht.issued_at, s.name, es.name, NULL
         FROM hall_tickets ht JOIN students s ON s.id = ht.student_id JOIN exam_sessions es ON es.id = ht.exam_session_id
       ) events ORDER BY at DESC LIMIT 6`,
    ) ?? await this.dataSource.query(`SELECT * FROM (${feeEvents}) events ORDER BY at DESC LIMIT 6`);
    const ht = halltickets?.[0];

    return {
      ...base,
      fees: {
        pending: num(fees.pending),
        pendingAmount: num(fees.pendingAmount),
        overdue: num(fees.overdue),
        overdueAmount: num(fees.overdueAmount),
        dueSoon: num(fees.dueSoon),
        dueSoonAmount: num(fees.dueSoonAmount),
        dueSoonDays: DUE_SOON_DAYS,
        paid: num(fees.paid),
        paidAmount: num(fees.paidAmount),
      },
      upcomingDues: upcomingDues.map((row: any) => ({ ...row, amount: num(row.amount) })),
      results: results && {
        draft: num(results[0].draft),
        published: num(results[0].published),
        released: released ? num(released[0].released) : num(results[0].published),
      },
      halltickets: ht && {
        sessions: num(ht.sessions),
        issued: num(ht.issued),
        sessionsWithoutTickets: num(ht.sessionsWithoutTickets),
        sessionsWithoutTimetable: num(ht.sessionsWithoutTimetable),
        templateConfigured: Boolean(ht.templateConfigured),
      },
      activity: activity.map((row: any) => ({ ...row, amount: row.amount == null ? null : num(row.amount) })),
    };
  }

  /** The signed-in student's own summary. Every query is scoped to the linked profile. */
  async me(user: any) {
    const [student] = await this.dataSource.query(
      `SELECT s.id, s.name, s.email, s.registration_number AS "registrationNumber", s.cgpa,
              s.current_semester AS "currentSemester", s.department_id AS "departmentId", d.name AS department
       FROM students s LEFT JOIN departments d ON d.id = s.department_id WHERE s.user_id = $1`,
      [user.id],
    );
    if (!student) return { linked: false };

    const [fees] = await this.dataSource.query(
      `SELECT COUNT(*) FILTER (WHERE status = 'PENDING') AS pending,
              COALESCE(SUM(amount) FILTER (WHERE status = 'PENDING'), 0) AS "pendingAmount",
              COUNT(*) FILTER (WHERE status = 'PENDING' AND due_date < ${TODAY}) AS overdue,
              COUNT(*) FILTER (WHERE status = 'PAID') AS paid
       FROM fee_transactions WHERE student_id = $1`,
      [student.id],
    );
    const [nextDue] = await this.dataSource.query(
      `SELECT description, amount, TO_CHAR(due_date, 'YYYY-MM-DD') AS "dueDate", (due_date < ${TODAY}) AS overdue
       FROM fee_transactions WHERE student_id = $1 AND status = 'PENDING' ORDER BY due_date ASC, id ASC LIMIT 1`,
      [student.id],
    );
    const current = await this.optional(
      `SELECT DISTINCT sub.semester FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id
       WHERE sm.student_id = $1 AND sm.published = TRUE`,
      [student.id],
    );
    const legacy = student.registrationNumber
      ? await this.optional('SELECT DISTINCT sem_no AS semester FROM student_marks WHERE reg_no = $1', [student.registrationNumber])
      : [];
    const publishedSemesters = [...new Set([...(current ?? []), ...(legacy ?? [])].map((row) => Number(row.semester)))]
      .sort((a, b) => a - b);
    const materials = materialTotals(await this.optional(
      `SELECT cm.material_type AS type, COUNT(*) AS count
       FROM course_materials cm JOIN subjects sub ON sub.id = cm.subject_id
       WHERE (sub.department_id = $1 OR sub.department_id IS NULL) AND sub.semester <= $2
       GROUP BY cm.material_type`,
      [student.departmentId, student.currentSemester],
    ));

    const { departmentId, ...profile } = student;
    return {
      linked: true,
      profile: { ...profile, cgpa: student.cgpa == null ? null : Number(student.cgpa), currentSemester: Number(student.currentSemester) },
      fees: {
        pending: num(fees.pending),
        pendingAmount: num(fees.pendingAmount),
        overdue: num(fees.overdue),
        paid: num(fees.paid),
        nextDue: nextDue ? { ...nextDue, amount: num(nextDue.amount) } : null,
      },
      publishedSemesters,
      materials,
    };
  }
}
