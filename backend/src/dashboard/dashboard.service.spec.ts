import { DataSource } from 'typeorm';
import { UserRole } from '../users/user.entity';
import { DashboardService } from './dashboard.service';

jest.mock('../hallticket/hallticket-pdf', () => ({ renderHallTicketPdf: jest.fn() }));

const studentRow = { total: '668', missingRegistration: '0', noAccount: '660', departments: '6' };

describe('DashboardService', () => {
  it('gives staff only student and material counts, never fee or hall-ticket data', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce([studentRow])
      .mockResolvedValueOnce([{ type: 'model', count: '526' }]);
    const summary: any = await new DashboardService({ query } as unknown as DataSource)
      .summary({ id: 7, role: UserRole.STAFF });

    expect(summary.students).toEqual({ total: 668, missingRegistration: 0, noAccount: 660, departments: 6 });
    expect(summary.materials).toEqual({ notes: 0, pyq: 0, model: 526 });
    expect(summary).not.toHaveProperty('fees');
    expect(summary).not.toHaveProperty('upcomingDues');
    expect(summary).not.toHaveProperty('activity');
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls.some(([sql]) => /fee_transactions|hall_tickets/.test(sql))).toBe(false);
  });

  it('treats a missing optional table as "no data" instead of failing', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce([studentRow])
      .mockRejectedValueOnce(Object.assign(new Error('relation does not exist'), { code: '42P01' }));
    const summary: any = await new DashboardService({ query } as unknown as DataSource)
      .summary({ id: 7, role: UserRole.STAFF });
    expect(summary.materials).toBeNull();
  });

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
