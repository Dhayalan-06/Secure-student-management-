import { useEffect, useState } from 'react';
import { api } from './services/api';
import Select from './Select.jsx';
import { errorMessage } from './ManageStaff';
import './academics.css';

const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];

/**
 * End-of-term promotion: moves every student of a department + semester to the next semester.
 * Admin picks any department; a department head always works on their own (the server enforces it).
 * @param {{ isAdmin: boolean }} props
 */
export default function PromoteSemester({ isAdmin }) {
  const [departments, setDepartments] = useState([]);
  const [departmentId, setDepartmentId] = useState('');
  const [semester, setSemester] = useState('');
  const [preview, setPreview] = useState({ status: 'idle' });
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!isAdmin) return;
    api.get('/results/departments').then(({ data }) => setDepartments(Array.isArray(data) ? data : [])).catch(() => setDepartments([]));
  }, [isAdmin]);

  const ready = Boolean(semester) && (!isAdmin || Boolean(departmentId));
  useEffect(() => {
    setConfirmed(false); setError('');
    if (!ready) { setPreview({ status: 'idle' }); return; }
    const controller = new AbortController();
    setPreview({ status: 'loading' });
    api.get('/students/promotion', { params: { semester, departmentId: isAdmin ? departmentId : undefined }, signal: controller.signal })
      .then(({ data }) => setPreview({ status: 'ready', ...data }))
      .catch((e) => { if (!controller.signal.aborted) setPreview({ status: 'error', message: errorMessage(e, 'Could not load the class.') }); });
    return () => controller.abort();
  }, [ready, semester, departmentId, isAdmin, revision]);

  async function promote() {
    setBusy(true); setError(''); setNotice('');
    try {
      const { data } = await api.post('/students/promotion', { semester: Number(semester), ...(isAdmin ? { departmentId: Number(departmentId) } : {}) });
      setNotice(`${data.promoted} ${data.promoted === 1 ? 'student was' : 'students were'} moved from semester ${data.fromSemester} to semester ${data.toSemester}.`);
      setRevision((n) => n + 1);
    } catch (e) {
      setError(errorMessage(e, 'Could not promote the class.'));
    } finally { setBusy(false); }
  }

  const pendingResults = preview.status === 'ready' ? preview.students.filter((s) => s.releasedUpTo < preview.fromSemester).length : 0;
  return (
    <section className="forum-section" aria-labelledby="promote-title">
      <h3 id="promote-title">Promote semester</h3>
      <p className="forum-hint">At the end of term, move the whole class to the next semester. Results do not need to be published first — arrears carry forward. Semester 8 is the last semester.</p>
      <div className="forum-form ac-grid">
        {isAdmin && (
          <label>Department
            <Select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
              <option value="" disabled>Select department</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </label>
        )}
        <label>Current semester
          <Select value={semester} onChange={(e) => setSemester(e.target.value)}>
            <option value="" disabled>Select semester</option>
            {SEMESTERS.map((n) => <option key={n} value={n}>Semester {n}</option>)}
          </Select>
        </label>
      </div>
      {preview.status === 'loading' && <p className="forum-hint" role="status">Counting students…</p>}
      {preview.status === 'error' && <p role="alert" className="forum-error">{preview.message}</p>}
      {preview.status === 'ready' && (
        <div className="ac-callout">
          {preview.final ? (
            <p>Semester 8 is the final semester; these {preview.count} students cannot be promoted further.</p>
          ) : !preview.count ? (
            <p>No students are in semester {preview.fromSemester} for this department.</p>
          ) : (
            <>
              <p><strong>{preview.count}</strong> {preview.count === 1 ? 'student' : 'students'} will move from semester {preview.fromSemester} to semester {preview.toSemester}.</p>
              {pendingResults > 0 && <p className="ac-muted">{pendingResults} of them have no released results for semester {preview.fromSemester} yet; they can still be promoted.</p>}
              <label className="ac-check"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> I have checked that semester {preview.fromSemester} has ended for this class.</label>
              <div className="ac-sticky-actions">
                <button type="button" className="ac-primary" disabled={!confirmed || busy} onClick={promote}>
                  {busy ? 'Promoting…' : `Promote ${preview.count} to semester ${preview.toSemester}`}
                </button>
              </div>
            </>
          )}
          {preview.lastPromotion && (
            <p className="ac-muted">Last promotion from this semester: {preview.lastPromotion.studentCount} students on {new Date(preview.lastPromotion.createdAt).toLocaleDateString('en-IN')}
              {preview.lastPromotion.source === 'backfill' ? ' (automatic catch-up from released results)' : preview.lastPromotion.promotedBy ? ` by ${preview.lastPromotion.promotedBy}` : ''}.</p>
          )}
        </div>
      )}
      {error && <p role="alert" className="forum-error">{error}</p>}
      {notice && <p role="status" className="forum-notice">{notice}</p>}
    </section>
  );
}
