import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Timetable from './Timetable';
import { api } from './services/api';
import { choose, optionLabels } from './testSelect.js';

jest.mock('./services/api', () => ({ api: { get: jest.fn(), post: jest.fn(), put: jest.fn() } }));

const week = () => Array.from({ length: 6 }, () => Array.from({ length: 8 }, () => null));
// Wednesday 2 Dec 2026, so the selected day is a weekday.
beforeAll(() => { jest.useFakeTimers({ now: new Date(2026, 11, 2, 10), doNotFake: ['setTimeout', 'clearTimeout', 'queueMicrotask', 'nextTick', 'setImmediate'] }); });
afterAll(() => jest.useRealTimers());
beforeEach(() => { api.get.mockReset(); api.post.mockReset(); api.put.mockReset(); });

function adminData(days = week()) {
  api.get.mockImplementation((url) => Promise.resolve({
    data: url === '/timetable/departments' ? [{ id: 2, name: 'CSE' }]
      : { academicSession: '2026-27', departmentId: 2, departmentName: 'CSE', semester: 1, saved: true, updatedAt: null, days },
  }));
}

test('admin loads the scoped timetable, keeps focus while typing, validates and saves', async () => {
  adminData();
  render(<Timetable isAdmin />);
  await screen.findByText(/Saved · CSE/);
  expect(api.get).toHaveBeenCalledWith('/timetable', expect.objectContaining({ params: {
    academicSession: '2026-27', departmentId: '2', semester: '1', weekStart: '2026-11-30',
  } }));
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Wednesday' }));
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
  await waitFor(() => expect(screen.getByText(/Wednesday, 2 December 2026 updated for CSE/)).toBeInTheDocument());
  expect(api.put).toHaveBeenCalledWith('/timetable/day', expect.objectContaining({
    departmentId: 2, semester: 1, date: '2026-12-02', slots: saved[2],
  }));
});

test('class timetable offers department semester subjects and an explicit shuffle', async () => {
  const suggestedDays = week();
  suggestedDays[2][0] = { subject: 'Surveying', teacher: '', type: 'theory' };
  const subjects = [{ id: 10, code: 'CE301', name: 'Surveying' }];
  let saved = false;
  api.get.mockImplementation((url) => Promise.resolve({ data: url === '/timetable/departments'
    ? [{ id: 2, name: 'Civil' }]
    : { academicSession: '2026-27', departmentId: 2, departmentName: 'Civil', semester: 1,
      saved, updatedAt: null, subjects, suggestedDays, days: suggestedDays } }));
  render(<Timetable isAdmin />);
  await screen.findByText(/No timetable saved yet for Civil/);
  api.post.mockImplementationOnce(() => { saved = true; return Promise.resolve({ data: { academicSession: '2026-27', departmentId: 2, departmentName: 'Civil', semester: 1,
    saved: true, updatedAt: 'now', days: suggestedDays } }); });
  fireEvent.click(screen.getByRole('button', { name: 'Generate and save shuffled week' }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/timetable/shuffle', expect.objectContaining({
    departmentId: 2, semester: 1,
  })));
  await screen.findByText(/Saved · Civil/);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Wednesday' }));
  const subjectPickers = [...document.querySelectorAll('button[id^="tt-subject-"]')];
  expect(subjectPickers).toHaveLength(8);
  subjectPickers.forEach((picker) => expect(optionLabels(picker)).toContain('CE301 — Surveying'));
});

test('Edit day works before a subject-based class week has been saved', async () => {
  const suggestedDays = week();
  const subjects = [{ id: 10, code: 'CE301', name: 'Surveying' }];
  api.get.mockImplementation((url) => Promise.resolve({ data: url === '/timetable/departments'
    ? [{ id: 2, name: 'Civil' }]
    : { academicSession: '2026-27', departmentId: 2, departmentName: 'Civil', semester: 1,
      saved: false, subjects, suggestedDays, days: suggestedDays } }));
  render(<Timetable isAdmin />);
  await screen.findByText(/No timetable saved yet for Civil/);
  fireEvent.click(screen.getByRole('button', { name: 'Edit Wednesday' }));
  choose(document.getElementById('tt-subject-1'), 'Surveying');
  const updated = week(); updated[2][0] = { subject: 'Surveying', teacher: '', type: 'theory' };
  api.put.mockResolvedValueOnce({ data: { academicSession: '2026-27', departmentId: 2, departmentName: 'Civil', semester: 1,
    saved: true, subjects, suggestedDays, days: updated } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/timetable/day', expect.objectContaining({
    date: '2026-12-02', slots: updated[2],
  })));
});

test('admin sees a save error with retry and keeps the draft', async () => {
  adminData();
  render(<Timetable isAdmin />);
  await screen.findByText(/Saved · CSE/);
  fireEvent.click(screen.getByRole('button', { name: 'Edit Wednesday' }));
  fireEvent.change(document.getElementById('tt-subject-1'), { target: { value: 'DSA' } });
  api.put.mockRejectedValueOnce({ response: { data: { message: 'Server down' } } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Server down');
  expect(document.getElementById('tt-subject-1')).toHaveValue('DSA');
  expect(screen.getByRole('button', { name: 'Retry save' })).toBeInTheDocument();
});

test('calendar includes Sunday, keeps a date selected on month navigation, and shows day before week', async () => {
  adminData();
  render(<Timetable isAdmin />);
  await screen.findByText(/Saved · CSE/);
  // Use exact label to target the calendar button (WeekGrid buttons are prefixed "Select …")
  const day = screen.getByRole('button', { name: 'Wednesday, 2 December 2026' });
  fireEvent.keyDown(day, { key: 'ArrowRight' });
  expect(screen.getByRole('button', { name: 'Thursday, 3 December 2026' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Sunday, 6 December 2026' })).toBeInTheDocument();
  const detail = document.getElementById('tt-day-heading');
  const weekHeading = screen.getByText(/Week of 30 Nov/);
  expect(detail.compareDocumentPosition(weekHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
  expect(screen.getByRole('button', { name: 'Sunday, 3 January 2027' })).toHaveAttribute('aria-pressed', 'true');
});

test('changing academic session moves the calendar to a matching date', async () => {
  adminData();
  render(<Timetable isAdmin />);
  await screen.findByText(/Saved · CSE/);
  choose(screen.getByLabelText('Session'), '2025-26');
  expect(screen.getByRole('button', { name: 'Tuesday, 2 December 2025' })).toHaveAttribute('aria-pressed', 'true');
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/timetable', expect.objectContaining({
    params: expect.objectContaining({ academicSession: '2025-26' }),
  })));
});

test('student sees the shared department timetable, or a clear empty/error state', async () => {
  const days = week(); days[2][0] = { subject: 'Physics', teacher: 'Dr. K', type: 'theory' };
  api.get.mockResolvedValueOnce({ data: { status: 'ready', departmentName: 'IT', semester: 3, academicSession: '2026-27', days } });
  const { unmount } = render(<Timetable isStudent />);
  expect(await screen.findByText('IT · Semester III · 2026-27')).toBeInTheDocument();
  expect(api.get).toHaveBeenCalledWith('/timetable/mine', expect.anything());
  expect(screen.queryByRole('button', { name: /Edit/ })).not.toBeInTheDocument();
  unmount();
  api.get.mockResolvedValueOnce({ data: { status: 'unavailable', departmentName: 'IT', semester: 3 } });
  const second = render(<Timetable isStudent />);
  expect(await screen.findByText(/department timetable for IT/)).toBeInTheDocument();
  second.unmount();
  api.get.mockRejectedValueOnce({ response: { data: { message: 'No student profile is linked to this account.' } } });
  render(<Timetable isStudent />);
  expect(await screen.findByRole('alert')).toHaveTextContent('No student profile');
  expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
});
