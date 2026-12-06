import { ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserRole } from '../users/user.entity';
import { DashboardService } from './dashboard.service';

jest.mock('../hallticket/hallticket-pdf', () => ({ renderHallTicketPdf: jest.fn() }));

const studentRow = { total: '668', missingRegistration: '0', noAccount: '660', activeAccounts: '6', inactiveAccounts: '2', departments: '1' };
const civilHead = { id: 7, role: UserRole.DEPARTMENT_HEAD, departmentId: 1 };

/** Records every query; answers with empty aggregates so the full summary can be built. */
function recorder() {
  const calls: { sql: string; params: any[] }[] = [];
  const query = jest.fn(async (sql: string, params: any[] = []) => {
    calls.push({ sql, params });
    if (/FROM students s LEFT JOIN users u/.test(sql)) return [studentRow];
    if (/SELECT id, name FROM departments WHERE id = \$1/.test(sql)) return [{ id: params[0], name: 'Civil' }];
    if (/COUNT\(\*\) FILTER \(WHERE f\.status = 'PENDING'\) AS pending/.test(sql)) return [{}];
    if (/AS draft/.test(sql)) return [{ draft: '1', published: '2' }];
    if (/AS released/.test(sql)) return [{ released: '3' }];
    if (/AS passed/.test(sql)) return [{ passed: '4', failed: '1' }];
    if (/AS sessions/.test(sql)) return [{ sessions: '1', issued: '2', sessionsWithoutTickets: '0', sessionsWithoutTimetable: '0', templateConfigured: true }];
    if (/AS configured/.test(sql)) return [{ configured: '3', lastUpdated: null, upcomingOverrides: '1', departmentsWithoutTimetable: '0' }];
    if (/AS unmarked/.test(sql)) return [{ total: '5', present: '3', absent: '1', halfDay: '0', unmarked: '1' }];
    if (/AS approved/.test(sql)) return [{ pending: '1', approved: '2', rejected: '0' }];
    if (/FROM departments d ORDER BY d\.name/.test(sql)) return [{ id: 1, name: 'Civil', students: '10' }, { id: 2, name: 'CSE', students: '20' }];
    return [];
  });
  return { calls, service: new DashboardService({ query } as unknown as DataSource) };
}

describe('DashboardService department scope', () => {
  it('binds the head\'s assigned department to every query and never interpolates it', async () => {
    const { calls, service } = recorder();
    const summary: any = await service.summary(civilHead);

    expect(summary.scope).toEqual({ type: 'department', departmentId: 1, departmentName: 'Civil' });
    const scopedCalls = calls.filter(({ sql }) => /\$1/.test(sql));
    expect(scopedCalls.length).toBeGreaterThan(10);
    scopedCalls.forEach(({ params }) => expect(params).toEqual([1]));
    // Every query touching department data is scoped; none is left unfiltered except the global comparison.
    calls.forEach(({ sql }) => {
      if (/students|fee_transactions|semester_marks|exam_sessions|class_timetables|faculty_/.test(sql)) {
        expect(sql).toMatch(/\$1/);
      }
    });
    expect(summary.departments).toBeNull();
  });

  it('gives a department head the full department cards', async () => {
    const summary: any = await recorder().service.summary(civilHead);
    expect(summary.students).toMatchObject({ total: 668, activeAccounts: 6, inactiveAccounts: 2 });
    expect(summary.results).toMatchObject({ published: 2, passed: 4, failed: 1 });
    expect(summary.timetable).toMatchObject({ configured: 3, upcomingOverrides: 1 });
    expect(summary.faculty.attendanceToday).toEqual({ present: 3, absent: 1, halfDay: 0, unmarked: 1 });
    expect(summary.faculty.substitutions).toEqual({ pending: 1, approved: 2, rejected: 0 });
    expect(summary.halltickets).toMatchObject({ sessions: 1, issued: 2, templateConfigured: null });
    expect(summary).toHaveProperty('materials');
  });

  it('rejects a head asking for another department with 403 before running any query', async () => {
    const { calls, service } = recorder();
    await expect(service.summary(civilHead, 2)).rejects.toBeInstanceOf(ForbiddenException);
    expect(calls).toHaveLength(0);
  });

  it('accepts a head naming their own department', async () => {
    const summary: any = await recorder().service.summary(civilHead, 1);
    expect(summary.scope.departmentId).toBe(1);
  });

  it('rejects a head with no department assignment instead of showing global data', async () => {
    const { calls, service } = recorder();
    await expect(service.summary({ id: 8, role: UserRole.DEPARTMENT_HEAD, departmentId: null })).rejects.toBeInstanceOf(ForbiddenException);
    expect(calls).toHaveLength(0);
  });

  it('limits staff to their department and withholds fee, result and hall-ticket data', async () => {
    const { calls, service } = recorder();
    const summary: any = await service.summary({ id: 9, role: UserRole.STAFF, departmentId: 1 });
    expect(summary.students.total).toBe(668);
    expect(summary).not.toHaveProperty('fees');
    expect(summary).not.toHaveProperty('activity');
    expect(summary).not.toHaveProperty('faculty');
    expect(calls.some(({ sql }) => /fee_transactions|hall_tickets/.test(sql))).toBe(false);
    calls.forEach(({ params }) => expect(params).toEqual([1]));
  });

  it('rejects other roles outright', async () => {
    await expect(recorder().service.summary({ id: 1, role: UserRole.STUDENT, departmentId: 1 })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(recorder().service.summary({ id: 1, role: UserRole.FACULTY, departmentId: 1 })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('shows the admin global totals plus a department comparison', async () => {
    const { calls, service } = recorder();
    const summary: any = await service.summary({ id: 1, role: UserRole.ADMIN });
    expect(summary.scope.type).toBe('global');
    expect(summary.departments.map((d: any) => d.name)).toEqual(['Civil', 'CSE']);
    expect(summary.halltickets.templateConfigured).toBe(true);
    calls.filter(({ sql }) => /\$1/.test(sql)).forEach(({ params }) => expect(params).toEqual([null]));
  });

  it('lets the admin narrow the view to one department, without the comparison', async () => {
    const summary: any = await recorder().service.summary({ id: 1, role: UserRole.ADMIN }, 2);
    expect(summary.scope.departmentId).toBe(2);
    expect(summary.departments).toBeNull();
  });

  it('treats a missing optional table as "no data" instead of failing', async () => {
    const query = jest.fn(async (sql: string) => {
      if (/FROM students s LEFT JOIN users u/.test(sql)) return [studentRow];
      if (/FROM course_materials/.test(sql)) throw Object.assign(new Error('relation does not exist'), { code: '42P01' });
      return [];
    });
    const summary: any = await new DashboardService({ query } as unknown as DataSource)
      .summary({ id: 7, role: UserRole.STAFF, departmentId: 1 });
    expect(summary.materials).toBeNull();
  });
});

describe('DashboardService student view', () => {
  it('scopes the student summary to the signed-in account', async () => {
    const query = jest.fn().mockResolvedValueOnce([]);
    const me = await new DashboardService({ query } as unknown as DataSource).me({ id: 42, role: UserRole.STUDENT });
    expect(me).toEqual({ linked: false });
    expect(query).toHaveBeenCalledWith(expect.stringContaining('WHERE s.user_id = $1'), [42]);
  });

  it('reads every student figure by the linked student id only', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce([{ id: 60, name: 'A', registrationNumber: 'R1', cgpa: null, currentSemester: 2, departmentId: 5, department: 'IT' }])
      .mockResolvedValueOnce([{ pending: '2', pendingAmount: '1500.50', overdue: '1', paid: '0' }])
      .mockResolvedValueOnce([{ description: 'Exam fees', amount: '1000', dueDate: '2026-11-20', overdue: true }])
      .mockResolvedValueOnce([{ semester: 1 }])
      .mockResolvedValueOnce([{ semester: 1 }, { semester: 2 }])
      .mockResolvedValueOnce([{ type: 'note', count: '3' }]);
    const me: any = await new DashboardService({ query } as unknown as DataSource).me({ id: 6, role: UserRole.STUDENT });

    expect(me.profile).not.toHaveProperty('departmentId');
    expect(me.fees).toMatchObject({ pending: 2, pendingAmount: 1500.5, overdue: 1, nextDue: { amount: 1000 } });
    expect(me.publishedSemesters).toEqual([1, 2]);
    expect(me.materials).toEqual({ notes: 3, pyq: 0, model: 0 });
    expect(query.mock.calls[1][1]).toEqual([60]);
    expect(query.mock.calls[2][1]).toEqual([60]);
    expect(query.mock.calls[3][1]).toEqual([60]);
    expect(query.mock.calls[4][1]).toEqual(['R1']);
    // Materials follow the Material Forum rule: own department (or shared) up to the current semester.
    expect(query.mock.calls[5][0]).toContain('sub.semester <= $2');
    expect(query.mock.calls[5][1]).toEqual([5, 2]);
  });
});
