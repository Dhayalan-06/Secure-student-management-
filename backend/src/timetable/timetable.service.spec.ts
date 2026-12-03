import { BadRequestException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ROLES_KEY } from '../common/decorators/roles.decorator';
import { UserRole } from '../users/user.entity';
import { TimetableController } from './timetable.controller';
import { currentAcademicSession, emptyDays, normalizeDays, TimetableService } from './timetable.service';

describe('Class timetable', () => {
  const query = jest.fn();
  const service = new TimetableService({ query } as unknown as DataSource);

  beforeEach(() => { query.mockReset(); });

  it('derives the academic session from the date (June starts a new year)', () => {
    expect(currentAcademicSession(new Date(2026, 11, 3))).toBe('2026-27');
    expect(currentAcademicSession(new Date(2027, 4, 31))).toBe('2026-27');
    expect(currentAcademicSession(new Date(2027, 5, 1))).toBe('2027-28');
  });

  it('validates every period and trims text', () => {
    const days = emptyDays();
    days[0][2] = { subject: '  DSA ', teacher: ' Dr. P ', type: 'lab' };
    expect(normalizeDays(days)[0][2]).toEqual({ subject: 'DSA', teacher: 'Dr. P', type: 'lab' });
    days[1][0] = { subject: '   ', teacher: '', type: 'theory' };
    expect(() => normalizeDays(days)).toThrow('Tuesday, period 1: enter a subject or clear the period.');
    expect(() => normalizeDays(days.slice(0, 5))).toThrow(BadRequestException);
  });

  it('upserts the whole week as JSONB in a single query', async () => {
    const days = emptyDays();
    days[0][0] = { subject: 'Maths', teacher: '', type: 'theory' };
    days[5][7] = { subject: 'Lab', teacher: 'T', type: 'lab' };
    query
      .mockResolvedValueOnce([{ id: 2, name: 'CSE' }]) // department
      .mockResolvedValueOnce([{ updatedAt: 'now' }]);   // upsert
    const saved = await service.save({ id: 1 }, { academicSession: '2026-27', departmentId: 2, semester: 3, days });
    expect(query).toHaveBeenCalledTimes(2);
    // Second call is the upsert; the JSONB arg should contain the slot
    const jsonArg = JSON.parse(query.mock.calls[1][1][3]);
    expect(jsonArg[0][0]).toEqual({ subject: 'Maths', teacher: '', type: 'theory' });
    expect(jsonArg[5][7]).toEqual({ subject: 'Lab', teacher: 'T', type: 'lab' });
    expect(saved.days[0][0]).toEqual({ subject: 'Maths', teacher: '', type: 'theory' });
    expect(saved.days[5][7]).toEqual({ subject: 'Lab', teacher: 'T', type: 'lab' });
  });

  it('rejects an invalid session label before touching the database', async () => {
    await expect(service.save({ id: 1 }, { academicSession: '2026-28', departmentId: 2, semester: 3, days: emptyDays() }))
      .rejects.toThrow('academicSession must look like 2026-27');
    expect(query).not.toHaveBeenCalled();
  });

  it('scopes a student to the department and semester of their linked record', async () => {
    const days = emptyDays();
    days[2][0] = { subject: 'Physics', teacher: 'Dr. K', type: 'theory' };
    query
      .mockResolvedValueOnce([{ departmentId: 2, departmentName: 'CSE', semester: 3 }])
      .mockResolvedValueOnce([{ academicSession: '2026-27', updatedAt: 'now', days }]);
    const mine = await service.mine({ id: 44 });
    expect(query.mock.calls[0][1]).toEqual([44]);
    expect(query.mock.calls[1][1]).toEqual([2, 3, currentAcademicSession()]);
    expect(mine).toMatchObject({ status: 'ready', departmentName: 'CSE', semester: 3, academicSession: '2026-27' });
  });

  it('reports an unavailable timetable, a missing profile and missing storage clearly', async () => {
    query.mockResolvedValueOnce([{ departmentId: 2, departmentName: 'CSE', semester: 3 }]).mockResolvedValueOnce([]);
    await expect(service.mine({ id: 44 })).resolves.toEqual({ status: 'unavailable', departmentName: 'CSE', semester: 3 });
    query.mockResolvedValueOnce([]);
    await expect(service.mine({ id: 45 })).rejects.toThrow(NotFoundException);
    query.mockResolvedValueOnce([{ departmentId: 2, departmentName: 'CSE', semester: 3 }])
      .mockRejectedValueOnce(Object.assign(new Error('missing'), { code: '42P01' }));
    await expect(service.mine({ id: 44 })).rejects.toThrow(ServiceUnavailableException);
  });

  it('lets only admins read and save scopes, and only students read their own', () => {
    expect(Reflect.getMetadata(ROLES_KEY, TimetableController.prototype.find)).toEqual([UserRole.ADMIN]);
    expect(Reflect.getMetadata(ROLES_KEY, TimetableController.prototype.save)).toEqual([UserRole.ADMIN]);
    expect(Reflect.getMetadata(ROLES_KEY, TimetableController.prototype.departments)).toEqual([UserRole.ADMIN]);
    expect(Reflect.getMetadata(ROLES_KEY, TimetableController.prototype.mine)).toEqual([UserRole.STUDENT]);
  });
});
