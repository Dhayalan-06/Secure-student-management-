import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import IssueResults from './IssueResults';
import { api } from './services/api';

jest.mock('./services/api', () => ({ api: { get: jest.fn(), post: jest.fn() } }));
const student = { id: 3, name: 'Mira', registrationNumber: 'REG-3', department: 'CSE' };
const subject = { id: 5, name: 'Mathematics', code: 'IMP-D2-S1-M101', departmentId: 2, semester: 1, maxInternal: 40, maxSemester: 80 };

beforeEach(() => {
  jest.clearAllMocks();
  api.get.mockImplementation((url) => {
    if (url === '/students') return Promise.resolve({ data: { data: [student], totalPages: 1 } });
    if (url === '/results/departments') return Promise.resolve({ data: [{ id: 2, name: 'CSE' }] });
    if (url === '/results/subjects') return Promise.resolve({ data: [subject] });
    if (url === '/results/imported-internal') return Promise.resolve({ data: [] });
    if (url === '/results/statuses') return Promise.resolve({ data: [] });
    return Promise.resolve({ data: [] });
  });
});

test('requests the selected page and returns to page one when the row limit changes', async () => {
  const original = api.get.getMockImplementation();
  api.get.mockImplementation((url, options) => url === '/students'
    ? Promise.resolve({ data: { data: [student], totalPages: 3 } }) : original(url, options));
  render(<IssueResults />);
  fireEvent.click(await screen.findByRole('button', { name: 'Page 3' }));
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/students',
    expect.objectContaining({ params: expect.objectContaining({ page: 3, limit: 12 }) })));
  const size = screen.getByRole('textbox', { name: 'Rows per page' });
  fireEvent.change(size, { target: { value: '25' } });
  fireEvent.blur(size);
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/students',
    expect.objectContaining({ params: expect.objectContaining({ page: 1, limit: 25 }) })));
  expect(await screen.findByRole('button', { name: 'Previous page' })).toBeDisabled();
});

test('loads the publication list when the API requires one numeric semester per request', async () => {
  const original = api.get.getMockImplementation();
  const terms = [];
  api.get.mockImplementation((url, options) => {
    if (url !== '/results/statuses') return original(url, options);
    const semester = options.params.semester;
    if (semester == null) return Promise.reject({
      response: { status: 400, data: { message: 'Validation failed (numeric string is expected)' } },
    });
    terms.push(semester);
    return Promise.resolve({ data: semester === 8 ? [{ studentId: student.id, published: true }] : [] });
  });
  render(<IssueResults />);
  expect(await screen.findByRole('button', { name: 'Issued Results' })).toBeVisible();
  expect(terms).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('opens previously issued results from the list and selects the released semester for editing', async () => {
  const original = api.get.getMockImplementation();
  api.get.mockImplementation((url, options) => url === '/results/statuses'
    ? Promise.resolve({ data: [{ studentId: student.id, semester: 1, published: true }] })
    : original(url, options));
  api.post.mockResolvedValue({ data: { student, marks: [{
    subjectId: subject.id, subjectCode: subject.code, subjectName: subject.name,
    semester: 1, total: 97.5, internalMark: 39, published: true,
  }] } });
  render(<IssueResults />);
  fireEvent.click(await screen.findByRole('button', { name: 'Issued Results' }));
  expect(await screen.findByRole('cell', { name: '97.50 / 100' })).toBeVisible();
  expect(screen.getByText('M101')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Edit marks for Mathematics' }));
  expect(screen.getByLabelText('Semester')).toHaveValue('1');
  expect(await screen.findByLabelText('Mathematics external marks')).toBeVisible();
});

test('publishing a saved draft opens its released sheet and changes the list action', async () => {
  const mark = { subjectId: subject.id, semester: 1, subjectCode: subject.code, subjectName: subject.name,
    internalMark: 39, semesterMark: 78, total: 97.5 };
  api.post.mockImplementation(async url => url === '/results/lookup'
    ? { data: { student, marks: [{ ...mark, published: true }] } } : { data: mark });
  const internal = await openStudent();
  fireEvent.change(internal, { target: { value: '39' } });
  fireEvent.change(screen.getByLabelText('Mathematics external marks'), { target: { value: '78' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save draft marks' }));
  const publish = screen.getByRole('button', { name: 'Publish Result' });
  await waitFor(() => expect(publish).toBeEnabled());
  fireEvent.click(publish);
  expect(await screen.findByRole('cell', { name: '97.50 / 100' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Back to student list' }));
  expect(screen.getByRole('button', { name: 'Issued Results' })).toBeVisible();
});

async function openStudent() {
  render(<IssueResults />);
  expect(screen.queryByLabelText('Semester')).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'Issue Result' }));
  fireEvent.change(screen.getByLabelText('Semester'), { target: { value: '1' } });
  return screen.findByLabelText('Mathematics internal marks');
}

test('limits both fields and saves weighted subject marks', async () => {
  api.post.mockResolvedValue({ data: { subjectId: 5, internalMark: 40, semesterMark: 80, total: 100 } });
  const internal = await openStudent();
  expect(internal).toHaveValue(null);
  expect(internal).toHaveAttribute('max', '40');
  const external = screen.getByLabelText('Mathematics external marks');
  expect(external).toHaveAttribute('max', '80');
  fireEvent.change(internal, { target: { value: '41' } });
  expect(internal).toHaveValue(40);
  fireEvent.change(external, { target: { value: '81' } });
  expect(external).toHaveValue(80);
  fireEvent.click(screen.getByRole('button', { name: 'Save draft marks' }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/results/marks', {
    studentId: 3, subjectId: 5, internalMark: 40, semesterMark: 80,
  }));
  expect(screen.getByText('100.00%')).toBeInTheDocument();
  expect(screen.getByText('10.00')).toBeInTheDocument();
});

test('prefills existing internal marks as read-only', async () => {
  const original = api.get.getMockImplementation();
  api.get.mockImplementation((url, options) => url === '/results/imported-internal'
    ? Promise.resolve({ data: [{ subjectId: 5, internalMark: 12 }] }) : original(url, options));
  const internal = await openStudent();
  await waitFor(() => expect(internal).toHaveValue(12));
  expect(internal).toHaveAttribute('readonly');
});

test('admin can add a department subject for semester 8', async () => {
  const original = api.get.getMockImplementation();
  api.get.mockImplementation((url, options) => url === '/results/subjects'
    ? Promise.resolve({ data: [] }) : original(url, options));
  api.post.mockResolvedValue({ data: { ...subject, id: 8, semester: 8, name: 'Project', code: 'D2S8-PRJ' } });
  render(<IssueResults />);
  fireEvent.click(await screen.findByRole('button', { name: 'Issue Result' }));
  fireEvent.change(screen.getByLabelText('Semester'), { target: { value: '8' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Add semester 8 subject' }));
  fireEvent.change(screen.getByLabelText('Subject name'), { target: { value: 'Project' } });
  fireEvent.change(screen.getByLabelText('Subject code'), { target: { value: 'PRJ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save subject' }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/results/department-subjects', {
    departmentId: 2, semester: 8, name: 'Project', code: 'PRJ',
  }));
  expect(await screen.findByLabelText('Project internal marks')).toBeInTheDocument();
});
