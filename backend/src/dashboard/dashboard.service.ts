import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserRole } from '../users/user.entity';
import { SCHEDULE_JOIN } from '../hallticket/hallticket.service';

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

  private async optional(sql: string, params: unknown[] = []): Promise<any[] | null> {
    try {
      return await this.dataSource.query(sql, params);
    } catch (error: any) {
      if (error?.code === '42P01' || error?.code === '42703') return null;
      throw error;
    }
  }

  async summary(user: any) {
    const isDeptHead = user.role === UserRole.DEPARTMENT_HEAD;
    const deptId: number | null = isDeptHead ? (user.departmentId ?? null) : null;

    const deptFilter = deptId != null ? `WHERE department_id = $1` : '';
    const deptParams = deptId != null ? [deptId] : [];

    const [students] = await this.dataSource.query(
      `SELECT COUNT(*) AS total,
              COUNT(*) FILTER (WHERE registration_number IS NULL OR BTRIM(registration_number) = '') AS "missingRegistration",
              COUNT(*) FILTER (WHERE user_id IS NULL) AS "noAccount",
              COUNT(DISTINCT department_id) AS departments
       FROM students ${deptFilter}`,
      deptParams,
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
        deptId != null
          ? `SELECT cm.material_type AS type, COUNT(*) AS count
             FROM course_materials cm JOIN subjects sub ON sub.id = cm.subject_id
             WHERE sub.department_id = $1 GROUP BY cm.material_type`
          : 'SELECT material_type AS type, COUNT(*) AS count FROM course_materials GROUP BY material_type',
        deptId != null ? [deptId] : [],
      )),
    };

    if (user.role !== UserRole.ADMIN && user.role !== UserRole.DEPARTMENT_HEAD) return base;

    const feeStudentJoin = deptId != null
      ? `FROM fee_transactions f JOIN students s ON s.id = f.student_id WHERE s.department_id = $1`
      : `FROM fee_transactions f JOIN students s ON s.id = f.student_id`;
    const feeWhere = deptId != null ? `AND s.department_id = $1` : '';

    const [fees] = await this.dataSource.query(
      `SELECT COUNT(*) FILTER (WHERE f.status = 'PENDING') AS pending,
              COALESCE(SUM(f.amount) FILTER (WHERE f.status = 'PENDING'), 0) AS "pendingAmount",
              COUNT(*) FILTER (WHERE f.status = 'PENDING' AND f.due_date < ${TODAY}) AS overdue,
              COALESCE(SUM(f.amount) FILTER (WHERE f.status = 'PENDING' AND f.due_date < ${TODAY}), 0) AS "overdueAmount",
              COUNT(*) FILTER (WHERE f.status = 'PENDING' AND f.due_date BETWEEN ${TODAY} AND ${TODAY} + ${DUE_SOON_DAYS}) AS "dueSoon",
              COALESCE(SUM(f.amount) FILTER (WHERE f.status = 'PENDING' AND f.due_date BETWEEN ${TODAY} AND ${TODAY} + ${DUE_SOON_DAYS}), 0) AS "dueSoonAmount",
              COUNT(*) FILTER (WHERE f.status = 'PAID') AS paid,
              COALESCE(SUM(f.amount) FILTER (WHERE f.status = 'PAID'), 0) AS "paidAmount"
       ${feeStudentJoin}`,
      deptParams,
    );
    const upcomingDues = await this.dataSource.query(
      `SELECT f.id, f.description, f.amount, TO_CHAR(f.due_date, 'YYYY-MM-DD') AS "dueDate",
              (f.due_date < ${TODAY}) AS overdue, s.id AS "studentId", s.name AS "studentName"
       FROM fee_transactions f JOIN students s ON s.id = f.student_id
       WHERE f.status = 'PENDING' ${feeWhere}
       ORDER BY f.due_date ASC, f.id ASC LIMIT 6`,
      deptParams,
    );
    const results = await this.optional(
      deptId != null
        ? `SELECT COUNT(*) FILTER (WHERE NOT published) AS draft, COUNT(*) FILTER (WHERE published) AS published
           FROM (SELECT sm.student_id, sub.semester, BOOL_AND(sm.published) AS published
                 FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id
                 JOIN students st ON st.id = sm.student_id WHERE st.department_id = $1
                 GROUP BY sm.student_id, sub.semester) terms`
        : `SELECT COUNT(*) FILTER (WHERE NOT published) AS draft, COUNT(*) FILTER (WHERE published) AS published
           FROM (SELECT sm.student_id, sub.semester, BOOL_AND(sm.published) AS published
                 FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id
                 GROUP BY sm.student_id, sub.semester) terms`,
      deptParams,
    );
    const released = results && await this.optional(
      deptId != null
        ? `SELECT COUNT(*) AS released FROM (
             SELECT sm.student_id, sub.semester FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id
             JOIN students st ON st.id = sm.student_id WHERE st.department_id = $1
             GROUP BY sm.student_id, sub.semester HAVING BOOL_AND(sm.published)
             UNION
             SELECT st.id, m.sem_no FROM students st JOIN student_marks m ON m.reg_no = st.registration_number
             WHERE st.department_id = $1
           ) terms`
        : `SELECT COUNT(*) AS released FROM (
             SELECT sm.student_id, sub.semester FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id
             GROUP BY sm.student_id, sub.semester HAVING BOOL_AND(sm.published)
             UNION
             SELECT st.id, m.sem_no FROM students st JOIN student_marks m ON m.reg_no = st.registration_number
           ) terms`,
      deptParams,
    );

    // Halltickets stats are only shown to admins (global scope)
    let halltickets: any[] | null = null;
    if (!isDeptHead) {
      halltickets = await this.optional(
        `SELECT (SELECT COUNT(*) FROM exam_sessions) AS sessions,
                (SELECT COUNT(*) FROM hall_tickets) AS issued,
                (SELECT COUNT(*) FROM exam_sessions es WHERE NOT EXISTS
                   (SELECT 1 FROM hall_tickets ht WHERE ht.exam_session_id = es.id)) AS "sessionsWithoutTickets",
                (SELECT COUNT(*) FROM exam_sessions es WHERE NOT EXISTS
                   (SELECT 1 ${SCHEDULE_JOIN} WHERE d.id = es.department_id AND et.semester = es.semester)) AS "sessionsWithoutTimetable",
                COALESCE((SELECT LOWER(file_path) ~ '\\.(jpe?g|png)$' FROM hall_ticket_templates ORDER BY id DESC LIMIT 1), FALSE)
                  AS "templateConfigured"`,
      );
    }

    const feeEvents = deptId != null
      ? `SELECT 'fee-paid' AS kind, f.paid_at AS at, s.name AS "studentName", f.description AS detail, f.amount AS amount
         FROM fee_transactions f JOIN students s ON s.id = f.student_id WHERE f.paid_at IS NOT NULL AND s.department_id = ${deptId}
         UNION ALL
         SELECT 'fee-added', f.created_at, s.name, f.description, f.amount
         FROM fee_transactions f JOIN students s ON s.id = f.student_id WHERE s.department_id = ${deptId}`
      : `SELECT 'fee-paid' AS kind, f.paid_at AS at, s.name AS "studentName", f.description AS detail, f.amount AS amount
         FROM fee_transactions f JOIN students s ON s.id = f.student_id WHERE f.paid_at IS NOT NULL
         UNION ALL
         SELECT 'fee-added', f.created_at, s.name, f.description, f.amount
         FROM fee_transactions f JOIN students s ON s.id = f.student_id`;

    const activity = await this.optional(
      `SELECT * FROM (${feeEvents}
         UNION ALL
         SELECT 'result-published', MAX(sm.published_at), s.name, 'Semester ' || sub.semester, NULL
         FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id JOIN students s ON s.id = sm.student_id
         WHERE sm.published_at IS NOT NULL ${deptId != null ? `AND s.department_id = ${deptId}` : ''}
         GROUP BY s.id, s.name, sub.semester
         UNION ALL
         SELECT 'hallticket-issued', ht.issued_at, s.name, es.name, NULL
         FROM hall_tickets ht JOIN students s ON s.id = ht.student_id JOIN exam_sessions es ON es.id = ht.exam_session_id
         ${deptId != null ? `WHERE s.department_id = ${deptId}` : ''}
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
