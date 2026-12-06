import { useEffect, useMemo, useState } from 'react';
import { api } from './services/api';
import Select from './Select.jsx';
import { errorMessage } from './ManageStaff';
import './academics.css';

const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];
const PERIODS = [1, 2, 3, 4, 5, 6, 7, 8];
const istDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
export const todayIST = () => istDate.format(new Date());

export const STANDING = {
  eligible: { tone: 'ok', label: 'Eligible' },
  condoned: { tone: 'ok', label: 'Condoned (medical certificate)' },
  condonation: { tone: 'warn', label: 'Condonation — medical certificate needed' },
  shortage: { tone: 'bad', label: 'Shortage — not eligible' },
  'no-classes': { tone: 'info', label: 'No classes marked yet' },
};

export function StandingBadge({ standing }) {
  const info = STANDING[standing] ?? STANDING['no-classes'];
  return <span className={`ac-badge ${info.tone}`}>{info.label}</span>;
}

const pct = (value) => (value === null || value === undefined ? '—' : `${value}%`);

function Bar({ value }) {
  return <div className="ac-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, Math.max(0, value ?? 0))}%` }} /></div>;
}

async function openFile(url) {
  const { data } = await api.get(url, { responseType: 'blob' });
  const blobUrl = URL.createObjectURL(data);
  window.open(blobUrl, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
}

/**
 * Student attendance. Staff mark their assigned subjects (same day only), department heads
 * correct their department on any past day, the admin can change anything. Students see only
 * their own record. Every rule is enforced by the server; this page mirrors it.
 * @param {{ role: string }} props role in upper case, e.g. 'STAFF'
 */
export default function Attendance({ role }) {
  const isAdmin = role === 'ADMIN';
  const isHead = role === 'DEPARTMENT_HEAD';
  const tabs = useMemo(() => [
    { id: 'mark', label: 'Mark attendance' },
    { id: 'report', label: 'Class report' },
    ...(isAdmin || isHead ? [{ id: 'certificates', label: 'Medical certificates' }] : []),
    ...(isAdmin ? [{ id: 'rules', label: 'College rules' }] : []),
  ], [isAdmin, isHead]);
  const [tab, setTab] = useState('mark');

  if (role === 'STUDENT') return <StudentAttendance />;
  return (
    <div className="forum-page">
      <header className="forum-header">
        <h2 id="attendance-heading" tabIndex={-1}>Attendance</h2>
        <p>{isAdmin
          ? 'Mark or correct any class, review medical certificates and set the attendance rules.'
          : isHead
            ? 'Mark or correct attendance for your department on any past day, and review medical certificates.'
            : 'Mark attendance for your assigned subjects. You can change an entry only on the class day.'}</p>
      </header>
      <div className="ac-tabs" role="tablist" aria-label="Attendance sections">
        {tabs.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)}>{item.label}</button>
        ))}
      </div>
      {tab === 'mark' && <MarkAttendance isAdmin={isAdmin} />}
      {tab === 'report' && <ClassReport isAdmin={isAdmin} isHead={isHead} />}
      {tab === 'certificates' && <CertificateReview />}
      {tab === 'rules' && <CollegeRules />}
    </div>
  );
}

function useDepartments(enabled) {
  const [departments, setDepartments] = useState([]);
  useEffect(() => {
    if (!enabled) return;
    api.get('/results/departments').then(({ data }) => setDepartments(Array.isArray(data) ? data : [])).catch(() => setDepartments([]));
  }, [enabled]);
  return departments;
}

function useSubjects(departmentId, semester) {
  const [subjects, setSubjects] = useState({ status: 'loading', rows: [] });
  useEffect(() => {
    const controller = new AbortController();
    setSubjects((current) => ({ ...current, status: 'loading' }));
    api.get('/attendance/subjects', { params: { departmentId: departmentId || undefined, semester: semester || undefined }, signal: controller.signal })
      .then(({ data }) => setSubjects({ status: 'ready', rows: Array.isArray(data) ? data : [] }))
      .catch((e) => { if (!controller.signal.aborted) setSubjects({ status: 'error', rows: [], message: errorMessage(e, 'Could not load subjects.') }); });
    return () => controller.abort();
  }, [departmentId, semester]);
  return subjects;
}

function SubjectPicker({ isAdmin, value, onChange, departmentId, setDepartmentId, semester, setSemester }) {
  const departments = useDepartments(isAdmin);
  const subjects = useSubjects(departmentId, semester);
  return (
    <>
      {isAdmin && (
        <label>Department
          <Select value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); onChange(''); }}>
            <option value="">All departments</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </label>
      )}
      <label>Semester
        <Select value={semester} onChange={(e) => { setSemester(e.target.value); onChange(''); }}>
          <option value="">All semesters</option>
          {SEMESTERS.map((n) => <option key={n} value={n}>Semester {n}</option>)}
        </Select>
      </label>
      <label>Subject
        <Select value={value} onChange={(e) => onChange(e.target.value)} disabled={subjects.status !== 'ready' || !subjects.rows.length}>
          <option value="" disabled>{subjects.status === 'loading' ? 'Loading…' : subjects.rows.length ? 'Select subject' : 'No subjects assigned'}</option>
          {subjects.rows.map((s) => <option key={s.id} value={s.id}>{`${s.name} · ${s.departmentName} · Sem ${s.semester}`}</option>)}
        </Select>
      </label>
      {subjects.status === 'error' && <p role="alert" className="forum-error">{subjects.message}</p>}
    </>
  );
}

function MarkAttendance({ isAdmin }) {
  const [departmentId, setDepartmentId] = useState('');
  const [semester, setSemester] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [date, setDate] = useState(todayIST());
  const [period, setPeriod] = useState('1');
  const [roster, setRoster] = useState({ status: 'idle' });
  const [statuses, setStatuses] = useState({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  // A new class period clears old messages; reloading after a save keeps the confirmation.
  useEffect(() => { setNotice(''); setError(''); }, [subjectId, date, period]);

  useEffect(() => {
    if (!subjectId || !date) { setRoster({ status: 'idle' }); return; }
    const controller = new AbortController();
    setRoster({ status: 'loading' });
    api.get('/attendance/roster', { params: { subjectId, date, period }, signal: controller.signal })
      .then(({ data }) => {
        setRoster({ status: 'ready', ...data });
        setStatuses(Object.fromEntries(data.students.map((s) => [s.studentId, s.status ?? ''])));
      })
      .catch((e) => { if (!controller.signal.aborted) setRoster({ status: 'error', message: errorMessage(e, 'Could not load the class list.') }); });
    return () => controller.abort();
  }, [subjectId, date, period, revision]);

  const students = roster.students ?? [];
  const marked = students.filter((s) => statuses[s.studentId]).length;
  const present = students.filter((s) => statuses[s.studentId] === 'present').length;
  const complete = students.length > 0 && marked === students.length;

  function setAll(status) { setStatuses(Object.fromEntries(students.map((s) => [s.studentId, status]))); }

  async function save() {
    setBusy(true); setError(''); setNotice('');
    try {
      const records = students.map((s) => ({ studentId: s.studentId, status: statuses[s.studentId] }));
      const { data } = await api.post('/attendance/mark', { subjectId: Number(subjectId), attendanceDate: date, periodNo: Number(period), records });
      setNotice(`${data.updated ? 'Updated' : 'Saved'} period ${data.periodNo} on ${data.attendanceDate}: ${data.present} present, ${data.absent} absent.`);
      setRevision((n) => n + 1);
    } catch (e) {
      setError(errorMessage(e, 'Could not save attendance.'));
    } finally { setBusy(false); }
  }

  return (
    <section className="forum-section" aria-labelledby="mark-title">
      <h3 id="mark-title">Mark a class period</h3>
      <div className="forum-form ac-grid">
        <SubjectPicker isAdmin={isAdmin} value={subjectId} onChange={setSubjectId}
          departmentId={departmentId} setDepartmentId={setDepartmentId} semester={semester} setSemester={setSemester} />
        <label>Date<input type="date" value={date} max={todayIST()} onChange={(e) => setDate(e.target.value)} required /></label>
        <label>Period
          <Select value={period} onChange={(e) => setPeriod(e.target.value)}>
            {PERIODS.map((n) => <option key={n} value={n}>Period {n}</option>)}
          </Select>
        </label>
      </div>

      {roster.status === 'idle' && <p className="forum-hint">Choose a subject, date and period to load the class list.</p>}
      {roster.status === 'loading' && <p className="forum-hint" role="status">Loading the class list…</p>}
      {roster.status === 'error' && <p role="alert" className="forum-error">{roster.message}</p>}
      {roster.status === 'ready' && (
        <>
          {roster.session && <p className="forum-hint">Already marked — last changed by {roster.session.lastChangedBy ?? 'staff'} on {new Date(roster.session.updatedAt).toLocaleString('en-IN')}. Saving replaces it.</p>}
          {!roster.canSave && <div className="ac-callout warn" role="status"><p>{roster.lockReason}</p></div>}
          {!students.length ? <p className="forum-empty">No students are enrolled in this class yet.</p> : (
            <>
              <div className="ac-section-head" style={{ marginTop: '1rem' }}>
                <p className="ac-muted" aria-live="polite">{marked} of {students.length} marked · {present} present · {marked - present} absent</p>
                <div className="ac-actions">
                  <button type="button" disabled={!roster.canSave} onClick={() => setAll('present')}>All present</button>
                  <button type="button" disabled={!roster.canSave} onClick={() => setAll('absent')}>All absent</button>
                </div>
              </div>
              <div className="ac-table-wrap"><table className="ac-table">
                <caption className="sr-only">Class list for the selected period</caption>
                <thead><tr><th scope="col">Reg. no.</th><th scope="col">Name</th><th scope="col">Status</th></tr></thead>
                <tbody>{students.map((s) => (
                  <tr key={s.studentId}>
                    <td>{s.registrationNumber ?? '—'}</td>
                    <th scope="row">{s.name}</th>
                    <td>
                      <div className="ac-toggle" role="group" aria-label={`Attendance for ${s.name}`}>
                        {['present', 'absent'].map((status) => (
                          <button key={status} type="button" className={status} aria-pressed={statuses[s.studentId] === status} disabled={!roster.canSave}
                            onClick={() => setStatuses((current) => ({ ...current, [s.studentId]: status }))}>
                            {status === 'present' ? 'Present' : 'Absent'}
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}</tbody>
              </table></div>
              <div className="ac-sticky-actions">
                <button type="button" className="ac-primary" disabled={!roster.canSave || !complete || busy} onClick={save}>
                  {busy ? 'Saving…' : roster.session ? 'Update attendance' : 'Save attendance'}
                </button>
                {!complete && <span className="ac-muted">Mark every student before saving.</span>}
              </div>
            </>
          )}
        </>
      )}
      {error && <p role="alert" className="forum-error">{error}</p>}
      {notice && <p role="status" className="forum-notice">{notice}</p>}
      {subjectId && <RecentSessions subjectId={subjectId} revision={revision} onPick={(row) => { setDate(row.attendanceDate); setPeriod(String(row.periodNo)); }} />}
    </section>
  );
}

function RecentSessions({ subjectId, revision, onPick }) {
  const [rows, setRows] = useState([]);
  useEffect(() => {
    api.get('/attendance/sessions', { params: { subjectId } }).then(({ data }) => setRows(Array.isArray(data) ? data : [])).catch(() => setRows([]));
  }, [subjectId, revision]);
  if (!rows.length) return null;
  return (
    <details className="ac-callout">
      <summary>Marked periods for this subject ({rows.length})</summary>
      <div className="ac-table-wrap" style={{ marginTop: '0.75rem' }}><table className="ac-table">
        <thead><tr><th scope="col">Date</th><th scope="col">Period</th><th scope="col">Present</th><th scope="col">Last changed by</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
        <tbody>{rows.map((row) => (
          <tr key={row.id}>
            <td>{row.attendanceDate}</td><td>{row.periodNo}</td><td>{row.present} / {row.total}</td><td>{row.lastChangedBy ?? '—'}</td>
            <td><button type="button" onClick={() => onPick(row)}>Open</button></td>
          </tr>
        ))}</tbody>
      </table></div>
    </details>
  );
}

function ClassReport({ isAdmin, isHead }) {
  const canSeeClass = isAdmin || isHead;
  const [mode, setMode] = useState(canSeeClass ? 'class' : 'subject');
  const [departmentId, setDepartmentId] = useState('');
  const [semester, setSemester] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [report, setReport] = useState({ status: 'idle' });
  const departments = useDepartments(isAdmin);

  const ready = mode === 'subject' ? Boolean(subjectId) : Boolean(semester) && (!isAdmin || Boolean(departmentId));
  useEffect(() => {
    if (!ready) { setReport({ status: 'idle' }); return; }
    const controller = new AbortController();
    setReport({ status: 'loading' });
    const params = mode === 'subject' ? { subjectId } : { semester, departmentId: isAdmin ? departmentId : undefined };
    api.get('/attendance/report', { params, signal: controller.signal })
      .then(({ data }) => setReport({ status: 'ready', ...data }))
      .catch((e) => { if (!controller.signal.aborted) setReport({ status: 'error', message: errorMessage(e, 'Could not load the report.') }); });
    return () => controller.abort();
  }, [ready, mode, subjectId, semester, departmentId, isAdmin]);

  return (
    <section className="forum-section" aria-labelledby="report-title">
      <h3 id="report-title">Class report</h3>
      <div className="forum-form ac-grid">
        {canSeeClass && (
          <label>Report for
            <Select value={mode} onChange={(e) => { setMode(e.target.value); setSubjectId(''); }}>
              <option value="class">Whole class (all subjects)</option>
              <option value="subject">One subject</option>
            </Select>
          </label>
        )}
        {mode === 'subject' ? (
          <SubjectPicker isAdmin={isAdmin} value={subjectId} onChange={setSubjectId}
            departmentId={departmentId} setDepartmentId={setDepartmentId} semester={semester} setSemester={setSemester} />
        ) : (
          <>
            {isAdmin && (
              <label>Department
                <Select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
                  <option value="" disabled>Select department</option>
                  {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </Select>
              </label>
            )}
            <label>Semester
              <Select value={semester} onChange={(e) => setSemester(e.target.value)}>
                <option value="" disabled>Select semester</option>
                {SEMESTERS.map((n) => <option key={n} value={n}>Semester {n}</option>)}
              </Select>
            </label>
          </>
        )}
      </div>
      {report.status === 'idle' && <p className="forum-hint">Choose a class to see the attendance of every student.</p>}
      {report.status === 'loading' && <p className="forum-hint" role="status">Loading the report…</p>}
      {report.status === 'error' && <p role="alert" className="forum-error">{report.message}</p>}
      {report.status === 'ready' && (
        <>
          <dl className="ac-stats" style={{ marginTop: '1rem' }}>
            <div><dt>Periods marked</dt><dd>{report.sessions}</dd></div>
            <div><dt>Eligible</dt><dd>{report.summary.eligible + report.summary.condoned}</dd></div>
            <div><dt>Condonation</dt><dd>{report.summary.condonation}</dd></div>
            <div><dt>Shortage</dt><dd>{report.summary.shortage}</dd></div>
          </dl>
          <p className="ac-muted">Minimum {report.settings.minimumAttendance}% · condonation with a medical certificate from {report.settings.condonationMinimum}% · percentage = present ÷ marked periods.</p>
          {!report.students.length ? <p className="forum-empty">No students in this class.</p> : (
            <div className="ac-table-wrap"><table className="ac-table">
              <caption className="sr-only">Attendance by student</caption>
              <thead><tr><th scope="col">Reg. no.</th><th scope="col">Name</th><th scope="col">Present / marked</th><th scope="col">%</th><th scope="col">Standing</th><th scope="col">Classes needed</th></tr></thead>
              <tbody>{report.students.map((s) => (
                <tr key={s.studentId}>
                  <td>{s.registrationNumber ?? '—'}</td>
                  <th scope="row">{s.name}</th>
                  <td>{s.present} / {s.total}</td>
                  <td><div className="ac-check"><Bar value={s.percentage} /> {pct(s.percentage)}</div></td>
                  <td><StandingBadge standing={s.standing} /></td>
                  <td>{s.classesNeeded > 0 ? s.classesNeeded : '—'}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </>
      )}
    </section>
  );
}

function CertificateReview() {
  const [status, setStatus] = useState('pending');
  const [list, setList] = useState({ status: 'loading', rows: [] });
  const [notes, setNotes] = useState({});
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setList((current) => ({ ...current, status: 'loading' }));
    api.get('/attendance/condonations', { params: { status: status || undefined } })
      .then(({ data }) => setList({ status: 'ready', rows: Array.isArray(data) ? data : [] }))
      .catch((e) => setList({ status: 'error', rows: [], message: errorMessage(e, 'Could not load certificates.') }));
  }, [status, revision]);

  async function review(row, decision) {
    setBusy(true); setError(''); setNotice('');
    try {
      await api.patch(`/attendance/condonations/${row.id}`, { status: decision, note: notes[row.id] || undefined });
      setNotice(`${row.studentName}'s certificate was ${decision}.`);
      setRevision((n) => n + 1);
    } catch (e) {
      setError(errorMessage(e, 'Could not save the review.'));
    } finally { setBusy(false); }
  }

  return (
    <section className="forum-section" aria-labelledby="cert-title">
      <div className="ac-section-head">
        <h3 id="cert-title">Medical certificates</h3>
        <label>Show
          <Select compact value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="pending">Waiting for review</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="">All</option>
          </Select>
        </label>
      </div>
      <p className="forum-hint">An approved certificate lets a student between the condonation limit and the minimum attendance receive a hall ticket.</p>
      {error && <p role="alert" className="forum-error">{error}</p>}
      {notice && <p role="status" className="forum-notice">{notice}</p>}
      {list.status === 'loading' && <p className="forum-hint">Loading certificates…</p>}
      {list.status === 'error' && <p role="alert" className="forum-error">{list.message}</p>}
      {list.status === 'ready' && !list.rows.length && <p className="forum-empty">No certificates here.</p>}
      {list.status === 'ready' && list.rows.length > 0 && (
        <div className="ac-table-wrap"><table className="ac-table">
          <caption className="sr-only">Medical certificates</caption>
          <thead><tr><th scope="col">Student</th><th scope="col">Semester</th><th scope="col">Leave</th><th scope="col">Reason</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
          <tbody>{list.rows.map((row) => (
            <tr key={row.id}>
              <th scope="row">{row.studentName}<br /><span className="ac-muted">{row.registrationNumber ?? '—'} · {row.departmentName}</span></th>
              <td>{row.semester}</td>
              <td>{row.fromDate} → {row.toDate}</td>
              <td>{row.reason}</td>
              <td><span className={`ac-badge ${row.status === 'approved' ? 'ok' : row.status === 'rejected' ? 'bad' : 'warn'}`}>{row.status}</span>
                {row.reviewNote && <><br /><span className="ac-muted">{row.reviewNote}</span></>}</td>
              <td>
                <div className="ac-actions">
                  <button type="button" onClick={() => openFile(`/attendance/condonations/${row.id}/file`).catch((e) => setError(errorMessage(e, 'Could not open the file.')))}>View file</button>
                  {row.status === 'pending' && <>
                    <input aria-label={`Note for ${row.studentName}`} placeholder="Note (optional)" maxLength={500}
                      value={notes[row.id] ?? ''} onChange={(e) => setNotes((current) => ({ ...current, [row.id]: e.target.value }))} />
                    <button type="button" disabled={busy} onClick={() => review(row, 'approved')}>Approve</button>
                    <button type="button" disabled={busy} onClick={() => review(row, 'rejected')}>Reject</button>
                  </>}
                </div>
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </section>
  );
}

function CollegeRules() {
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get('/attendance/settings').then(({ data }) => setForm(data)).catch((e) => setError(errorMessage(e, 'Could not load the rules.')));
  }, []);

  async function save(event) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const { data } = await api.patch('/attendance/settings', {
        minimumAttendance: Number(form.minimumAttendance), condonationMinimum: Number(form.condonationMinimum),
        enforceAttendance: form.enforceAttendance, enforceFees: form.enforceFees, enforceResults: form.enforceResults,
      });
      setForm(data);
      setNotice('Rules saved. Hall-ticket eligibility uses them straight away.');
    } catch (e) {
      setError(errorMessage(e, 'Could not save the rules.'));
    } finally { setBusy(false); }
  }

  if (!form) return <section className="forum-section">{error ? <p role="alert" className="forum-error">{error}</p> : <p className="forum-hint">Loading the rules…</p>}</section>;
  const set = (key) => (e) => setForm((current) => ({ ...current, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  return (
    <section className="forum-section" aria-labelledby="rules-title">
      <h3 id="rules-title">Attendance and hall-ticket rules</h3>
      <form className="forum-form" onSubmit={save}>
        <div className="ac-grid">
          <label>Minimum attendance (%)<input type="number" min={1} max={100} step={0.5} required value={form.minimumAttendance} onChange={set('minimumAttendance')} /></label>
          <label>Condonation from (%)<input type="number" min={0} max={100} step={0.5} required value={form.condonationMinimum} onChange={set('condonationMinimum')} /></label>
        </div>
        <p className="forum-hint">At or above the minimum: eligible. Between the two: eligible only with an approved medical certificate. Below the condonation limit: shortage.</p>
        <fieldset className="ac-callout">
          <legend>Hall tickets need</legend>
          <label className="ac-check"><input type="checkbox" checked={form.enforceAttendance} onChange={set('enforceAttendance')} /> Enough attendance (or an approved medical certificate)</label>
          <label className="ac-check"><input type="checkbox" checked={form.enforceFees} onChange={set('enforceFees')} /> No pending fees</label>
          <label className="ac-check"><input type="checkbox" checked={form.enforceResults} onChange={set('enforceResults')} /> Previous semester results released</label>
        </fieldset>
        {error && <p role="alert" className="forum-error">{error}</p>}
        {notice && <p role="status" className="forum-notice">{notice}</p>}
        <div className="ac-sticky-actions"><button type="submit" className="ac-primary" disabled={busy}>{busy ? 'Saving…' : 'Save rules'}</button></div>
      </form>
    </section>
  );
}

export function StudentAttendance() {
  const [semester, setSemester] = useState('');
  const [state, setState] = useState({ status: 'loading' });
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState((current) => ({ ...current, status: 'loading' }));
    api.get('/attendance/me', { params: { semester: semester || undefined }, signal: controller.signal })
      .then(({ data }) => setState({ status: 'ready', data }))
      .catch((e) => { if (!controller.signal.aborted) setState({ status: 'error', message: errorMessage(e, 'Could not load your attendance.') }); });
    return () => controller.abort();
  }, [semester, revision]);

  const data = state.data;
  const current = data?.student?.currentSemester ?? 1;
  const overall = data?.overall;
  return (
    <div className="forum-page">
      <header className="forum-header">
        <h2 id="attendance-heading" tabIndex={-1}>My attendance</h2>
        <p>Your percentage counts only the class periods that were actually marked.</p>
      </header>
      <section className="forum-section" aria-labelledby="my-att-title">
        <div className="ac-section-head">
          <h3 id="my-att-title">Semester {data?.semester ?? current}</h3>
          <label>Semester
            <Select compact value={semester || String(data?.semester ?? '')} onChange={(e) => setSemester(e.target.value)}>
              {SEMESTERS.filter((n) => n <= current).map((n) => <option key={n} value={n}>Semester {n}{n === current ? ' (current)' : ''}</option>)}
            </Select>
          </label>
        </div>
        {state.status === 'loading' && !data && <p className="forum-hint" role="status">Loading your attendance…</p>}
        {state.status === 'error' && <p role="alert" className="forum-error">{state.message}</p>}
        {data && overall && (
          <>
            <dl className="ac-stats">
              <div><dt>Attendance</dt><dd>{pct(overall.percentage)}</dd></div>
              <div><dt>Present</dt><dd>{overall.present}</dd></div>
              <div><dt>Absent</dt><dd>{overall.absent}</dd></div>
              <div><dt>Periods marked</dt><dd>{overall.total}</dd></div>
            </dl>
            <p><StandingBadge standing={overall.standing} /></p>
            {overall.classesNeeded > 0 && (
              <div className={`ac-callout ${overall.standing === 'shortage' ? 'bad' : 'warn'}`} role="status">
                <p>Attend the next <strong>{overall.classesNeeded}</strong> {overall.classesNeeded === 1 ? 'class' : 'classes'} in a row to reach {data.settings.minimumAttendance}%.</p>
              </div>
            )}
            {!data.subjects.length ? <p className="forum-empty">No subjects found for this semester.</p> : (
              <div className="ac-table-wrap" style={{ marginTop: '1rem' }}><table className="ac-table">
                <caption className="sr-only">Attendance by subject</caption>
                <thead><tr><th scope="col">Subject</th><th scope="col">Present / marked</th><th scope="col">%</th><th scope="col">Standing</th></tr></thead>
                <tbody>{data.subjects.map((s) => (
                  <tr key={s.subjectId}>
                    <th scope="row">{s.name}<br /><span className="ac-muted">{s.code}</span></th>
                    <td>{s.present} / {s.total}</td>
                    <td><div className="ac-check"><Bar value={s.percentage} /> {pct(s.percentage)}</div></td>
                    <td><StandingBadge standing={s.standing} /></td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </>
        )}
      </section>
      {data && data.semester === current && (
        <MedicalCertificate standing={overall?.standing} settings={data.settings} onChange={() => setRevision((n) => n + 1)} />
      )}
    </div>
  );
}

function MedicalCertificate({ standing, settings, onChange }) {
  const [list, setList] = useState({ status: 'loading', rows: [] });
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    api.get('/attendance/condonations/mine')
      .then(({ data }) => setList({ status: 'ready', rows: Array.isArray(data) ? data : [] }))
      .catch((e) => setList({ status: 'error', rows: [], message: errorMessage(e, 'Could not load your certificates.') }));
  }, [revision]);

  const open = list.rows.find((row) => row.status === 'pending' || row.status === 'approved');
  const canSubmit = list.status === 'ready' && !open && (standing === 'condonation' || standing === 'shortage');

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true); setError(''); setNotice('');
    try {
      await api.post('/attendance/condonations', new FormData(form));
      form.reset();
      setNotice('Certificate sent. Your department head will review it.');
      setRevision((n) => n + 1);
      onChange();
    } catch (e) {
      setError(errorMessage(e, 'Could not send the certificate.'));
    } finally { setBusy(false); }
  }

  if (list.status === 'ready' && !list.rows.length && !canSubmit) return null;
  return (
    <section className="forum-section" aria-labelledby="mc-title">
      <h3 id="mc-title">Medical certificate</h3>
      <p className="forum-hint">
        Between {settings.condonationMinimum}% and {settings.minimumAttendance}% you can still get your hall ticket with a medical certificate approved by your department head.
        {standing === 'shortage' && ` Below ${settings.condonationMinimum}% a certificate is not enough on its own; talk to your department head.`}
      </p>
      {list.status === 'error' && <p role="alert" className="forum-error">{list.message}</p>}
      {list.rows.length > 0 && (
        <ul className="ac-list">
          {list.rows.map((row) => (
            <li key={row.id}>
              <span className={`ac-badge ${row.status === 'approved' ? 'ok' : row.status === 'rejected' ? 'bad' : 'warn'}`}>{row.status}</span>{' '}
              Semester {row.semester} · {row.fromDate} → {row.toDate} · {row.originalFilename}
              {row.reviewNote && <span className="ac-muted"> — {row.reviewNote}</span>}
            </li>
          ))}
        </ul>
      )}
      {canSubmit && (
        <form className="forum-form" onSubmit={submit}>
          <div className="ac-grid">
            <label>Leave from<input type="date" name="fromDate" required max={todayIST()} /></label>
            <label>Leave to<input type="date" name="toDate" required max={todayIST()} /></label>
          </div>
          <label>Reason<textarea name="reason" required minLength={5} maxLength={1000} rows={3} /></label>
          <label>Certificate (PDF, JPEG or PNG, up to 5 MB)<input type="file" name="file" accept="application/pdf,image/jpeg,image/png" required /></label>
          {error && <p role="alert" className="forum-error">{error}</p>}
          <div className="ac-sticky-actions"><button type="submit" className="ac-primary" disabled={busy}>{busy ? 'Sending…' : 'Send certificate'}</button></div>
        </form>
      )}
      {notice && <p role="status" className="forum-notice">{notice}</p>}
    </section>
  );
}
