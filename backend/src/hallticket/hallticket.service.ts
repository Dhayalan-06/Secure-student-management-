import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { extname } from 'path';
import { UserRole } from '../users/user.entity';
import { readStoredFile, removeStoredFile, saveFile, saveUpload } from '../common/storage/file-storage';
import { renderHallTicketPdf } from './hallticket-pdf';
import { CreateExamSessionDto } from './dto/create-exam-session.dto';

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
  constructor(private readonly dataSource: DataSource) {}

  departments() {
    return this.dataSource.query('SELECT id, name FROM departments ORDER BY name');
  }

  async listSessions() {
    return this.dataSource.query(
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
  }

  async createSession(user: any, dto: CreateExamSessionDto) {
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

  async listSessionSubjects(sessionId: number) {
    const session = await this.requireSession(sessionId);
    return this.scheduleFor(sessionId, session.departmentId, session.semester);
  }

  // Returns the schedule for a session. When the session has explicit subjects in
  // exam_session_subjects those take priority; otherwise falls back to the global
  // exam_timetable keyed by department + semester (the original behaviour).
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

    // Fallback: global timetable for this department and semester.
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

  async studentsFor(departmentId: number, semester: number, search?: string) {
    const params: any[] = [departmentId, semester];
    let searchFilter = '';
    if (search) {
      params.push(`%${search.trim()}%`);
      searchFilter = `AND (LOWER(st.name) LIKE LOWER($${params.length}) OR LOWER(st.registration_number) LIKE LOWER($${params.length}))`;
    }
    // No row cap: the picker filters this list in the browser, so it needs the whole
    // department-and-semester class (a cap of 50 used to hide everyone after the first 50 names).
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
    // A template whose file has gone missing falls back to the bundled crest.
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

  async preview(sessionId: number, studentId: number) {
    const { data } = await this.buildTicketData(sessionId, studentId);
    return renderHallTicketPdf(data);
  }

  async issue(user: any, sessionId: number, studentId: number) {
    const { data } = await this.buildTicketData(sessionId, studentId);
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

  // Returns true when the student has NO pending fees matching the given keyword,
  // meaning either all matching fees are paid or none have been issued yet.
  private async hasNoPendingFeesByKeyword(studentId: number, keyword: string): Promise<boolean> {
    const [row] = await this.dataSource.query(
      `SELECT 1 FROM fee_transactions
       WHERE student_id = $1 AND status = 'PENDING'
         AND LOWER(description) LIKE '%' || LOWER($2) || '%'
       LIMIT 1`,
      [studentId, keyword],
    );
    return !row;
  }

  private async hasPublishedPreviousResult(studentId: number, semester: number) {
    if (semester <= 1) return true;
    const [result] = await this.dataSource.query(
      `SELECT 1 FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id
       WHERE sm.student_id = $1 AND sub.semester = $2 AND sm.published = TRUE LIMIT 1`,
      [studentId, semester - 1],
    );
    return Boolean(result);
  }

  async myTicket(user: any) {
    const student = await this.studentProfile(user.id);
    if (!student) throw new NotFoundException('No linked student profile was found for this account');
    if (!student.registrationNumber) return { status: 'missing-registration' };

    // Fee gate 1: all tuition fees must be cleared before the student can proceed.
    if (!(await this.hasNoPendingFeesByKeyword(student.id, 'tuition'))) {
      return { status: 'tuition-pending' };
    }

    // Fee gate 2: exam fee must be paid after tuition.
    if (!(await this.hasNoPendingFeesByKeyword(student.id, 'exam'))) {
      return { status: 'exam-fee-pending' };
    }

    // Eligibility gate: results for the previous semester must be published before
    // a student can access their hall ticket for the current semester.
    // (Semester 1 students have no prior semester and are always eligible.)
    // Note: in traditional academic practice hall tickets precede exams, while
    // results follow them. This gate treats publication of semester N-1 results
    // as the eligibility check for sitting semester N exams.
    if (!(await this.hasPublishedPreviousResult(student.id, Number(student.currentSemester)))) {
        return {
          status: 'results-pending',
          message: `Your semester ${student.currentSemester - 1} results have not been announced yet. Your hall ticket will be available once they are published.`,
        };
    }

    const [session] = await this.dataSource.query(
      `SELECT id, name FROM exam_sessions WHERE department_id = $1 AND semester = $2 ORDER BY created_at DESC LIMIT 1`,
      [student.departmentId, student.currentSemester],
    );
    if (!session) return { status: 'no-session' };
    const [ticket] = await this.dataSource.query(
      `SELECT id, issued_at AS "issuedAt", is_official AS "isOfficial" FROM hall_tickets
       WHERE student_id = $1 AND exam_session_id = $2`,
      [student.id, session.id],
    );
    if (!ticket) return { status: 'not-issued', sessionName: session.name };
    return {
      status: 'issued',
      id: ticket.id,
      issuedAt: ticket.issuedAt,
      isOfficial: ticket.isOfficial,
      sessionName: session.name,
      studentName: student.name,
    };
  }

  async batchIssue(user: any, departmentId: number, semester: number, studentIds: number[]) {
    if (!studentIds.length) throw new BadRequestException('At least one student must be selected');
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
      const [student] = await this.dataSource.query(
        'SELECT id, name FROM students WHERE id = $1', [studentId],
      );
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
              es.semester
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
    if (user.role === UserRole.STUDENT &&
        !(await this.hasPublishedPreviousResult(Number(row.studentId), Number(row.semester)))) {
      throw new ForbiddenException('Your previous semester results have not been announced yet');
    }
    return row;
  }
}
