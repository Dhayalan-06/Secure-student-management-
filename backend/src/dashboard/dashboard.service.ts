import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserRole } from '../users/user.entity';
import { SCHEDULE_JOIN } from '../hallticket/hallticket.service';
import { resolveDashboardScope } from '../common/utils/dept-scope';
import { PASS_MARK } from '../results/grading';

const TODAY = `(NOW() AT TIME ZONE 'Asia/Kolkata')::date`;
const DUE_SOON_DAYS = 7;

const num = (value: unknown) => Number(value ?? 0);

/** Every scoped query binds the department as $1; NULL means the unrestricted global admin view. */
const scoped = (column: string) => `($1::int IS NULL OR ${column} = $1::int)`;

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

  /**
   * Overview for admin (global, or narrowed with an optional department), department heads and staff
   * (always their own assigned department). `requestedDepartmentId` is untrusted: it can only narrow an
   * admin view, and any other department for a scoped user is rejected with 403.
   */
  async summary(user: any, requestedDepartmentId?: number | null) {
    const deptId = resolveDashboardScope(user, requestedDepartmentId);
    const p = [deptId];
    const isAdmin = user.role === UserRole.ADMIN;

    const [students] = await this.dataSource.query(
      `SELECT COUNT(*) AS total,
              COUNT(*) FILTER (WHERE s.registration_number IS NULL OR BTRIM(s.registration_number) = '') AS "missingRegistration",
              COUNT(*) FILTER (WHERE s.user_id IS NULL) AS "noAccount",
              COUNT(*) FILTER (WHERE u.is_active) AS "activeAccounts",
              COUNT(*) FILTER (WHERE u.id IS NOT NULL AND NOT u.is_active) AS "inactiveAccounts",
              COUNT(DISTINCT s.department_id) AS departments
       FROM students s LEFT JOIN users u ON u.id = s.user_id
       WHERE ${scoped('s.department_id')}`,
      p,
    );
    const [scopeDept] = deptId == null ? [null] : await this.dataSource.query(
      'SELECT id, name FROM departments WHERE id = $1', [deptId],
    );
    const base = {
      generatedAt: new Date().toISOString(),
      scope: deptId == null
        ? { type: 'global' as const, departmentId: null, departmentName: null }
        : { type: 'department' as const, departmentId: deptId, departmentName: scopeDept?.name ?? null },
      students: {
        total: num(students.total),
        missingRegistration: num(students.missingRegistration),
        noAccount: num(students.noAccount),
        activeAccounts: num(students.activeAccounts),
        inactiveAccounts: num(students.inactiveAccounts),
        departments: num(students.departments),
      },
      materials: materialTotals(await this.optional(
        `SELECT cm.material_type AS type, COUNT(*) AS count
         FROM course_materials cm JOIN subjects sub ON sub.id = cm.subject_id
         WHERE ${scoped('sub.department_id')} GROUP BY cm.material_type`,
        p,
      )),
    };

    if (user.role === UserRole.STAFF) return base;

    const [fees] = await this.dataSource.query(
      `SELECT COUNT(*) FILTER (WHERE f.status = 'PENDING') AS pending,
              COALESCE(SUM(f.amount) FILTER (WHERE f.status = 'PENDING'), 0) AS "pendingAmount",
              COUNT(*) FILTER (WHERE f.status = 'PENDING' AND f.due_date < ${TODAY}) AS overdue,
              COALESCE(SUM(f.amount) FILTER (WHERE f.status = 'PENDING' AND f.due_date < ${TODAY}), 0) AS "overdueAmount",
              COUNT(*) FILTER (WHERE f.status = 'PENDING' AND f.due_date BETWEEN ${TODAY} AND ${TODAY} + ${DUE_SOON_DAYS}) AS "dueSoon",
              COALESCE(SUM(f.amount) FILTER (WHERE f.status = 'PENDING' AND f.due_date BETWEEN ${TODAY} AND ${TODAY} + ${DUE_SOON_DAYS}), 0) AS "dueSoonAmount",
              COUNT(*) FILTER (WHERE f.status = 'PAID') AS paid,
              COALESCE(SUM(f.amount) FILTER (WHERE f.status = 'PAID'), 0) AS "paidAmount"
       FROM fee_transactions f JOIN students s ON s.id = f.student_id
       WHERE ${scoped('s.department_id')}`,
      p,
    );
    const upcomingDues = await this.dataSource.query(
      `SELECT f.id, f.description, f.amount, TO_CHAR(f.due_date, 'YYYY-MM-DD') AS "dueDate",
              (f.due_date < ${TODAY}) AS overdue, s.id AS "studentId", s.name AS "studentName"
       FROM fee_transactions f JOIN students s ON s.id = f.student_id
       WHERE f.status = 'PENDING' AND ${scoped('s.department_id')}
       ORDER BY f.due_date ASC, f.id ASC LIMIT 6`,
      p,
    );
    const results = await this.optional(
      `SELECT COUNT(*) FILTER (WHERE NOT published) AS draft, COUNT(*) FILTER (WHERE published) AS published
       FROM (SELECT sm.student_id, sub.semester, BOOL_AND(sm.published) AS published
             FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id
             JOIN students st ON st.id = sm.student_id WHERE ${scoped('st.department_id')}
             GROUP BY sm.student_id, sub.semester) terms`,
      p,
    );
    const released = results && await this.optional(
      `SELECT COUNT(*) AS released FROM (
         SELECT sm.student_id, sub.semester FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id
         JOIN students st ON st.id = sm.student_id WHERE ${scoped('st.department_id')}
         GROUP BY sm.student_id, sub.semester HAVING BOOL_AND(sm.published)
         UNION
         SELECT st.id, m.sem_no FROM students st JOIN student_marks m ON m.reg_no = st.registration_number
         WHERE ${scoped('st.department_id')}
       ) terms`,
      p,
    );
    // A published student semester fails when any subject is absent or its weighted total
    // (internal scaled to 40 + exam scaled to 60) is below the R2021 pass mark of 50.
    const passFail = results && await this.optional(
      `SELECT COUNT(*) FILTER (WHERE NOT failed) AS passed, COUNT(*) FILTER (WHERE failed) AS failed
       FROM (SELECT sm.student_id, sub.semester,
                    BOOL_OR(COALESCE(sm.is_absent, FALSE)
                      OR COALESCE(sm.internal_mark, 0) * 40.0 / NULLIF(sub.max_internal, 0)
                       + COALESCE(sm.semester_mark, 0) * 60.0 / NULLIF(sub.max_semester, 0) < ${PASS_MARK}) AS failed
             FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id
             JOIN students st ON st.id = sm.student_id
             WHERE sm.published AND ${scoped('st.department_id')}
             GROUP BY sm.student_id, sub.semester) terms`,
      p,
    );

    const halltickets = await this.optional(
      `SELECT (SELECT COUNT(*) FROM exam_sessions es WHERE ${scoped('es.department_id')}) AS sessions,
              (SELECT COUNT(*) FROM hall_tickets ht JOIN students s ON s.id = ht.student_id
                WHERE ${scoped('s.department_id')}) AS issued,
              (SELECT COUNT(*) FROM exam_sessions es WHERE ${scoped('es.department_id')} AND NOT EXISTS
                 (SELECT 1 FROM hall_tickets ht WHERE ht.exam_session_id = es.id)) AS "sessionsWithoutTickets",
              (SELECT COUNT(*) FROM exam_sessions es WHERE ${scoped('es.department_id')} AND NOT EXISTS
                 (SELECT 1 ${SCHEDULE_JOIN} WHERE d.id = es.department_id AND et.semester = es.semester)) AS "sessionsWithoutTimetable",
              COALESCE((SELECT LOWER(file_path) ~ '\\.(jpe?g|png)$' FROM hall_ticket_templates ORDER BY id DESC LIMIT 1), FALSE)
                AS "templateConfigured"`,
      p,
    );

    const timetableRows = await this.optional(
      `SELECT (SELECT COUNT(*) FROM class_timetables ct WHERE ${scoped('ct.department_id')}) AS configured,
              (SELECT MAX(ct.updated_at) FROM class_timetables ct WHERE ${scoped('ct.department_id')}) AS "lastUpdated",
              (SELECT COUNT(*) FROM class_timetable_overrides o
                WHERE ${scoped('o.department_id')} AND o.class_date >= ${TODAY}) AS "upcomingOverrides",
              (SELECT COUNT(*) FROM departments d WHERE ${scoped('d.id')} AND NOT EXISTS
                 (SELECT 1 FROM class_timetables ct WHERE ct.department_id = d.id)) AS "departmentsWithoutTimetable"`,
      p,
    );

    const attendance = await this.optional(
      `SELECT COUNT(*) AS total,
              COUNT(*) FILTER (WHERE att.status = 'present') AS present,
              COUNT(*) FILTER (WHERE att.status = 'absent') AS absent,
              COUNT(*) FILTER (WHERE att.status = 'half_day') AS "halfDay",
              COUNT(*) FILTER (WHERE att.id IS NULL) AS unmarked
       FROM users u JOIN user_department_assignments uda ON uda.user_id = u.id
       LEFT JOIN faculty_attendance att ON att.user_id = u.id AND att.attendance_date = ${TODAY}
       WHERE u.role = 'faculty' AND u.is_active AND ${scoped('uda.department_id')}`,
      p,
    );
    const substitutions = await this.optional(
      `SELECT COUNT(*) FILTER (WHERE req.status = 'pending') AS pending,
              COUNT(*) FILTER (WHERE req.status = 'approved') AS approved,
              COUNT(*) FILTER (WHERE req.status = 'rejected') AS rejected
       FROM faculty_substitution_requests req JOIN subjects sub ON sub.id = req.subject_id
       WHERE ${scoped('sub.department_id')}`,
      p,
    );

    // Department comparison is a global-admin view only; scoped viewers never see other departments.
    const comparison = isAdmin && deptId == null ? await this.optional(
      `SELECT d.id, d.name,
              (SELECT COUNT(*) FROM students s WHERE s.department_id = d.id) AS students,
              (SELECT COUNT(*) FROM students s JOIN users u ON u.id = s.user_id
                WHERE s.department_id = d.id AND u.is_active) AS "activeStudents",
              (SELECT COUNT(*) FROM students s JOIN users u ON u.id = s.user_id
                WHERE s.department_id = d.id AND NOT u.is_active) AS "inactiveStudents",
              (SELECT COALESCE(SUM(f.amount), 0) FROM fee_transactions f JOIN students s ON s.id = f.student_id
                WHERE s.department_id = d.id AND f.status = 'PENDING') AS "pendingFeeAmount",
              (SELECT COUNT(*) FROM fee_transactions f JOIN students s ON s.id = f.student_id
                WHERE s.department_id = d.id AND f.status = 'PENDING' AND f.due_date < ${TODAY}) AS "overdueFees",
              (SELECT COUNT(*) FROM users u JOIN user_department_assignments uda ON uda.user_id = u.id
                WHERE uda.department_id = d.id AND u.role = 'faculty' AND u.is_active) AS faculty,
              (SELECT COUNT(*) FROM class_timetables ct WHERE ct.department_id = d.id) AS timetables
       FROM departments d ORDER BY d.name`,
    ) : null;

    const feeEvents = `SELECT 'fee-paid' AS kind, f.paid_at AS at, s.name AS "studentName", f.description AS detail, f.amount AS amount
         FROM fee_transactions f JOIN students s ON s.id = f.student_id
         WHERE f.paid_at IS NOT NULL AND ${scoped('s.department_id')}
         UNION ALL
         SELECT 'fee-added', f.created_at, s.name, f.description, f.amount
         FROM fee_transactions f JOIN students s ON s.id = f.student_id WHERE ${scoped('s.department_id')}`;
    const activity = await this.optional(
      `SELECT * FROM (${feeEvents}
         UNION ALL
         SELECT 'result-published', MAX(sm.published_at), s.name, 'Semester ' || sub.semester, NULL
         FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id JOIN students s ON s.id = sm.student_id
         WHERE sm.published_at IS NOT NULL AND ${scoped('s.department_id')}
         GROUP BY s.id, s.name, sub.semester
         UNION ALL
         SELECT 'hallticket-issued', ht.issued_at, s.name, es.name, NULL
         FROM hall_tickets ht JOIN students s ON s.id = ht.student_id JOIN exam_sessions es ON es.id = ht.exam_session_id
         WHERE ${scoped('s.department_id')}
       ) events ORDER BY at DESC LIMIT 6`,
      p,
    ) ?? await this.dataSource.query(`SELECT * FROM (${feeEvents}) events ORDER BY at DESC LIMIT 6`, p);

    const ht = halltickets?.[0];
    const tt = timetableRows?.[0];
    const att = attendance?.[0];
    const sub = substitutions?.[0];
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
        passed: passFail ? num(passFail[0].passed) : 0,
        failed: passFail ? num(passFail[0].failed) : 0,
      },
      timetable: tt && {
        configured: num(tt.configured),
        lastUpdated: tt.lastUpdated ?? null,
        upcomingOverrides: num(tt.upcomingOverrides),
        departmentsWithoutTimetable: num(tt.departmentsWithoutTimetable),
      },
      faculty: att && {
        total: num(att.total),
        attendanceToday: {
          present: num(att.present), absent: num(att.absent), halfDay: num(att.halfDay), unmarked: num(att.unmarked),
        },
        substitutions: sub && { pending: num(sub.pending), approved: num(sub.approved), rejected: num(sub.rejected) },
      },
      halltickets: ht && {
        sessions: num(ht.sessions),
        issued: num(ht.issued),
        sessionsWithoutTickets: num(ht.sessionsWithoutTickets),
        sessionsWithoutTimetable: num(ht.sessionsWithoutTimetable),
        // The template is a system-wide setting, so only the administrator sees whether it is configured.
        templateConfigured: isAdmin ? Boolean(ht.templateConfigured) : null,
      },
      departments: comparison && comparison.map((row: any) => ({
        id: num(row.id),
        name: row.name,
        students: num(row.students),
        activeStudents: num(row.activeStudents),
        inactiveStudents: num(row.inactiveStudents),
        pendingFeeAmount: num(row.pendingFeeAmount),
        overdueFees: num(row.overdueFees),
        faculty: num(row.faculty),
        timetables: num(row.timetables),
      })),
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
