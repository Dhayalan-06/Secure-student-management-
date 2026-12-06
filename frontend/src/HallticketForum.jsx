import { useEffect, useRef, useState } from 'react';
import { api } from './services/api';
import CtaButton from './CtaButton';
import Select from './Select.jsx';
import './academics.css';

const RULE_LABELS = { attendance: 'Attendance', fees: 'Fees', results: 'Previous results' };

/** The eligibility engine's verdict, rule by rule, as the server computed it. */
export function EligibilityCard({ eligibility }) {
  if (!eligibility?.checks?.length) return null;
  return (
    <section className={`ac-callout ${eligibility.eligible ? 'ok' : 'warn'}`} aria-label="Hall ticket eligibility">
      <p><strong>{eligibility.eligible ? 'You are eligible for your hall ticket.' : 'You are not eligible for your hall ticket yet.'}</strong></p>
      <ul className="ac-eligibility">
        {eligibility.checks.map((check) => (
          <li key={check.rule}>
            <span className={`ac-badge ${check.ok ? 'ok' : 'bad'}`}>{check.ok ? 'OK' : 'Blocked'}</span>
            <span><strong>{RULE_LABELS[check.rule] ?? check.rule}:</strong> {check.message}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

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
  if (['fee-pending', 'attendance-shortage', 'results-pending', 'tuition-pending', 'exam-fee-pending'].includes(state.status)) {
    return state.eligibility
      ? <EligibilityCard eligibility={state.eligibility} />
      : <p className="forum-empty">{state.message || 'Your hall ticket is locked until the pending requirements are cleared.'}</p>;
  }
  if (state.status === 'no-session') {
    return <><EligibilityCard eligibility={state.eligibility} /><p className="forum-empty">No exam session has been configured yet for your department and semester.</p></>;
  }
  if (state.status === 'not-issued') {
    return <><EligibilityCard eligibility={state.eligibility} /><p className="forum-empty">Your hall ticket for <strong>{state.sessionName}</strong> has not been issued yet. Check back after the administration issues it.</p></>;
  }
  if (state.status !== 'issued') {
    return <p className="forum-empty">Your hall ticket is not available yet.</p>;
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

  return (
    <>
      {message && <p role="status" className="forum-notice">{message}</p>}
      {error && <p role="alert" className="forum-error">{error}</p>}
      <BatchIssuePanel setError={setError} setMessage={setMessage} />
    </>
  );
}


function BatchIssuePanel({ setError, setMessage }) {
  const [departments, setDepartments] = useState([]);
  const [deptId, setDeptId] = useState('');
  const [semester, setSemester] = useState('');
  const [search, setSearch] = useState('');
  const [students, setStudents] = useState([]);
  const [studentsStatus, setStudentsStatus] = useState('idle'); // idle | loading | ready | error
  const [studentsError, setStudentsError] = useState('');
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [skipOpen, setSkipOpen] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [loadErrors, setLoadErrors] = useState({ departments: '', sessions: '' });
  const debounceRef = useRef(null);

  function loadDepartments() {
    setLoadErrors((e) => ({ ...e, departments: '' }));
    api.get('/hallticket/departments')
      .then(({ data }) => setDepartments(Array.isArray(data) ? data : []))
      .catch((e) => setLoadErrors((prev) => ({ ...prev, departments: errorMessage(e, 'Could not load departments.') })));
  }
  function loadSessions() {
    setLoadErrors((e) => ({ ...e, sessions: '' }));
    api.get('/hallticket/sessions')
      .then(({ data }) => setSessions(Array.isArray(data) ? data : []))
      .catch((e) => setLoadErrors((prev) => ({ ...prev, sessions: errorMessage(e, 'Could not load past exam batches.') })));
  }
  useEffect(() => { loadDepartments(); loadSessions(); }, []);

  function fetchStudents(dept, sem, q) {
    if (!dept || !sem) { setStudents([]); setStudentsStatus('idle'); setStudentsError(''); return; }
    setStudentsStatus('loading');
    setStudentsError('');
    const params = { departmentId: dept, semester: sem };
    if (q) params.search = q;
    api.get('/hallticket/students', { params })
      .then(({ data }) => { setStudents(Array.isArray(data) ? data : []); setStudentsStatus('ready'); })
      .catch((e) => { setStudentsStatus('error'); setStudentsError(errorMessage(e, 'Could not load students.')); });
  }

  // Auto-load on scope change
  useEffect(() => {
    setSearch('');
    setSelectedIds(new Set());
    setResult(null);
    fetchStudents(deptId, semester, '');
  }, [deptId, semester]);

  function handleSearch(val) {
    setSearch(val);
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => fetchStudents(deptId, semester, val.trim()), 300);
  }

  const allChecked = students.length > 0 && students.every((s) => selectedIds.has(s.id));

  function toggleAll() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allChecked) students.forEach((s) => next.delete(s.id));
      else students.forEach((s) => next.add(s.id));
      return next;
    });
  }
  function toggleOne(id) {
    setSelectedIds((prev) => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next; });
  }

  async function handleIssue(e) {
    e.preventDefault();
    if (!deptId || !semester || !selectedIds.size) return;
    setBusy(true); setError(''); setResult(null); setMessage(''); setSkipOpen(false);
    try {
      const { data } = await api.post('/hallticket/batch-issue', {
        departmentId: Number(deptId),
        semester: Number(semester),
        studentIds: [...selectedIds],
      });
      setResult(data);
      setMessage(`Issued ${data.issued} hall ticket${data.issued !== 1 ? 's' : ''} as "${data.sessionName}".`);
      setSelectedIds(new Set());
      loadSessions();
    } catch (e2) {
      setError(errorMessage(e2, 'Could not issue hall tickets'));
    } finally {
      setBusy(false);
    }
  }

  const deptName = departments.find((d) => String(d.id) === deptId)?.name ?? '';

  return (
    <>
      <section className="forum-section" aria-label="Issue hall tickets">
        <h3>Issue Hall Tickets</h3>
        <p className="forum-hint">Select a department and semester — students load automatically. Tick who to include, then issue.</p>
        {loadErrors.departments && (
          <p role="alert" className="forum-error">{loadErrors.departments}{' '}
            <button type="button" className="forum-link-btn" onClick={loadDepartments}>Try again</button></p>
        )}
        <form className="forum-form" onSubmit={handleIssue}>
          <label>Department
            <Select value={deptId} onChange={(e) => setDeptId(e.target.value)} required>
              <option value="">Select department</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </label>
          <label>Semester
            <Select value={semester} onChange={(e) => setSemester(e.target.value)} required>
              <option value="">Select semester</option>
              {SEMESTERS.map((n) => <option key={n} value={n}>Semester {n}</option>)}
            </Select>
          </label>

          {deptId && semester && (
            <div className="ht-picker" style={{ gridColumn: '1 / -1' }}>
              {/* Search bar */}
              <div className="ht-live-search" style={{ marginBottom: '0.5rem' }}>
                <input
                  value={search}
                  onChange={(e) => handleSearch(e.target.value)}
                  placeholder="Search by name or registration number…"
                  className="ht-live-input"
                  autoComplete="off"
                  aria-label="Filter students"
                />
                {studentsStatus === 'loading' && (
                  <svg className="ht-spin ht-search-spin" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" opacity=".25"/><path d="M12 2a10 10 0 0 1 10 10"/>
                  </svg>
                )}
              </div>

              {studentsStatus === 'error' && (
                <p role="alert" className="forum-error">{studentsError}{' '}
                  <button type="button" className="forum-link-btn" onClick={() => fetchStudents(deptId, semester, search.trim())}>Try again</button></p>
              )}

              {/* Student table */}
              {studentsStatus === 'ready' && students.length === 0 && (
                <p className="forum-hint">
                  {search.trim() ? `No students match "${search}" in ${deptName} Sem ${semester}.` : `No students found for ${deptName} Sem ${semester}.`}
                </p>
              )}
              {studentsStatus === 'ready' && students.length > 0 && (
                <div className="ht-student-table-wrap">
                  <table className="ht-student-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Reg. No.</th>
                        <th style={{ width: 90 }}>
                          <button type="button" className="forum-link-btn" onClick={toggleAll}>
                            {allChecked ? 'Remove all' : 'Add all'}
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {students.map((s) => {
                        const added = selectedIds.has(s.id);
                        return (
                          <tr key={s.id} className={added ? 'ht-row-selected' : ''}>
                            <td>{s.name}</td>
                            <td className="ht-semester-meta">{s.registrationNumber || '—'}</td>
                            <td>
                              {added ? (
                                <button type="button" className="ht-remove-btn" onClick={() => toggleOne(s.id)} aria-label={`Remove ${s.name}`}>
                                  <svg width="11" height="11" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16"/></svg>
                                  Remove
                                </button>
                              ) : (
                                <button type="button" className="ht-add-btn" onClick={() => toggleOne(s.id)} aria-label={`Add ${s.name}`}>
                                  <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="M10 4v12M4 10h12"/></svg>
                                  Add
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <p className="forum-hint" style={{ marginTop: '0.4rem' }}>
                    {selectedIds.size} of {students.length} selected{search.trim() ? ' (filtered view)' : ''}
                  </p>
                </div>
              )}
            </div>
          )}

          <CtaButton type="submit" className="ht-issue-btn" disabled={busy || !deptId || !semester || !selectedIds.size}>
            {busy ? 'Issuing…' : `Issue ${selectedIds.size > 0 ? selectedIds.size + ' ' : ''}Hallticket${selectedIds.size !== 1 ? 's' : ''}`}
          </CtaButton>
        </form>

        {result && (
          <div className="forum-notice">
            <span>✓ {result.issued} issued as &ldquo;{result.sessionName}&rdquo;</span>
            {result.skipped.length > 0 && (
              <>
                <span> · {result.skipped.length} skipped</span>
                <button type="button" className="forum-link-btn" onClick={() => setSkipOpen((v) => !v)}>
                  {skipOpen ? 'hide' : 'show reasons'}
                </button>
                {skipOpen && (
                  <ul className="forum-skip-list">
                    {result.skipped.map((s, i) => (
                      <li key={i}><strong>{s.name}</strong> — {s.reason}</li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        )}
      </section>

      {loadErrors.sessions && (
        <section className="forum-section" aria-label="Past batches">
          <p role="alert" className="forum-error">{loadErrors.sessions}{' '}
            <button type="button" className="forum-link-btn" onClick={loadSessions}>Try again</button></p>
        </section>
      )}
      {sessions.length > 0 && (
        <section className="forum-section" aria-label="Past batches">
          <h3>Past batches</h3>
          <ul className="forum-list">
            {sessions.map((s) => (
              <li key={s.id}>
                <span className="forum-list-title">{s.name} · {s.subjectCount} subject{Number(s.subjectCount) !== 1 ? 's' : ''}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}



