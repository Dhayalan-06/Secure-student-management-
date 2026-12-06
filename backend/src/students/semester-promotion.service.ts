import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserRole } from '../users/user.entity';
import { returnedRows } from '../common/utils/returned-rows';

export const FINAL_SEMESTER = 8;

/**
 * Moves a class (department + semester) to the next semester at the end of term.
 * Admin: any department. Department head: only the department stored on their account;
 * a department id sent by the browser is ignored for heads. Promotion does not wait for
 * results (arrears carry forward), and semester 8 is final.
 */
@Injectable()
export class SemesterPromotionService {
  constructor(private readonly dataSource: DataSource) {}

  private scope(user: any, departmentId: number | undefined, semester: number) {
    if (!Number.isInteger(semester) || semester < 1 || semester > FINAL_SEMESTER) {
      throw new BadRequestException(`Semester must be between 1 and ${FINAL_SEMESTER}`);
    }
    if (user?.role === UserRole.DEPARTMENT_HEAD) {
      if (!user.departmentId) throw new ForbiddenException('No department assignment found for this account');
      if (departmentId != null && Number(departmentId) !== Number(user.departmentId)) {
        throw new ForbiddenException('Access denied: this resource belongs to a different department');
      }
      return Number(user.departmentId);
    }
    if (user?.role !== UserRole.ADMIN) throw new ForbiddenException('Only the administrator or a department head can promote students');
    if (!Number.isInteger(departmentId) || (departmentId as number) < 1) throw new BadRequestException('Choose a department');
    return departmentId as number;
  }

  /** Who would move, with the latest released semester of each student for a sanity check. */
  async preview(user: any, departmentId: number | undefined, semester: number) {
    const department = this.scope(user, departmentId, semester);
    const students = await this.dataSource.query(
      `SELECT st.id, st.name, st.registration_number AS "registrationNumber",
              GREATEST(
                COALESCE((SELECT MAX(m.sem_no) FROM student_marks m WHERE m.reg_no = st.registration_number), 0),
                COALESCE((SELECT MAX(sub.semester) FROM semester_marks sm JOIN subjects sub ON sub.id = sm.subject_id
                          WHERE sm.student_id = st.id AND sm.published = TRUE), 0)
              )::int AS "releasedUpTo"
       FROM students st WHERE st.department_id = $1 AND st.current_semester = $2
       ORDER BY st.registration_number NULLS LAST, st.name`,
      [department, semester],
    );
    const [last] = await this.dataSource.query(
      `SELECT p.to_semester AS "toSemester", p.student_count AS "studentCount", p.source, p.created_at AS "createdAt", u.email AS "promotedBy"
       FROM semester_promotions p LEFT JOIN users u ON u.id = p.promoted_by
       WHERE p.department_id = $1 AND p.from_semester = $2 ORDER BY p.created_at DESC LIMIT 1`,
      [department, semester],
    ).catch((error: any) => { if (error.code === '42P01') return []; throw error; });
    return {
      departmentId: department,
      fromSemester: semester,
      toSemester: semester < FINAL_SEMESTER ? semester + 1 : null,
      final: semester === FINAL_SEMESTER,
      count: students.length,
      students,
      lastPromotion: last ?? null,
    };
  }

  async promote(user: any, body: { departmentId?: number; semester: number; studentIds?: number[] }) {
    const semester = Number(body.semester);
    const department = this.scope(user, body.departmentId, semester);
    if (semester === FINAL_SEMESTER) throw new BadRequestException('Semester 8 is the final semester; there is nothing to promote to.');
    const ids = Array.isArray(body.studentIds) ? [...new Set(body.studentIds.map(Number))].filter((n) => Number.isInteger(n) && n > 0) : null;
    if (ids && !ids.length) throw new BadRequestException('Select at least one student');
    return this.dataSource.transaction(async (manager) => {
      const moved = await manager.query(
        `UPDATE students SET current_semester = $3
         WHERE department_id = $1 AND current_semester = $2 ${ids ? 'AND id = ANY($4::int[])' : ''}
         RETURNING id`,
        ids ? [department, semester, semester + 1, ids] : [department, semester, semester + 1],
      );
      const count = returnedRows(moved).length;
      if (count) {
        await manager.query(
          `INSERT INTO semester_promotions (department_id, from_semester, to_semester, student_count, source, promoted_by)
           VALUES ($1, $2, $3, $4, 'manual', $5)`,
          [department, semester, semester + 1, count, user.id],
        );
      }
      return {
        departmentId: department, fromSemester: semester, toSemester: semester + 1, promoted: count,
        skipped: ids ? ids.length - count : 0,
      };
    });
  }
}
