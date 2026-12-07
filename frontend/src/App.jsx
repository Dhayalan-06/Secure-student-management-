import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from './services/api';
import ResultsPanel from './ResultsPanel';
import IssueResults from './IssueResults';
import StudentRegister from './StudentRegister';
import AuthPage from './AuthPage';
import RegistryShell from './RegistryShell';
import WorkspaceHome from './WorkspaceHome';
import FeeStudentCombobox from './FeeStudentCombobox';
import MaterialForum from './MaterialForum';
import HallticketForum from './HallticketForum';
import Timetable from './Timetable';
import ManageStaff from './ManageStaff';
import Attendance from './Attendance';
import PromoteSemester from './PromoteSemester';
import MarksEntry from './MarksEntry';
import SetPassword from './SetPassword';
import './registry.css';
import './results.css';
import './forum.css';
import Select from './Select.jsx';

const emptyRegistrationProfile = {
  name: '',
  department: '',
  age: '',
};

const TUITION_RATES = {
  CSE: 85000,
  IT: 60000,
  CIVIL: 55000,
  EEE: 50000,
  ECE: 50000,
  MECH: 50000,
};

const EXAM_RATE_PER_PAPER = 225;

const emptyFeeForm = {
  studentId: '',
  feeType: '',
  department: '',
  numberOfPapers: '',
  amount: '',
  dueDate: '',
};

function calculateFeeAmount(form) {
  const { feeType, department, numberOfPapers } = form;
  if (feeType === 'Tuition Fee') {
    if (!department || !(department in TUITION_RATES)) return null;
    return TUITION_RATES[department];
  }
  if (feeType === 'Exam Fee') {
    const papers = Number(numberOfPapers);
    if (numberOfPapers === '' || !Number.isInteger(papers) || papers <= 0) return null;
    return papers * EXAM_RATE_PER_PAPER;
  }
  return null;
}

const feeDateFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });

function isFeeFormValid(form) {
  if (!form.studentId || !form.feeType || !form.department || !form.dueDate) return false;
  return form.dueDate >= feeDateFormat.format(Date.now()) && calculateFeeAmount(form) !== null;
}

const workspacePages = [
  {
    id: 'home', path: '/home', label: 'Overview',
    icon: <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m3 11 9-8 9 8M5 10v11h5v-7h4v7h5V10" strokeLinejoin="round" /></svg>,
  },
  {
    id: 'students',
    path: '/students',
    label: 'Student register',
    icon: (
      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
      </svg>
    ),
  },
  {
    id: 'timetable',
    path: '/timetable',
    label: 'Timetable',
    icon: (
      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
        <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
      </svg>
    ),
  },
  {
    id: 'attendance',
    path: '/attendance',
    label: 'Attendance',
    icon: (
      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
      </svg>
    ),
  },
  {
    id: 'marks-entry', path: '/marks-entry', label: 'Marks entry',
    icon: <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" /></svg>,
  },
  {
    id: 'fees',
    path: '/fees',
    label: 'Fee ledger',
    icon: (
      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
        <path strokeLinecap="round" strokeLinejoin="round" d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
      </svg>
    ),
  },
  {
    id: 'hallticket-forum', path: '/hallticket-forum', label: 'Hallticket Forum',
    icon: <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M4 7a2 2 0 012-2h12a2 2 0 012 2v10a2 2 0 01-2 2H6a2 2 0 01-2-2V7zM4 7l8 6 8-6" /></svg>,
  },
  {
    id: 'material-forum', label: 'Material Forum',
    icon: <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M12 6.04C10.5 4.8 8.2 4 6 4a7 7 0 00-2 .3v13.4A7 7 0 016 17c2.2 0 4.5.8 6 2m0-12.96c1.5-1.24 3.8-2.04 6-2.04a7 7 0 012 .3v13.4a7 7 0 00-2-.3c-2.2 0-4.5.8-6 2m0-12.96v12.96" /></svg>,
    children: [
      { id: 'material-notes', path: '/material-forum/notes', label: 'Course Notes' },
      { id: 'material-pyq', path: '/material-forum/pyq', label: "PYQ's" },
    ],
  },
  {
    id: 'manage-staff', path: '/manage-staff', label: 'Manage Staff',
    icon: <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M16 11a4 4 0 10-8 0 4 4 0 008 0zM4 21v-1a6 6 0 0112 0v1M19 8v6M22 11h-6" /></svg>,
  },
  {
    id: 'issue-results', path: '/issue-results', label: 'Publish Result',
    icon: <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 4h12l4 4v12H4zM8 12h8M8 16h5M16 4v4h4" /></svg>,
  },
  {
    id: 'results',
    path: '/results',
    label: 'Semester results',
    icon: (
      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
      </svg>
    ),
  },
];

function flattenPages(pages) {
  return pages.flatMap((page) => page.children ? page.children : [page]);
}

const FEE_PAGE_SIZE = 12;

export default function App() {
  const { pathname, state } = useLocation();
  const navigate = useNavigate();
  const path = pathname.toLowerCase().replace(/\/+$/, '');
  const mode = path === '/register' ? 'register' : 'login';
  // A setup link sets the password of someone else's account, so it must never open inside the
  // session already signed in on this browser (for example the admin who created the link).
  const isSetPasswordPage = path === '/set-password';
  const [setupLinkEndedSession, setSetupLinkEndedSession] = useState(false);
  const [isDark, setIsDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  const [checkingSession, setCheckingSession] = useState(() => !isSetPasswordPage && Boolean(localStorage.getItem('accessToken')));
  const [email, setEmail] = useState(() => localStorage.getItem('student_remember_email') || '');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(() => Boolean(localStorage.getItem('student_remember_email')));
  const [registrationProfile, setRegistrationProfile] = useState(emptyRegistrationProfile);
  const [user, setUser] = useState(null);
  const [students, setStudents] = useState([]);
  const [fees, setFees] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [isExiting, setIsExiting] = useState(false);

  const [studentStatus, setStudentStatus] = useState('loading');
  const [feeStatus, setFeeStatus] = useState('loading');

  const [showFeeForm, setShowFeeForm] = useState(false);
  const [feeForm, setFeeForm] = useState(emptyFeeForm);
  const [refresh, setRefresh] = useState(0);

  // Students available in the Add Fee dropdown (kept separate from fee ledger pagination)
  const [feeStudents, setFeeStudents] = useState([]);
  const [feeStudentsStatus, setFeeStudentsStatus] = useState('idle'); // 'idle' | 'loading' | 'ready' | 'error'

  // Fee pagination state
  const [feePage, setFeePage] = useState(1);
  const [feePageSize, setFeePageSize] = useState(FEE_PAGE_SIZE);
  const [feeTotal, setFeeTotal] = useState(0);
  const [feeTotalPages, setFeeTotalPages] = useState(1);
  const [feePageRevision, setFeePageRevision] = useState(0);
  const [feeSearch, setFeeSearch] = useState('');
  const [feeStatusFilter, setFeeStatusFilter] = useState('');

  const role = String(user?.role || '').toUpperCase();
  const isAdmin = role === 'ADMIN';
  const isHead = role === 'DEPARTMENT_HEAD';
  const canManageTimetable = isAdmin || isHead;
  const isStudent = role === 'STUDENT';
  const canViewFees = isAdmin || role === 'STUDENT';
  const allowedPages = workspacePages.filter((page) =>
    (page.id !== 'fees' || canViewFees) &&
    (page.id !== 'issue-results' || isAdmin || isHead) &&
    (page.id !== 'manage-staff' || isAdmin || isHead) &&
    (page.id !== 'marks-entry' || !isStudent) &&
    (page.id !== 'hallticket-forum' || isAdmin || isStudent)
  ).filter((page) => !(isStudent && page.id === 'home'));
  const allowedLeafPages = flattenPages(allowedPages);
  // The sidebar shows one link per section; sub-sections (Course Notes, PYQ) are
  // switched with the tabs inside the page, so they are not repeated in the sidebar.
  const sidebarPages = allowedPages.map(({ children, ...page }) => children
    ? { ...page, path: children[0].path, activeIds: children.map((child) => child.id) }
    : page);
  const workspacePage = allowedLeafPages.find((page) => page.path === path) ?? allowedLeafPages[0];
  const pageId = user ? workspacePage.id : mode;
  const visiblePage = checkingSession ? null : pageId;
  const previousPage = useRef(visiblePage);

  useLayoutEffect(() => {
    const theme = isDark ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isDark ? '#160f11' : '#f6ece6');
    try {
      localStorage.setItem('student-management-theme', theme);
    } catch {
      // Keep selected theme in memory
    }
  }, [isDark]);

  function getErrorMessage(e, fallback) {
    const msg = e?.response?.data?.message;
    return Array.isArray(msg) ? msg.join(', ') : msg || fallback;
  }

  useEffect(() => {
    function handleSessionExpired() {
      setUser(null);
      setStudents([]);
      setFees([]);
      setError('Your session expired. Please sign in again.');
      navigate('/', { replace: true });
    }
    window.addEventListener('student-session-expired', handleSessionExpired);
    return () => window.removeEventListener('student-session-expired', handleSessionExpired);
  }, [navigate]);

  async function loadMe(signal) {
    try {
      const { data } = await api.get('/auth/me', { signal });
      if (!signal?.aborted) setUser(data.user ?? data);
    } catch (e) {
      if (signal?.aborted) return;
      localStorage.removeItem('accessToken');
      setUser(null);
      if (e?.response?.status === 401) {
        setError('Your session expired. Please sign in again.');
      }
    }
  }

  // Runs before paint: end any signed-in session before the setup page is shown.
  useLayoutEffect(() => {
    if (!isSetPasswordPage || !localStorage.getItem('accessToken')) return;
    localStorage.removeItem('accessToken');
    setUser(null);
    setStudents([]);
    setFees([]);
    setSetupLinkEndedSession(true);
  }, [isSetPasswordPage]);

  // Signing out in one tab (or through a setup link) signs out every other open tab too.
  useEffect(() => {
    if (!user) return;
    function handleStorage(event) {
      if ((event.key !== 'accessToken' && event.key !== null) || localStorage.getItem('accessToken')) return;
      setUser(null);
      setStudents([]);
      setFees([]);
      setError('You were signed out in another tab.');
      navigate('/', { replace: true });
    }
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [user, navigate]);

  useEffect(() => {
    if (isSetPasswordPage || !localStorage.getItem('accessToken')) return;
    const controller = new AbortController();
    loadMe(controller.signal).finally(() => {
      if (!controller.signal.aborted) setCheckingSession(false);
    });
    return () => controller.abort();
  }, []);

  useLayoutEffect(() => {
    const oldPage = previousPage.current;
    previousPage.current = visiblePage;
    if (!oldPage || oldPage === visiblePage || !visiblePage) return;
    document.getElementById(`${visiblePage}-heading`)?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [visiblePage]);

  useEffect(() => {
    const pageTitle = user ? workspacePage.label : mode === 'register' ? 'Create an account' : 'Sign in';
    document.title = `${pageTitle} | Secure Student Management`;
  }, [user, workspacePage.label, mode]);

  useEffect(() => {
    if (user && path === '/fees' && !canViewFees) {
      navigate('/students', { replace: true });
    }
    if (user && isStudent && path === '/home') {
      navigate('/students', { replace: true });
    }
    if (user && path === '/issue-results' && !isAdmin && !isHead) {
      navigate('/students', { replace: true });
    }
    if (user && path === '/hallticket-forum' && !isAdmin && !isStudent) {
      navigate('/students', { replace: true });
    }
    if (user && path === '/material-forum') {
      navigate('/material-forum/notes', { replace: true });
    }
  }, [user, path, canViewFees, navigate, isStudent, isAdmin, isHead]);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();

    setStudentStatus('loading');
    setFeeStatus('loading');
    api
      .get('/students', { params: { page: 1, limit: 100 }, signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        const rows = studentRecords(data);
        setStudents(rows);
        setStudentStatus('ready');
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        setStudentStatus('error');
        if (e?.response?.status === 401) return;
        setError(getErrorMessage(e, 'Could not load students'));
      });

    if (canViewFees) {
      async function loadLedger() {
        const limit = isStudent ? 100 : feePageSize;
        let page = isStudent ? 1 : feePage;
        const rows = [];
        while (!controller.signal.aborted) {
          const { data } = await api.get('/fees', { params: { page, limit, search: feeSearch || undefined, status: feeStatusFilter || undefined }, signal: controller.signal });
          if (controller.signal.aborted) return;
          rows.push(...data.data);
          if (!isStudent || page >= data.totalPages || !data.data.length) {
            setFees(rows);
            setFeeTotal(data.total);
            setFeeTotalPages(data.totalPages);
            setFeeStatus('ready');
            return;
          }
          page += 1;
        }
      }
      loadLedger()
        .catch((e) => {
          if (controller.signal.aborted) return;
          setFeeStatus('error');
          if (e?.response?.status === 401) return;
          setError(getErrorMessage(e, 'Could not load fee records'));
        });
    }

    return () => controller.abort();
  }, [user, canViewFees, isStudent, refresh, feePage, feePageSize, feePageRevision, feeSearch, feeStatusFilter]);

  // Reset to page 1 when page size changes
  function handlePageSizeChange(newSize) {
    const size = Math.min(100, Math.max(1, Number(newSize) || FEE_PAGE_SIZE));
    setFeePageSize(size);
    setFeePage(1);
    setFeePageRevision((v) => v + 1);
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');

    try {
      if (mode === 'register') {
        await api.post('/auth/register', {
          email,
          password,
          name: registrationProfile.name.trim(),
          department: registrationProfile.department.trim(),
          age: Number(registrationProfile.age),
        });
        navigate('/', { replace: true, viewTransition: true });
        setMessage('Registration successful. Please log in.');
        setPassword('');
        setRegistrationProfile(emptyRegistrationProfile);
      } else {
        const { data } = await api.post('/auth/login', { email, password });
        if (!data?.accessToken) {
          throw new Error('Login response did not include an accessToken.');
        }
        if (rememberMe) {
          localStorage.setItem('student_remember_email', email);
        } else {
          localStorage.removeItem('student_remember_email');
        }
        localStorage.setItem('accessToken', data.accessToken);

        setIsExiting(true);
        await new Promise((resolve) => setTimeout(resolve, 480));

        if (data.user) {
          setUser(data.user);
        } else {
          await loadMe();
        }
        setIsExiting(false);
        setPassword('');
      }
    } catch (e) {
      setError(getErrorMessage(e, e.message || 'Request failed'));
    } finally {
      setBusy(false);
    }
  }

  async function submitGoogleCredential(credentialResponse) {
    if (!credentialResponse?.credential) {
      setError('Google did not return a sign-in credential. Please try again.');
      return;
    }

    setBusy(true);
    setError('');
    setMessage('');

    try {
      const { data } = await api.post('/auth/google', {
        credential: credentialResponse.credential,
      });
      if (!data?.accessToken || !data?.user) {
        throw new Error('Google login response was incomplete.');
      }
      if (rememberMe && data.user?.email) {
        localStorage.setItem('student_remember_email', data.user.email);
      }
      localStorage.setItem('accessToken', data.accessToken);

      setIsExiting(true);
      await new Promise((resolve) => setTimeout(resolve, 480));

      setUser(data.user);
      setIsExiting(false);
      setPassword('');
    } catch (e) {
      setError(getErrorMessage(e, e.message || 'Google sign-in failed'));
    } finally {
      setBusy(false);
    }
  }

  function logout() {
    localStorage.removeItem('accessToken');
    setUser(null);
    setStudentStatus('loading');
    setFeeStatus('loading');
    setStudents([]);
    setFees([]);
    setError('');
    setMessage('');
    if (!rememberMe) {
      setEmail('');
    }
    setPassword('');
    setShowFeeForm(false);
    setFeeForm(emptyFeeForm);
    setFeeSearch('');
    setFeeStatusFilter('');
    navigate('/', { replace: true });
  }

  async function loadFeeStudents() {
    setFeeStudentsStatus('loading');
    setFeeStudents([]);
    const all = [];
    let page = 1;
    const limit = 100; // Matches the backend page cap; never hardcode the total student count.
    const controller = new AbortController();
    try {
      for (;;) {
        if (controller.signal.aborted) return;
        const { data } = await api.get('/students', {
          params: { page, limit },
          signal: controller.signal,
        });
        const rows = studentRecords(data);
        all.push(...rows);
        const totalPages = data?.totalPages ?? Math.max(1, Math.ceil((data?.total ?? rows.length) / limit));
        if (page >= totalPages || !rows.length) break;
        page += 1;
      }
      if (controller.signal.aborted) return;
      const seen = new Set();
      const unique = [];
      for (const s of all) {
        if (!seen.has(s.id)) {
          seen.add(s.id);
          unique.push(s);
        }
      }
      setFeeStudents(unique);
      setFeeStudentsStatus('ready');
    } catch {
      if (controller.signal.aborted) return;
      setFeeStudentsStatus('error');
      setFeeStudents([]);
    } finally {
      if (!controller.signal.aborted) controller.abort();
    }
  }

  async function saveFee(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (!isFeeFormValid(feeForm)) {
        throw new Error('Please complete all required fields correctly.');
      }
      const amount = calculateFeeAmount(feeForm);
      await api.post('/fees', {
        studentId: Number(feeForm.studentId),
        description: feeForm.feeType,
        amount,
        dueDate: feeForm.dueDate,
      });
      setShowFeeForm(false);
      setFeeForm(emptyFeeForm);
      setMessage('Fee record created as pending.');
      setRefresh((previous) => previous + 1);
    } catch (e) {
      if (e?.response?.status === 401 && !localStorage.getItem('accessToken')) return;
      setError(getErrorMessage(e, 'Could not create fee record'));
    } finally {
      setBusy(false);
    }
  }

  async function changeFeeStatus(fee, status) {
    setError('');
    setMessage('');
    try {
      await api.patch(`/fees/${fee.id}/status`, { status });
      setMessage(`Fee marked ${status.toLowerCase()}.`);
      setRefresh((previous) => previous + 1);
    } catch (e) {
      if (e?.response?.status === 401 && !localStorage.getItem('accessToken')) return;
      setError(getErrorMessage(e, 'Could not update fee status'));
    }
  }

  function renderPageNumbers() {
    const pages = [];
    const maxVisible = 5;
    let start = Math.max(1, feePage - Math.floor(maxVisible / 2));
    let end = Math.min(feeTotalPages, start + maxVisible - 1);

    if (end - start + 1 < maxVisible) {
      start = Math.max(1, end - maxVisible + 1);
    }

    if (start > 1) {
      pages.push({ type: 'button', page: 1, label: '1', current: feePage === 1 });
      if (start > 2) {
        pages.push({ type: 'ellipsis' });
      }
    }

    for (let i = start; i <= end; i++) {
      pages.push({
        type: 'button',
        page: i,
        label: String(i),
        current: i === feePage,
      });
    }

    if (end < feeTotalPages) {
      if (end < feeTotalPages - 1) {
        pages.push({ type: 'ellipsis' });
      }
      pages.push({ type: 'button', page: feeTotalPages, label: String(feeTotalPages), current: feePage === feeTotalPages });
    }

    return pages;
  }

  if (isSetPasswordPage) {
    return <SetPassword endedSession={setupLinkEndedSession} onDone={() => navigate('/', { replace: true })} />;
  }

  if (checkingSession) {
    return <main className="grid min-h-screen place-items-center" aria-busy="true">Checking your session…</main>;
  }

  if (!user) {
    return (
      <AuthPage
        key={mode}
        mode={mode}
        email={email}
        setEmail={setEmail}
        password={password}
        setPassword={setPassword}
        registrationProfile={registrationProfile}
        setRegistrationProfile={setRegistrationProfile}
        rememberMe={rememberMe}
        setRememberMe={setRememberMe}
        busy={busy}
        error={error}
        message={message}
        setError={setError}
        setMessage={setMessage}
        onSubmit={submit}
        onSubmitGoogleCredential={submitGoogleCredential}
        isDark={isDark}
        onToggleTheme={() => setIsDark((current) => !current)}
        isExiting={isExiting}
      />
    );
  }

  const displayName = user.name || user.email.split('@')[0];

  return (
    <RegistryShell pages={sidebarPages} activePage={workspacePage} user={user} name={displayName}
      isDark={isDark} onTheme={() => setIsDark((current) => !current)} onLogout={logout}>
        {/* Global Notifications */}
        <div>
          {message && (
            <div role="status" className="workspace-alert workspace-alert--success">
              <svg className="h-4 w-4 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
              </svg>
              <span>{message}</span>
            </div>
          )}
          {error && (
            <div role="alert" className="workspace-alert workspace-alert--error">
              <svg className="h-4 w-4 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
              </svg>
              <span>{error}</span>
            </div>
          )}
        </div>

        {workspacePage.id === 'home' && (
          <WorkspaceHome user={{ ...user, role }} />
        )}
              {workspacePage.id === 'students' && (
                <StudentRegister role={role} onRecordsChanged={() => setRefresh((v) => v + 1)} />
              )}
              {/* SECTION 2: STUDENT FEES */}
              <section className="route-page" aria-labelledby="fees-heading" hidden={workspacePage.id !== 'fees'}>
                <div className="fee-page-head">
                  <div>
                    <h2 id="fees-heading" tabIndex={-1}>
                      Student Fees
                    </h2>
                    <p>
                      Monitor tuition schedules, fee dues, and transactions.
                    </p>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setFeeForm(emptyFeeForm);
                        setShowFeeForm((shown) => {
                          if (shown) return false;
                          loadFeeStudents();
                          return true;
                        });
                      }}
                      className="water-bubble-btn bg-primary min-h-11 px-5 text-sm text-on-primary"
                    >
                      {showFeeForm ? 'Cancel' : '+ Add Fee'}
                    </button>
                  )}
                </div>

                {showFeeForm && isAdmin && (
                  <form onSubmit={saveFee} className="fee-form grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <FeeStudentCombobox
                      students={feeStudents}
                      status={feeStudentsStatus}
                      value={feeForm.studentId}
                      onChange={(studentId) => {
                        const student = feeStudents.find((s) => String(s.id) === String(studentId));
                        const deptName = student?.department?.name ?? (typeof student?.department === 'string' ? student.department : '');
                        setFeeForm((current) => {
                          const next = { ...current, studentId, department: deptName };
                          next.amount = calculateFeeAmount(next) ?? '';
                          return next;
                        });
                      }}
                      onRetry={loadFeeStudents}
                    />
                    <label className="text-sm font-medium text-foreground">
                      Fee Type
                      <Select
                        className="mt-1"
                        required
                        value={feeForm.feeType}
                        onChange={(e) => {
                          const type = e.target.value;
                          const next = { ...feeForm, feeType: type };
                          if (type !== 'Exam Fee') {
                            next.numberOfPapers = '';
                          }
                          next.amount = calculateFeeAmount(next) ?? '';
                          setFeeForm(next);
                        }}
                      >
                        <option value="">Select fee type</option>
                        <option value="Tuition Fee">Tuition Fee</option>
                        <option value="Exam Fee">Exam Fee</option>
                      </Select>
                    </label>
                    <label className="text-sm font-medium text-foreground">
                      Department
                      <Select
                        className="mt-1"
                        required
                        value={feeForm.department}
                        onChange={(e) => {
                          const next = { ...feeForm, department: e.target.value };
                          next.amount = calculateFeeAmount(next) ?? '';
                          setFeeForm(next);
                        }}
                      >
                        <option value="">Select department</option>
                        <option value="CSE">CSE</option>
                        <option value="IT">IT</option>
                        <option value="CIVIL">CIVIL</option>
                        <option value="EEE">EEE</option>
                        <option value="ECE">ECE</option>
                        <option value="MECH">MECH</option>
                      </Select>
                    </label>
                    {feeForm.feeType === 'Exam Fee' && (
                      <div>
                        <label htmlFor="fee-papers" className="block text-sm font-medium text-foreground">
                          Number of Papers
                        </label>
                        <input
                          id="fee-papers"
                          className="mt-1 w-full rounded-xl border border-control bg-surface p-3 text-sm focus:border-blue-500 focus:outline-none"
                          type="text"
                          required
                          value={feeForm.numberOfPapers}
                          onChange={(e) => {
                            const next = { ...feeForm, numberOfPapers: e.target.value };
                            next.amount = calculateFeeAmount(next) ?? '';
                            setFeeForm(next);
                          }}
                          placeholder=""
                        />
                        <p className="mt-1 text-xs text-muted">₹225 per paper</p>
                      </div>
                    )}
                    <label className="text-sm font-medium text-foreground">
                      Amount (₹)
                      <input
                        className="mt-1 w-full rounded-xl border border-control bg-surface p-3 text-sm focus:border-blue-500 focus:outline-none"
                        readOnly
                        value={feeForm.amount === '' ? '' : `₹${Number(feeForm.amount).toLocaleString('en-IN')}`}
                      />
                    </label>
                    <label className="text-sm font-medium text-foreground">
                      Due Date
                      <input
                        className="mt-1 w-full rounded-xl border border-control bg-surface p-3 text-sm focus:border-blue-500 focus:outline-none"
                        type="date"
                        min={feeDateFormat.format(Date.now())}
                        max="2099-12-31"
                        required
                        value={feeForm.dueDate}
                        onChange={(e) => {
                          const val = e.target.value;
                          const year = val.split('-')[0] ?? '';
                          if (year.length <= 4) setFeeForm((current) => ({ ...current, dueDate: val }));
                        }}
                      />
                    </label>
                    <div className="sm:col-span-2 lg:col-span-4">
                      <button
                        type="submit"
                        disabled={busy || feeStudentsStatus !== 'ready' || !isFeeFormValid(feeForm)}
                        className="water-bubble-btn bg-primary min-h-11 px-6 text-sm text-on-primary"
                      >
                        {busy ? 'Saving...' : 'Create Pending Fee'}
                      </button>
                      {feeStudents.length === 0 && feeStudentsStatus === 'ready' && (
                        <p className="mt-2 text-sm text-warning-text">Create a student record before adding a fee.</p>
                      )}
                    </div>
                  </form>
                )}

                {/* Fee Table with Pagination Toolbar */}
                {isAdmin && <div className="fee-pagination-toolbar">
                  <input
                    type="search"
                    placeholder="Search by student, fee type, or department…"
                    value={feeSearch}
                    onChange={(e) => { setFeeSearch(e.target.value); setFeePage(1); }}
                    className="min-w-0 flex-1 rounded-xl border border-control bg-surface p-2 text-sm focus:border-blue-500 focus:outline-none"
                    aria-label="Search fees"
                  />
                  <Select
                    value={feeStatusFilter}
                    onChange={(e) => { setFeeStatusFilter(e.target.value); setFeePage(1); }}
                    compact
                    aria-label="Filter by status"
                  >
                    <option value="">All statuses</option>
                    <option value="PENDING">Pending</option>
                    <option value="PAID">Paid</option>
                  </Select>
                  <label className="flex items-center gap-2 text-sm text-muted" htmlFor="fee-page-size">
                    <span className="sr-only">Rows per page</span>
                    Rows per page
                    <input
                      id="fee-page-size"
                      type="number"
                      min="1"
                      max="100"
                      step="1"
                      value={feePageSize}
                      onChange={(e) => handlePageSizeChange(e.target.value)}
                      onBlur={(e) => handlePageSizeChange(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handlePageSizeChange(e.target.value)}
                      className="w-20 rounded-xl border border-control bg-surface p-2 text-sm text-right focus:border-blue-500 focus:outline-none"
                      aria-label="Rows per page"
                    />
                  </label>
                  {feeTotal > 0 && (
                    <span className="range-info text-sm text-muted whitespace-nowrap">
                      {(feePage - 1) * feePageSize + 1}–{Math.min(feePage * feePageSize, feeTotal)} of {feeTotal}
                    </span>
                  )}
                </div>}

                {/* Fees Table */}
                <div className={`fee-table-card${isAdmin ? '' : ' fee-table-card--solo'}`} role="region" tabIndex={0} aria-label="Fee records table">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead className="border-b border-divider text-xs font-semibold uppercase text-muted">
                      <tr>
                        {['Student', 'Department', 'Fee', 'Amount', 'Due Date', 'Status', 'Paid On'].map((heading) => (
                          <th key={heading} className="whitespace-nowrap px-4 py-3.5">{heading}</th>
                        ))}
                        {isAdmin && <th className="whitespace-nowrap px-4 py-3.5">Action</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-divider">
                      {feeStatus === 'loading' && (
                        <tr>
                          <td colSpan={isAdmin ? 8 : 7} className="p-10 text-center text-muted">
                            <div className="mx-auto flex max-w-sm flex-col items-center justify-center">
                              <svg className="h-8 w-8 animate-spin text-muted/50 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                              </svg>
                              <p className="font-semibold text-foreground">Loading fee records…</p>
                            </div>
                          </td>
                        </tr>
                      )}
                      {feeStatus === 'error' && (
                        <tr>
                          <td colSpan={isAdmin ? 8 : 7} className="p-10 text-center text-muted">
                            <div className="mx-auto flex max-w-sm flex-col items-center justify-center">
                              <svg className="h-10 w-10 text-danger-text/50 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                              </svg>
                              <p className="font-semibold text-foreground">Failed to load fee records</p>
                              <button
                                type="button"
                                onClick={() => setFeePageRevision((v) => v + 1)}
                                className="mt-2 water-bubble-btn rounded-lg border border-divider px-3 py-1.5 text-xs font-medium hover:bg-raised cursor-pointer"
                              >
                                Retry
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                      {feeStatus === 'ready' && !fees.length && (
                        <tr>
                          <td colSpan={isAdmin ? 8 : 7} className="p-10 text-center text-muted">
                            <div className="mx-auto flex max-w-sm flex-col items-center justify-center">
                              <svg className="h-10 w-10 text-muted/50 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
                              </svg>
                              <p className="font-semibold text-foreground">No fee transactions found</p>
                              <p className="text-xs text-muted mt-1">There are no fee records matching your view.</p>
                            </div>
                          </td>
                        </tr>
                      )}
                      {feeStatus === 'ready' && fees.map((fee) => (
                        <tr key={fee.id}>
                          <td className="whitespace-nowrap px-4 py-3.5 font-medium text-foreground">{fee.studentName}</td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-muted">{fee.departmentName || '—'}</td>
                          <td className="px-4 py-3.5 text-foreground">{fee.description}</td>
                          <td className="whitespace-nowrap px-4 py-3.5 font-semibold text-foreground">
                            ₹{Number(fee.amount).toFixed(2)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-muted">{fee.dueDate}</td>
                          <td className="px-4 py-3.5">
                            <span className={`status-chip ${fee.status === 'PAID' ? 'status-chip--paid' : 'status-chip--pending'}`}>
                              {fee.status}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-muted">
                            {fee.paidAt ? new Date(fee.paidAt).toLocaleDateString() : '—'}
                          </td>
                          {isAdmin && (
                            <td className="whitespace-nowrap px-4 py-3.5">
                              <button
                                type="button"
                                onClick={() => changeFeeStatus(fee, fee.status === 'PAID' ? 'PENDING' : 'PAID')}
                                className="water-bubble-btn rounded-lg border border-divider px-3 py-1.5 text-xs font-medium hover:bg-raised cursor-pointer"
                              >
                                Mark {fee.status === 'PAID' ? 'pending' : 'paid'}
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Pagination Controls */}
                {isAdmin && feeStatus === 'ready' && feeTotalPages > 1 && (
                  <div className="fee-pagination-controls" role="navigation" aria-label="Fee ledger pagination">
                    <button
                      type="button"
                      className="page-btn prev-next-btn"
                      onClick={() => setFeePage((p) => Math.max(1, p - 1))}
                      disabled={feePage === 1}
                      aria-label="Previous page"
                    >
                      Previous
                    </button>
                    <div className="flex items-center gap-1" aria-label="Page numbers">
                      {renderPageNumbers().map((item, idx) => {
                        if (item.type === 'ellipsis') {
                          return <span key={idx} className="ellipsis" aria-hidden="true">…</span>;
                        }
                        if (item.type === 'button') {
                          return (
                            <button
                              key={idx}
                              type="button"
                              className={`page-btn ${item.current ? 'page-current' : ''}`}
                              onClick={() => setFeePage(item.page)}
                              aria-current={item.current ? 'page' : undefined}
                              aria-label={`Page ${item.label}`}
                            >
                              {item.label}
                            </button>
                          );
                        }
                        return null;
                      })}
                    </div>
                    <button
                      type="button"
                      className="page-btn prev-next-btn"
                      onClick={() => setFeePage((p) => Math.min(feeTotalPages, p + 1))}
                      disabled={feePage === feeTotalPages}
                      aria-label="Next page"
                    >
                      Next
                    </button>
                  </div>
                )}
              </section>

        {workspacePage.id === 'results' && (
          <section aria-labelledby="results-heading">
            <ResultsPanel students={students} profileStatus={studentStatus} canEdit={isAdmin} isAdmin={isAdmin} isStudent={isStudent}
              onEditSemester={(student, semester) => navigate('/issue-results', { state: { student, semester } })} />
          </section>
        )}
        {workspacePage.id === 'timetable' && (
          <Timetable isAdmin={canManageTimetable} isStudent={isStudent} />
        )}
        {workspacePage.id === 'attendance' && <Attendance role={role} />}
        {workspacePage.id === 'marks-entry' && !isStudent && <MarksEntry role={role} />}
        {workspacePage.id === 'issue-results' && (isAdmin || isHead) && <><IssueResults initialEdit={state} /><PromoteSemester isAdmin={isAdmin} /></>}
        {workspacePage.id === 'manage-staff' && (isAdmin || isHead) && <ManageStaff isAdmin={isAdmin} />}
        {workspacePage.id === 'hallticket-forum' && (
          <HallticketForum isAdmin={isAdmin} isStudent={isStudent} />
        )}
        {(workspacePage.id === 'material-notes' || workspacePage.id === 'material-pyq') && (
          <MaterialForum isAdmin={isAdmin} isStudent={isStudent} students={students}
            activeTab={workspacePage.id === 'material-notes' ? 'notes' : 'pyq'}
            onSwitchTab={(tab) => navigate(tab === 'notes' ? '/material-forum/notes' : '/material-forum/pyq')} />
        )}
    </RegistryShell>
  );
}

function studentRecords(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.items)) return data.items;
  return [];
}
