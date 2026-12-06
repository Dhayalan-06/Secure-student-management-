import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserRole } from '../../users/user.entity';
import { assertDeptAccess } from './dept-scope';

export interface ScopedSubject {
  id: number;
  name: string;
  code: string;
  semester: number;
  departmentId: number | null;
  departmentName: string | null;
  maxInternal: number;
  maxSemester: number;
  credits: number;
}

/** Staff and faculty both teach; their marks and attendance are limited to assigned subjects. */
export const TEACHING_ROLES: string[] = [UserRole.STAFF, UserRole.FACULTY];

export const isTeaching = (user: { role?: string } | null | undefined) => TEACHING_ROLES.includes(String(user?.role));

/**
 * Loads a subject and checks that the signed-in user may work with it:
 * admin — any subject; department head — subjects of their own department;
 * staff / faculty — only subjects assigned to them in faculty_assignments, inside their department.
 * The department always comes from the user's database record (req.user), never from the browser.
 */
export async function loadSubjectFor(dataSource: DataSource, user: any, subjectId: number): Promise<ScopedSubject> {
  const [subject] = await dataSource.query(
    `SELECT s.id, s.name, s.code, s.semester, s.department_id AS "departmentId", d.name AS "departmentName",
            s.max_internal AS "maxInternal", s.max_semester AS "maxSemester", s.credits
     FROM subjects s LEFT JOIN departments d ON d.id = s.department_id WHERE s.id = $1`,
    [subjectId],
  );
  if (!subject) throw new NotFoundException('Subject not found');
  const scoped: ScopedSubject = {
    ...subject,
    semester: Number(subject.semester),
    departmentId: subject.departmentId == null ? null : Number(subject.departmentId),
    maxInternal: Number(subject.maxInternal),
    maxSemester: Number(subject.maxSemester),
    credits: Number(subject.credits ?? 3),
  };
  if (user?.role === UserRole.ADMIN) return scoped;
  if (user?.role === UserRole.DEPARTMENT_HEAD) {
    if (scoped.departmentId == null) throw new ForbiddenException('This subject has no department');
    assertDeptAccess(user, scoped.departmentId);
    return scoped;
  }
  if (isTeaching(user)) {
    if (scoped.departmentId != null) assertDeptAccess(user, scoped.departmentId);
    const [assignment] = await dataSource.query(
      'SELECT 1 FROM faculty_assignments WHERE user_id = $1 AND subject_id = $2 LIMIT 1',
      [user.id, subjectId],
    );
    if (!assignment) throw new ForbiddenException('You are not assigned to this subject');
    return scoped;
  }
  throw new ForbiddenException('Insufficient role');
}
