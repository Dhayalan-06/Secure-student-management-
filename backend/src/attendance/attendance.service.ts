import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserRole } from '../users/user.entity';
import { assertDeptAccess } from '../common/utils/dept-scope';
import { isTeaching, loadSubjectFor, ScopedSubject } from '../common/utils/subject-access';
import { AcademicSettingsService } from './academic-settings.service';
import { AcademicSettings, classesNeeded, percentageOf, standingFor } from './attendance-policy';
import { MarkAttendanceDto } from './dto/mark-attendance.dto';

const IST_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });

const ROSTER_SQL = `SELECT st.id AS "studentId", st.name, st.registration_number AS "registrationNumber"
  FROM students st WHERE st.department_id = $1 AND st.current_semester = $2
  ORDER BY st.registration_number NULLS LAST, st.name, st.id`;

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export interface SubjectAttendance {
  subjectId: number;
  name: string;
  code: string;
  present: number;
  absent: number;
  total: number;
  percentage: number | null;
}

@Injectable()
export class AttendanceService {
  constructor(private readonly dataSource: DataSource, private readonly settings: AcademicSettingsService) {}

  /** Today in India; overridable in tests. */
  today(): string {
    return IST_DATE.format(new Date());
  }

  /**
   * Who may mark or change a class period:
   * staff / faculty — their assigned subject, on the class date only (same-day edits);
   * department head — any date for their department; admin — anything. No future dates.
   */
  private editRule(user: any, attendanceDate: string): { allowed: boolean; reason?: string } {
    const today = this.today();
    if (attendanceDate > today) return { allowed: false, reason: 'Attendance cannot be marked for a future date.' };
    if (isTeaching(user) && attendanceDate !== today) {
      return { allowed: false, reason: 'Staff can mark or change attendance only on the class day. Ask your department head to correct older entries.' };
    }
    return { allowed: true };
  }

  async markableSubjects(user: any, departmentId?: number, semester?: number) {
    if (semester !== undefined && (semester < 1 || semester > 8)) throw new BadRequestException('Semester must be between 1 and 8');
    const params: any[] = [];
    const where: string[] = ['s.department_id IS NOT NULL'];
    if (user.role === UserRole.ADMIN) {
      if (departmentId) { params.push(departmentId); where.push(`s.department_id = $${params.length}`); }
    } else if (user.role === UserRole.DEPARTMENT_HEAD) {
      if (!user.departmentId) throw new ForbiddenException('No department assignment found');
      params.push(user.departmentId); where.push(`s.department_id = $${params.length}`);
    } else if (isTeaching(user)) {
      params.push(user.id);
      where.push(`EXISTS (SELECT 1 FROM faculty_assignments fa WHERE fa.subject_id = s.id AND fa.user_id = $${params.length})`);
      if (user.departmentId) { params.push(user.departmentId); where.push(`s.department_id = $${params.length}`); }
    } else {
      throw new ForbiddenException('Insufficient role');
    }
    if (semester) { params.push(semester); where.push(`s.semester = $${params.length}`); }
    return this.dataSource.query(
      `SELECT s.id, s.name, s.code, s.semester, s.department_id AS "departmentId", d.name AS "departmentName"
       FROM subjects s JOIN departments d ON d.id = s.department_id
       WHERE ${where.join(' AND ')} ORDER BY d.name, s.semester, s.name`,
      params,
    );
  }

  /** The class roster for a subject period, any saved statuses, and whether this user may save it. */
  async roster(user: any, subjectId: number, attendanceDate: string, periodNo: number) {
    if (!isValidDate(attendanceDate)) throw new BadRequestException('attendanceDate must be a valid YYYY-MM-DD date');
    if (!Number.isInteger(periodNo) || periodNo < 1 || periodNo > 8) throw new BadRequestException('periodNo must be between 1 and 8');
    const subject = await this.requireClassSubject(user, subjectId);
    const students = await this.dataSource.query(ROSTER_SQL, [subject.departmentId, subject.semester]);
    const [session] = await this.dataSource.query(
      `SELECT s.id, s.updated_at AS "updatedAt", s.created_at AS "createdAt", COALESCE(u2.email, u1.email) AS "lastChangedBy"
       FROM attendance_sessions s
       LEFT JOIN users u1 ON u1.id = s.marked_by LEFT JOIN users u2 ON u2.id = s.updated_by
       WHERE s.subject_id = $1 AND s.attendance_date = $2 AND s.period_no = $3`,
      [subject.id, attendanceDate, periodNo],
    );
    const [clash] = await this.dataSource.query(
      `SELECT sub.name FROM attendance_sessions s JOIN subjects sub ON sub.id = s.subject_id
       WHERE s.department_id = $1 AND s.semester = $2 AND s.attendance_date = $3 AND s.period_no = $4 AND s.subject_id <> $5`,
      [subject.departmentId, subject.semester, attendanceDate, periodNo, subject.id],
    );
    const statuses = new Map<number, string>();
    if (session) {
      const records = await this.dataSource.query('SELECT student_id AS "studentId", status FROM attendance_records WHERE session_id = $1', [session.id]);
      for (const record of records) statuses.set(Number(record.studentId), record.status);
    }
    const rule = clash
      ? { allowed: false, reason: `Period ${periodNo} on this date is already marked for ${clash.name}.` }
      : this.editRule(user, attendanceDate);
    return {
      subject,
      attendanceDate,
      periodNo,
      session: session ?? null,
      canSave: rule.allowed,
      lockReason: rule.reason ?? null,
      students: students.map((row: any) => ({ ...row, status: statuses.get(Number(row.studentId)) ?? null })),
    };
  }

  /**
   * Saves one class period atomically. Every student on the roster (subject department +
   * semester) must appear exactly once. Re-submitting the same subject/date/period updates
   * the existing session and its records; it never creates a duplicate session.
   */
  async mark(user: any, dto: MarkAttendanceDto) {
    if (!isValidDate(dto.attendanceDate)) throw new BadRequestException('attendanceDate must be a valid YYYY-MM-DD date');
    const subject = await this.requireClassSubject(user, dto.subjectId);
    const rule = this.editRule(user, dto.attendanceDate);
    if (!rule.allowed) throw new ForbiddenException(rule.reason);

    const submitted = new Map<number, 'present' | 'absent'>();
    for (const record of dto.records) {
      if (submitted.has(record.studentId)) throw new BadRequestException(`Student ${record.studentId} is listed more than once`);
      submitted.set(record.studentId, record.status);
    }

    return this.dataSource.transaction(async (manager) => {
      const roster: any[] = await manager.query(ROSTER_SQL, [subject.departmentId, subject.semester]);
      if (!roster.length) throw new BadRequestException('No students are enrolled in this class yet');
      const rosterIds = new Set(roster.map((row) => Number(row.studentId)));
      const missing = roster.filter((row) => !submitted.has(Number(row.studentId)));
      const extra = [...submitted.keys()].filter((id) => !rosterIds.has(id));
      if (missing.length || extra.length) {
        throw new BadRequestException(
          `Every student in the class must be marked exactly once (${missing.length} missing, ${extra.length} not in this class).`,
        );
      }

      const [existing] = await manager.query(
        `SELECT id FROM attendance_sessions WHERE subject_id = $1 AND attendance_date = $2 AND period_no = $3 FOR UPDATE`,
        [subject.id, dto.attendanceDate, dto.periodNo],
      );
      let sessionId: number;
      let before: Record<string, string> | null = null;
      if (existing) {
        sessionId = Number(existing.id);
        const previous = await manager.query('SELECT student_id AS "studentId", status FROM attendance_records WHERE session_id = $1', [sessionId]);
        before = Object.fromEntries(previous.map((row: any) => [row.studentId, row.status]));
        await manager.query('UPDATE attendance_sessions SET updated_by = $2, updated_at = NOW() WHERE id = $1', [sessionId, user.id]);
      } else {
        try {
          const [created] = await manager.query(
            `INSERT INTO attendance_sessions (subject_id, department_id, semester, attendance_date, period_no, marked_by, updated_by)
             VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING id`,
            [subject.id, subject.departmentId, subject.semester, dto.attendanceDate, dto.periodNo, user.id],
          );
          sessionId = Number(created.id);
        } catch (error: any) {
          if (error?.code === '23505') {
            throw new ConflictException(`Period ${dto.periodNo} on ${dto.attendanceDate} is already marked for another subject of this class.`);
          }
          throw error;
        }
      }

      const ids = [...submitted.keys()];
      const statuses = ids.map((id) => submitted.get(id));
      await manager.query(
        `INSERT INTO attendance_records (session_id, student_id, status)
         SELECT $1, rec.student_id, rec.status FROM UNNEST($2::int[], $3::text[]) AS rec(student_id, status)
         ON CONFLICT (session_id, student_id) DO UPDATE SET status = EXCLUDED.status`,
        [sessionId, ids, statuses],
      );
      const after = Object.fromEntries(ids.map((id) => [id, submitted.get(id)]));
      await manager.query(
        `INSERT INTO attendance_audit (session_id, actor_id, action, before_data, after_data) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb)`,
        [sessionId, user.id, existing ? 'update' : 'create', before ? JSON.stringify(before) : null, JSON.stringify(after)],
      );
      const present = statuses.filter((status) => status === 'present').length;
      return {
        sessionId, subjectId: subject.id, attendanceDate: dto.attendanceDate, periodNo: dto.periodNo,
        updated: Boolean(existing), present, absent: ids.length - present, total: ids.length,
      };
    });
  }

  /** Marked periods of one subject, newest first. */
  async sessions(user: any, subjectId: number) {
    const subject = await this.requireClassSubject(user, subjectId);
    return this.dataSource.query(
      `SELECT s.id, to_char(s.attendance_date, 'YYYY-MM-DD') AS "attendanceDate", s.period_no AS "periodNo",
              COUNT(ar.id)::int AS total, (COUNT(ar.id) FILTER (WHERE ar.status = 'present'))::int AS present,
              COALESCE(u2.email, u1.email) AS "lastChangedBy", s.updated_at AS "updatedAt"
       FROM attendance_sessions s
       LEFT JOIN attendance_records ar ON ar.session_id = s.id
       LEFT JOIN users u1 ON u1.id = s.marked_by LEFT JOIN users u2 ON u2.id = s.updated_by
       WHERE s.subject_id = $1
       GROUP BY s.id, u1.email, u2.email ORDER BY s.attendance_date DESC, s.period_no DESC LIMIT 200`,
      [subject.id],
    );
  }

  /** Per-subject attendance of one student for one semester, from marked periods only. */
  async subjectAttendance(studentId: number, departmentId: number, semester: number): Promise<SubjectAttendance[]> {
    const rows = await this.dataSource.query(
      `SELECT sub.id AS "subjectId", sub.name, sub.code,
              COALESCE(a.present, 0)::int AS present, COALESCE(a.total, 0)::int AS total,
              ROUND(100.0 * COALESCE(a.present, 0) / NULLIF(a.total, 0), 1)::float AS percentage
       FROM subjects sub
       LEFT JOIN (
         SELECT s.subject_id, COUNT(*) AS total, COUNT(*) FILTER (WHERE ar.status = 'present') AS present
         FROM attendance_records ar JOIN attendance_sessions s ON s.id = ar.session_id
         WHERE ar.student_id = $1 AND s.semester = $3
         GROUP BY s.subject_id
       ) a ON a.subject_id = sub.id
       WHERE sub.department_id = $2 AND sub.semester = $3
       ORDER BY sub.name`,
      [studentId, departmentId, semester],
    );
    return rows.map((row: any) => ({
      ...row, present: Number(row.present), total: Number(row.total), absent: Number(row.total) - Number(row.present),
      percentage: row.percentage === null ? null : Number(row.percentage),
    }));
  }

  /** Overall standing for one student and semester (used by the student page and the hall ticket). */
  async standing(studentId: number, departmentId: number, semester: number, settings?: AcademicSettings) {
    const rules = settings ?? await this.settings.get();
    const subjects = await this.subjectAttendance(studentId, departmentId, semester);
    const present = subjects.reduce((sum, row) => sum + row.present, 0);
    const total = subjects.reduce((sum, row) => sum + row.total, 0);
    const percentage = percentageOf(present, total);
    const [condonation] = await this.dataSource.query(
      `SELECT id, status FROM attendance_condonations WHERE student_id = $1 AND semester = $2
       ORDER BY (status = 'approved') DESC, created_at DESC LIMIT 1`,
      [studentId, semester],
    ).catch((error: any) => { if (error.code === '42P01') return []; throw error; });
    const condoned = condonation?.status === 'approved';
    return {
      semester,
      settings: rules,
      overall: {
        present, absent: total - present, total, percentage,
        standing: standingFor(percentage, rules, condoned),
        classesNeeded: classesNeeded(present, total, rules.minimumAttendance),
      },
      condonation: condonation ?? null,
      subjects: subjects.map((row) => ({
        ...row,
        standing: standingFor(row.percentage, rules),
        classesNeeded: classesNeeded(row.present, row.total, rules.minimumAttendance),
      })),
    };
  }

  /** The signed-in student's own attendance; the student is resolved from the user id, never from the browser. */
  async mine(user: any, semester?: number) {
    if (user.role !== UserRole.STUDENT) throw new ForbiddenException('Only students have a personal attendance record');
    const [student] = await this.dataSource.query(
      'SELECT id, name, department_id AS "departmentId", current_semester AS "currentSemester" FROM students WHERE user_id = $1',
      [user.id],
    );
    if (!student) throw new NotFoundException('No student profile is linked to this account');
    const current = Number(student.currentSemester);
    const chosen = semester ?? current;
    if (!Number.isInteger(chosen) || chosen < 1 || chosen > current) {
      throw new BadRequestException(`Semester must be between 1 and ${current}`);
    }
    return { student: { id: student.id, name: student.name, currentSemester: current }, ...await this.standing(student.id, student.departmentId, chosen) };
  }

  /**
   * Class report: every student of a department + semester with present / total / % and standing.
   * Admin: any department; head: own department; staff: only with a subject assigned to them.
   */
  async report(user: any, params: { subjectId?: number; departmentId?: number; semester?: number }) {
    let departmentId: number;
    let semester: number;
    let subjectId: number | null = null;
    if (params.subjectId) {
      const subject = await this.requireClassSubject(user, params.subjectId);
      departmentId = subject.departmentId as number;
      semester = subject.semester;
      subjectId = subject.id;
    } else {
      if (isTeaching(user)) throw new ForbiddenException('Staff can view reports only for their assigned subjects');
      if (user.role !== UserRole.ADMIN && user.role !== UserRole.DEPARTMENT_HEAD) throw new ForbiddenException('Insufficient role');
      semester = Number(params.semester);
      if (!Number.isInteger(semester) || semester < 1 || semester > 8) throw new BadRequestException('Semester must be between 1 and 8');
      if (user.role === UserRole.DEPARTMENT_HEAD) {
        if (!user.departmentId) throw new ForbiddenException('No department assignment found');
        departmentId = Number(user.departmentId);
      } else {
        departmentId = Number(params.departmentId);
        if (!Number.isInteger(departmentId) || departmentId < 1) throw new BadRequestException('Choose a department');
      }
    }
    const rules = await this.settings.get();
    const rows = await this.dataSource.query(
      `SELECT st.id AS "studentId", st.name, st.registration_number AS "registrationNumber",
              COALESCE(a.present, 0)::int AS present, COALESCE(a.total, 0)::int AS total,
              ROUND(100.0 * COALESCE(a.present, 0) / NULLIF(a.total, 0), 1)::float AS percentage,
              EXISTS (SELECT 1 FROM attendance_condonations c
                      WHERE c.student_id = st.id AND c.semester = $2 AND c.status = 'approved') AS condoned
       FROM students st
       LEFT JOIN (
         SELECT ar.student_id, COUNT(*) AS total, COUNT(*) FILTER (WHERE ar.status = 'present') AS present
         FROM attendance_records ar JOIN attendance_sessions s ON s.id = ar.session_id
         WHERE s.department_id = $1 AND s.semester = $2 AND ($3::int IS NULL OR s.subject_id = $3)
         GROUP BY ar.student_id
       ) a ON a.student_id = st.id
       WHERE st.department_id = $1 AND st.current_semester = $2
       ORDER BY st.registration_number NULLS LAST, st.name`,
      [departmentId, semester, subjectId],
    );
    const [counts] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS sessions FROM attendance_sessions
       WHERE department_id = $1 AND semester = $2 AND ($3::int IS NULL OR subject_id = $3)`,
      [departmentId, semester, subjectId],
    );
    const students = rows.map((row: any) => {
      const percentage = row.percentage === null ? null : Number(row.percentage);
      return {
        ...row,
        percentage,
        standing: standingFor(percentage, rules, Boolean(row.condoned) && !subjectId),
        classesNeeded: classesNeeded(Number(row.present), Number(row.total), rules.minimumAttendance),
      };
    });
    const summary = { eligible: 0, condonation: 0, condoned: 0, shortage: 0, 'no-classes': 0 } as Record<string, number>;
    for (const row of students) summary[row.standing] += 1;
    return { departmentId, semester, subjectId, sessions: Number(counts?.sessions ?? 0), settings: rules, summary, students };
  }

  private async requireClassSubject(user: any, subjectId: number): Promise<ScopedSubject> {
    if (![UserRole.ADMIN, UserRole.DEPARTMENT_HEAD].includes(user?.role) && !isTeaching(user)) {
      throw new ForbiddenException('Insufficient role');
    }
    const subject = await loadSubjectFor(this.dataSource, user, subjectId);
    if (subject.departmentId == null) throw new BadRequestException('This subject is not linked to a department');
    if (user.role !== UserRole.ADMIN) assertDeptAccess(user, subject.departmentId);
    return subject;
  }
}
