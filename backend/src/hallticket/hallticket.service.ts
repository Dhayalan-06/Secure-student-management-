import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { extname } from 'path';
import { UserRole } from '../users/user.entity';
import { assertDeptAccess, departmentListQuery } from '../common/utils/dept-scope';
import { readStoredFile, removeStoredFile, saveFile, saveUpload } from '../common/storage/file-storage';
import { renderHallTicketPdf } from './hallticket-pdf';
import { CreateExamSessionDto } from './dto/create-exam-session.dto';
import { AttendanceService } from '../attendance/attendance.service';
import { AcademicSettingsService } from '../attendance/academic-settings.service';
import { standingAllowsHallTicket } from '../attendance/attendance-policy';

export type EligibilityRule = 'attendance' | 'fees' | 'results';

export interface EligibilityCheck {
  rule: EligibilityRule;
  enforced: boolean;
  ok: boolean;
  message: string;
}

export interface HallTicketEligibility {
  eligible: boolean;
  checks: EligibilityCheck[];
  attendance: { percentage: number | null; standing: string; present: number; total: number; classesNeeded: number } | null;
}

const BLOCKED_STATUS: Record<EligibilityRule, string> = {
  attendance: 'attendance-shortage',
  fees: 'fee-pending',
  results: 'results-pending',
};

// Matches exam_timetable.subject_code (e.g. "PH3151") against the real subjects.code,
// which always ends with the same code (e.g. "IMP-D5-S1-PH3151" or "D5S1-PH3151").
export const SCHEDULE_JOIN = `
  FROM exam_timetable et
  JOIN departments d ON LOWER(d.name) = LOWER(et.department)
  JOIN subjects sub ON sub.department_id = d.id AND sub.semester = et.semester
    AND (sub.code = et.subject_code OR sub.code LIKE '%' || et.subject_code)
`;

@Injectable()
export class HallticketService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly attendance: AttendanceService,
    private readonly settings: AcademicSettingsService,
  ) {}

  /**
   * Hall-ticket eligibility engine. Each rule can be switched off by the admin in
   * academic_settings; a switched-off rule is reported but never blocks.
   *  - attendance: current-semester standing must be eligible, condoned (approved medical
   *    certificate) or have no marked classes yet;
   *  - fees: no PENDING fee of any kind;
   *  - results: the previous semester's results must be released (published or imported).
   */
  async checkHallTicketEligibility(student: { id: number; departmentId: number; currentSemester: number }): Promise<HallTicketEligibility> {
    const rules = await this.settings.get();
    const semester = Number(student.currentSemester);
    const checks: EligibilityCheck[] = [];

    const { overall } = await this.attendance.standing(Number(student.id), Number(student.departmentId), semester, rules);
    const attendance: HallTicketEligibility['attendance'] = {
      percentage: overall.percentage, standing: overall.standing, present: overall.present,
      total: overall.total, classesNeeded: overall.classesNeeded,
    };
    const attendanceOk = standingAllowsHallTicket(overall.standing);
    const attendanceMessage = {
      eligible: `Attendance ${overall.percentage}% meets the ${rules.minimumAttendance}% minimum.`,
      condoned: `Attendance ${overall.percentage}% accepted with an approved medical certificate.`,
      'no-classes': 'No classes have been marked for this semester yet.',
      condonation: `Attendance ${overall.percentage}% is below ${rules.minimumAttendance}%. Submit a medical certificate for condonation.`,
      shortage: `Attendance ${overall.percentage}% is below the ${rules.condonationMinimum}% condonation limit.`,
    }[overall.standing];
    checks.push({
      rule: 'attendance', enforced: rules.enforceAttendance, ok: attendanceOk || !rules.enforceAttendance,
      message: rules.enforceAttendance || attendanceOk ? attendanceMessage : `${attendanceMessage} (rule switched off by the admin)`,
    });

    const [fees] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS pending, COALESCE(SUM(amount), 0)::float AS amount FROM fee_transactions
       WHERE student_id = $1 AND status = 'PENDING'`,
      [student.id],
    );
    const pendingFees = Number(fees?.pending ?? 0);
    const feeMessage = pendingFees
      ? `${pendingFees} fee${pendingFees === 1 ? '' : 's'} pending. Clear them in the fee ledger.`
      : 'No pending fees.';
    checks.push({
      rule: 'fees', enforced: rules.enforceFees, ok: !pendingFees || !rules.enforceFees,
      message: rules.enforceFees || !pendingFees ? feeMessage : `${feeMessage} (rule switched off by the admin)`,
    });

    const released = await this.hasPublishedPreviousResult(Number(student.id), semester);
    const resultMessage = released
      ? (semester <= 1 ? 'No previous semester to check.' : `Semester ${semester - 1} results are released.`)
      : `Semester ${semester - 1} results have not been announced yet.`;
    checks.push({
      rule: 'results', enforced: rules.enforceResults, ok: released || !rules.enforceResults,
      message: rules.enforceResults || released ? resultMessage : `${resultMessage} (rule switched off by the admin)`,
    });

    return { eligible: checks.every((check) => check.ok), checks, attendance };
  }

  /** Eligibility of one student, for admin / head views. */
  async eligibilityFor(user: any, studentId: number) {
    const [student] = await this.dataSource.query(
      'SELECT id, name, department_id AS "departmentId", current_semester AS "currentSemester" FROM students WHERE id = $1',
      [studentId],
    );
    if (!student) throw new NotFoundException('Student not found');
    if (user.role === UserRole.DEPARTMENT_HEAD) assertDeptAccess(user, student.departmentId);
    return { studentId: student.id, name: student.name, semester: Number(student.currentSemester), ...await this.checkHallTicketEligibility(student) };
  }

  departments(user?: any) {
    return this.dataSource.query(...departmentListQuery(user));
  }

  async listSessions(user?: any) {
    const rows = await this.dataSource.query(
      `SELECT es.id, es.name, es.department_id AS "departmentId", d.name AS "departmentName", es.semester,
              es.created_at AS "createdAt",
              CASE
                WHEN (SELECT COUNT(*) FROM exam_session_subjects ess WHERE ess.exam_session_id = es.id) > 0
                THEN (SELECT COUNT(*) FROM exam_session_subjects ess WHERE ess.exam_session_id = es.id)
                ELSE (SELECT COUNT(*) ${SCHEDULE_JOIN} WHERE d.id = es.department_id AND et.semester = es.semester)
              END AS "subjectCount"
       FROM exam_sessions es JOIN departments d ON d.id = es.department_id
       ORDER BY es.created_at DESC`,
    );
    if (user && user.role === UserRole.DEPARTMENT_HEAD) {
      if (!user.departmentId) throw new ForbiddenException('No department assignment found');
      return rows.filter((r: any) => Number(r.departmentId) === Number(user.departmentId));
    }
    return rows;
  }

  async createSession(user: any, dto: CreateExamSessionDto) {
    if (user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, dto.departmentId);
    }
    const [department] = await this.dataSource.query('SELECT id FROM departments WHERE id = $1', [dto.departmentId]);
    if (!department) throw new NotFoundException('Department not found');
    const [row] = await this.dataSource.query(
      `INSERT INTO exam_sessions (name, department_id, semester, created_by)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, department_id AS "departmentId", semester, created_at AS "createdAt"`,
      [dto.name.trim(), dto.departmentId, dto.semester, user.id],
    );
    return row;
  }

  private async requireSession(sessionId: number) {
    const [session] = await this.dataSource.query(
      `SELECT id, name, department_id AS "departmentId", semester FROM exam_sessions WHERE id = $1`,
      [sessionId],
    );
    if (!session) throw new NotFoundException('Exam session not found');
    return session;
  }

  async listSessionSubjects(sessionId: number, user?: any) {
    const session = await this.requireSession(sessionId);
    if (user && user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, session.departmentId);
    }
    return this.scheduleFor(sessionId, session.departmentId, session.semester);
  }

  private async scheduleFor(sessionId: number, departmentId: number, semester: number) {
    const explicit = await this.dataSource.query(
      `SELECT sub.id AS "subjectId", sub.code, sub.name,
              TO_CHAR(ess.exam_date, 'YYYY-MM-DD') AS "examDate",
              ess.exam_time AS "examTime",
              NULL AS venue
       FROM exam_session_subjects ess
       JOIN subjects sub ON sub.id = ess.subject_id
       WHERE ess.exam_session_id = $1
       ORDER BY ess.exam_date, sub.code`,
      [sessionId],
    );
    if (explicit.length > 0) return explicit;
    return this.dataSource.query(
      `SELECT sub.id AS "subjectId", sub.code, sub.name,
              TO_CHAR(et.exam_date, 'YYYY-MM-DD') AS "examDate",
              TO_CHAR(et.start_time, 'HH12:MI AM') || CASE WHEN et.end_time IS NULL THEN ''
                ELSE ' - ' || TO_CHAR(et.end_time, 'HH12:MI AM') END AS "examTime",
              et.venue
       ${SCHEDULE_JOIN}
       WHERE d.id = $1 AND et.semester = $2
       ORDER BY et.exam_date, sub.code`,
      [departmentId, semester],
    );
  }

  async templateStatus() {
    const [row] = await this.dataSource.query(
      `SELECT id, file_path AS "filePath", original_filename AS "originalFilename", is_official AS "isOfficial", created_at AS "createdAt"
       FROM hall_ticket_templates ORDER BY id DESC LIMIT 1`,
    );
    if (!row) return { configured: false, isOfficial: false, originalFilename: null, createdAt: null };
    const supported = ['.jpg', '.jpeg', '.png'].includes(extname(row.filePath).toLowerCase());
    const { filePath, ...publicRow } = row;
    return { ...publicRow, configured: supported, isOfficial: supported && Boolean(row.isOfficial), unsupported: !supported };
  }

  async uploadTemplate(user: any, file: Express.Multer.File) {
    const filePath = await saveUpload('hall-ticket-templates', file);
    const [row] = await this.dataSource.query(
      `INSERT INTO hall_ticket_templates (file_path, original_filename, is_official, uploaded_by)
       VALUES ($1, $2, TRUE, $3)
       RETURNING id, original_filename AS "originalFilename", is_official AS "isOfficial", created_at AS "createdAt"`,
      [filePath, file.originalname, user.id],
    );
    return row;
  }

  private async activeTemplate() {
    const [row] = await this.dataSource.query(
      `SELECT file_path AS "filePath", is_official AS "isOfficial"
       FROM hall_ticket_templates ORDER BY id DESC LIMIT 1`,
    );
    if (!row || !['.jpg', '.jpeg', '.png'].includes(extname(row.filePath).toLowerCase())) return null;
    return row;
  }

  async studentsFor(user: any, departmentId: number, semester: number, search?: string) {
    if (user && user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, departmentId);
    }
    const params: any[] = [departmentId, semester];
    let searchFilter = '';
    if (search) {
      params.push(`%${search.trim()}%`);
      searchFilter = `AND (LOWER(st.name) LIKE LOWER($${params.length}) OR LOWER(st.registration_number) LIKE LOWER($${params.length}))`;
    }
    return this.dataSource.query(
      `SELECT st.id, st.name, st.registration_number AS "registrationNumber"
       FROM students st
       WHERE st.department_id = $1 AND st.current_semester = $2 ${searchFilter}
       ORDER BY st.name, st.id`,
      params,
    );
  }

  private async buildTicketData(sessionId: number, studentId: number) {
    const session = await this.requireSession(sessionId);
    const [department] = await this.dataSource.query('SELECT id, name FROM departments WHERE id = $1', [session.departmentId]);
    const [student] = await this.dataSource.query(
      `SELECT id, name, registration_number AS "registrationNumber", department_id AS "departmentId",
              current_semester AS "currentSemester", user_id AS "userId", age
       FROM students WHERE id = $1`,
      [studentId],
    );
    if (!student) throw new NotFoundException('Student not found');
    if (Number(student.departmentId) !== Number(session.departmentId)) {
      throw new BadRequestException('This student does not belong to the exam session\'s department');
    }
    if (!student.registrationNumber) {
      throw new BadRequestException('This student has no registration number assigned yet');
    }
    const subjectRows = await this.scheduleFor(sessionId, session.departmentId, session.semester);
    const template = await this.activeTemplate();
    const backgroundImage = template ? await readStoredFile(template.filePath).catch(() => null) : null;
    return {
      student,
      session,
      data: {
        studentName: student.name,
        registrationNumber: student.registrationNumber,
        departmentName: department?.name ?? 'Unknown department',
        departmentId: department?.id ?? session.departmentId,
        age: Number(student.age) || 0,
        semester: session.semester,
        sessionName: session.name,
        subjects: subjectRows.map((row: any) => ({
          code: row.code, name: row.name,
          examDate: row.examDate,
          examTime: row.examTime,
          venue: row.venue,
          semester: session.semester,
        })),
        backgroundImage,
        isOfficial: Boolean(template?.isOfficial),
      },
    };
  }

  async preview(user: any, sessionId: number, studentId: number) {
    const session = await this.requireSession(sessionId);
    if (user && user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, session.departmentId);
    }
    const { data } = await this.buildTicketData(sessionId, studentId);
    return renderHallTicketPdf(data);
  }

  async issue(user: any, sessionId: number, studentId: number) {
    const session = await this.requireSession(sessionId);
    if (user && user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, session.departmentId);
    }
    const { data, student } = await this.buildTicketData(sessionId, studentId);
    if (Number(student.currentSemester) === Number(session.semester)) {
      const eligibility = await this.checkHallTicketEligibility(student);
      if (!eligibility.eligible) {
        throw new BadRequestException(`Not eligible: ${eligibility.checks.filter((check) => !check.ok).map((check) => check.message).join(' ')}`);
      }
    }
    if (!data.subjects.length) {
      throw new BadRequestException('No exam_timetable entries were found for this department and semester');
    }
    const buffer = await renderHallTicketPdf(data);
    const [existing] = await this.dataSource.query(
      'SELECT file_path AS "filePath" FROM hall_tickets WHERE student_id = $1 AND exam_session_id = $2',
      [studentId, sessionId],
    );
    const filename = `${Date.now()}-${studentId}-${sessionId}.pdf`;
    const filePath = await saveFile('hall-tickets', filename, buffer, 'application/pdf');
    const [row] = await this.dataSource.query(
      `INSERT INTO hall_tickets (student_id, exam_session_id, file_path, is_official, issued_by)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (student_id, exam_session_id) DO UPDATE SET
         file_path = EXCLUDED.file_path, is_official = EXCLUDED.is_official,
         issued_by = EXCLUDED.issued_by, issued_at = NOW()
       RETURNING id, issued_at AS "issuedAt", is_official AS "isOfficial"`,
      [studentId, sessionId, filePath, data.isOfficial, user.id],
    );
    if (existing?.filePath && existing.filePath !== filePath) {
      await removeStoredFile(existing.filePath);
    }
    return row;
  }

  private async studentProfile(userId: number) {
    const [student] = await this.dataSource.query(
      `SELECT id, name, department_id AS "departmentId", current_semester AS "currentSemester",
              registration_number AS "registrationNumber"
       FROM students WHERE user_id = $1`,
      [userId],
    );
    return student ?? null;
  }

  private async hasPublishedPreviousResult(studentId: number, semester: number) {
    if (semester <= 1) return true;
    const modern = `SELECT 1 FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id
       WHERE sm.student_id = $1 AND sub.semester = $2 AND sm.published = TRUE`;
    const [result] = await this.dataSource.query(
      `SELECT 1 WHERE EXISTS (${modern}) OR EXISTS (
         SELECT 1 FROM students st JOIN student_marks m ON m.reg_no = st.registration_number
         WHERE st.id = $1 AND m.sem_no = $2)`,
      [studentId, semester - 1],
    ).catch((error: any) => {
      if (error.code !== '42P01') throw error;
      return this.dataSource.query(`${modern} LIMIT 1`, [studentId, semester - 1]);
    });
    return Boolean(result);
  }

  async myTicket(user: any) {
    const student = await this.studentProfile(user.id);
    if (!student) throw new NotFoundException('No linked student profile was found for this account');
    if (!student.registrationNumber) return { status: 'missing-registration' };
    const eligibility = await this.checkHallTicketEligibility(student);
    const blocked = eligibility.checks.find((check) => !check.ok);
    if (blocked) return { status: BLOCKED_STATUS[blocked.rule], message: blocked.message, eligibility };
    const [session] = await this.dataSource.query(
      `SELECT id, name FROM exam_sessions WHERE department_id = $1 AND semester = $2 ORDER BY created_at DESC LIMIT 1`,
      [student.departmentId, student.currentSemester],
    );
    if (!session) return { status: 'no-session', eligibility };
    const [ticket] = await this.dataSource.query(
      `SELECT id, issued_at AS "issuedAt", is_official AS "isOfficial" FROM hall_tickets
       WHERE student_id = $1 AND exam_session_id = $2`,
      [student.id, session.id],
    );
    if (!ticket) return { status: 'not-issued', sessionName: session.name, eligibility };
    return {
      status: 'issued',
      id: ticket.id,
      issuedAt: ticket.issuedAt,
      isOfficial: ticket.isOfficial,
      sessionName: session.name,
      studentName: student.name,
      eligibility,
    };
  }

  async batchIssue(user: any, departmentId: number, semester: number, studentIds: number[]) {
    if (!studentIds.length) throw new BadRequestException('At least one student must be selected');
    if (user && user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, departmentId);
    }
    const [dept] = await this.dataSource.query('SELECT id, name FROM departments WHERE id = $1', [departmentId]);
    if (!dept) throw new NotFoundException('Department not found');
    let [session] = await this.dataSource.query(
      `SELECT id, name FROM exam_sessions WHERE department_id = $1 AND semester = $2 ORDER BY created_at DESC LIMIT 1`,
      [departmentId, semester],
    );
    if (!session) {
      const monthYear = new Date().toLocaleString('en-IN', { month: 'long', year: 'numeric' });
      const name = `${dept.name} · Sem ${semester} · ${monthYear}`;
      [session] = await this.dataSource.query(
        `INSERT INTO exam_sessions (name, department_id, semester, created_by) VALUES ($1, $2, $3, $4) RETURNING id, name`,
        [name, departmentId, semester, user.id],
      );
    }
    const issuedIds: number[] = [];
    const skipped: { name: string; reason: string }[] = [];
    for (const studentId of studentIds) {
      const [student] = await this.dataSource.query('SELECT id, name FROM students WHERE id = $1', [studentId]);
      const label = student?.name ?? `Student #${studentId}`;
      try {
        await this.issue(user, session.id, studentId);
        issuedIds.push(studentId);
      } catch (e: any) {
        skipped.push({ name: label, reason: e?.message ?? 'Unknown error' });
      }
    }
    return { sessionName: session.name, issued: issuedIds.length, skipped };
  }

  async getTicketFileFor(user: any, id: number) {
    const [row] = await this.dataSource.query(
      `SELECT ht.id, ht.file_path AS "filePath", st.id AS "studentId", st.user_id AS "studentUserId",
              st.registration_number AS "registrationNumber", st.name AS "studentName",
              es.semester, st.department_id AS "departmentId", st.current_semester AS "currentSemester"
       FROM hall_tickets ht JOIN students st ON st.id = ht.student_id
       JOIN exam_sessions es ON es.id = ht.exam_session_id
       WHERE ht.id = $1`,
      [id],
    );
    if (!row) throw new NotFoundException('Hall ticket not found');
    const isOwner = row.studentUserId != null && Number(row.studentUserId) === Number(user.id);
    if (user.role === UserRole.STUDENT && !isOwner) {
      throw new ForbiddenException('You can only access your own hall ticket');
    }
    if (user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, row.departmentId);
    }
    if (user.role === UserRole.STUDENT) {
      if (Number(row.currentSemester) === Number(row.semester)) {
        // A ticket for the current semester re-checks every rule: attendance can change after issue.
        const eligibility = await this.checkHallTicketEligibility({ id: row.studentId, departmentId: row.departmentId, currentSemester: row.currentSemester });
        const blocked = eligibility.checks.find((check) => !check.ok);
        if (blocked) throw new ForbiddenException(blocked.message);
      } else if ((await this.settings.get()).enforceResults
        && !(await this.hasPublishedPreviousResult(Number(row.studentId), Number(row.semester)))) {
        throw new ForbiddenException('Your previous semester results have not been announced yet');
      }
    }
    return row;
  }
}
