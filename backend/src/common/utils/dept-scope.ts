import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '../../users/user.entity';

export function isAdmin(user: any): boolean {
  return user.role === UserRole.ADMIN;
}

export function isDeptHead(user: any): boolean {
  return user.role === UserRole.DEPARTMENT_HEAD;
}

export function isAdminOrHead(user: any): boolean {
  return user.role === UserRole.ADMIN || user.role === UserRole.DEPARTMENT_HEAD;
}

export function isStaff(user: any): boolean {
  return user.role === UserRole.STAFF;
}

export function isFaculty(user: any): boolean {
  return user.role === UserRole.FACULTY;
}

export function isStudent(user: any): boolean {
  return user.role === UserRole.STUDENT;
}

/** Throws if a dept-scoped user tries to access another department's data. Admin always passes. */
export function assertDeptAccess(user: any, resourceDeptId: number | null | undefined): void {
  if (user.role === UserRole.ADMIN) return;
  if (user.departmentId == null) {
    throw new ForbiddenException('No department assignment found for this account');
  }
  if (resourceDeptId != null && Number(user.departmentId) !== Number(resourceDeptId)) {
    throw new ForbiddenException('Access denied: this resource belongs to a different department');
  }
}

/** Returns the user's departmentId as a filter, or null for admin (no filter). */
export function deptFilter(user: any): number | null {
  if (user.role === UserRole.ADMIN) return null;
  return user.departmentId ?? null;
}

/**
 * Future suspension/conduct features: only the global admin, or the head of the student's own
 * department, may read or change a student's discipline records. Staff, faculty and students never may.
 * `studentDeptId` must come from the students table, never from the request.
 */
export function assertDisciplineAccess(user: any, studentDeptId: number | null | undefined): void {
  if (user.role === UserRole.ADMIN) return;
  if (user.role !== UserRole.DEPARTMENT_HEAD) {
    throw new ForbiddenException('Only an administrator or the department head can manage discipline records');
  }
  if (user.departmentId == null || studentDeptId == null || Number(user.departmentId) !== Number(studentDeptId)) {
    throw new ForbiddenException('Access denied: this student belongs to a different department');
  }
}

/**
 * Resolves the department a dashboard request is limited to. Department scope always comes from the
 * authenticated account (loaded from the database); a requested id may only narrow admin views.
 * Returns null for the unrestricted global admin view.
 */
export function resolveDashboardScope(user: any, requestedDeptId?: number | null): number | null {
  if (user.role === UserRole.ADMIN) return requestedDeptId ?? null;
  if (user.role !== UserRole.DEPARTMENT_HEAD && user.role !== UserRole.STAFF) {
    throw new ForbiddenException('This dashboard is not available for your role');
  }
  if (user.departmentId == null) {
    throw new ForbiddenException('No department assignment found for this account');
  }
  if (requestedDeptId != null && Number(requestedDeptId) !== Number(user.departmentId)) {
    throw new ForbiddenException('Access denied: this resource belongs to a different department');
  }
  return Number(user.departmentId);
}

/** SQL + params for a department picker: admin sees all; every other role sees only its assigned department. */
export function departmentListQuery(user?: any): [string, any[]] {
  if (!user || user.role === UserRole.ADMIN) return ['SELECT id, name FROM departments ORDER BY name', []];
  return ['SELECT id, name FROM departments WHERE id = $1 ORDER BY name', [user.departmentId ?? -1]];
}
