import { useEffect, useRef, useState } from 'react';
import { api } from './services/api';

const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];

function errorMessage(error, fallback) {
  const message = error?.response?.data?.message;
  return Array.isArray(message) ? message.join(' ') : message || fallback;
}

async function openBlob(url, { download, filename } = {}) {
  const { data } = await api.get(url, { responseType: 'blob' });
  const blobUrl = URL.createObjectURL(data);
  if (download) {
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename || 'hall-ticket.pdf';
    document.body.appendChild(link);
    link.click();
    link.remove();
  } else {
    window.open(blobUrl, '_blank', 'noopener');
  }
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
}

export default function HallticketForum({ isAdmin, isStudent }) {
  return (
    <div className="forum-page">
      <header className="forum-header">
        <h2 id="hallticket-forum-heading" tabIndex={-1}>Hallticket Forum</h2>
        <p>Configure exam sessions, issue hall tickets, and let students download their own.</p>
      </header>
      {isAdmin && <AdminHallticket />}
      {isStudent && <StudentHallticket />}
    </div>
  );
}

function StudentHallticket() {
  const [state, setState] = useState({ status: 'loading' });
  const [error, setError] = useState('');

  function load() {
    setState({ status: 'loading' });
    api.get('/hallticket/mine')
      .then(({ data }) => setState(data))
      .catch((e) => setState({ status: 'error', message: errorMessage(e, 'Could not load your hall ticket') }));
  }
  useEffect(load, []);

  function safeFilename(name) {
    return (name || 'Student').replace(/[^\w\s-]/g, '').replace(/\s+/g, '_').trim();
  }

  async function act(download) {
    setError('');
    const filename = download
      ? `${safeFilename(state.studentName)}_Hallticket_XYZ_University.pdf`
      : undefined;
    try { await openBlob(`/hallticket/${state.id}/file?mode=${download ? 'download' : 'read'}`, { download, filename }); }
    catch (e) { setError(errorMessage(e, 'Could not open your hall ticket')); }
  }

  if (state.status === 'loading') return <p className="forum-hint">Loading your hall ticket…</p>;
  if (state.status === 'error') return <p role="alert" className="forum-error">{state.message}</p>;
  if (state.status === 'missing-registration') {
    return <p className="forum-empty">Your registration number has not been assigned yet. Please contact the administration before your hall ticket can be issued.</p>;
  }
  if (state.status === 'tuition-pending') {
    return <p className="forum-empty">Your tuition fee has not been cleared yet. Please pay your tuition fee and confirm payment with the administration before proceeding.</p>;
  }
  if (state.status === 'exam-fee-pending') {
    return <p className="forum-empty">Your exam fee has not been cleared yet. Please pay your exam fee and confirm payment with the administration. Your hall ticket will be available once it is cleared.</p>;
  }
  if (state.status === 'results-pending') {
    return <p className="forum-empty">{state.message}</p>;
  }
  if (state.status === 'no-session') {
    return <p className="forum-empty">No exam session has been configured yet for your department and semester.</p>;
  }
  if (state.status === 'not-issued') {
    return <p className="forum-empty">Your hall ticket for <strong>{state.sessionName}</strong> has not been issued yet. Check back after the administration issues it.</p>;
  }
  return (
    <section className="forum-section" aria-label="Your hall ticket">
      <p>Hall ticket for <strong>{state.sessionName}</strong> — issued {new Date(state.issuedAt).toLocaleString()}</p>
      {!state.isOfficial && <p className="forum-draft-banner">This ticket uses a placeholder template and is not for official use yet.</p>}
      {error && <p role="alert" className="forum-error">{error}</p>}
      <div className="forum-paper-actions">
        <button type="button" onClick={() => act(false)}>Preview</button>
        <button type="button" onClick={() => act(true)}>Download</button>
      </div>
    </section>
  );
}

function AdminHallticket() {
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [sessions, setSessions] = useState([]);
  const [sessionsRevision, setSessionsRevision] = useState(0);
  const [selectedSessionId, setSelectedSessionId] = useState('');

  useEffect(() => {
    api.get('/hallticket/sessions').then(({ data }) => setSessions(data)).catch((e) => setError(errorMessage(e, 'Could not load exam sessions')));
  }, [sessionsRevision]);

  const selectedSession = sessions.find((s) => String(s.id) === selectedSessionId);

  return (
    <>
      {message && <p role="status" className="forum-notice">{message}</p>}
      {error && <p role="alert" className="forum-error">{error}</p>}
      <StudentSemesterManager setError={setError} setMessage={setMessage} />
      <ExamSessionManager
        sessions={sessions}
        selectedSessionId={selectedSessionId}
        onSelect={setSelectedSessionId}
        onCreated={() => setSessionsRevision((v) => v + 1)}
        setError={setError} setMessage={setMessage}
      />
      {selectedSession && (
        <SessionSubjects session={selectedSession} setError={setError} setMessage={setMessage} />
      )}
      {selectedSession && (
        <IssueTicket session={selectedSession} setError={setError} setMessage={setMessage} />
      )}
    </>
  );
}


function StudentSemesterManager({ setError, setMessage }) {
  const [search, setSearch] = useState('');
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const debounceRef = useRef(null);

  function doSearch(term) {
    if (!term.trim()) { setResults(null); return; }
    setSearching(true);
    api.get('/students', { params: { page: 1, limit: 20, search: term } })
      .then(({ data }) => setResults(Array.isArray(data?.data) ? data.data : []))
      .catch((e) => setError(errorMessage(e, 'Could not search students')))
      .finally(() => setSearching(false));
  }

  function handleChange(e) {
    const val = e.target.value;
    setSearch(val);
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => doSearch(val), 350);
  }

  async function saveSemester(student, value) {
    setBusyId(student.id); setError('');
    try {
      await api.patch(`/students/${student.id}`, { currentSemester: Number(value) });
      setResults((cur) => cur.map((s) => s.id === student.id ? { ...s, currentSemester: Number(value) } : s));
      setMessage(`Updated ${student.name}'s semester.`);
    } catch (e2) { setError(errorMessage(e2, 'Could not update semester')); }
    finally { setBusyId(null); }
  }

  return (
    <section className="forum-section" aria-label="Student semester">
      <h3>Student semester</h3>
      <p className="forum-hint">Material Forum and hall-ticket issuance both use a student&rsquo;s current semester. Type to find a student instantly.</p>
      <div className="ht-live-search">
        <input
          value={search}
          onChange={handleChange}
          placeholder="Search by name or registration number…"
          className="ht-live-input"
          aria-label="Search students"
          autoComplete="off"
        />
        {searching && (
          <svg className="ht-spin ht-search-spin" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
            <circle cx="12" cy="12" r="10" opacity=".25"/><path d="M12 2a10 10 0 0 1 10 10"/>
          </svg>
        )}
      </div>
      {results !== null && !searching && results.length === 0 && (
        <p className="forum-hint">No students found for &ldquo;{search}&rdquo;.</p>
      )}
      {results && results.length > 0 && (
        <ul className="forum-list ht-semester-list">
          {results.map((student) => (
            <li key={student.id} className="ht-semester-row">
              <div className="ht-semester-info">
                <span className="ht-semester-name">{student.name}</span>
                <span className="ht-semester-meta">{student.registrationNumber || 'no reg. no.'} · {student.department}</span>
              </div>
              <select
                className="ht-semester-select"
                defaultValue={student.currentSemester || 1}
                disabled={busyId === student.id}
                onChange={(e) => saveSemester(student, e.target.value)}
                aria-label={`Semester for ${student.name}`}
              >
                {SEMESTERS.map((n) => <option key={n} value={n}>Sem {n}</option>)}
              </select>
            </li>
          ))}
        </ul>
      )}
      {results === null && !search && (
        <p className="forum-hint">Start typing to search a student.</p>
      )}
    </section>
  );
}

function ExamSessionManager({ sessions, selectedSessionId, onSelect, onCreated, setError, setMessage }) {
  const [departments, setDepartments] = useState([]);
  const [name, setName] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [semester, setSemester] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.get('/hallticket/departments').then(({ data }) => setDepartments(data)).catch(() => {}); }, []);

  async function create(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/hallticket/sessions', { name: name.trim(), departmentId: Number(departmentId), semester: Number(semester) });
      setMessage('Exam session created.');
      setName(''); setDepartmentId(''); setSemester('');
      onCreated();
      onSelect(String(data.id));
    } catch (e2) { setError(errorMessage(e2, 'Could not create exam session')); }
    finally { setBusy(false); }
  }

  return (
    <section className="forum-section" aria-label="Exam sessions">
      <h3>Exam sessions</h3>
      <form className="forum-form" onSubmit={create}>
        <label>Session name<input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={150} placeholder="e.g. Nov 2026 Semester 4 CSE Exams" /></label>
        <label>Department
          <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} required>
            <option value="">Select department</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <label>Semester
          <select value={semester} onChange={(e) => setSemester(e.target.value)} required>
            <option value="">Select semester</option>
            {SEMESTERS.map((n) => <option key={n} value={n}>Semester {n}</option>)}
          </select>
        </label>
        <button type="submit" className="water-bubble-btn bg-primary" disabled={busy}>{busy ? 'Creating…' : 'Create session'}</button>
      </form>
      {sessions.length > 0 && (
        <ul className="forum-list">
          {sessions.map((s) => (
            <li key={s.id}>
              <span className="forum-list-title">{s.name} · {s.departmentName} · Semester {s.semester} · {s.subjectCount} subject(s)</span>
              <span className="forum-list-actions">
                <button type="button" onClick={() => onSelect(String(s.id))} aria-current={String(s.id) === selectedSessionId ? 'true' : undefined}>
                  {String(s.id) === selectedSessionId ? 'Selected' : 'Manage'}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SessionSubjects({ session, setError }) {
  const [schedule, setSchedule] = useState(null);

  useEffect(() => {
    setSchedule(null);
    api.get(`/hallticket/sessions/${session.id}/subjects`)
      .then(({ data }) => setSchedule(data))
      .catch((e) => { setError(errorMessage(e, 'Could not load the exam schedule')); setSchedule([]); });
  }, [session.id]);

  return (
    <section className="forum-section" aria-label="Exam schedule">
      <h3>Exam schedule for {session.name}</h3>
      <p className="forum-hint">Pulled automatically from the exam timetable for this department and semester — nothing to enter here.</p>
      {schedule === null && <p className="forum-hint">Loading…</p>}
      {schedule?.length === 0 && (
        <p className="forum-empty">No exam timetable entries were found for this department and semester yet. Add them to the exam timetable before issuing tickets.</p>
      )}
      {schedule && schedule.length > 0 && (
        <ul className="forum-list">
          {schedule.map((m) => (
            <li key={m.subjectId}>
              <span className="forum-list-title">{m.code} — {m.name} · {m.examDate} {m.examTime ? `· ${m.examTime}` : ''}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function IssueTicket({ session, setError, setMessage }) {
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [studentId, setStudentId] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastIssued, setLastIssued] = useState(null);

  useEffect(() => {
    setStudentId('');
    setLoading(true);
    api.get('/hallticket/students', { params: { departmentId: session.departmentId, semester: session.semester } })
      .then(({ data }) => { setStudents(data); setLoading(false); })
      .catch((e) => { setError(errorMessage(e, 'Could not load students for this session')); setLoading(false); });
  }, [session.id]);

  async function preview() {
    if (!studentId) return;
    setError('');
    try {
      const { data } = await api.get('/hallticket/preview', { params: { sessionId: session.id, studentId }, responseType: 'blob' });
      const url = URL.createObjectURL(data);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e2) { setError(errorMessage(e2, 'Could not preview this hall ticket')); }
  }

  const selectedStudent = students.find((s) => String(s.id) === studentId);
  const hasSubjects = Number(session.subjectCount) > 0;
  const hasRegistrationNumber = Boolean(selectedStudent?.registrationNumber);
  const issueBlockedReason = !studentId ? null
    : !hasSubjects ? 'Add at least one subject with an exam date before issuing.'
    : !hasRegistrationNumber ? 'This student has no registration number assigned yet.'
    : null;

  async function issue() {
    if (!studentId || issueBlockedReason) return;
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/hallticket/issue', { sessionId: session.id, studentId: Number(studentId) });
      setLastIssued({ studentId, ...data });
      setMessage('Hall ticket issued.');
    } catch (e2) { setError(errorMessage(e2, 'Could not issue this hall ticket')); }
    finally { setBusy(false); }
  }

  return (
    <section className="forum-section" aria-label="Issue hall ticket">
      <h3>Issue a hall ticket</h3>
      {!loading && !students.length && (
        <p className="forum-hint">No students found for this department and semester. Set a student&rsquo;s semester in the section above first.</p>
      )}
      <HtStudentCombobox students={students} loading={loading} value={studentId} onChange={setStudentId} />
      {issueBlockedReason && <p className="forum-draft-banner">{issueBlockedReason}</p>}
      <div className="forum-paper-actions">
        <button type="button" onClick={preview} disabled={!studentId}>Preview</button>
        <button type="button" className="water-bubble-btn bg-primary" onClick={issue} disabled={!studentId || busy || Boolean(issueBlockedReason)}>
          {busy ? 'Issuing…' : 'Issue ticket'}
        </button>
      </div>
      {lastIssued && String(lastIssued.studentId) === studentId && (
        <p className="forum-notice">Issued at {new Date(lastIssued.issuedAt).toLocaleString()}{!lastIssued.isOfficial && ' (placeholder template)'}.</p>
      )}
    </section>
  );
}

function HtStudentCombobox({ students, loading, value, onChange, placeholder = 'Search or pick a student…' }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);

  const selected = students.find((s) => String(s.id) === String(value));
  const q = query.trim().toLowerCase();
  const matches = q
    ? students.filter((s) =>
        (s.name || '').toLowerCase().includes(q) ||
        (s.registrationNumber || '').toLowerCase().includes(q)
      )
    : students;

  function choose(s) {
    onChange(String(s.id));
    setQuery('');
    setOpen(false);
    setActiveIndex(0);
  }

  function handleKeyDown(e) {
    if (e.key === 'Escape') { setOpen(false); setQuery(''); }
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) { setOpen(true); setActiveIndex(0); }
      else setActiveIndex((i) => Math.min(i + 1, matches.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && open && matches[activeIndex]) {
      e.preventDefault();
      choose(matches[activeIndex]);
    }
  }

  const displayValue = open ? query
    : selected ? `${selected.name}${selected.registrationNumber ? '  ·  ' + selected.registrationNumber : ''}`
    : '';

  return (
    <div
      className="ht-combobox"
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) { setOpen(false); setQuery(''); } }}
    >
      <div
        className="ht-combobox-trigger"
        onClick={() => { if (!open && !loading) { setOpen(true); setQuery(''); setActiveIndex(0); inputRef.current?.focus(); } }}
      >
        <input
          ref={inputRef}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          className="ht-combobox-input"
          placeholder={loading ? 'Loading students…' : placeholder}
          autoComplete="off"
          disabled={loading}
          value={displayValue}
          onFocus={() => { if (!loading) { setOpen(true); setQuery(''); setActiveIndex(0); } }}
          onChange={(e) => { setQuery(e.target.value); setActiveIndex(0); setOpen(true); onChange(''); }}
          onKeyDown={handleKeyDown}
        />
        <span className="ht-combobox-icon" aria-hidden="true">
          {loading
            ? <svg className="ht-spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10" opacity=".25"/><path d="M12 2a10 10 0 0 1 10 10"/></svg>
            : <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="m5 7 5 5 5-5"/></svg>
          }
        </span>
      </div>
      {open && !loading && (
        <div role="listbox" className="ht-combobox-list">
          {matches.length === 0 && <p className="ht-combobox-empty">No students match</p>}
          {matches.map((s, i) => (
            <div
              key={s.id}
              role="option"
              aria-selected={String(value) === String(s.id)}
              className={`ht-combobox-option${i === activeIndex ? ' ht-active' : ''}${String(value) === String(s.id) ? ' ht-selected' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActiveIndex(i)}
              onClick={() => choose(s)}
            >
              <span className="ht-combo-name">{s.name}</span>
              <span className="ht-combo-reg">{s.registrationNumber || 'no reg. no.'}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
