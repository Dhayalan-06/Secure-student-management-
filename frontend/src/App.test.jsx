import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { api } from './services/api';
import { choose } from './testSelect.js';

jest.mock('./services/api', () => ({ api: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() } }));
jest.mock('@react-oauth/google', () => ({
  GoogleLogin: () => <button type="button">Mock Google Login</button>,
}));

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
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

function renderAppAsAdmin(role = 'ADMIN') {
  localStorage.setItem('accessToken', 'token');
  api.get.mockImplementation((url, cfg) => {
    if (url === '/auth/me') {
      return Promise.resolve({ data: { user: { id: 1, name: 'Admin', email: 'admin@example.edu', role } } });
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

async function chooseStudent(id) {
  fireEvent.click(screen.getByRole('button', { name: 'Show students' }));
  fireEvent.click(await screen.findByRole('option', { name: `Student ${id} (#${id})` }));
}

beforeEach(() => {
  jest.resetAllMocks();
  localStorage.removeItem('accessToken');
});

afterEach(() => {
  localStorage.removeItem('accessToken');
  window.history.replaceState({}, '', '/');
});

describe('staff setup link', () => {
  beforeEach(() => {
    // resetAllMocks clears jest.setup's browser stubs; the login page needs them.
    window.matchMedia.mockImplementation((query) => ({
      matches: false, media: query, addEventListener: jest.fn(), removeEventListener: jest.fn(),
    }));
    window.ResizeObserver.mockImplementation(() => ({ observe: jest.fn(), unobserve: jest.fn(), disconnect: jest.fn() }));
  });

  it('signs out the admin session in this browser instead of opening the admin workspace', async () => {
    localStorage.setItem('accessToken', 'admin-token');
    window.history.replaceState({}, '', '/set-password?token=setup-123');
    api.get.mockResolvedValue({ data: { user: { id: 1, email: 'admin@example.edu', role: 'ADMIN' } } });

    render(<BrowserRouter><App /></BrowserRouter>);

    expect(screen.getByRole('heading', { name: 'Set your password' })).toBeInTheDocument();
    expect(screen.getByText(/has been signed out/)).toBeInTheDocument();
    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(api.get).not.toHaveBeenCalledWith('/auth/me', expect.anything());
    expect(screen.queryByRole('link', { name: 'Publish Result' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Manage Staff' })).not.toBeInTheDocument();

    api.post.mockResolvedValue({ data: { message: 'Password updated successfully' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'staff-pass-1' } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'staff-pass-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set password' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/users/set-password', { token: 'setup-123', newPassword: 'staff-pass-1' }));

    // After setting the password the staff member lands on the login page, never on the admin's workspace.
    fireEvent.click(await screen.findByRole('button', { name: 'Go to sign in' }));
    expect(await screen.findByRole('heading', { name: 'Login' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Publish Result' })).not.toBeInTheDocument();
  });

  it('shows no sign-out notice when nobody was signed in', () => {
    window.history.replaceState({}, '', '/set-password?token=setup-123');
    render(<BrowserRouter><App /></BrowserRouter>);
    expect(screen.getByRole('heading', { name: 'Set your password' })).toBeInTheDocument();
    expect(screen.queryByText(/has been signed out/)).not.toBeInTheDocument();
  });

  it('signs this tab out when the session ends in another tab', async () => {
    renderAppAsAdmin();
    expect(await screen.findByRole('link', { name: 'Publish Result' })).toBeInTheDocument();

    localStorage.removeItem('accessToken');
    fireEvent(window, new StorageEvent('storage', { key: 'accessToken', oldValue: 'token', newValue: null }));

    expect(await screen.findByRole('heading', { name: 'Login' })).toBeInTheDocument();
    expect(screen.getByText('You were signed out in another tab.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Publish Result' })).not.toBeInTheDocument();
  });
});

it('shows Publish Result only in admin navigation', async () => {
  const admin = renderAppAsAdmin();
  expect(await screen.findByRole('link', { name: 'Publish Result' })).toBeInTheDocument();
  admin.unmount();
  renderAppAsAdmin('STAFF');
  await screen.findByText('XYZ University');
  expect(screen.queryByRole('link', { name: 'Publish Result' })).not.toBeInTheDocument();
});

it('loads all paginated student pages for the Add Fee dropdown and matches the API total', async () => {
  renderAppAsAdmin();
  await waitFor(() => expect(screen.getByText('XYZ University')).toBeInTheDocument());

  // Open the Fees workspace page, then Add Fee.
  fireEvent.click(screen.getByRole('link', { name: 'Fee ledger', exact: true }));
  const addFee = await screen.findByRole('button', { name: /\+ Add Fee/ });
  fireEvent.click(addFee);
  fireEvent.click(screen.getByRole('button', { name: 'Show students' }));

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
  expect(within(screen.getByRole('listbox', { name: 'Students' })).getAllByRole('option')).toHaveLength(TOTAL_STUDENTS);

  // Select a student from the last page and submit; POST carries that student's ID.
  fireEvent.click(screen.getByRole('option', { name: 'Student 700 (#700)' }));
  expect(screen.getByRole('combobox', { name: 'Student' })).toHaveValue('Student 700 (#700)');
  choose(screen.getByLabelText('Fee Type'), 'Tuition Fee');
  choose(screen.getByLabelText('Department'), 'CSE');
  expect(screen.getByLabelText('Due Date')).toHaveAttribute('min', today);
  fireEvent.change(screen.getByLabelText('Due Date'), { target: { value: '2000-01-01' } });
  expect(screen.getByRole('button', { name: /Create Pending Fee/ })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Due Date'), { target: { value: today } });
  // Amount is read-only and calculated; CSE tuition = ₹85,000.
  expect(screen.getByLabelText('Amount (₹)')).toHaveValue('₹85,000');
  api.post.mockResolvedValue({});
  fireEvent.click(screen.getByRole('button', { name: /Create Pending Fee/ }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/fees',
    expect.objectContaining({ studentId: 700, description: 'Tuition Fee', amount: 85000, dueDate: today })));
});

it('filters Add Fee students by name, ID, and email', async () => {
  renderAppAsAdmin();
  await waitFor(() => expect(screen.getByText('XYZ University')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('link', { name: 'Fee ledger', exact: true }));
  fireEvent.click(await screen.findByRole('button', { name: /\+ Add Fee/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Show students' }));
  await waitFor(() => expect(screen.getByRole('option', { name: 'Student 700 (#700)' })).toBeInTheDocument());

  const search = screen.getByRole('combobox', { name: 'Student' });
  fireEvent.change(search, { target: { value: 'student 700' } });
  expect(within(screen.getByRole('listbox', { name: 'Students' })).getAllByRole('option')).toHaveLength(1);
  expect(screen.getByRole('option', { name: 'Student 700 (#700)' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('option', { name: 'Student 700 (#700)' }));
  expect(search).toHaveValue('Student 700 (#700)');
  fireEvent.focus(search);
  fireEvent.change(search, { target: { value: 's42@example.edu' } });
  expect(search).toHaveValue('s42@example.edu');
  expect(screen.getByRole('option', { name: 'Student 42 (#42)' })).toBeInTheDocument();

  fireEvent.change(search, { target: { value: '700' } });
  expect(screen.getByRole('option', { name: 'Student 700 (#700)' })).toBeInTheDocument();
  fireEvent.change(search, { target: { value: 'no matching student' } });
  expect(screen.getByText('No students found')).toBeInTheDocument();
  fireEvent.change(search, { target: { value: '' } });
  expect(within(screen.getByRole('listbox', { name: 'Students' })).getAllByRole('option')).toHaveLength(TOTAL_STUDENTS);
});

it('calculates tuition fee amounts for all six departments', async () => {
  renderAppAsAdmin();
  await waitFor(() => expect(screen.getByText('XYZ University')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('link', { name: 'Fee ledger', exact: true }));
  fireEvent.click(await screen.findByRole('button', { name: /\+ Add Fee/ }));
  await waitFor(() => expect(screen.queryByText('Loading students…')).not.toBeInTheDocument());

  await chooseStudent(1);
  choose(screen.getByLabelText('Fee Type'), 'Tuition Fee');
  fireEvent.change(screen.getByLabelText('Due Date'), { target: { value: today } });

  const rates = { CSE: 85000, IT: 60000, CIVIL: 55000, EEE: 50000, ECE: 50000, MECH: 50000 };
  for (const [dept, expected] of Object.entries(rates)) {
    choose(screen.getByLabelText('Department'), dept);
    expect(screen.getByLabelText('Amount (₹)')).toHaveValue(`₹${expected.toLocaleString('en-IN')}`);
  }
});

it('calculates exam fee amount from number of papers', async () => {
  renderAppAsAdmin();
  await waitFor(() => expect(screen.getByText('XYZ University')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('link', { name: 'Fee ledger', exact: true }));
  fireEvent.click(await screen.findByRole('button', { name: /\+ Add Fee/ }));
  await waitFor(() => expect(screen.queryByText('Loading students…')).not.toBeInTheDocument());

  await chooseStudent(1);
  choose(screen.getByLabelText('Fee Type'), 'Exam Fee');
  choose(screen.getByLabelText('Department'), 'CSE');
  fireEvent.change(screen.getByLabelText('Due Date'), { target: { value: today } });

  const amountField = screen.getByLabelText('Amount (₹)');
  const papersInput = await screen.findByLabelText('Number of Papers');

  // 3 papers = ₹675
  fireEvent.change(papersInput, { target: { value: '3' } });
  expect(amountField).toHaveValue('₹675');

  // Department change preserves papers and amount (Exam Fee rate same for all depts)
  choose(screen.getByLabelText('Department'), 'IT');
  expect(papersInput).toHaveValue('3');
  expect(amountField).toHaveValue('₹675');
});

it('rejects invalid paper counts and blocks submission', async () => {
  renderAppAsAdmin();
  await waitFor(() => expect(screen.getByText('XYZ University')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('link', { name: 'Fee ledger', exact: true }));
  fireEvent.click(await screen.findByRole('button', { name: /\+ Add Fee/ }));
  await waitFor(() => expect(screen.queryByText('Loading students…')).not.toBeInTheDocument());

  await chooseStudent(1);
  choose(screen.getByLabelText('Fee Type'), 'Exam Fee');
  choose(screen.getByLabelText('Department'), 'CSE');
  fireEvent.change(screen.getByLabelText('Due Date'), { target: { value: today } });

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
    expect.objectContaining({ studentId: 1, description: 'Exam Fee', amount: 1350, dueDate: today })));
});

it('switching fee types clears stale amounts and keeps student and due date', async () => {
  renderAppAsAdmin();
  await waitFor(() => expect(screen.getByText('XYZ University')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('link', { name: 'Fee ledger', exact: true }));
  fireEvent.click(await screen.findByRole('button', { name: /\+ Add Fee/ }));
  await waitFor(() => expect(screen.queryByText('Loading students…')).not.toBeInTheDocument());

  await chooseStudent(1);
  fireEvent.change(screen.getByLabelText('Due Date'), { target: { value: today } });
  choose(screen.getByLabelText('Fee Type'), 'Exam Fee');
  choose(screen.getByLabelText('Department'), 'IT');

  const papersInput = screen.getByLabelText('Number of Papers');
  const amountField = screen.getByLabelText('Amount (₹)');

  fireEvent.change(papersInput, { target: { value: '3' } });
  expect(amountField).toHaveValue('₹675');

  // Switch to Tuition Fee: keep IT, hide papers, clear amount, show ₹60,000
  choose(screen.getByLabelText('Fee Type'), 'Tuition Fee');
  expect(screen.getByLabelText('Department')).toHaveValue('IT');
  expect(screen.queryByLabelText('Number of Papers')).not.toBeInTheDocument();
  expect(amountField).toHaveValue('₹60,000');
  expect(screen.getByRole('combobox', { name: 'Student' })).toHaveValue('Student 1 (#1)');
  expect(screen.getByLabelText('Due Date')).toHaveValue(today);

  // Switch back to Exam Fee: empty papers, blank amount
  choose(screen.getByLabelText('Fee Type'), 'Exam Fee');
  expect(screen.getByLabelText('Number of Papers')).toHaveValue('');
  expect(amountField).toHaveValue('');
});

it('shows an error with retry when a page fails instead of a partial list', async () => {
  renderAppAsAdmin();
  await waitFor(() => expect(screen.getByText('XYZ University')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('link', { name: 'Fee ledger', exact: true }));
  const addFee = await screen.findByRole('button', { name: /\+ Add Fee/ });
  fireEvent.click(addFee);
  fireEvent.click(screen.getByRole('button', { name: 'Show students' }));

  api.get.mockResolvedValueOnce(studentPage(1)).mockRejectedValueOnce(new Error('boom'));

  await waitFor(() => expect(screen.getByText('Loading students…')).toBeInTheDocument());
  await waitFor(() => expect(screen.getByText('Failed to load students')).toBeInTheDocument());
  const studentsRetry = screen.getByRole('button', { name: 'Retry loading students' });
  expect(studentsRetry).toBeInTheDocument();

  fireEvent.click(studentsRetry);
  api.get.mockResolvedValue(studentPage(1));
  await waitFor(() => expect(screen.queryByText('Failed to load students')).not.toBeInTheDocument());
  await waitFor(() => expect(screen.queryByText('Loading students…')).not.toBeInTheDocument());
});
