import { BadRequestException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ROLES_KEY } from '../common/decorators/roles.decorator';
import { UserRole } from '../users/user.entity';
import { TimetableController } from './timetable.controller';
import { currentAcademicSession, emptyDays, generateStudentDays, normalizeDays, TimetableService } from './timetable.service';

describe('Class timetable', () => {
  const query = jest.fn();
  const service = new TimetableService({ query } as unknown as DataSource);

  beforeEach(() => { query.mockReset(); });

  it('derives the academic session from the date (June starts a new year)', () => {
    expect(currentAcademicSession(new Date(2026, 11, 3))).toBe('2026-27');
    expect(currentAcademicSession(new Date(2027, 4, 31))).toBe('2026-27');
    expect(currentAcademicSession(new Date(2027, 5, 1))).toBe('2027-28');
  });

  it('lists only the department assigned to a department head', async () => {
    query.mockResolvedValueOnce([{ id: 2, name: 'Civil' }]);
    await service.departments({ id: 7, role: UserRole.DEPARTMENT_HEAD, departmentId: 2 });
    expect(query.mock.calls[0][1]).toEqual([2]);
  });

  it('validates every period and trims text', () => {
    const days = emptyDays();
    days[0][2] = { subject: '  DSA ', teacher: ' Dr. P ', type: 'lab' };
    expect(normalizeDays(days)[0][2]).toEqual({ subject: 'DSA', teacher: 'Dr. P', type: 'lab' });
    days[1][0] = { subject: '   ', teacher: '', type: 'theory' };
    expect(() => normalizeDays(days)).toThrow('Tuesday, period 1: enter a subject or clear the period.');
    expect(() => normalizeDays(days.slice(0, 5))).toThrow(BadRequestException);
  });

  it('generates a stable, varied week with free periods from eligible subjects', () => {
    const subjects = [{ name: 'Surveying' }, { name: 'Structural Analysis' }, { name: 'Materials Lab' }];
    const days = generateStudentDays(subjects, 42);
    expect(days).toEqual(generateStudentDays(subjects, 42));
    expect(days).not.toEqual(generateStudentDays(subjects, 43));
    expect(days).toHaveLength(6);
    expect(days[5].slice(4)).toEqual([null, null, null, null]);
    expect(days.flat().filter(Boolean).length).toBeGreaterThan(30);
    expect(days.flat().filter(Boolean).every((slot) => subjects.some((s) => s.name === slot?.subject))).toBe(true);
    for (const day of days) for (let p = 1; p < day.length; p++) {
      if (day[p] && day[p - 1]) expect(day[p]?.subject).not.toBe(day[p - 1]?.subject);
    }
  });

  it('varies subject order between days without changing the saved seed result', () => {
    const subjects = ['Surveying', 'Structures', 'Mechanics', 'Mathematics', 'Materials'].map((name) => ({ name }));
    const days = generateStudentDays(subjects, 42);
    const starts = days.slice(0, 5).map((day) => day.filter(Boolean).slice(0, 4).map((slot) => slot?.subject).join(','));
    expect(new Set(starts).size).toBeGreaterThanOrEqual(3);
    expect(days).toEqual(generateStudentDays(subjects, 42));
  });

  it('allows only the assigned department to shuffle a scope', async () => {
    await expect(service.shuffle({ id: 7, role: UserRole.DEPARTMENT_HEAD, departmentId: 2 }, {
      academicSession: '2026-27', departmentId: 3, semester: 1,
    })).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
  });

  it('shuffles only eligible subjects and saves the shared class week', async () => {
    query.mockResolvedValueOnce([{ id: 10, code: 'CE301', name: 'Surveying' }, { id: 11, code: 'CE302', name: 'Structures' }])
      .mockResolvedValueOnce([{ id: 2, name: 'Civil' }])
      .mockResolvedValueOnce([{ updatedAt: 'now' }]);
    const result = await service.shuffle({ id: 7, role: UserRole.DEPARTMENT_HEAD, departmentId: 2 }, {
      academicSession: '2026-27', departmentId: 2, semester: 3,
    });
    expect(query.mock.calls[0][1]).toEqual([3, 2]);
    expect(query.mock.calls[2][0]).toContain('INSERT INTO class_timetables');
    const saved = JSON.parse(query.mock.calls[2][1][3]);
    expect(saved.flat().filter(Boolean).every((slot: any) => ['Surveying', 'Structures'].includes(slot.subject))).toBe(true);
    expect(result.saved).toBe(true);
    expect(Reflect.getMetadata(ROLES_KEY, TimetableController.prototype.shuffle)).toEqual([UserRole.ADMIN, UserRole.DEPARTMENT_HEAD]);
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

  it('previews only the selected department and semester subjects for an unsaved class week', async () => {
    query.mockResolvedValueOnce([{ id: 2, name: 'Civil' }])
      .mockResolvedValueOnce([{ id: 10, code: 'CE301', name: 'Surveying' }, { id: 11, code: 'CE302', name: 'Structures' }])
      .mockResolvedValueOnce([]);
    const found = await service.find({ id: 1, role: UserRole.ADMIN }, '2026-27', 2, 3);
    expect(query.mock.calls[1][1]).toEqual([3, 2]);
    expect(found.saved).toBe(false);
    expect(found.subjects.map((s) => s.code)).toEqual(['CE301', 'CE302']);
    expect(found.days.flat().filter(Boolean).every((slot) => ['Surveying', 'Structures'].includes(slot?.subject))).toBe(true);
  });

  it('keeps a saved class week while still returning its eligible subject choices', async () => {
    const saved = emptyDays();
    saved[0][0] = { subject: 'Existing', teacher: '', type: 'theory' };
    query.mockResolvedValueOnce([{ id: 2, name: 'Civil' }])
      .mockResolvedValueOnce([{ id: 10, code: 'CE301', name: 'Surveying' }])
      .mockResolvedValueOnce([{ days: saved, updatedAt: 'now' }]);
    const found = await service.find({ id: 1, role: UserRole.ADMIN }, '2026-27', 2, 3);
    expect(found.saved).toBe(true);
    expect(found.days[0][0]?.subject).toBe('Existing');
    expect(found.subjects[0].name).toBe('Surveying');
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
      .mockResolvedValueOnce([{ id: 8, departmentId: 2, departmentName: 'CSE', semester: 3 }])
      .mockResolvedValueOnce([{ academicSession: '2026-27', updatedAt: 'now', days }]);
    const mine = await service.mine({ id: 44 });
    expect(query.mock.calls[0][1]).toEqual([44]);
    expect(query.mock.calls[1][1]).toEqual([2, 3, currentAcademicSession()]);
    expect(mine).toMatchObject({ status: 'ready', departmentName: 'CSE', semester: 3, academicSession: '2026-27' });
  });

  it('shows a department substitution only on its selected date', async () => {
    const base = emptyDays();
    base[2][0] = { subject: 'Surveying', teacher: 'Original', type: 'theory' };
    const substitute = [...base[2]];
    substitute[0] = { subject: 'Surveying', teacher: 'Substitute', type: 'theory' };
    query.mockResolvedValueOnce([{ id: 8, departmentId: 2, departmentName: 'Civil', semester: 3 }])
      .mockResolvedValueOnce([{ days: base, updatedAt: 'now' }])
      .mockResolvedValueOnce([{ classDate: '2026-12-02', slots: substitute }]);
    const mine = await service.mine({ id: 44 }, '2026-11-30');
    expect('days' in mine && mine.days[2][0]?.teacher).toBe('Substitute');
    expect(base[2][0]?.teacher).toBe('Original');
    expect(query.mock.calls[2][0]).toContain('class_timetable_overrides');
    expect(query.mock.calls[2][1]).toEqual([2, currentAcademicSession(), 3, '2026-11-30']);
  });

  it('saves one department day without changing its recurring week', async () => {
    const base = emptyDays();
    const slots = [...base[2]];
    slots[0] = { subject: 'Surveying', teacher: 'Substitute', type: 'theory' };
    query.mockResolvedValueOnce([{ id: 4 }]) // published class week exists
      .mockResolvedValueOnce([]) // override upsert
      .mockResolvedValueOnce([{ id: 2, name: 'Civil' }])
      .mockResolvedValueOnce([{ id: 10, code: 'CE301', name: 'Surveying' }])
      .mockResolvedValueOnce([{ days: base, updatedAt: 'now' }])
      .mockResolvedValueOnce([{ classDate: '2026-12-02', slots }]);
    const result = await service.saveClassDay({ id: 1, role: UserRole.ADMIN }, {
      academicSession: '2026-27', departmentId: 2, semester: 3, date: '2026-12-02', slots,
    });
    expect(query.mock.calls[1][0]).toContain('class_timetable_overrides');
    expect(result.days[2][0]?.teacher).toBe('Substitute');
    expect(base[2][0]).toBeNull();
  });

  it('creates the shared week before saving an edit to an unsaved day', async () => {
    const slots = emptyDays()[0];
    slots[0] = { subject: 'Surveying', teacher: '', type: 'theory' };
    query.mockResolvedValueOnce([]) // no class week
      .mockResolvedValueOnce([{ id: 10, code: 'CE301', name: 'Surveying' }])
      .mockResolvedValueOnce([]) // create shared week
      .mockResolvedValueOnce([]) // save selected-day override
      .mockResolvedValueOnce([{ id: 2, name: 'Civil' }])
      .mockResolvedValueOnce([{ id: 10, code: 'CE301', name: 'Surveying' }])
      .mockResolvedValueOnce([{ days: emptyDays(), updatedAt: 'now' }])
      .mockResolvedValueOnce([{ classDate: '2026-12-02', slots }]);
    await service.saveClassDay({ id: 1, role: UserRole.ADMIN }, {
      academicSession: '2026-27', departmentId: 2, semester: 3, date: '2026-12-02', slots,
    });
    expect(query.mock.calls[2][0]).toContain('INSERT INTO class_timetables');
    expect(query.mock.calls[3][0]).toContain('class_timetable_overrides');
  });

  it('does not generate a separate student schedule when the department week is missing', async () => {
    query
      .mockResolvedValueOnce([{ id: 8, departmentId: 2, departmentName: 'Civil', semester: 3 }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    const result = await service.mine({ id: 44 });
    expect(result).toEqual({ status: 'unavailable', departmentName: 'Civil', semester: 3 });
    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls[1][0]).toContain('class_timetables');
  });

  it('creates one shared department week from its subjects on first student access', async () => {
    query.mockResolvedValueOnce([{ id: 8, departmentId: 2, departmentName: 'Civil', semester: 3 }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 10, code: 'CE301', name: 'Surveying' }])
      .mockImplementationOnce((_sql, args) => Promise.resolve([{ days: JSON.parse(args[3]), updatedAt: 'now' }]));
    const mine = await service.mine({ id: 44 });
    expect(mine).toMatchObject({ status: 'ready', departmentName: 'Civil', semester: 3 });
    expect(query.mock.calls[3][0]).toContain('INSERT INTO class_timetables');
    expect(query.mock.calls[3][1].slice(0, 3)).toEqual([currentAcademicSession(), 2, 3]);
    expect('days' in mine && mine.days.flat().filter(Boolean).every((slot) => slot?.subject === 'Surveying')).toBe(true);
  });

  it('lets an admin replace one student week without changing class schedules', async () => {
    const days = emptyDays();
    days[0][0] = { subject: 'Surveying', teacher: 'Substitute', type: 'theory' };
    query.mockResolvedValueOnce([{ id: 8, departmentId: 2, departmentName: 'Civil', semester: 3 }])
      .mockResolvedValueOnce([{ updatedAt: 'now' }]);
    const result = await service.saveStudent({ id: 1, role: 'admin' }, 8, days);
    expect(result).toMatchObject({ status: 'ready', departmentName: 'Civil', semester: 3, days });
    expect(query.mock.calls[1][0]).toContain('student_timetables');
    expect(query.mock.calls[1][1][0]).toBe(8);
  });

  it('applies a one-day substitution without changing the recurring week', async () => {
    const base = emptyDays();
    base[2][0] = { subject: 'Surveying', teacher: 'Original', type: 'theory' };
    const substitute = [...base[2]];
    substitute[0] = { subject: 'Materials', teacher: 'Substitute', type: 'theory' };
    query.mockResolvedValueOnce([{ id: 8, departmentId: 2, departmentName: 'Civil', semester: 3 }])
      .mockResolvedValueOnce([{ academicSession: currentAcademicSession(), updatedAt: 'now', days: base }])
      .mockResolvedValueOnce([{ classDate: '2026-12-02', slots: substitute }]);
    const result = await service.student({ id: 1, role: 'admin' }, 8, '2026-11-30');
    expect('days' in result && result.days[2][0]?.teacher).toBe('Substitute');
    expect(base[2][0]?.teacher).toBe('Original');
    expect(query.mock.calls[2][0]).toContain('student_timetable_overrides');
  });

  it('reports an unavailable timetable, a missing profile and missing storage clearly', async () => {
    query.mockResolvedValueOnce([{ id: 8, departmentId: 2, departmentName: 'CSE', semester: 3 }]).mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    await expect(service.mine({ id: 44 })).resolves.toEqual({ status: 'unavailable', departmentName: 'CSE', semester: 3 });
    query.mockResolvedValueOnce([]);
    await expect(service.mine({ id: 45 })).rejects.toThrow(NotFoundException);
    query.mockResolvedValueOnce([{ id: 8, departmentId: 2, departmentName: 'CSE', semester: 3 }])
      .mockRejectedValueOnce(Object.assign(new Error('missing'), { code: '42P01' }));
    await expect(service.mine({ id: 44 })).rejects.toThrow(ServiceUnavailableException);
  });

  it('lets only admins read and save scopes, and only students read their own', () => {
    expect(Reflect.getMetadata(ROLES_KEY, TimetableController.prototype.find)).toEqual([UserRole.ADMIN, UserRole.DEPARTMENT_HEAD]);
    expect(Reflect.getMetadata(ROLES_KEY, TimetableController.prototype.save)).toEqual([UserRole.ADMIN, UserRole.DEPARTMENT_HEAD]);
    expect(Reflect.getMetadata(ROLES_KEY, TimetableController.prototype.departments)).toEqual([UserRole.ADMIN, UserRole.DEPARTMENT_HEAD]);
    expect(Reflect.getMetadata(ROLES_KEY, TimetableController.prototype.mine)).toEqual([UserRole.STUDENT]);
    expect(Reflect.getMetadata(ROLES_KEY, TimetableController.prototype.saveDay)).toEqual([UserRole.ADMIN, UserRole.DEPARTMENT_HEAD]);
  });
});
