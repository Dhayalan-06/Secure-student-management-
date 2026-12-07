import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserRole } from '../users/user.entity';
import { assertDeptAccess } from '../common/utils/dept-scope';
import { isTeaching } from '../common/utils/subject-access';
import { returnedRows } from '../common/utils/returned-rows';

@Injectable()
export class FacultyService {
  constructor(private readonly dataSource: DataSource) {}

  // ── Faculty assignments ──────────────────────────────────────────────────

  async listAssignments(user: any, departmentId?: number) {
    let deptId = departmentId;
    if (user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, deptId ?? user.departmentId);
      deptId = user.departmentId;
    } else if (isTeaching(user)) {
      // staff and faculty see only their own assignments
      return this.dataSource.query(
        `SELECT fa.id, fa.user_id AS "userId", u.email, fa.subject_id AS "subjectId",
                sub.name AS "subjectName", sub.code AS "subjectCode", sub.semester, sub.department_id AS "departmentId",
                fa.section, fa.created_at AS "createdAt"
         FROM faculty_assignments fa
         JOIN users u ON u.id = fa.user_id
         JOIN subjects sub ON sub.id = fa.subject_id
         WHERE fa.user_id = $1 ORDER BY sub.semester, sub.name`,
        [user.id],
      );
    }
    const params: any[] = [];
    let filter = '';
    if (deptId) {
      params.push(deptId);
      filter = `WHERE sub.department_id = $1`;
    }
    return this.dataSource.query(
      `SELECT fa.id, fa.user_id AS "userId", u.email, fa.subject_id AS "subjectId",
              sub.name AS "subjectName", sub.code AS "subjectCode", sub.semester, sub.department_id AS "departmentId",
              fa.section, fa.created_at AS "createdAt"
       FROM faculty_assignments fa
       JOIN users u ON u.id = fa.user_id
       JOIN subjects sub ON sub.id = fa.subject_id
       ${filter} ORDER BY sub.semester, sub.name, u.email`,
      params,
    );
  }

  async createAssignment(user: any, dto: { userId: number; subjectId: number; section?: string }) {
    const [subject] = await this.dataSource.query('SELECT id, department_id AS "departmentId" FROM subjects WHERE id = $1', [dto.subjectId]);
    if (!subject) throw new NotFoundException('Subject not found');
    if (user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, subject.departmentId);
    }
    const [faculty] = await this.dataSource.query(
      `SELECT u.id, u.role, u.is_active AS "isActive", uda.department_id AS "departmentId"
       FROM users u LEFT JOIN user_department_assignments uda ON uda.user_id = u.id WHERE u.id = $1`,
      [dto.userId],
    );
    if (!faculty) throw new NotFoundException('User not found');
    if (!isTeaching(faculty)) throw new BadRequestException('Subjects can only be assigned to staff or faculty');
    if (!faculty.isActive) throw new BadRequestException('This account is disabled');
    if (subject.departmentId != null && Number(faculty.departmentId) !== Number(subject.departmentId)) {
      throw new BadRequestException('Staff can only be assigned subjects of their own department');
    }
    const [row] = await this.dataSource.query(
      `INSERT INTO faculty_assignments (user_id, subject_id, section)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, subject_id) DO UPDATE SET section = EXCLUDED.section
       RETURNING id, user_id AS "userId", subject_id AS "subjectId", section, created_at AS "createdAt"`,
      [dto.userId, dto.subjectId, dto.section ?? null],
    );
    return row;
  }

  async removeAssignment(user: any, id: number) {
    const [assignment] = await this.dataSource.query(
      `SELECT fa.id, sub.department_id AS "departmentId"
       FROM faculty_assignments fa JOIN subjects sub ON sub.id = fa.subject_id
       WHERE fa.id = $1`,
      [id],
    );
    if (!assignment) throw new NotFoundException('Assignment not found');
    if (user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, assignment.departmentId);
    }
    await this.dataSource.query('DELETE FROM faculty_assignments WHERE id = $1', [id]);
    return { message: 'Assignment removed' };
  }

  // ── Attendance ───────────────────────────────────────────────────────────

  async listAttendance(user: any, date?: string) {
    const params: any[] = [];
    const filters: string[] = [];
    if (user.role === UserRole.FACULTY) {
      params.push(user.id);
      filters.push(`fa.user_id = $${params.length}`);
    } else if (user.role === UserRole.DEPARTMENT_HEAD) {
      if (!user.departmentId) throw new ForbiddenException('No department assignment found');
      params.push(user.departmentId);
      filters.push(`sub.department_id = $${params.length}`);
    }
    if (date) {
      params.push(date);
      filters.push(`att.attendance_date = $${params.length}::date`);
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    return this.dataSource.query(
      `SELECT att.id, att.user_id AS "userId", u.email, att.attendance_date AS "attendanceDate",
              att.status, att.notes, sub.id AS "subjectId", sub.name AS "subjectName"
       FROM faculty_attendance att
       JOIN users u ON u.id = att.user_id
       LEFT JOIN faculty_assignments fa ON fa.user_id = att.user_id
       LEFT JOIN subjects sub ON sub.id = fa.subject_id
       ${where}
       ORDER BY att.attendance_date DESC, att.id DESC`,
      params,
    );
  }

  async markAttendance(user: any, dto: { userId: number; date: string; status: string; notes?: string }) {
    if (!['present', 'absent', 'half_day'].includes(dto.status)) {
      throw new BadRequestException('status must be present, absent, or half_day');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dto.date)) throw new BadRequestException('date must be YYYY-MM-DD');

    // Faculty can only record their own attendance
    if (user.role === UserRole.FACULTY && Number(dto.userId) !== Number(user.id)) {
      throw new ForbiddenException('Faculty can only mark their own attendance');
    }
    if (user.role === UserRole.DEPARTMENT_HEAD) {
      // verify the target faculty is in this department
      const [check] = await this.dataSource.query(
        `SELECT 1 FROM user_department_assignments WHERE user_id = $1 AND department_id = $2`,
        [dto.userId, user.departmentId],
      );
      if (!check) throw new ForbiddenException('This faculty member is not in your department');
    }

    const [row] = await this.dataSource.query(
      `INSERT INTO faculty_attendance (user_id, attendance_date, status, notes, recorded_by)
       VALUES ($1, $2::date, $3, $4, $5)
       ON CONFLICT (user_id, attendance_date) DO UPDATE SET status = EXCLUDED.status, notes = EXCLUDED.notes, recorded_by = EXCLUDED.recorded_by
       RETURNING id, user_id AS "userId", attendance_date AS "attendanceDate", status, notes`,
      [dto.userId, dto.date, dto.status, dto.notes ?? null, user.id],
    );
    return row;
  }

  // ── Substitution requests ────────────────────────────────────────────────

  async listSubstitutions(user: any) {
    const params: any[] = [];
    const filters: string[] = [];
    if (user.role === UserRole.FACULTY) {
      params.push(user.id);
      filters.push(`req.requester_id = $${params.length}`);
    } else if (user.role === UserRole.DEPARTMENT_HEAD) {
      if (!user.departmentId) throw new ForbiddenException('No department assignment found');
      params.push(user.departmentId);
      filters.push(`sub.department_id = $${params.length}`);
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    return this.dataSource.query(
      `SELECT req.id, req.requester_id AS "requesterId", ru.email AS "requesterEmail",
              req.substitute_id AS "substituteId", su.email AS "substituteEmail",
              req.subject_id AS "subjectId", sub.name AS "subjectName",
              req.class_date AS "classDate", req.reason, req.status,
              req.approved_by AS "approvedBy", req.created_at AS "createdAt"
       FROM faculty_substitution_requests req
       JOIN users ru ON ru.id = req.requester_id
       LEFT JOIN users su ON su.id = req.substitute_id
       JOIN subjects sub ON sub.id = req.subject_id
       ${where}
       ORDER BY req.class_date DESC, req.id DESC`,
      params,
    );
  }

  async createSubstitution(user: any, dto: { subjectId: number; classDate: string; reason?: string; substituteId?: number }) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dto.classDate)) throw new BadRequestException('classDate must be YYYY-MM-DD');
    // Verify the requester is assigned to this subject
    const [assignment] = await this.dataSource.query(
      `SELECT fa.id FROM faculty_assignments fa WHERE fa.user_id = $1 AND fa.subject_id = $2`,
      [user.id, dto.subjectId],
    );
    if (!assignment && user.role === UserRole.FACULTY) {
      throw new ForbiddenException('You are not assigned to this subject');
    }
    const [row] = await this.dataSource.query(
      `INSERT INTO faculty_substitution_requests (requester_id, subject_id, class_date, reason, substitute_id, status)
       VALUES ($1, $2, $3::date, $4, $5, 'pending')
       RETURNING id, requester_id AS "requesterId", subject_id AS "subjectId",
                 class_date AS "classDate", reason, substitute_id AS "substituteId", status, created_at AS "createdAt"`,
      [user.id, dto.subjectId, dto.classDate, dto.reason ?? null, dto.substituteId ?? null],
    );
    return row;
  }

  async approveSubstitution(user: any, id: number, action: 'approve' | 'reject') {
    const [req] = await this.dataSource.query(
      `SELECT req.id, req.status, sub.department_id AS "departmentId"
       FROM faculty_substitution_requests req JOIN subjects sub ON sub.id = req.subject_id
       WHERE req.id = $1`,
      [id],
    );
    if (!req) throw new NotFoundException('Substitution request not found');
    if (user.role === UserRole.DEPARTMENT_HEAD) {
      assertDeptAccess(user, req.departmentId);
    }
    if (req.status !== 'pending') throw new BadRequestException('Request is no longer pending');

    const newStatus = action === 'approve' ? 'approved' : 'rejected';
    const [updated] = returnedRows(await this.dataSource.query(
      `UPDATE faculty_substitution_requests
       SET status = $2, approved_by = $3, updated_at = NOW()
       WHERE id = $1
       RETURNING id, status, approved_by AS "approvedBy"`,
      [id, newStatus, user.id],
    ));

    // Write to audit trail
    await this.dataSource.query(
      `INSERT INTO substitution_audit (request_id, actor_id, action, notes) VALUES ($1, $2, $3, $4)`,
      [id, user.id, newStatus, null],
    );

    return updated;
  }
}
