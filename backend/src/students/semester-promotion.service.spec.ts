import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { UserRole } from '../users/user.entity';
import { fakeDataSource } from '../common/testing/fake-data-source';
import { SemesterPromotionService } from './semester-promotion.service';

const admin = { id: 1, role: UserRole.ADMIN, departmentId: null };
const itHead = { id: 2, role: UserRole.DEPARTMENT_HEAD, departmentId: 5 };
const staff = { id: 3, role: UserRole.STAFF, departmentId: 5 };

function build() {
  const fake = fakeDataSource([
    [/UPDATE students SET current_semester/, (params: any[]) => [[{ id: 11 }, { id: 12 }].slice(0, params[3] ? params[3].length : 2), 2]],
    [/FROM students st WHERE st.department_id = \$1 AND st.current_semester = \$2/, [{ id: 11, name: 'A', registrationNumber: 'R1', releasedUpTo: 6 }]],
  ]);
  return { service: new SemesterPromotionService(fake.dataSource), ...fake };
}

describe('SemesterPromotionService', () => {
  it('moves the whole class one semester up and logs who did it', async () => {
    const { service, ran } = build();
    await expect(service.promote(admin, { departmentId: 5, semester: 6 })).resolves.toMatchObject({ fromSemester: 6, toSemester: 7, promoted: 2 });
    expect(ran(/UPDATE students/)[0].params).toEqual([5, 6, 7]);
    expect(ran(/INSERT INTO semester_promotions/)[0].params).toEqual([5, 6, 7, 2, 1]);
  });

  it('forces a department head to their own department and refuses another', async () => {
    const { service, ran } = build();
    await service.promote(itHead, { semester: 3 });
    expect(ran(/UPDATE students/)[0].params[0]).toBe(5);
    await expect(service.promote(itHead, { departmentId: 6, semester: 3 })).rejects.toThrow(ForbiddenException);
    await expect(service.preview(itHead, 6, 3)).rejects.toThrow(ForbiddenException);
    expect(ran(/UPDATE students/)).toHaveLength(1);
  });

  it('denies staff and requires a department from the admin', async () => {
    const { service } = build();
    await expect(service.promote(staff, { semester: 3 })).rejects.toThrow(ForbiddenException);
    await expect(service.promote(admin, { semester: 3 })).rejects.toThrow(BadRequestException);
  });

  it('stops at semester 8 and rejects impossible semesters', async () => {
    const { service, ran } = build();
    await expect(service.promote(admin, { departmentId: 5, semester: 8 })).rejects.toThrow(/final semester/);
    await expect(service.promote(admin, { departmentId: 5, semester: 9 })).rejects.toThrow(BadRequestException);
    expect(ran(/UPDATE students/)).toHaveLength(0);
    await expect(service.preview(admin, 5, 8)).resolves.toMatchObject({ final: true, toSemester: null });
  });

  it('can promote a chosen subset and reports the rest as skipped', async () => {
    const { service, ran } = build();
    const result = await service.promote(admin, { departmentId: 5, semester: 2, studentIds: [11, 99] });
    expect(ran(/UPDATE students/)[0].sql).toMatch(/id = ANY\(\$4::int\[\]\)/);
    expect(result).toMatchObject({ promoted: 2, skipped: 0 });
  });
});
