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
