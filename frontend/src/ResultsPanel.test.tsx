import { StrictMode } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ResultsPanel from './ResultsPanel';
import { api } from './services/api';

jest.mock('./services/api', () => ({ api: { get: jest.fn(), post: jest.fn() } }));
const post = api.post as jest.Mock;
const get = api.get as jest.Mock;
const student = { id: 14, name: 'Test Student', registrationNumber: 'REG-014' };
const studentWithNumber = { ...student };
const studentWithoutNumber = { id: 15, name: 'No Ticket Student', registrationNumber: null };
const subjects = [
  { id: 1, code: 'M101', name: 'Mathematics', semester: 1, maxInternal: 20, maxSemester: 80 },
  { id: 2, code: 'E201', name: 'Electronics', semester: 2, maxInternal: 25, maxSemester: 75 },
];
const marks = [{
  studentId: 14, subjectId: 2, subjectCode: 'E201', subjectName: 'Electronics', semester: 2,
  internalMark: 0, semesterMark: 68, total: 68, grade: 'B+', percentage: 68, maxInternal: 25, maxSemester: 75,
}];

const totals = (extra: object = {}) => ({
  subjects: 1, passed: 1, reappear: 0, pending: 0, marks: 68, maxMarks: 100, percentage: 68, grade: 'B+', result: 'PASS', ...extra,
});
// One released semester sheet whose single subject is named after the semester, so tests can tell them apart.
function semesterSheet(semester: number, extra: object = {}) {
  return {
    semester, source: semester <= 6 ? 'imported' : 'published',
    rows: [{ subjectCode: `S${semester}01`, subjectName: `Subject of semester ${semester}`, internal: 0, maxInternal: 40,
      external: 85, maxExternal: 100, total: 68, grade: 'B+', result: 'PASS' }],
    totals: totals(),
    ...extra,
  };
}
function sheetsFor(semesters: number[]) {
  const missing = [1, 2, 3, 4, 5, 6, 7, 8].filter((n) => !semesters.includes(n));
  return {
    student: { id: 14, name: 'Test Student', registrationNumber: 'REG-014', branch: 'Computer Science and Engineering (CSE)' },
    semesters: semesters.map((n) => semesterSheet(n)),
    releasedSemesters: semesters,
    cmm: {
      available: missing.length === 0, requiredSemesters: [1, 2, 3, 4, 5, 6, 7, 8], missingSemesters: missing,
      overall: missing.length ? null : { ...totals({ subjects: 8, passed: 8, marks: 544, maxMarks: 800 }), cgpa: 6.8 },
    },
    generatedAt: '3 Dec 2026, 2:50 pm',
    legend: 'O 90-100',
    disclaimer: 'Provisional results.',
  };
}

// Route POSTs by endpoint so the lookup, the marksheets and the PDFs each get their own payload.
function respondWith(lookupData: object, sheets: object = sheetsFor([1, 2])) {
  post.mockImplementation((url: string) => {
    if (url === '/results/sheets') return Promise.resolve({ data: sheets });
    if (url === '/results/sheets/pdf') return Promise.resolve({ data: new Blob(['%PDF']) });
    return Promise.resolve({ data: lookupData });
  });
}

function lookUp() {
  fireEvent.change(screen.getByLabelText('Hall ticket / registration number'), { target: { value: '  REG-014  ' } });
  fireEvent.click(screen.getByRole('button', { name: 'View results' }));
}

beforeEach(() => {
  post.mockReset();
  get.mockReset();
  get.mockResolvedValue({ data: subjects });
});

test('asks for an independent, masked registration number before loading results', () => {
  render(<ResultsPanel canEdit={false} />);
  expect(screen.getByLabelText('Hall ticket / registration number')).toHaveAttribute('type', 'password');
  expect(post).not.toHaveBeenCalled();
  expect(get).not.toHaveBeenCalled();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
});

test('keeps the record closed after a mismatched number', async () => {
  post.mockRejectedValueOnce({ response: { status: 404 } });
  render(<ResultsPanel canEdit={false} />);
  lookUp();
  expect(await screen.findByRole('alert')).toHaveTextContent('No matching record');
  expect(get).not.toHaveBeenCalled();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
});

test('opens the latest released semester marksheet and switches to another released semester only', async () => {
  respondWith({ student, marks }, sheetsFor([1, 2, 3, 4, 5, 6]));
  render(<ResultsPanel canEdit={false} isAdmin />);
  lookUp();
  const sheet = await screen.findByRole('table', { name: 'Semester 6 marksheet for Test Student' });
  expect(post).toHaveBeenCalledWith('/results/sheets', { registrationNumber: 'REG-014' }, expect.anything());
  expect(within(sheet).getByText('Subject of semester 6')).toBeInTheDocument();
  // A legitimate zero internal is shown, not blanked.
  expect(within(sheet).getByText('0 / 40')).toBeInTheDocument();
  const picker = screen.getByLabelText('Semester');
  expect(within(picker).getAllByRole('option').map((option) => option.textContent))
    .toEqual(['Semester 1 (I)', 'Semester 2 (II)', 'Semester 3 (III)', 'Semester 4 (IV)', 'Semester 5 (V)', 'Semester 6 (VI)']);
  fireEvent.change(picker, { target: { value: '3' } });
  const third = screen.getByRole('table', { name: 'Semester 3 marksheet for Test Student' });
  expect(within(third).getByText('Subject of semester 3')).toBeInTheDocument();
  expect(within(third).queryByText('Subject of semester 6')).not.toBeInTheDocument();
});

test('withholds the CMM for a student with 6 released semesters', async () => {
  respondWith({ student, marks }, sheetsFor([1, 2, 3, 4, 5, 6]));
  render(<ResultsPanel canEdit={false} isAdmin />);
  lookUp();
  await screen.findByRole('table', { name: 'Semester 6 marksheet for Test Student' });
  expect(screen.queryByRole('button', { name: 'CMM (all semesters)' })).not.toBeInTheDocument();
  expect(screen.getByText(/Still to be released: semester 7, 8/)).toBeInTheDocument();
});

test('offers the CMM with all 8 semesters ordered 1 to 8 for an 8-semester student', async () => {
  respondWith({ student, marks }, sheetsFor([8, 7, 6, 5, 4, 3, 2, 1].sort((a, b) => a - b)));
  render(<ResultsPanel canEdit={false} isAdmin />);
  lookUp();
  fireEvent.click(await screen.findByRole('button', { name: 'CMM (all semesters)' }));
  const memo = screen.getByRole('table', { name: 'Consolidated marks memo for Test Student' });
  const bands = within(memo).getAllByRole('rowheader').map((cell) => cell.textContent?.split(' · ')[0]);
  expect(bands).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => `Semester ${n} (${['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'][n - 1]})`));
  expect(screen.getByText('6.80')).toBeInTheDocument();
  expect(screen.queryByText(/Still to be released/)).not.toBeInTheDocument();
});

test('previews and downloads the selected semester and the CMM as PDFs', async () => {
  respondWith({ student, marks }, sheetsFor([1, 2, 3, 4, 5, 6, 7, 8]));
  const createObjectURL = jest.fn(() => 'blob:results');
  Object.assign(URL, { createObjectURL, revokeObjectURL: jest.fn() });
  const open = jest.spyOn(window, 'open').mockImplementation(() => null);
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  render(<ResultsPanel canEdit={false} isAdmin />);
  lookUp();
  await screen.findByRole('table', { name: 'Semester 8 marksheet for Test Student' });
  fireEvent.change(screen.getByLabelText('Semester'), { target: { value: '5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Preview semester 5 marksheet PDF' }));
  await waitFor(() => expect(open).toHaveBeenCalledWith('blob:results', '_blank', 'noopener'));
  expect(post).toHaveBeenCalledWith('/results/sheets/pdf', { registrationNumber: 'REG-014', kind: 'semester', semester: 5 },
    { params: { mode: 'read' }, responseType: 'blob' });
  fireEvent.click(screen.getByRole('button', { name: 'Download semester 5 marksheet PDF' }));
  await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
  expect(post).toHaveBeenLastCalledWith('/results/sheets/pdf', { registrationNumber: 'REG-014', kind: 'semester', semester: 5 },
    { params: { mode: 'download' }, responseType: 'blob' });

  fireEvent.click(screen.getByRole('button', { name: 'CMM (all semesters)' }));
  fireEvent.click(screen.getByRole('button', { name: 'Download CMM PDF' }));
  await waitFor(() => expect(click).toHaveBeenCalledTimes(2));
  expect(post).toHaveBeenLastCalledWith('/results/sheets/pdf', { registrationNumber: 'REG-014', kind: 'cmm' },
    { params: { mode: 'download' }, responseType: 'blob' });
  open.mockRestore();
  click.mockRestore();
});

test('shows the API message when a PDF request fails', async () => {
  respondWith({ student, marks }, sheetsFor([1]));
  post.mockImplementation((url: string) => {
    if (url === '/results/sheets') return Promise.resolve({ data: sheetsFor([1]) });
    if (url === '/results/sheets/pdf') {
      return Promise.reject({ response: { status: 404, data: new Blob([JSON.stringify({ message: 'No released results were found for semester 1.' })]) } });
    }
    return Promise.resolve({ data: { student, marks } });
  });
  render(<ResultsPanel canEdit={false} isAdmin />);
  lookUp();
  fireEvent.click(await screen.findByRole('button', { name: 'Preview semester 1 marksheet PDF' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('No released results were found for semester 1.');
});

test('reports a marksheet loading failure and retries it', async () => {
  let attempts = 0;
  post.mockImplementation((url: string) => {
    if (url === '/results/sheets') {
      attempts += 1;
      return attempts === 1 ? Promise.reject({ response: { data: { message: 'Service unavailable' } } }) : Promise.resolve({ data: sheetsFor([1]) });
    }
    return Promise.resolve({ data: { student, marks } });
  });
  render(<ResultsPanel canEdit={false} isAdmin />);
  lookUp();
  expect(await screen.findByRole('alert')).toHaveTextContent('Service unavailable');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('table', { name: 'Semester 1 marksheet for Test Student' })).toBeInTheDocument();
});

test('lets staff switch between the marksheet and the detailed marks', async () => {
  respondWith({ student, marks });
  render(<ResultsPanel canEdit={false} isAdmin />);
  lookUp();
  await screen.findByRole('table', { name: 'Semester 2 marksheet for Test Student' });
  expect(screen.getByRole('button', { name: 'Semester marksheet' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Detailed marks' }));
  expect(await screen.findByRole('table', { name: 'Semester 2 marks for Test Student' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Semester marksheet' }));
  expect(await screen.findByRole('table', { name: 'Semester 2 marksheet for Test Student' })).toBeInTheDocument();
});

test('shows the verified marksheet, switches semesters, and closes it without storing the number', async () => {
  const firstTerm = { ...marks[0], subjectId: 1, subjectName: 'Mathematics', subjectCode: 'IMP-D2-S1-M101', semester: 1 };
  respondWith({ student, marks: [...marks, firstTerm] });
  render(<ResultsPanel canEdit={false} />);
  lookUp();
  expect(post).toHaveBeenCalledWith('/results/lookup', { registrationNumber: 'REG-014' }, expect.anything());
  fireEvent.click(await screen.findByRole('button', { name: 'Detailed marks' }));
  const table = await screen.findByRole('table', { name: 'Semester 2 marks for Test Student' });
  expect(within(table).getByText('68.00 / 100')).toBeInTheDocument();
  expect(within(table).getByText('B+')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Add subject' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Semester'), { target: { value: '1' } });
  expect(screen.getByText('M101')).toBeVisible();
  expect(screen.queryByText('Pending')).not.toBeInTheDocument();
  expect(get).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Look up another student' }));
  expect(screen.getByLabelText('Hall ticket / registration number')).toHaveValue('');
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
});

test('lets an authorized editor enter a zero and save marks only for the verified student', async () => {
  post.mockResolvedValueOnce({ data: { student, marks: [] } });
  render(<ResultsPanel canEdit />);
  lookUp();
  // Wait for subject catalog to load (Add subject button becomes enabled - no disabled attribute)
  await screen.findByRole('button', { name: 'Add subject' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add subject' })).not.toBeDisabled());
  fireEvent.click(screen.getByRole('button', { name: 'Add subject' }));
  expect(screen.getByLabelText('Subject name')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Edit marks for Mathematics' }));
  fireEvent.change(screen.getByLabelText('Internal mark (out of 20)'), { target: { value: '0' } });
  fireEvent.change(screen.getByLabelText('Exam mark (out of 80)'), { target: { value: '42' } });
  post.mockResolvedValueOnce({ data: { ...marks[0], subjectId: 1, semester: 1, internalMark: 0, semesterMark: 42, total: 42, maxInternal: 20, maxSemester: 80, grade: 'C' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Marks saved.'));
  expect(post).toHaveBeenLastCalledWith('/results/marks', { studentId: 14, subjectId: 1, internalMark: 0, semesterMark: 42 });
  expect(screen.getByText('0 / 20')).toBeVisible();
});

test('student view has no hall ticket box and opens only their own released marksheets', async () => {
  respondWith({ student: studentWithNumber, marks }, sheetsFor([1, 2, 3, 4, 5, 6, 7, 8]));
  render(<StrictMode><ResultsPanel students={[studentWithNumber]} canEdit={false} isStudent /></StrictMode>);
  // No hall-ticket input for students
  expect(screen.queryByLabelText('Hall ticket / registration number')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'View results' })).not.toBeInTheDocument();
  // Results are opened automatically from the student's registration number
  expect(post).toHaveBeenCalledWith('/results/lookup', { registrationNumber: 'REG-014' }, expect.anything());
  const table = await screen.findByRole('table', { name: 'Semester 8 marksheet for Test Student' });
  expect(within(table).getByText('B+')).toBeInTheDocument();
  expect(post).toHaveBeenCalledWith('/results/sheets', { registrationNumber: 'REG-014' }, expect.anything());
  expect(screen.getByRole('button', { name: 'Preview semester 8 marksheet PDF' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'CMM (all semesters)' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Detailed marks' })).not.toBeInTheDocument();
});

test('student sees a pending screen when no result has been published', async () => {
  post.mockResolvedValue({ data: { student: studentWithNumber, marks: [] } });
  render(<ResultsPanel students={[studentWithNumber]} isStudent />);
  expect(await screen.findByText('Results not issued yet')).toBeInTheDocument();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
});

test('student view reports an error when no registration number is assigned', async () => {
  render(<ResultsPanel students={[studentWithoutNumber]} canEdit={false} isStudent />);
  expect(screen.queryByLabelText('Hall ticket / registration number')).not.toBeInTheDocument();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Your registration number is not assigned yet. Please contact the administration.',
  );
  expect(post).not.toHaveBeenCalled();
});
