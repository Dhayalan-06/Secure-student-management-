import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Attendance, { todayIST } from './Attendance';
import { EligibilityCard } from './HallticketForum';
import { api } from './services/api';
import { choose } from './testSelect.js';

jest.mock('./services/api', () => ({ api: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));

const SUBJECT = { id: 80, name: 'Engineering Chemistry', code: 'CY3151', semester: 1, departmentId: 5, departmentName: 'IT' };
const roster = (overrides = {}) => ({
  subject: SUBJECT, attendanceDate: todayIST(), periodNo: 1, session: null, canSave: true, lockReason: null,
  students: [
    { studentId: 1, name: 'Anu', registrationNumber: 'R1', status: null },
    { studentId: 2, name: 'Bala', registrationNumber: 'R2', status: null },
  ],
  ...overrides,
});

beforeEach(() => { api.get.mockReset(); api.post.mockReset(); api.patch.mockReset(); });

function staffApi(rosterData = roster()) {
  api.get.mockImplementation((url) => Promise.resolve({
    data: url === '/attendance/subjects' ? [SUBJECT]
      : url === '/attendance/roster' ? rosterData
        : url === '/attendance/sessions' ? [] : [],
  }));
}

test('staff mark every student before saving and the payload matches the API', async () => {
  staffApi();
  api.post.mockResolvedValue({ data: { sessionId: 3, updated: false, periodNo: 1, attendanceDate: todayIST(), present: 1, absent: 1 } });
  render(<Attendance role="STAFF" />);
  expect(screen.queryByRole('tab', { name: 'College rules' })).not.toBeInTheDocument();
  expect(screen.queryByRole('tab', { name: 'Medical certificates' })).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByLabelText('Subject')).not.toBeDisabled());
  choose(screen.getByLabelText('Subject'), '80');
  await screen.findByText('Anu');
  expect(api.get).toHaveBeenCalledWith('/attendance/roster', expect.objectContaining({ params: { subjectId: '80', date: todayIST(), period: '1' } }));

  const save = screen.getByRole('button', { name: 'Save attendance' });
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'All present' }));
  fireEvent.click(screen.getAllByRole('button', { name: 'Absent' })[1]);
  expect(screen.getByText('2 of 2 marked · 1 present · 1 absent')).toBeInTheDocument();
  fireEvent.click(save);
  await screen.findByText(/Saved period 1/);
  expect(api.post).toHaveBeenCalledWith('/attendance/mark', {
    subjectId: 80, attendanceDate: todayIST(), periodNo: 1,
    records: [{ studentId: 1, status: 'present' }, { studentId: 2, status: 'absent' }],
  });
});

test('a locked period shows the server reason and cannot be saved', async () => {
  staffApi(roster({ canSave: false, lockReason: 'Staff can mark or change attendance only on the class day.' }));
  render(<Attendance role="STAFF" />);
  await waitFor(() => expect(screen.getByLabelText('Subject')).not.toBeDisabled());
  choose(screen.getByLabelText('Subject'), '80');
  expect(await screen.findByText(/only on the class day/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'All present' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Save attendance' })).toBeDisabled();
});

test('admin sees the rules tab and saves the hall-ticket switches', async () => {
  api.get.mockImplementation((url) => Promise.resolve({
    data: url === '/attendance/settings'
      ? { minimumAttendance: 75, condonationMinimum: 60, enforceAttendance: true, enforceFees: true, enforceResults: true }
      : [],
  }));
  api.patch.mockResolvedValue({ data: { minimumAttendance: 75, condonationMinimum: 60, enforceAttendance: true, enforceFees: false, enforceResults: true } });
  render(<Attendance role="ADMIN" />);
  fireEvent.click(screen.getByRole('tab', { name: 'College rules' }));
  fireEvent.click(await screen.findByLabelText('No pending fees'));
  fireEvent.click(screen.getByRole('button', { name: 'Save rules' }));
  await screen.findByText(/Rules saved/);
  expect(api.patch).toHaveBeenCalledWith('/attendance/settings', expect.objectContaining({ enforceFees: false, minimumAttendance: 75 }));
});

test('a student sees their own percentage, standing, the classes needed and the certificate form', async () => {
  api.get.mockImplementation((url) => Promise.resolve({
    data: url === '/attendance/me' ? {
      student: { id: 9, name: 'Anu', currentSemester: 1 }, semester: 1,
      settings: { minimumAttendance: 75, condonationMinimum: 60 },
      overall: { present: 2, absent: 1, total: 3, percentage: 66.7, standing: 'condonation', classesNeeded: 1 },
      condonation: null,
      subjects: [{ subjectId: 80, name: 'Engineering Chemistry', code: 'CY3151', present: 2, total: 3, percentage: 66.7, standing: 'condonation' }],
    } : [],
  }));
  render(<Attendance role="STUDENT" />);
  expect((await screen.findAllByText('66.7%')).length).toBeGreaterThan(0);
  expect(screen.getAllByText('Condonation — medical certificate needed').length).toBeGreaterThan(0);
  expect(screen.getByText(/Attend the next/)).toHaveTextContent('Attend the next 1 class in a row to reach 75%.');
  expect(await screen.findByRole('button', { name: 'Send certificate' })).toBeInTheDocument();
  expect(api.get).toHaveBeenCalledWith('/attendance/me', expect.objectContaining({ params: { semester: undefined } }));
});

test('the eligibility card lists each rule the server checked', () => {
  render(<EligibilityCard eligibility={{
    eligible: false,
    checks: [
      { rule: 'attendance', ok: false, message: 'Attendance 66.7% is below 75%.' },
      { rule: 'fees', ok: true, message: 'No pending fees.' },
    ],
  }} />);
  expect(screen.getByText('You are not eligible for your hall ticket yet.')).toBeInTheDocument();
  expect(screen.getByText('Blocked')).toBeInTheDocument();
  expect(screen.getByText(/below 75%/)).toBeInTheDocument();
});
