import { useEffect, useMemo, useState } from 'react';
import { api } from './services/api';
import Select from './Select.jsx';
import './academics.css';

const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];
const ROLE_LABELS = { department_head: 'Department head', staff: 'Staff', faculty: 'Faculty', admin: 'Administrator' };
const TEACHING = ['staff', 'faculty'];

export function errorMessage(error, fallback) {
  const message = error?.response?.data?.message;
  return Array.isArray(message) ? message.join(' ') : message || fallback;
}

function setupLink(token) {
  return `${window.location.origin}/set-password?token=${encodeURIComponent(token)}`;
}

/**
 * Manage Staff: the admin appoints department heads and department staff; a department
 * head adds and manages staff of their own department. The server enforces both scopes.
 * @param {{ isAdmin: boolean }} props
 */
export default function ManageStaff({ isAdmin }) {
  const [staff, setStaff] = useState({ status: 'loading', rows: [] });
  const [departments, setDepartments] = useState([]);
  const [revision, setRevision] = useState(0);
  const [link, setLink] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [roleFilter, setRoleFilter] = useState('');
  const [newRole, setNewRole] = useState('staff');
  const [newDepartment, setNewDepartment] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setStaff((current) => ({ ...current, status: 'loading' }));
    api.get('/users', { signal: controller.signal })
      .then(({ data }) => setStaff({ status: 'ready', rows: Array.isArray(data) ? data : [] }))
      .catch((e) => { if (!controller.signal.aborted) setStaff({ status: 'error', rows: [], message: errorMessage(e, 'Could not load staff.') }); });
    return () => controller.abort();
  }, [revision]);

  useEffect(() => {
    api.get('/results/departments').then(({ data }) => setDepartments(Array.isArray(data) ? data : [])).catch(() => setDepartments([]));
  }, []);

  async function create(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    setBusy(true); setError(''); setNotice(''); setLink(null);
    try {
      const body = { email: values.email, role: newRole, ...(isAdmin ? { departmentId: Number(newDepartment) } : {}) };
      const { data } = await api.post('/users', body);
      setLink({ email: data.email, url: setupLink(data.setupToken), expiresAt: data.tokenExpiresAt });
      form.reset();
      setRevision((n) => n + 1);
    } catch (e) {
      setError(errorMessage(e, 'Could not create the account.'));
    } finally { setBusy(false); }
  }

  async function toggle(row) {
    setBusy(true); setError(''); setNotice('');
    try {
      await api.patch(`/users/${row.id}`, { isActive: !row.isActive });
      setNotice(`${row.email} is now ${row.isActive ? 'deactivated' : 'active'}.`);
      setRevision((n) => n + 1);
    } catch (e) {
      setError(errorMessage(e, 'Could not update the account.'));
    } finally { setBusy(false); }
  }

  async function reset(row) {
    setBusy(true); setError(''); setNotice(''); setLink(null);
    try {
      const { data } = await api.post(`/users/${row.id}/reset-password`);
      setLink({ email: row.email, url: setupLink(data.resetToken), expiresAt: data.tokenExpiresAt });
      setRevision((n) => n + 1);
    } catch (e) {
      setError(errorMessage(e, 'Could not issue a new link.'));
    } finally { setBusy(false); }
  }

  const rows = staff.rows.filter((row) => !roleFilter || row.role === roleFilter);
  const teaching = staff.rows.filter((row) => TEACHING.includes(row.role) && row.isActive);

  return (
    <div className="forum-page">
      <header className="forum-header">
        <h2 id="manage-staff-heading" tabIndex={-1}>Manage Staff</h2>
        <p>{isAdmin
          ? 'Appoint a head for each department and add department staff. Heads can also add staff to their own department.'
          : 'Add staff to your department, assign their subjects and manage their accounts.'}</p>
      </header>

      <section className="forum-section" aria-labelledby="add-staff-title">
        <h3 id="add-staff-title">{isAdmin ? 'Appoint a head or add staff' : 'Add staff'}</h3>
        <form className="forum-form ac-grid" onSubmit={create}>
          <label>Email<input name="email" type="email" required maxLength={120} autoComplete="off" /></label>
          <label>Role
            <Select name="role" value={newRole} onChange={(e) => setNewRole(e.target.value)} required>
              {isAdmin && <option value="department_head">Department head</option>}
              <option value="staff">Staff</option>
              <option value="faculty">Faculty</option>
            </Select>
          </label>
          {isAdmin && (
            <label>Department
              <Select name="departmentId" required value={newDepartment} onChange={(e) => setNewDepartment(e.target.value)}>
                <option value="" disabled>Select department</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
            </label>
          )}
          <button type="submit" className="ac-primary" disabled={busy}>{busy ? 'Saving…' : 'Create account'}</button>
        </form>
        {link && (
          <div className="ac-callout" role="status">
            <p><strong>Setup link for {link.email}</strong> — share it privately. It works once and expires on {new Date(link.expiresAt).toLocaleString('en-IN')}.</p>
            <p className="forum-hint">Send it to {link.email}. Opening it in this browser signs you out first, so it never shows your account. To try it yourself, use a private window.</p>
            <div className="ac-copy">
              <input readOnly value={link.url} aria-label="Setup link" onFocus={(e) => e.target.select()} />
              <button type="button" onClick={() => navigator.clipboard?.writeText(link.url).then(() => setNotice('Link copied.'))}>Copy</button>
            </div>
          </div>
        )}
        {error && <p role="alert" className="forum-error">{error}</p>}
        {notice && <p role="status" className="forum-notice">{notice}</p>}
      </section>

      <section className="forum-section" aria-labelledby="staff-list-title">
        <div className="ac-section-head">
          <h3 id="staff-list-title">{isAdmin ? 'All staff' : 'Department staff'}</h3>
          <label>Role
            <Select compact value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
              <option value="">All roles</option>
              {isAdmin && <option value="department_head">Department heads</option>}
              <option value="staff">Staff</option>
              <option value="faculty">Faculty</option>
            </Select>
          </label>
        </div>
        {staff.status === 'loading' && <p className="forum-hint">Loading staff…</p>}
        {staff.status === 'error' && <p role="alert" className="forum-error">{staff.message}</p>}
        {staff.status === 'ready' && !rows.length && <p className="forum-empty">No accounts yet.</p>}
        {staff.status === 'ready' && rows.length > 0 && (
          <div className="ac-table-wrap"><table className="ac-table">
            <caption className="sr-only">Staff accounts</caption>
            <thead><tr><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Department</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
            <tbody>{rows.map((row) => (
              <tr key={row.id}>
                <th scope="row">{row.email}</th>
                <td>{ROLE_LABELS[row.role] ?? row.role}</td>
                <td>{row.departmentName ?? '—'}</td>
                <td><span className={'ac-badge ' + (row.isActive ? (row.setupPending ? 'warn' : 'ok') : 'bad')}>
                  {row.isActive ? (row.setupPending ? 'Setup pending' : 'Active') : 'Deactivated'}</span></td>
                <td>
                  {row.role === 'admin' ? <span className="ac-muted">Protected account</span> : (
                    <div className="ac-actions">
                      <button type="button" className={row.isActive ? 'danger' : 'positive'} disabled={busy} onClick={() => toggle(row)}>{row.isActive ? 'Deactivate' : 'Activate'}</button>
                      <button type="button" disabled={busy} onClick={() => reset(row)}>New setup link</button>
                    </div>
                  )}
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      <SubjectAssignments teaching={teaching} departments={departments} />
    </div>
  );
}

function SubjectAssignments({ teaching, departments }) {
  const [assignments, setAssignments] = useState({ status: 'loading', rows: [] });
  const [revision, setRevision] = useState(0);
  const [userId, setUserId] = useState('');
  const [semester, setSemester] = useState('1');
  const [subjects, setSubjects] = useState([]);
  const [subjectId, setSubjectId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const member = teaching.find((row) => String(row.id) === userId);

  useEffect(() => {
    api.get('/faculty/assignments')
      .then(({ data }) => setAssignments({ status: 'ready', rows: Array.isArray(data) ? data : [] }))
      .catch((e) => setAssignments({ status: 'error', rows: [], message: errorMessage(e, 'Could not load assignments.') }));
  }, [revision]);

  useEffect(() => {
    setSubjectId('');
    if (!member?.departmentId) { setSubjects([]); return; }
    api.get('/results/subjects', { params: { departmentId: member.departmentId, semester } })
      .then(({ data }) => setSubjects(Array.isArray(data) ? data : []))
      .catch(() => setSubjects([]));
  }, [member?.departmentId, semester]);

  const departmentName = useMemo(() => new Map(departments.map((d) => [d.id, d.name])), [departments]);

  async function assign(event) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      await api.post('/faculty/assignments', { userId: Number(userId), subjectId: Number(subjectId) });
      setSubjectId('');
      setRevision((n) => n + 1);
    } catch (e) {
      setError(errorMessage(e, 'Could not assign the subject.'));
    } finally { setBusy(false); }
  }

  async function remove(row) {
    setBusy(true); setError('');
    try {
      await api.delete(`/faculty/assignments/${row.id}`);
      setRevision((n) => n + 1);
    } catch (e) {
      setError(errorMessage(e, 'Could not remove the assignment.'));
    } finally { setBusy(false); }
  }

  return (
    <section className="forum-section" aria-labelledby="assign-title">
      <h3 id="assign-title">Subject assignments</h3>
      <p className="forum-hint">Staff can mark attendance and enter marks only for the subjects assigned to them here.</p>
      <form className="forum-form ac-grid" onSubmit={assign}>
        <label>Staff member
          <Select value={userId} onChange={(e) => setUserId(e.target.value)} required>
            <option value="" disabled>Select staff</option>
            {teaching.map((row) => <option key={row.id} value={row.id}>{row.email} · {row.departmentName}</option>)}
          </Select>
        </label>
        <label>Semester
          <Select value={semester} onChange={(e) => setSemester(e.target.value)}>
            {SEMESTERS.map((n) => <option key={n} value={n}>Semester {n}</option>)}
          </Select>
        </label>
        <label>Subject
          <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} required disabled={!member}>
            <option value="" disabled>{member ? (subjects.length ? 'Select subject' : 'No subjects') : 'Pick staff first'}</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
          </Select>
        </label>
        <button type="submit" className="ac-primary" disabled={busy || !userId || !subjectId}>Assign subject</button>
      </form>
      {error && <p role="alert" className="forum-error">{error}</p>}
      {assignments.status === 'error' && <p role="alert" className="forum-error">{assignments.message}</p>}
      {assignments.status === 'ready' && !assignments.rows.length && <p className="forum-empty">No subjects assigned yet.</p>}
      {assignments.rows.length > 0 && (
        <div className="ac-table-wrap"><table className="ac-table">
          <caption className="sr-only">Subject assignments</caption>
          <thead><tr><th scope="col">Staff</th><th scope="col">Subject</th><th scope="col">Semester</th><th scope="col">Department</th><th scope="col">Action</th></tr></thead>
          <tbody>{assignments.rows.map((row) => (
            <tr key={row.id}>
              <th scope="row">{row.email}</th>
              <td>{row.subjectName} <span className="ac-muted">{row.subjectCode}</span></td>
              <td>{row.semester ?? '—'}</td>
              <td>{departmentName.get(row.departmentId) ?? '—'}</td>
              <td><button type="button" disabled={busy} onClick={() => remove(row)}>Remove</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </section>
  );
}
