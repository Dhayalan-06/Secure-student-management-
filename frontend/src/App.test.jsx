import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { api } from './services/api';

jest.mock('./services/api', () => ({ api: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() } }));

const TOTAL_PAGES = 7;
const LIMIT = 100;
const TOTAL_STUDENTS = TOTAL_PAGES * LIMIT; // 700

function studentPage(page) {
  const start = (page - 1) * LIMIT + 1;
  const end = Math.min(start + LIMIT - 1, TOTAL_STUDENTS);
  const records = [];
  for (let id = start; id <= end; id++) {
    records.push({ id, name: `Student ${id}`, email: `s${id}@example.edu`, department: 'Computer Science', age: 20, cgpa: 8.5 });
  }
  return { data: { data: records, page, limit: LIMIT, total: TOTAL_STUDENTS, totalPages: TOTAL_PAGES } };
}

function renderAppAsAdmin() {
  localStorage.setItem('accessToken', 'token');
  api.get.mockImplementation((url, cfg) => {
    if (url === '/auth/me') {
      return Promise.resolve({ data: { user: { id: 1, name: 'Admin', email: 'admin@example.edu', role: 'ADMIN' } } });
    }
    if (url === '/students') {
      const page = cfg?.params?.page ?? 1;
      return Promise.resolve(studentPage(page));
    }
    if (url === '/fees/totals') {
      return Promise.resolve({ data: {} });
    }
    return Promise.resolve({ data: [] });
  });
  return render(<BrowserRouter><App /></BrowserRouter>);
}

beforeEach(() => {
  jest.resetAllMocks();
  localStorage.removeItem('accessToken');
});

afterEach(() => {
  localStorage.removeItem('accessToken');
});

it('loads all paginated student pages for the Add Fee dropdown and matches the API total', async () => {
  renderAppAsAdmin();
  await waitFor(() => expect(screen.getByText('Campus Registry')).toBeInTheDocument());

  // Open the Fees workspace page, then Add Fee.
  fireEvent.click(screen.getByRole('link', { name: 'Fee ledger', exact: true }));
  const addFee = await screen.findByRole('button', { name: /\+ Add Fee/ });
  fireEvent.click(addFee);

  await waitFor(() => expect(screen.getByText('Loading students…')).toBeInTheDocument());
  await waitFor(() => expect(screen.queryByText('Loading students…')).not.toBeInTheDocument());
  // Last-page student must be selectable.
  await waitFor(() => expect(screen.getByRole('option', { name: /Student 700 \(#700\)/ })).toBeInTheDocument());

  // All 7 pages requested; the dashboard also fetches page 1 once, so page 1 appears twice.
  const studentCalls = api.get.mock.calls.filter(([url]) => url === '/students');
  const pages = studentCalls.map(([, cfg]) => cfg.params.page);
  expect(pages.filter((p) => p !== 1).sort((a, b) => a - b)).toEqual([2, 3, 4, 5, 6, 7]);
  expect(pages.filter((p) => p === 1).length).toBeGreaterThanOrEqual(1);
  expect(studentCalls.every(([, cfg]) => cfg.params.limit === LIMIT)).toBe(true);

  // Unique selectable student IDs equal the API total (700), excluding the placeholder.
  const studentSelect = screen.getByLabelText('Student');
  const options = studentSelect.querySelectorAll('option');
  const selectable = Array.from(options).filter((o) => !o.disabled && o.value !== '');
  expect(selectable.length).toBe(TOTAL_STUDENTS);

  // Select a student from the last page and submit; POST carries that student's ID.
  fireEvent.change(screen.getByLabelText('Student'), { target: { value: '700' } });
  fireEvent.change(screen.getByLabelText('Fee Type'), { target: { value: 'Tuition Fee' } });
  fireEvent.change(screen.getByLabelText('Department'), { target: { value: 'CSE' } });
  fireEvent.change(screen.getByLabelText('Due Date'), { target: { value: '2026-12-01' } });
  // Amount is read-only and calculated; CSE tuition = ₹85,000.
  expect(screen.getByLabelText('Amount (₹)')).toHaveValue('₹85,000');
  api.post.mockResolvedValue({});
  fireEvent.click(screen.getByRole('button', { name: /Create Pending Fee/ }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/fees',
    expect.objectContaining({ studentId: 700, description: 'Tuition Fee', amount: 85000, dueDate: '2026-12-01' })));
});

it('calculates tuition fee amounts for all six departments', async () => {
  renderAppAsAdmin();
  await waitFor(() => expect(screen.getByText('Campus Registry')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('link', { name: 'Fee ledger', exact: true }));
  fireEvent.click(await screen.findByRole('button', { name: /\+ Add Fee/ }));
  await waitFor(() => expect(screen.queryByText('Loading students…')).not.toBeInTheDocument());

  fireEvent.change(screen.getByLabelText('Student'), { target: { value: '1' } });
  fireEvent.change(screen.getByLabelText('Fee Type'), { target: { value: 'Tuition Fee' } });
  fireEvent.change(screen.getByLabelText('Due Date'), { target: { value: '2026-12-01' } });

  const rates = { CSE: 85000, IT: 60000, CIVIL: 55000, EEE: 50000, ECE: 50000, MECH: 50000 };
  for (const [dept, expected] of Object.entries(rates)) {
    fireEvent.change(screen.getByLabelText('Department'), { target: { value: dept } });
    expect(screen.getByLabelText('Amount (₹)')).toHaveValue(`₹${expected.toLocaleString('en-IN')}`);
  }
});

it('calculates exam fee amount from number of papers', async () => {
  renderAppAsAdmin();
  await waitFor(() => expect(screen.getByText('Campus Registry')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('link', { name: 'Fee ledger', exact: true }));
  fireEvent.click(await screen.findByRole('button', { name: /\+ Add Fee/ }));
  await waitFor(() => expect(screen.queryByText('Loading students…')).not.toBeInTheDocument());

  fireEvent.change(screen.getByLabelText('Student'), { target: { value: '1' } });
  fireEvent.change(screen.getByLabelText('Fee Type'), { target: { value: 'Exam Fee' } });
  fireEvent.change(screen.getByLabelText('Department'), { target: { value: 'CSE' } });
  fireEvent.change(screen.getByLabelText('Due Date'), { target: { value: '2026-12-01' } });

  const amountField = screen.getByLabelText('Amount (₹)');
  const papersInput = await screen.findByLabelText('Number of Papers');

  // 3 papers = ₹675
  fireEvent.change(papersInput, { target: { value: '3' } });
  expect(amountField).toHaveValue('₹675');

  // Department change preserves papers and amount (Exam Fee rate same for all depts)
  fireEvent.change(screen.getByLabelText('Department'), { target: { value: 'IT' } });
  expect(papersInput).toHaveValue('3');
  expect(amountField).toHaveValue('₹675');
});

it('rejects invalid paper counts and blocks submission', async () => {
  renderAppAsAdmin();
  await waitFor(() => expect(screen.getByText('Campus Registry')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('link', { name: 'Fee ledger', exact: true }));
  fireEvent.click(await screen.findByRole('button', { name: /\+ Add Fee/ }));
  await waitFor(() => expect(screen.queryByText('Loading students…')).not.toBeInTheDocument());

  fireEvent.change(screen.getByLabelText('Student'), { target: { value: '1' } });
  fireEvent.change(screen.getByLabelText('Fee Type'), { target: { value: 'Exam Fee' } });
  fireEvent.change(screen.getByLabelText('Department'), { target: { value: 'CSE' } });
  fireEvent.change(screen.getByLabelText('Due Date'), { target: { value: '2026-12-01' } });

  const papersInput = screen.getByLabelText('Number of Papers');
  const submit = screen.getByRole('button', { name: /Create Pending Fee/ });

  for (const invalid of ['', '0', '-2', '1.5', 'abc']) {
    fireEvent.change(papersInput, { target: { value: invalid } });
    expect(screen.getByLabelText('Amount (₹)')).toHaveValue('');
    expect(submit).toBeDisabled();
  }

  // 6 papers = ₹1,350 enables submission
  fireEvent.change(papersInput, { target: { value: '6' } });
  expect(screen.getByLabelText('Amount (₹)')).toHaveValue('₹1,350');
  expect(submit).not.toBeDisabled();

  api.post.mockResolvedValue({});
  fireEvent.click(submit);
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/fees',
    expect.objectContaining({ studentId: 1, description: 'Exam Fee', amount: 1350, dueDate: '2026-12-01' })));
});

it('switching fee types clears stale amounts and keeps student and due date', async () => {
  renderAppAsAdmin();
  await waitFor(() => expect(screen.getByText('Campus Registry')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('link', { name: 'Fee ledger', exact: true }));
  fireEvent.click(await screen.findByRole('button', { name: /\+ Add Fee/ }));
  await waitFor(() => expect(screen.queryByText('Loading students…')).not.toBeInTheDocument());

  fireEvent.change(screen.getByLabelText('Student'), { target: { value: '1' } });
  fireEvent.change(screen.getByLabelText('Due Date'), { target: { value: '2026-12-01' } });
  fireEvent.change(screen.getByLabelText('Fee Type'), { target: { value: 'Exam Fee' } });
  fireEvent.change(screen.getByLabelText('Department'), { target: { value: 'IT' } });

  const papersInput = screen.getByLabelText('Number of Papers');
  const amountField = screen.getByLabelText('Amount (₹)');

  fireEvent.change(papersInput, { target: { value: '3' } });
  expect(amountField).toHaveValue('₹675');

  // Switch to Tuition Fee: keep IT, hide papers, clear amount, show ₹60,000
  fireEvent.change(screen.getByLabelText('Fee Type'), { target: { value: 'Tuition Fee' } });
  expect(screen.getByLabelText('Department')).toHaveValue('IT');
  expect(screen.queryByLabelText('Number of Papers')).not.toBeInTheDocument();
  expect(amountField).toHaveValue('₹60,000');
  expect(screen.getByLabelText('Student')).toHaveValue('1');
  expect(screen.getByLabelText('Due Date')).toHaveValue('2026-12-01');

  // Switch back to Exam Fee: empty papers, blank amount
  fireEvent.change(screen.getByLabelText('Fee Type'), { target: { value: 'Exam Fee' } });
  expect(screen.getByLabelText('Number of Papers')).toHaveValue('');
  expect(amountField).toHaveValue('');
});

it('shows an error with retry when a page fails instead of a partial list', async () => {
  renderAppAsAdmin();
  await waitFor(() => expect(screen.getByText('Campus Registry')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('link', { name: 'Fee ledger', exact: true }));
  const addFee = await screen.findByRole('button', { name: /\+ Add Fee/ });
  fireEvent.click(addFee);

  api.get.mockResolvedValueOnce(studentPage(1)).mockRejectedValueOnce(new Error('boom'));

  await waitFor(() => expect(screen.getByText('Loading students…')).toBeInTheDocument());
  await waitFor(() => expect(screen.getByText('Failed to load students')).toBeInTheDocument());
  expect(screen.getByRole('option', { disabled: true, name: /Failed to load students/ })).toBeInTheDocument();
  const failedStudents = screen.getByText('Failed to load students');
  const studentsRetry = failedStudents.closest('label')?.querySelector('button') ||
    screen.getAllByRole('button', { name: /Retry/ }).find((b) => b.closest('label')?.contains(failedStudents));
  expect(studentsRetry).toBeInTheDocument();

  fireEvent.click(studentsRetry);
  api.get.mockResolvedValue(studentPage(1));
  await waitFor(() => expect(screen.queryByText('Failed to load students')).not.toBeInTheDocument());
  await waitFor(() => expect(screen.queryByText('Loading students…')).not.toBeInTheDocument());
});
