import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Timetable from './Timetable';
import { api } from './services/api';

jest.mock('./services/api', () => ({ api: { get: jest.fn(), put: jest.fn() } }));

const week = () => Array.from({ length: 6 }, () => Array.from({ length: 8 }, () => null));
// Wednesday 2 Dec 2026, so the selected day is a weekday.
beforeAll(() => { jest.useFakeTimers({ now: new Date(2026, 11, 2, 10), doNotFake: ['setTimeout', 'clearTimeout', 'queueMicrotask', 'nextTick', 'setImmediate'] }); });
afterAll(() => jest.useRealTimers());
beforeEach(() => { api.get.mockReset(); api.put.mockReset(); });

function adminData(days = week()) {
  api.get.mockImplementation((url) => Promise.resolve({
    data: url === '/timetable/departments' ? [{ id: 2, name: 'CSE' }]
      : { academicSession: '2026-27', departmentId: 2, departmentName: 'CSE', semester: 1, saved: false, updatedAt: null, days },
  }));
}

test('admin loads the scoped timetable, keeps focus while typing, validates and saves', async () => {
  adminData();
  render(<Timetable isAdmin />);
  await screen.findByText(/No timetable saved yet for CSE/);
  expect(api.get).toHaveBeenCalledWith('/timetable', expect.objectContaining({ params: { academicSession: '2026-27', departmentId: '2', semester: '1' } }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit Wednesday' }));
  const subject = document.getElementById('tt-subject-1');
  subject.focus();
  fireEvent.change(subject, { target: { value: 'D' } });
  fireEvent.change(document.getElementById('tt-subject-1'), { target: { value: 'DSA' } });
  expect(document.activeElement).toBe(document.getElementById('tt-subject-1'));
  // Teacher without subject is rejected client-side.
  fireEvent.change(screen.getAllByPlaceholderText('e.g. Dr. Priya S.')[1], { target: { value: 'Dr. X' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Enter a subject for period 2');
  expect(api.put).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Clear period 2' }));
  const saved = week(); saved[2][0] = { subject: 'DSA', teacher: '', type: 'theory' };
  api.put.mockResolvedValueOnce({ data: { academicSession: '2026-27', departmentId: 2, departmentName: 'CSE', semester: 1, saved: true, updatedAt: null, days: saved } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  await waitFor(() => expect(screen.getByText(/Wednesday saved for CSE/)).toBeInTheDocument());
  expect(api.put.mock.calls[0][1].days[2][0]).toEqual({ subject: 'DSA', teacher: '', type: 'theory' });
});

test('admin sees a save error with retry and keeps the draft', async () => {
  adminData();
  render(<Timetable isAdmin />);
  await screen.findByText(/No timetable saved yet/);
  fireEvent.click(screen.getByRole('button', { name: 'Edit Wednesday' }));
  fireEvent.change(document.getElementById('tt-subject-1'), { target: { value: 'DSA' } });
  api.put.mockRejectedValueOnce({ response: { data: { message: 'Server down' } } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Server down');
  expect(document.getElementById('tt-subject-1')).toHaveValue('DSA');
  expect(screen.getByRole('button', { name: 'Retry save' })).toBeInTheDocument();
});

test('calendar days are buttons that move with the arrow keys', async () => {
  adminData();
  render(<Timetable isAdmin />);
  await screen.findByText(/No timetable saved yet/);
  // Use exact label to target the calendar button (WeekGrid buttons are prefixed "Select …")
  const day = screen.getByRole('button', { name: 'Wednesday, 2 December 2026' });
  fireEvent.keyDown(day, { key: 'ArrowRight' });
  expect(screen.getByRole('button', { name: 'Thursday, 3 December 2026' })).toHaveAttribute('aria-pressed', 'true');
});

test('student sees only their own timetable, or a clear empty/error state', async () => {
  const days = week(); days[2][0] = { subject: 'Physics', teacher: 'Dr. K', type: 'theory' };
  api.get.mockResolvedValueOnce({ data: { status: 'ready', departmentName: 'IT', semester: 3, academicSession: '2026-27', days } });
  const { unmount } = render(<Timetable isStudent />);
  expect(await screen.findByText('IT · Semester III · 2026-27')).toBeInTheDocument();
  expect(api.get).toHaveBeenCalledWith('/timetable/mine', expect.anything());
  expect(screen.queryByRole('button', { name: /Edit/ })).not.toBeInTheDocument();
  unmount();
  api.get.mockResolvedValueOnce({ data: { status: 'unavailable', departmentName: 'IT', semester: 3 } });
  const second = render(<Timetable isStudent />);
  expect(await screen.findByText(/has not been published yet/)).toBeInTheDocument();
  second.unmount();
  api.get.mockRejectedValueOnce({ response: { data: { message: 'No student profile is linked to this account.' } } });
  render(<Timetable isStudent />);
  expect(await screen.findByRole('alert')).toHaveTextContent('No student profile');
  expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
});
