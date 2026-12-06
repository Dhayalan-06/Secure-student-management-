import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { UserRole } from '../users/user.entity';
import { fakeDataSource, pgError } from '../common/testing/fake-data-source';
import { AttendanceService } from './attendance.service';
import { AcademicSettingsService } from './academic-settings.service';
import { DEFAULT_SETTINGS, classesNeeded, percentageOf, standingAllowsHallTicket, standingFor } from './attendance-policy';

const TODAY = '2026-12-06';
const admin = { id: 1, role: UserRole.ADMIN, departmentId: null };
const itHead = { id: 2, role: UserRole.DEPARTMENT_HEAD, departmentId: 10 };
const cseHead = { id: 3, role: UserRole.DEPARTMENT_HEAD, departmentId: 20 };
const itStaff = { id: 4, role: UserRole.STAFF, departmentId: 10 };
const student = { id: 50, role: UserRole.STUDENT, departmentId: 10 };

const SUBJECT = { id: 7, name: 'Data Structures', code: 'CS3301', semester: 3, departmentId: 10, departmentName: 'IT', maxInternal: 40, maxSemester: 80, credits: 3 };
const ROSTER = [
  { studentId: 101, name: 'A', registrationNumber: 'R1' },
  { studentId: 102, name: 'B', registrationNumber: 'R2' },
];

function build(extra: [RegExp, any][] = [], options: { assigned?: boolean } = {}) {
  const fake = fakeDataSource([
    ...extra,
    [/FROM subjects s LEFT JOIN departments d ON d.id = s.department_id WHERE s.id = \$1/, [SUBJECT]],
    [/FROM faculty_assignments WHERE user_id = \$1 AND subject_id = \$2/, options.assigned === false ? [] : [{ '?column?': 1 }]],
    [/FROM students st WHERE st.department_id = \$1 AND st.current_semester = \$2/, ROSTER],
  ]);
  const settings = { get: jest.fn().mockResolvedValue(DEFAULT_SETTINGS) } as unknown as AcademicSettingsService;
  const service = new AttendanceService(fake.dataSource, settings);
  jest.spyOn(service, 'today').mockReturnValue(TODAY);
  return { service, ...fake };
}

const records = (statuses: Record<number, 'present' | 'absent'>) =>
  Object.entries(statuses).map(([studentId, status]) => ({ studentId: Number(studentId), status }));

describe('attendance policy', () => {
  it('counts only marked classes and never divides by zero', () => {
    expect(percentageOf(0, 0)).toBeNull();
    expect(percentageOf(30, 40)).toBe(75);
    expect(percentageOf(2, 3)).toBe(66.7);
  });

  it('places each percentage in the right zone', () => {
    expect(standingFor(null)).toBe('no-classes');
    expect(standingFor(75)).toBe('eligible');
    expect(standingFor(74.9)).toBe('condonation');
    expect(standingFor(74.9, DEFAULT_SETTINGS, true)).toBe('condoned');
    expect(standingFor(60)).toBe('condonation');
    expect(standingFor(59.9, DEFAULT_SETTINGS, true)).toBe('shortage');
  });

  it('estimates the classes needed to reach the minimum', () => {
    // 20 of 40 = 50%: (75*40 - 100*20) / 25 = 40 more classes in a row → 60/80 = 75%
    expect(classesNeeded(20, 40, 75)).toBe(40);
    expect(classesNeeded(30, 40, 75)).toBe(0);
    expect(classesNeeded(29, 40, 75)).toBe(4);
    expect(percentageOf(29 + 4, 40 + 4)).toBeGreaterThanOrEqual(75);
    expect(percentageOf(29 + 3, 40 + 3)).toBeLessThan(75);
  });

  it('lets eligible, condoned and not-yet-marked students through the hall-ticket rule', () => {
    expect(standingAllowsHallTicket('eligible')).toBe(true);
    expect(standingAllowsHallTicket('condoned')).toBe(true);
    expect(standingAllowsHallTicket('no-classes')).toBe(true);
    expect(standingAllowsHallTicket('condonation')).toBe(false);
    expect(standingAllowsHallTicket('shortage')).toBe(false);
  });
});

describe('AttendanceService.mark', () => {
  const dto = (overrides: any = {}) => ({ subjectId: 7, attendanceDate: TODAY, periodNo: 2, records: records({ 101: 'present', 102: 'absent' }), ...overrides });

  it('creates one session with every student and an audit entry', async () => {
    const { service, ran } = build([[/INSERT INTO attendance_sessions/, [{ id: 900 }]]]);
    const result = await service.mark(itStaff, dto());
    expect(result).toMatchObject({ sessionId: 900, updated: false, present: 1, absent: 1, total: 2 });
    const upsert = ran(/INSERT INTO attendance_records/)[0];
    expect(upsert.sql).toMatch(/ON CONFLICT \(session_id, student_id\) DO UPDATE/);
    expect(upsert.params).toEqual([900, [101, 102], ['present', 'absent']]);
    expect(ran(/INSERT INTO attendance_audit/)[0].params.slice(0, 3)).toEqual([900, 4, 'create']);
  });

  it('updates the existing session instead of creating a duplicate', async () => {
    const { service, ran } = build([
      [/FROM attendance_sessions WHERE subject_id = \$1 AND attendance_date = \$2 AND period_no = \$3 FOR UPDATE/, [{ id: 900 }]],
      [/SELECT student_id AS "studentId", status FROM attendance_records/, [{ studentId: 101, status: 'absent' }, { studentId: 102, status: 'absent' }]],
    ]);
    const result = await service.mark(itStaff, dto());
    expect(result.updated).toBe(true);
    expect(ran(/INSERT INTO attendance_sessions/)).toHaveLength(0);
    expect(ran(/UPDATE attendance_sessions SET updated_by/)[0].params).toEqual([900, 4]);
    const audit = ran(/INSERT INTO attendance_audit/)[0].params;
    expect(audit[2]).toBe('update');
    expect(JSON.parse(audit[3])).toEqual({ 101: 'absent', 102: 'absent' });
  });

  it('requires every student on the roster exactly once', async () => {
    const { service } = build();
    await expect(service.mark(itStaff, dto({ records: records({ 101: 'present' }) }))).rejects.toThrow(/1 missing/);
    await expect(service.mark(itStaff, dto({ records: records({ 101: 'present', 102: 'present', 999: 'absent' }) }))).rejects.toThrow(/1 not in this class/);
    await expect(service.mark(itStaff, dto({ records: [...records({ 101: 'present', 102: 'present' }), { studentId: 101, status: 'absent' }] })))
      .rejects.toThrow(BadRequestException);
  });

  it('lets staff save only on the class day; heads and admin may correct older days', async () => {
    const yesterday = '2026-12-05';
    const staffBuild = build();
    await expect(staffBuild.service.mark(itStaff, dto({ attendanceDate: yesterday }))).rejects.toThrow(ForbiddenException);
    expect(staffBuild.ran(/INSERT INTO attendance_records/)).toHaveLength(0);

    const headBuild = build([[/INSERT INTO attendance_sessions/, [{ id: 901 }]]]);
    await expect(headBuild.service.mark(itHead, dto({ attendanceDate: yesterday }))).resolves.toMatchObject({ sessionId: 901 });

    const adminBuild = build([[/INSERT INTO attendance_sessions/, [{ id: 902 }]]]);
    await expect(adminBuild.service.mark(admin, dto({ attendanceDate: '2026-08-01' }))).resolves.toMatchObject({ sessionId: 902 });
  });

  it('refuses future dates for everyone and impossible calendar dates', async () => {
    const { service } = build();
    await expect(service.mark(admin, dto({ attendanceDate: '2026-12-07' }))).rejects.toThrow(/future/);
    await expect(service.mark(admin, dto({ attendanceDate: '2026-02-30' }))).rejects.toThrow(BadRequestException);
  });

  it('denies a department head of another department', async () => {
    const { service, ran } = build();
    await expect(service.mark(cseHead, dto())).rejects.toThrow(ForbiddenException);
    expect(ran(/INSERT INTO attendance_records/)).toHaveLength(0);
  });

  it('denies staff who are not assigned to the subject', async () => {
    const { service } = build([], { assigned: false });
    await expect(service.mark(itStaff, dto())).rejects.toThrow('You are not assigned to this subject');
  });

  it('denies staff of another department even before the assignment check', async () => {
    const { service } = build();
    await expect(service.mark({ id: 9, role: UserRole.STAFF, departmentId: 20 }, dto())).rejects.toThrow(ForbiddenException);
  });

  it('denies students', async () => {
    const { service } = build();
    await expect(service.mark(student, dto())).rejects.toThrow(ForbiddenException);
  });

  it('reports a clash when another subject already holds the class period', async () => {
    const { service } = build([[/INSERT INTO attendance_sessions/, pgError('23505')]]);
    await expect(service.mark(itStaff, dto())).rejects.toThrow(ConflictException);
  });
});

describe('AttendanceService.roster', () => {
  it('returns saved statuses and locks older days for staff', async () => {
    const { service } = build([
      [/FROM attendance_sessions s\s+LEFT JOIN users u1/, [{ id: 900, updatedAt: 'x', lastChangedBy: 'staff@x' }]],
      [/SELECT student_id AS "studentId", status FROM attendance_records/, [{ studentId: 101, status: 'present' }]],
    ]);
    const roster = await service.roster(itStaff, 7, '2026-12-05', 1);
    expect(roster.canSave).toBe(false);
    expect(roster.lockReason).toMatch(/department head/);
    expect(roster.students.map((row: any) => row.status)).toEqual(['present', null]);
  });

  it('locks a period that another subject of the class already used', async () => {
    const { service } = build([[/s.subject_id <> \$5/, [{ name: 'Maths' }]]]);
    const roster = await service.roster(admin, 7, TODAY, 1);
    expect(roster).toMatchObject({ canSave: false, lockReason: expect.stringContaining('Maths') });
  });
});

describe('AttendanceService reading', () => {
  it('resolves the student from the signed-in account and limits semesters to the current one', async () => {
    const { service, ran } = build([
      [/FROM students WHERE user_id = \$1/, [{ id: 101, name: 'A', departmentId: 10, currentSemester: 3 }]],
      [/FROM subjects sub\s+LEFT JOIN/, [{ subjectId: 7, name: 'DS', code: 'CS3301', present: 2, total: 3, percentage: 66.7 }]],
      [/FROM attendance_condonations WHERE student_id/, [{ id: 5, status: 'approved' }]],
    ]);
    const mine = await service.mine(student);
    expect(ran(/FROM students WHERE user_id = \$1/)[0].params).toEqual([50]);
    expect(mine.overall).toMatchObject({ present: 2, total: 3, percentage: 66.7, standing: 'condoned', classesNeeded: 1 });
    expect(mine.subjects[0]).toMatchObject({ absent: 1, standing: 'condonation' });
    await expect(service.mine(student, 4)).rejects.toThrow(BadRequestException);
    await expect(service.mine(itStaff)).rejects.toThrow(ForbiddenException);
  });

  it('forces a head report to the head\'s own department whatever the browser sends', async () => {
    const { service, ran } = build([
      [/FROM students st\s+LEFT JOIN \(/, [{ studentId: 101, name: 'A', present: 0, total: 0, percentage: null, condoned: false }]],
      [/COUNT\(\*\)::int AS sessions/, [{ sessions: 0 }]],
    ]);
    const report = await service.report(itHead, { departmentId: 20, semester: 3 });
    expect(report.departmentId).toBe(10);
    expect(ran(/FROM students st\s+LEFT JOIN \(/)[0].params[0]).toBe(10);
    expect(report.summary['no-classes']).toBe(1);
  });

  it('limits staff reports to assigned subjects', async () => {
    const { service } = build();
    await expect(service.report(itStaff, { departmentId: 10, semester: 3 })).rejects.toThrow(ForbiddenException);
    const unassigned = build([], { assigned: false });
    await expect(unassigned.service.report(itStaff, { subjectId: 7 })).rejects.toThrow(ForbiddenException);
  });

  it('lists only assigned subjects for staff and only the own department for heads', async () => {
    const staff = build();
    await staff.service.markableSubjects(itStaff);
    const staffQuery = staff.ran(/FROM subjects s JOIN departments d/)[0];
    expect(staffQuery.sql).toMatch(/faculty_assignments fa/);
    expect(staffQuery.params).toEqual([4, 10]);

    const head = build();
    await head.service.markableSubjects(itHead, 20);
    expect(head.ran(/FROM subjects s JOIN departments d/)[0].params).toEqual([10]);
  });
});

describe('AcademicSettingsService', () => {
  it('lets only the admin change the rules and keeps condonation at or below the minimum', async () => {
    const fake = fakeDataSource([
      [/FROM academic_settings WHERE singleton/, [{ minimumAttendance: 75, condonationMinimum: 60, enforceAttendance: true, enforceFees: true, enforceResults: true }]],
      [/INSERT INTO academic_settings/, [{ minimumAttendance: 80, condonationMinimum: 60, enforceAttendance: true, enforceFees: false, enforceResults: true }]],
    ]);
    const service = new AcademicSettingsService(fake.dataSource);
    await expect(service.update(itHead, { minimumAttendance: 80 })).rejects.toThrow(ForbiddenException);
    await expect(service.update(admin, { condonationMinimum: 80 })).rejects.toThrow(BadRequestException);
    await expect(service.update(admin, { minimumAttendance: 80, enforceFees: false })).resolves.toMatchObject({ minimumAttendance: 80, enforceFees: false });
    expect(fake.ran(/INSERT INTO academic_settings/)[0].params).toEqual([80, 60, true, false, true, 1]);
  });

  it('falls back to the defaults before the migration has run', async () => {
    const fake = fakeDataSource([[/FROM academic_settings/, pgError('42P01')]]);
    await expect(new AcademicSettingsService(fake.dataSource).get()).resolves.toEqual(DEFAULT_SETTINGS);
  });
});
