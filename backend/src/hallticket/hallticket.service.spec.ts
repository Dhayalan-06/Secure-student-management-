import { ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserRole } from '../users/user.entity';
import { HallticketService } from './hallticket.service';
import { AttendanceService } from '../attendance/attendance.service';
import { AcademicSettingsService } from '../attendance/academic-settings.service';
import { AttendanceStanding, DEFAULT_SETTINGS } from '../attendance/attendance-policy';
import { fakeDataSource } from '../common/testing/fake-data-source';

function deps(standing: AttendanceStanding = 'eligible', settings = DEFAULT_SETTINGS) {
  const attendance = {
    standing: jest.fn().mockResolvedValue({
      overall: { standing, percentage: standing === 'no-classes' ? null : 70, present: 7, total: 10, classesNeeded: 2 },
    }),
  } as unknown as AttendanceService;
  const academic = { get: jest.fn().mockResolvedValue(settings) } as unknown as AcademicSettingsService;
  return [attendance, academic] as const;
}

jest.mock('./hallticket-pdf', () => ({ renderHallTicketPdf: jest.fn() }));

describe('HallticketService file access', () => {
  const ticket = {
    id: 8,
    filePath: 'ticket.pdf',
    studentId: 12,
    studentUserId: 34,
    studentName: 'Student A',
    semester: 3,
  };
  const student = { id: 34, role: UserRole.STUDENT };

  function serviceWithResult(published: boolean) {
    const query = jest.fn()
      .mockResolvedValueOnce([ticket])
      .mockResolvedValueOnce(published ? [{ '?column?': 1 }] : []);
    return { service: new HallticketService({ query } as unknown as DataSource, ...deps()), query };
  }

  it('blocks an owned ticket until the previous semester result is published', async () => {
    const { service, query } = serviceWithResult(false);
    await expect(service.getTicketFileFor(student, ticket.id)).rejects.toThrow(ForbiddenException);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('published = TRUE'), [12, 2]);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('student_marks'), [12, 2]);
  });

  it('allows the owner once the previous semester result is published', async () => {
    const { service } = serviceWithResult(true);
    await expect(service.getTicketFileFor(student, ticket.id)).resolves.toMatchObject(ticket);
  });

  it('does not let another student access the file', async () => {
    const { service, query } = serviceWithResult(true);
    await expect(service.getTicketFileFor({ id: 35, role: UserRole.STUDENT }, ticket.id))
      .rejects.toThrow(ForbiddenException);
    expect(query).toHaveBeenCalledTimes(1);
  });
});

describe('hall-ticket eligibility engine', () => {
  const pupil = { id: 12, departmentId: 10, currentSemester: 3 };

  function engine(options: { standing?: AttendanceStanding; pendingFees?: number; released?: boolean; settings?: typeof DEFAULT_SETTINGS } = {}) {
    const fake = fakeDataSource([
      [/FROM fee_transactions/, [{ pending: options.pendingFees ?? 0, amount: 0 }]],
      [/published = TRUE/, options.released === false ? [] : [{ '?column?': 1 }]],
    ]);
    return { service: new HallticketService(fake.dataSource, ...deps(options.standing, options.settings)), ...fake };
  }

  it('passes a student who meets every rule', async () => {
    const result = await engine().service.checkHallTicketEligibility(pupil);
    expect(result.eligible).toBe(true);
    expect(result.checks.map((check) => check.rule)).toEqual(['attendance', 'fees', 'results']);
  });

  it('blocks any pending fee, whatever its description', async () => {
    const { service, ran } = engine({ pendingFees: 2 });
    const result = await service.checkHallTicketEligibility(pupil);
    expect(result.eligible).toBe(false);
    expect(result.checks.find((check) => check.rule === 'fees')).toMatchObject({ ok: false, message: expect.stringContaining('2 fees pending') });
    expect(ran(/FROM fee_transactions/)[0].sql).not.toMatch(/description/);
  });

  it('blocks the condonation zone until a medical certificate is approved, and always blocks a shortage', async () => {
    expect((await engine({ standing: 'condonation' }).service.checkHallTicketEligibility(pupil)).eligible).toBe(false);
    expect((await engine({ standing: 'condoned' }).service.checkHallTicketEligibility(pupil)).eligible).toBe(true);
    expect((await engine({ standing: 'shortage' }).service.checkHallTicketEligibility(pupil)).eligible).toBe(false);
    expect((await engine({ standing: 'no-classes' }).service.checkHallTicketEligibility(pupil)).eligible).toBe(true);
  });

  it('ignores a rule the admin switched off but still reports it', async () => {
    const settings = { ...DEFAULT_SETTINGS, enforceFees: false, enforceAttendance: false, enforceResults: false };
    const result = await engine({ pendingFees: 1, standing: 'shortage', released: false, settings }).service.checkHallTicketEligibility(pupil);
    expect(result.eligible).toBe(true);
    expect(result.checks.every((check) => check.message.includes('switched off'))).toBe(true);
  });

  it('reports the first failing rule to the student', async () => {
    const fake = fakeDataSource([
      [/FROM students WHERE user_id = \$1/, [{ id: 12, name: 'S', departmentId: 10, currentSemester: 3, registrationNumber: 'R1' }]],
      [/FROM fee_transactions/, [{ pending: 1, amount: 500 }]],
      [/published = TRUE/, [{ '?column?': 1 }]],
    ]);
    const service = new HallticketService(fake.dataSource, ...deps());
    await expect(service.myTicket({ id: 34, role: UserRole.STUDENT })).resolves.toMatchObject({ status: 'fee-pending', eligibility: { eligible: false } });
  });

  it('refuses to issue a current-semester ticket to an ineligible student', async () => {
    const fake = fakeDataSource([
      [/FROM exam_sessions WHERE id = \$1/, [{ id: 5, name: 'Nov', departmentId: 10, semester: 3 }]],
      [/SELECT id, name FROM departments WHERE id = \$1/, [{ id: 10, name: 'IT' }]],
      [/FROM students WHERE id = \$1/, [{ id: 12, name: 'S', registrationNumber: 'R1', departmentId: 10, currentSemester: 3 }]],
      [/FROM fee_transactions/, [{ pending: 0, amount: 0 }]],
      [/published = TRUE/, [{ '?column?': 1 }]],
    ]);
    const service = new HallticketService(fake.dataSource, ...deps('shortage'));
    await expect(service.issue({ id: 1, role: UserRole.ADMIN }, 5, 12)).rejects.toThrow(/Not eligible: Attendance/);
    expect(fake.ran(/INSERT INTO hall_tickets/)).toHaveLength(0);
  });

  it('keeps the eligibility view inside the head\'s department', async () => {
    const fake = fakeDataSource([[/FROM students WHERE id = \$1/, [{ id: 12, name: 'S', departmentId: 10, currentSemester: 3 }]]]);
    const service = new HallticketService(fake.dataSource, ...deps());
    await expect(service.eligibilityFor({ id: 3, role: UserRole.DEPARTMENT_HEAD, departmentId: 20 }, 12)).rejects.toThrow(ForbiddenException);
  });
});
