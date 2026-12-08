import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import MarksEntry, { weightedTotal } from './MarksEntry';
import { api } from './services/api';
import { choose } from './testSelect.js';

jest.mock('./services/api', () => ({ api: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));

const SUBJECT = { id: 80, name: 'Engineering Chemistry', code: 'CY3151', semester: 1, departmentId: 5, departmentName: 'IT', maxInternal: 40, maxSemester: 100, credits: 3 };
const sheet = {
  subject: SUBJECT,
  students: [
    { studentId: 1, studentName: 'Anu', registrationNumber: 'R1', internalMark: null, semesterMark: null, isAbsent: null, published: null },
    { studentId: 2, studentName: 'Bala', registrationNumber: 'R2', internalMark: 30, semesterMark: 60, isAbsent: false, published: true },
  ],
};

beforeEach(() => {
  api.get.mockReset(); api.post.mockReset(); api.patch.mockReset();
  api.get.mockImplementation((url) => Promise.resolve({ data: url === '/attendance/subjects' ? [SUBJECT] : sheet }));
});

test('weights marks like the server: internal out of 40 in full, 60% of the end-semester mark out of 100', () => {
  expect(weightedTotal(40, 100)).toBe(100);
  expect(weightedTotal(30, 70)).toBe(72);
  expect(weightedTotal(20, 50)).toBe(50);
  expect(weightedTotal(0, 100)).toBe(60);
  // A subject with its own maximums is still scaled to 40 + 60.
  expect(weightedTotal(40, 80, 40, 80)).toBe(100);
  expect(weightedTotal(10, 40, 20, 100)).toBe(44);
});

test('staff enter marks for an unpublished student, cannot edit a published one, and the payload matches the API', async () => {
  api.post.mockResolvedValue({ data: {} });
  render(<MarksEntry role="STAFF" />);
  await waitFor(() => expect(screen.getByLabelText('Subject')).not.toBeDisabled());
  choose(screen.getByLabelText('Subject'), '80');
  await screen.findByText('Anu');
  expect(api.get).toHaveBeenCalledWith('/results/subject-marks/80', expect.anything());
  expect(screen.queryByRole('button', { name: 'Save credits' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Internal mark for Bala')).toBeDisabled();

  fireEvent.change(screen.getByLabelText('Internal mark for Anu'), { target: { value: '45' } });
  fireEvent.change(screen.getByLabelText('End-semester mark for Anu'), { target: { value: '70' } });
  expect(screen.getByRole('button', { name: 'Save 1 change' })).toBeDisabled();
  expect(screen.getByText(/1 row needs whole-number marks/)).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('Internal mark for Anu'), { target: { value: '36' } });
  expect(screen.getByText('A')).toBeInTheDocument(); // 36 + 70 × 0.6 = 78
  fireEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
  await screen.findByText(/Saved marks for 1 student/);
  expect(api.post).toHaveBeenCalledWith('/results/marks', { studentId: 1, subjectId: 80, internalMark: 36, semesterMark: 70, isAbsent: false });
});

test('heads can change credits and correct published marks', async () => {
  api.patch.mockResolvedValue({ data: { id: 80, credits: 4 } });
  render(<MarksEntry role="DEPARTMENT_HEAD" />);
  await waitFor(() => expect(screen.getByLabelText('Subject')).not.toBeDisabled());
  choose(screen.getByLabelText('Subject'), '80');
  await screen.findByText('Bala');
  expect(screen.getByLabelText('Internal mark for Bala')).not.toBeDisabled();
  fireEvent.change(screen.getByLabelText('Credits'), { target: { value: '4' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save credits' }));
  await screen.findByText(/now carries 4 credits/);
  expect(api.patch).toHaveBeenCalledWith('/results/subjects/80/credits', { credits: 4 });
});
