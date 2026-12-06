import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserRole } from '../users/user.entity';
import { assertDeptAccess } from '../common/utils/dept-scope';
import { removeStoredFile, saveUpload } from '../common/storage/file-storage';
import { CreateCondonationDto, ReviewCondonationDto } from './dto/condonation.dto';

const LIST_COLUMNS = `c.id, c.student_id AS "studentId", st.name AS "studentName", st.registration_number AS "registrationNumber",
  st.department_id AS "departmentId", d.name AS "departmentName", c.semester, c.reason,
  to_char(c.from_date, 'YYYY-MM-DD') AS "fromDate", to_char(c.to_date, 'YYYY-MM-DD') AS "toDate",
  c.original_filename AS "originalFilename", c.status, c.review_note AS "reviewNote",
  ru.email AS "reviewedBy", c.reviewed_at AS "reviewedAt", c.created_at AS "createdAt"`;

const LIST_FROM = `FROM attendance_condonations c
  JOIN students st ON st.id = c.student_id
  LEFT JOIN departments d ON d.id = st.department_id
  LEFT JOIN users ru ON ru.id = c.reviewed_by`;

/**
 * Medical-certificate condonation. A student in the condonation zone (default 60–74.9%)
 * uploads a certificate for the current semester; the department head of the student's
 * department, or the admin, approves or rejects it. Only an approved certificate turns the
 * standing into "condoned", which the hall-ticket attendance rule accepts.
 */
@Injectable()
export class CondonationService {
  constructor(private readonly dataSource: DataSource) {}

  private async ownStudent(user: any) {
    if (user?.role !== UserRole.STUDENT) throw new ForbiddenException('Only students can submit a medical certificate');
    const [student] = await this.dataSource.query(
      'SELECT id, department_id AS "departmentId", current_semester AS "currentSemester" FROM students WHERE user_id = $1',
      [user.id],
    );
    if (!student) throw new NotFoundException('No student profile is linked to this account');
    return student;
  }

  async mine(user: any) {
    const student = await this.ownStudent(user);
    return this.dataSource.query(`SELECT ${LIST_COLUMNS} ${LIST_FROM} WHERE c.student_id = $1 ORDER BY c.created_at DESC`, [student.id]);
  }

  async submit(user: any, dto: CreateCondonationDto, file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Attach the medical certificate as a PDF, JPEG or PNG file');
    if (dto.fromDate > dto.toDate) throw new BadRequestException('The leave start date must be on or before the end date');
    const student = await this.ownStudent(user);
    const semester = Number(student.currentSemester);
    const [open] = await this.dataSource.query(
      `SELECT id, status FROM attendance_condonations WHERE student_id = $1 AND semester = $2 AND status IN ('pending', 'approved') LIMIT 1`,
      [student.id, semester],
    );
    if (open) {
      throw new BadRequestException(open.status === 'approved'
        ? 'Your medical certificate for this semester is already approved.'
        : 'Your medical certificate for this semester is still waiting for review.');
    }
    const filePath = await saveUpload('condonations', file);
    try {
      const [row] = await this.dataSource.query(
        `INSERT INTO attendance_condonations (student_id, semester, reason, from_date, to_date, file_path, original_filename)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, status, semester`,
        [student.id, semester, dto.reason.trim(), dto.fromDate, dto.toDate, filePath, file.originalname.slice(0, 255)],
      );
      return row;
    } catch (error) {
      await removeStoredFile(filePath);
      throw error;
    }
  }

  /** Admin: every department (optionally filtered); head: own department only. */
  async list(user: any, status?: string) {
    if (status && !['pending', 'approved', 'rejected'].includes(status)) throw new BadRequestException('Unknown status');
    const params: any[] = [];
    const where: string[] = [];
    if (user.role === UserRole.DEPARTMENT_HEAD) {
      if (!user.departmentId) throw new ForbiddenException('No department assignment found');
      params.push(user.departmentId); where.push(`st.department_id = $${params.length}`);
    } else if (user.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Insufficient role');
    }
    if (status) { params.push(status); where.push(`c.status = $${params.length}`); }
    return this.dataSource.query(
      `SELECT ${LIST_COLUMNS} ${LIST_FROM} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY (c.status = 'pending') DESC, c.created_at DESC LIMIT 500`,
      params,
    );
  }

  /** Loads a certificate the user may see: the student's own, or one in the reviewer's department. */
  async fileFor(user: any, id: number) {
    const [row] = await this.dataSource.query(
      `SELECT c.file_path AS "filePath", c.original_filename AS "originalFilename", c.student_id AS "studentId",
              st.user_id AS "studentUserId", st.department_id AS "departmentId"
       FROM attendance_condonations c JOIN students st ON st.id = c.student_id WHERE c.id = $1`,
      [id],
    );
    if (!row) throw new NotFoundException('Certificate not found');
    if (user.role === UserRole.STUDENT) {
      if (Number(row.studentUserId) !== Number(user.id)) throw new ForbiddenException('Access denied');
    } else if (user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, row.departmentId);
    } else if (user.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Insufficient role');
    }
    return row;
  }

  async review(user: any, id: number, dto: ReviewCondonationDto) {
    if (user.role !== UserRole.ADMIN && user.role !== UserRole.DEPARTMENT_HEAD) throw new ForbiddenException('Insufficient role');
    const [row] = await this.dataSource.query(
      `SELECT c.id, c.status, st.department_id AS "departmentId" FROM attendance_condonations c
       JOIN students st ON st.id = c.student_id WHERE c.id = $1`,
      [id],
    );
    if (!row) throw new NotFoundException('Certificate not found');
    assertDeptAccess(user, row.departmentId);
    if (row.status !== 'pending') throw new BadRequestException(`This certificate was already ${row.status}`);
    const result = await this.dataSource.query(
      `UPDATE attendance_condonations SET status = $2, review_note = $3, reviewed_by = $4, reviewed_at = NOW()
       WHERE id = $1 AND status = 'pending' RETURNING id, status`,
      [id, dto.status, dto.note?.trim() || null, user.id],
    );
    // The postgres driver answers UPDATE … RETURNING with [rows, affectedCount].
    const [updated] = Array.isArray(result?.[0]) ? result[0] : result;
    if (!updated) throw new BadRequestException('This certificate was reviewed by someone else just now');
    return updated;
  }
}
