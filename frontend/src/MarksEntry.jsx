import { useEffect, useState } from 'react';
import { api } from './services/api';
import Select from './Select.jsx';
import { errorMessage } from './ManageStaff';
import { ABSENT_GRADE, gradeFor, isFailGrade } from './resultGrades';
import './academics.css';

const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];

/** Same weighting as the server: internal scaled to 40, end-semester scaled to 60. */
export function weightedTotal(internal, external, maxInternal = 40, maxSemester = 100) {
  return (Number(internal) * 40) / maxInternal + (Number(external) * 60) / maxSemester;
}

const toForm = (row) => ({
  internalMark: row.internalMark ?? '',
  semesterMark: row.semesterMark ?? '',
  isAbsent: Boolean(row.isAbsent),
});

/**
 * Marks entry per subject. Staff enter marks for their assigned subjects until the semester is
 * published; the department head or admin publishes (Publish Result) and may correct later.
 * Heads and the admin can also set the subject's credits, which weight SGPA and CGPA.
 * @param {{ role: string }} props
 */
export default function MarksEntry({ role }) {
  const isAdmin = role === 'ADMIN';
  const canEditCredits = isAdmin || role === 'DEPARTMENT_HEAD';
  const [departments, setDepartments] = useState([]);
  const [departmentId, setDepartmentId] = useState('');
  const [semester, setSemester] = useState('');
  const [subjects, setSubjects] = useState({ status: 'loading', rows: [] });
  const [subjectId, setSubjectId] = useState('');
  const [sheet, setSheet] = useState({ status: 'idle' });
  const [forms, setForms] = useState({});
  const [saved, setSaved] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const [credits, setCredits] = useState('');

  useEffect(() => {
    if (!isAdmin) return;
    api.get('/results/departments').then(({ data }) => setDepartments(Array.isArray(data) ? data : [])).catch(() => setDepartments([]));
  }, [isAdmin]);

  useEffect(() => {
    setSubjects((current) => ({ ...current, status: 'loading' }));
    api.get('/attendance/subjects', { params: { departmentId: departmentId || undefined, semester: semester || undefined } })
      .then(({ data }) => setSubjects({ status: 'ready', rows: Array.isArray(data) ? data : [] }))
      .catch((e) => setSubjects({ status: 'error', rows: [], message: errorMessage(e, 'Could not load subjects.') }));
  }, [departmentId, semester]);

  useEffect(() => { setError(''); setNotice(''); }, [subjectId]);

  useEffect(() => {
    if (!subjectId) { setSheet({ status: 'idle' }); return; }
    const controller = new AbortController();
    setSheet((current) => ({ ...current, status: 'loading' }));
    api.get(`/results/subject-marks/${subjectId}`, { signal: controller.signal })
      .then(({ data }) => {
        setSheet({ status: 'ready', ...data });
        const initial = Object.fromEntries(data.students.map((row) => [row.studentId, toForm(row)]));
        setForms(initial);
        setSaved(initial);
        setCredits(String(data.subject.credits));
      })
      .catch((e) => { if (!controller.signal.aborted) setSheet({ status: 'error', message: errorMessage(e, 'Could not load the marksheet.') }); });
    return () => controller.abort();
  }, [subjectId, revision]);

  const subject = sheet.subject;
  const students = sheet.students ?? [];
  const locked = (row) => !canEditCredits && Boolean(row.published);
  const changed = students.filter((row) => JSON.stringify(forms[row.studentId]) !== JSON.stringify(saved[row.studentId]));
  const invalid = changed.filter((row) => {
    const form = forms[row.studentId];
    const internal = Number(form.internalMark);
    const external = Number(form.semesterMark);
    return form.internalMark === '' || form.semesterMark === '' || !Number.isInteger(internal) || !Number.isInteger(external)
      || internal < 0 || external < 0 || internal > subject.maxInternal || external > subject.maxSemester;
  });

  function update(studentId, key, value) {
    setForms((current) => ({ ...current, [studentId]: { ...current[studentId], [key]: value } }));
  }

  async function saveAll() {
    setBusy(true); setError(''); setNotice('');
    let done = 0;
    try {
      for (const row of changed) {
        const form = forms[row.studentId];
        await api.post('/results/marks', {
          studentId: row.studentId, subjectId: subject.id,
          internalMark: Number(form.internalMark), semesterMark: Number(form.semesterMark), isAbsent: form.isAbsent,
        });
        done += 1;
      }
      setNotice(`Saved marks for ${done} ${done === 1 ? 'student' : 'students'}. The department head or admin publishes them from Publish Result.`);
    } catch (e) {
      const row = changed[done];
      setError(`${row ? `${row.studentName}: ` : ''}${errorMessage(e, 'Could not save marks.')}${done ? ` (${done} saved before this one)` : ''}`);
    } finally {
      setBusy(false);
      setRevision((n) => n + 1);
    }
  }

  async function saveCredits() {
    setError(''); setNotice('');
    try {
      const { data } = await api.patch(`/results/subjects/${subject.id}/credits`, { credits: Number(credits) });
      setNotice(`${subject.name} now carries ${data.credits} credits.`);
      setRevision((n) => n + 1);
    } catch (e) {
      setError(errorMessage(e, 'Could not save the credits.'));
    }
  }

  return (
    <div className="forum-page">
      <header className="forum-header">
        <h2 id="marks-heading" tabIndex={-1}>Marks entry</h2>
        <p>{canEditCredits
          ? 'Enter or correct marks for your subjects, and set subject credits. Publish results from Publish Result.'
          : 'Enter internal and end-semester marks for your assigned subjects. Once results are published, ask your department head for corrections.'}</p>
      </header>
      <section className="forum-section" aria-labelledby="marks-title">
        <h3 id="marks-title">Choose a subject</h3>
        <div className="forum-form ac-grid">
          {isAdmin && (
            <label>Department
              <Select value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setSubjectId(''); }}>
                <option value="">All departments</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
            </label>
          )}
          <label>Semester
            <Select value={semester} onChange={(e) => { setSemester(e.target.value); setSubjectId(''); }}>
              <option value="">All semesters</option>
              {SEMESTERS.map((n) => <option key={n} value={n}>Semester {n}</option>)}
            </Select>
          </label>
          <label>Subject
            <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} disabled={subjects.status !== 'ready' || !subjects.rows.length}>
              <option value="" disabled>{subjects.status === 'loading' ? 'Loading…' : subjects.rows.length ? 'Select subject' : 'No subjects assigned'}</option>
              {subjects.rows.map((s) => <option key={s.id} value={s.id}>{`${s.name} · ${s.departmentName} · Sem ${s.semester}`}</option>)}
            </Select>
          </label>
        </div>
        {subjects.status === 'error' && <p role="alert" className="forum-error">{subjects.message}</p>}
      </section>

      {sheet.status === 'loading' && !subject && <p className="forum-hint" role="status">Loading the marksheet…</p>}
      {sheet.status === 'error' && <p role="alert" className="forum-error">{sheet.message}</p>}
      {subject && (
        <section className="forum-section" aria-labelledby="sheet-title">
          <div className="ac-section-head">
            <h3 id="sheet-title">{subject.name} <span className="ac-muted">{subject.code} · Semester {subject.semester}</span></h3>
            <div className="ac-check">
              {canEditCredits ? (
                <>
                  <label className="ac-check">Credits
                    <input type="number" min={0.5} max={20} step={0.5} value={credits} onChange={(e) => setCredits(e.target.value)} style={{ width: '5rem' }} />
                  </label>
                  <button type="button" className="ac-primary" disabled={Number(credits) === Number(subject.credits)} onClick={saveCredits}>Save credits</button>
                </>
              ) : <span className="ac-badge info">{subject.credits} credits</span>}
            </div>
          </div>
          <p className="ac-muted">Internal out of {subject.maxInternal}, end-semester out of {subject.maxSemester}. Total = internal scaled to 40 + end-semester scaled to 60; pass mark 50 (Anna University R2021). Absent in the end-semester exam is graded {ABSENT_GRADE}.</p>
          {!students.length ? <p className="forum-empty">No students are enrolled in this class.</p> : (
            <div className="ac-table-wrap"><table className="ac-table">
              <caption className="sr-only">Marks for {subject.name}</caption>
              <thead><tr><th scope="col">Reg. no.</th><th scope="col">Name</th><th scope="col">Internal</th><th scope="col">End-semester</th><th scope="col">Absent</th><th scope="col">Total</th><th scope="col">Grade</th><th scope="col">Status</th></tr></thead>
              <tbody>{students.map((row) => {
                const form = forms[row.studentId] ?? toForm(row);
                const filled = form.internalMark !== '' && form.semesterMark !== '';
                const total = filled ? weightedTotal(form.internalMark, form.semesterMark, subject.maxInternal, subject.maxSemester) : null;
                const grade = !filled ? '—' : form.isAbsent ? ABSENT_GRADE : gradeFor(total);
                const readOnly = locked(row);
                return (
                  <tr key={row.studentId}>
                    <td>{row.registrationNumber ?? '—'}</td>
                    <th scope="row">{row.studentName}</th>
                    <td><input type="number" min={0} max={subject.maxInternal} step={1} disabled={readOnly} aria-label={`Internal mark for ${row.studentName}`}
                      value={form.internalMark} onChange={(e) => update(row.studentId, 'internalMark', e.target.value)} /></td>
                    <td><input type="number" min={0} max={subject.maxSemester} step={1} disabled={readOnly} aria-label={`End-semester mark for ${row.studentName}`}
                      value={form.semesterMark} onChange={(e) => update(row.studentId, 'semesterMark', e.target.value)} /></td>
                    <td><input type="checkbox" disabled={readOnly} aria-label={`Absent: ${row.studentName}`}
                      checked={form.isAbsent} onChange={(e) => update(row.studentId, 'isAbsent', e.target.checked)} /></td>
                    <td>{total === null ? '—' : total.toFixed(1)}</td>
                    <td><span className={`ac-badge ${grade === '—' ? 'info' : isFailGrade(grade) ? 'bad' : 'ok'}`}>{grade}</span></td>
                    <td>{row.published ? <span className="ac-badge ok">Published</span> : row.internalMark != null ? <span className="ac-badge warn">Draft</span> : <span className="ac-badge info">Not entered</span>}</td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          )}
          <div className="ac-sticky-actions">
            <button type="button" className="ac-primary" disabled={busy || !changed.length || invalid.length > 0} onClick={saveAll}>
              {busy ? 'Saving…' : changed.length ? `Save ${changed.length} ${changed.length === 1 ? 'change' : 'changes'}` : 'Save changes'}
            </button>
            {invalid.length > 0 && <span className="ac-muted">{invalid.length} {invalid.length === 1 ? 'row needs' : 'rows need'} whole-number marks within the maximums.</span>}
          </div>
          {canEditCredits && <p className="forum-hint">Saving a change in a published semester returns that student&apos;s semester to draft until it is published again.</p>}
        </section>
      )}
      {error && <p role="alert" className="forum-error">{error}</p>}
      {notice && <p role="status" className="forum-notice">{notice}</p>}
    </div>
  );
}
