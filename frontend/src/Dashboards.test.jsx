import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import WorkspaceHome from './WorkspaceHome';
import StudentDashboard from './StudentDashboard';
import { api } from './services/api';

jest.mock('./dashboard.css', () => ({}));
jest.mock('./services/api', () => ({ api: { get: jest.fn() } }));

const adminSummary = {
  students: { total: 668, missingRegistration: 2, noAccount: 660, departments: 6 },
  materials: { notes: 0, pyq: 0, model: 526 },
  fees: { pending: 15, pendingAmount: 55304850, overdue: 3, overdueAmount: 5046000, dueSoon: 1, dueSoonAmount: 1350, dueSoonDays: 7, paid: 6, paidAmount: 259999.94 },
  upcomingDues: [
    { id: 11, description: 'Past date test', amount: 1000, dueDate: '2020-01-01', overdue: true, studentId: 61, studentName: 'Akashaya' },
    { id: 15, description: '', amount: 85000, dueDate: '2026-12-15', overdue: false, studentId: 61, studentName: 'Akashaya' },
  ],
  results: { draft: 4, published: 2, released: 4628 },
  halltickets: { sessions: 4, issued: 3, sessionsWithoutTickets: 1, sessionsWithoutTimetable: 0, templateConfigured: false },
  activity: [{ kind: 'fee-paid', at: '2026-11-28T15:21:19.517Z', studentName: 'tester1', detail: 'Exam Fee', amount: 1350 }],
};

const renderAt = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);

beforeEach(() => jest.resetAllMocks());

describe('Admin overview', () => {
  it('lists real attention items with links to the screens that resolve them', async () => {
    api.get.mockResolvedValue({ data: adminSummary });
    renderAt(<WorkspaceHome user={{ role: 'ADMIN', email: 'admin05@gmail.com' }} />);

    const attention = within(await screen.findByRole('region', { name: /Needs attention/ }));
    expect(attention.getByText('3 fees overdue')).toBeInTheDocument();
    expect(attention.getByRole('link', { name: /Open fee ledger/ })).toHaveAttribute('href', '/fees');
    expect(attention.getByText('4 student semesters waiting to publish')).toBeInTheDocument();
    expect(attention.getByRole('link', { name: /Publish results/ })).toHaveAttribute('href', '/issue-results');
    expect(attention.getByText('2 students without a registration number')).toBeInTheDocument();
    expect(attention.getByRole('link', { name: /Issue tickets/ })).toHaveAttribute('href', '/hallticket-forum');
    expect(attention.queryByText(/not signed in/)).not.toBeInTheDocument();

    expect(screen.getByText('₹5,53,04,850')).toBeInTheDocument();
    expect(screen.getByText('₹2,59,999.94')).toBeInTheDocument();
    expect(screen.getByText('4,628 student semesters released')).toBeInTheDocument();
    expect(screen.getByText('Untitled fee #15')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/dashboard/summary', expect.anything());
  });

  it('shows staff no fee, result-publishing or hall-ticket work', async () => {
    // The API returns only these keys for staff (see DashboardService.summary).
    const staffSummary = { students: { ...adminSummary.students, missingRegistration: 0 }, materials: adminSummary.materials };
    api.get.mockResolvedValue({ data: staffSummary });
    renderAt(<WorkspaceHome user={{ role: 'STAFF', email: 'staff@example.edu' }} />);

    expect(await screen.findByText('Nothing needs attention right now.')).toBeInTheDocument();
    for (const href of ['/fees', '/issue-results', '/hallticket-forum']) {
      expect(screen.queryAllByRole('link').some((link) => link.getAttribute('href') === href)).toBe(false);
    }
    expect(screen.queryByText('Recent activity')).not.toBeInTheDocument();
  });

  it('offers a retry when the summary fails instead of loading forever', async () => {
    api.get.mockRejectedValue({ response: { data: { message: 'Server unavailable' } } });
    renderAt(<WorkspaceHome user={{ role: 'ADMIN', email: 'a@b.c' }} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Server unavailable');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryAllByLabelText('Loading')).toHaveLength(0);
  });
});

describe('Student dashboard', () => {
  const me = {
    linked: true,
    profile: { id: 60, name: 'G.T. Dhayalan', registrationNumber: '820321205060', cgpa: null, currentSemester: 1, department: 'IT' },
    fees: { pending: 5, pendingAmount: 5131000, overdue: 2, paid: 2, nextDue: { description: 'Exam fees', amount: 5000000, dueDate: '2026-11-20', overdue: true } },
    publishedSemesters: [1, 2, 3],
    materials: { notes: 0, pyq: 0, model: 14 },
  };

  function mockStudent(summary, ticket) {
    api.get.mockImplementation((url) => Promise.resolve({ data: url === '/dashboard/me' ? summary : ticket }));
  }

  it('shows the student their own figures and next steps', async () => {
    mockStudent(me, { status: 'exam-fee-pending' });
    renderAt(<StudentDashboard />);

    expect(await screen.findByText('G.T. Dhayalan')).toBeInTheDocument();
    expect(screen.getByText('Reg. 820321205060')).toBeInTheDocument();
    expect(screen.getByText('₹51,31,000')).toBeInTheDocument();
    expect(screen.getByText('Latest result: semester 3')).toBeInTheDocument();
    expect(await screen.findByText('2 fees overdue')).toBeInTheDocument();
    expect(screen.getByText('Hall ticket locked by a pending fee')).toBeInTheDocument();
    expect(api.get.mock.calls.map(([url]) => url).sort()).toEqual(['/dashboard/me', '/hallticket/mine']);
  });

  it('shows a calm all-clear state when nothing is due', async () => {
    mockStudent({ ...me, fees: { pending: 0, pendingAmount: 0, overdue: 0, paid: 1, nextDue: null } }, { status: 'no-session' });
    renderAt(<StudentDashboard />);
    expect(await screen.findByText(/You're all set/)).toBeInTheDocument();
  });

  it('flags a missing registration number without linking back to the same page', async () => {
    mockStudent({ ...me, profile: { ...me.profile, registrationNumber: null }, fees: { ...me.fees, overdue: 0, nextDue: null } }, { status: 'missing-registration' });
    renderAt(<StudentDashboard />);
    const row = (await screen.findByText('Registration number not assigned')).closest('li');
    expect(within(row).queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('Reg. no. pending')).toBeInTheDocument();
  });
});
