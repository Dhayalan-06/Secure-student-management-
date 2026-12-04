import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '../users/user.entity';
import { assertDeptAccess, deptFilter, isAdmin, isDeptHead, isFaculty, isStaff, isStudent } from '../common/utils/dept-scope';

describe('dept-scope helpers', () => {
  const admin = { role: UserRole.ADMIN, departmentId: null };
  const head = { role: UserRole.DEPARTMENT_HEAD, departmentId: 2 };
  const staff = { role: UserRole.STAFF, departmentId: 2 };
  const faculty = { role: UserRole.FACULTY, departmentId: 2 };
  const student = { role: UserRole.STUDENT, departmentId: null };

  describe('role predicates', () => {
    it('isAdmin', () => {
      expect(isAdmin(admin)).toBe(true);
      expect(isAdmin(head)).toBe(false);
    });
    it('isDeptHead', () => {
      expect(isDeptHead(head)).toBe(true);
      expect(isDeptHead(admin)).toBe(false);
    });
    it('isStaff', () => {
      expect(isStaff(staff)).toBe(true);
      expect(isStaff(head)).toBe(false);
    });
    it('isFaculty', () => {
      expect(isFaculty(faculty)).toBe(true);
      expect(isFaculty(staff)).toBe(false);
    });
    it('isStudent', () => {
      expect(isStudent(student)).toBe(true);
      expect(isStudent(faculty)).toBe(false);
    });
  });

  describe('assertDeptAccess', () => {
    it('admin passes for any department', () => {
      expect(() => assertDeptAccess(admin, 1)).not.toThrow();
      expect(() => assertDeptAccess(admin, 99)).not.toThrow();
    });

    it('admin passes when resourceDeptId is null', () => {
      expect(() => assertDeptAccess(admin, null)).not.toThrow();
    });

    it('dept_head passes for own department', () => {
      expect(() => assertDeptAccess(head, 2)).not.toThrow();
    });

    it('dept_head is blocked for a different department', () => {
      expect(() => assertDeptAccess(head, 3)).toThrow(ForbiddenException);
    });

    it('dept_head with no assignment is always blocked', () => {
      const orphan = { role: UserRole.DEPARTMENT_HEAD, departmentId: null };
      expect(() => assertDeptAccess(orphan, 2)).toThrow(ForbiddenException);
    });

    it('dept_head passes when resourceDeptId is null (global resource)', () => {
      expect(() => assertDeptAccess(head, null)).not.toThrow();
    });
  });

  describe('deptFilter', () => {
    it('returns null for admin', () => {
      expect(deptFilter(admin)).toBeNull();
    });
    it('returns departmentId for dept_head', () => {
      expect(deptFilter(head)).toBe(2);
    });
    it('returns departmentId for staff', () => {
      expect(deptFilter(staff)).toBe(2);
    });
    it('returns null for student (no dept filter via this helper)', () => {
      expect(deptFilter(student)).toBeNull();
    });
  });
});

describe('UserRole enum', () => {
  it('has the five expected values', () => {
    expect(Object.values(UserRole)).toEqual(
      expect.arrayContaining(['admin', 'staff', 'student', 'department_head', 'faculty']),
    );
  });
});
