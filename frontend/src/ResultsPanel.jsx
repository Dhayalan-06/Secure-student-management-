import { DEFAULT_PAGE_SIZE, PageSizeControl, PageNavigation } from './TablePagination';
import { useEffect, useRef, useState } from 'react';
import { api } from './services/api';
import { gradeFor, conductFor } from './resultGrades';

const semesters = [1, 2, 3, 4, 5, 6, 7, 8];

function errorMessage(error, fallback) {
  const message = error?.response?.data?.message;
  return Array.isArray(message) ? message.join(' ') : message || fallback;
}

/**
 * @param {object} props
 * @param {{ registrationNumber: string | null }[]} [props.students]
 * @param {boolean} [props.canEdit]
 * @param {boolean} [props.isAdmin]
 * @param {boolean} [props.isStudent]
 * @param {string} [props.profileStatus]
 * @param {string} [props.registrationNumber]
 * @param {number} [props.initialSemester]
 * @param {Function} [props.onClose]
 * @param {Function} [props.onEditSemester]
 */
export default function ResultsPanel({ students = [], canEdit = false, isAdmin = false, isStudent = false, profileStatus = 'ready', registrationNumber, initialSemester, onClose, onEditSemester }) {
  const [record, setRecord] = useState(null);
  const [number, setNumber] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(null);
  const numberInput = useRef(null);
  const returnFocus = useRef(false);
  const [retry, setRetry] = useState(0);

  const studentNumber = isStudent
    ? students.find((student) => student.registrationNumber)?.registrationNumber ?? null
    : null;

  useEffect(() => () => request.current?.abort(), []);

  async function performLookup(registrationNumber, controller = new AbortController()) {
    request.current = controller;
    setChecking(true);
    setError('');
    try {
      const { data } = await api.post('/results/lookup', { registrationNumber }, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!data?.student?.id || !Array.isArray(data.marks)) throw new Error('Invalid marksheet');
      setNumber('');
      setRevealed(false);
      setRecord(data);
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err.response?.status === 404
          ? 'No matching record. Check the number on your hall ticket and try again.'
          : errorMessage(err, 'Could not reach the results service. Please try again.'));
      }
    } finally {
      if (!controller.signal.aborted) setChecking(false);
      if (request.current === controller) request.current = null;
    }
  }

  async function lookup(event) {
    event.preventDefault();
    if (request.current) return;
    const registrationNumber = number.trim();
    if (!registrationNumber) {
      setError('Enter your hall ticket or registration number.');
      return;
    }
    performLookup(registrationNumber);
  }

  const automaticNumber = registrationNumber || studentNumber;
  useEffect(() => {
    setRecord(null);
    setError('');
    setChecking(false);
    if (!automaticNumber) return;
    const controller = new AbortController();
    performLookup(automaticNumber, controller);
    return () => controller.abort();
  }, [automaticNumber, retry]);

  useEffect(() => {
    if (!record && returnFocus.current) numberInput.current?.focus();
  }, [record]);

  if (record) {
    const close = onClose || (isStudent ? null : () => {
      returnFocus.current = true;
      setRecord(null);
    });
    const released = record.marks.filter(row => row.published !== false);
    if (released.length) return <ReleasedMarksheet record={record} released={released}
      isAdmin={isAdmin} onClose={close} onEditSemester={onEditSemester} initialSemester={initialSemester}
      closeLabel={registrationNumber ? 'Back to student list' : 'Look up another student'} />;
    if (!canEdit || registrationNumber) return <ResultsPending close={close} refresh={isStudent ? () => setRetry(value => value + 1) : null} />;
    return <Marksheet record={record} canEdit={canEdit} close={close} />;
  }

  if (isStudent || registrationNumber) {
    return (
      <div className="exam-portal">
        <section className="exam-access">
          <div className="exam-access-form">
            <h2 id="results-heading" tabIndex={-1}>Semester results</h2>
            {checking ? (
              <p>Opening your marksheet…</p>
            ) : error ? (
              <>
                <p id="exam-access-error" role="alert" className="exam-error">{error}</p>
                <button type="button" className="exam-secondary" onClick={() => setRetry(value => value + 1)}>Try again</button>
                {onClose && <button type="button" className="exam-secondary" onClick={onClose}>Back to student list</button>}
              </>
            ) : profileStatus === 'error' && !automaticNumber ? (
              <p role="alert">Could not load your student profile. Reopen Semester results after refreshing the page.</p>
            ) : profileStatus === 'loading' || automaticNumber ? (
              <p>Loading your registration…</p>
            ) : (
              <>
                <p id="exam-access-error" role="alert" className="exam-error">
                  Your registration number is not assigned yet. Please contact the administration.
                </p>
                <p>Results cannot be opened without a hall ticket on your account.</p>
              </>
            )}
          </div>
          <div className="exam-library" aria-hidden="true" />
        </section>
      </div>
    );
  }

  return (
    <div className="exam-portal">
      <section className="exam-access">
        <div className="exam-access-form">
          <h2 id="results-heading" tabIndex={-1}>Semester results</h2>
          <p>Enter the number issued by your institution to open a student marksheet.</p>
          <form onSubmit={lookup}>
            <label htmlFor="exam-registration">Hall ticket / registration number</label>
            <div className="exam-secret">
              <input id="exam-registration" ref={numberInput} type={revealed ? 'text' : 'password'}
                required maxLength={64} autoComplete="off" spellCheck={false} value={number} readOnly={checking}
                aria-invalid={Boolean(error)} aria-describedby={error ? 'exam-access-error' : undefined}
                onChange={(event) => { setNumber(event.target.value); setError(''); }} />
              <button type="button" aria-label={revealed ? 'Hide number' : 'Show number'}
                onClick={() => setRevealed(!revealed)}>{revealed ? 'Hide' : 'Show'}</button>
            </div>
            {error && <p id="exam-access-error" role="alert" className="exam-error">{error}</p>}
            <button className="exam-primary" type="submit" disabled={checking}>
              {checking ? 'Opening marksheet…' : 'View results'} <span aria-hidden="true">→</span>
            </button>
          </form>
        </div>
        <div className="exam-library" aria-hidden="true" />
      </section>
    </div>
  );
}

function ResultsPending({ close, refresh }) {
  return <div className="exam-portal exam-not-issued" role="status" aria-live="polite">
    <h2 id="results-heading">Results not issued yet</h2>
    <p>Your semester results will appear here after the administration publishes them.</p>
    {refresh && <button type="button" className="exam-secondary" onClick={refresh}>Check for results</button>}
    {close && <button type="button" className="exam-secondary" onClick={close}>Back</button>}
  </div>;
}

function displayCode(row) {
  const code = row.subjectCode ?? '';
  return row.subjectId == null ? code : code.replace(/^(?:IMP-D\d+-S\d+-|D\d+S\d+-)/, '');
}

function ReleasedMarksheet({ record, released, isAdmin, onClose, onEditSemester, initialSemester, closeLabel }) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [marks, setMarks] = useState(released);
  const [editor, setEditor] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const { data } = await api.patch('/results/imported-marks/' + editor.markId, {
        score: Number(form.get('score')),
        internalMark: form.get('internal') === '' ? null : Number(form.get('internal')),
      });
      setMarks(previous => previous.map(row => row.markId === editor.markId ? { ...row, ...data } : row));
      setEditor(null);
    } catch (err) {
      setError(errorMessage(err, 'Could not save these marks.'));
    } finally {
      setBusy(false);
    }
  }
  const terms = [...new Set(marks.map(row => String(row.semester)))].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }));
  const [term, setTerm] = useState(terms.includes(String(initialSemester)) ? String(initialSemester) : terms[terms.length - 1]);
  const rows = marks.filter(row => String(row.semester) === term)
    .sort((a, b) => displayCode(a).localeCompare(displayCode(b)));
  const scoreOf = row => {
    if (row.subjectId != null) return Number(row.total);
    if (row.score == null || String(row.score).trim() === '') return null;
    const value = Number(row.score);
    if (!Number.isFinite(value) || value < 0 || value > 100) return null;
    return row.internalMark == null ? value : Number(row.internalMark) + value * 0.6;
  };
  const scores = rows.map(scoreOf).filter(value => value !== null);
  const total = scores.reduce((sum, value) => sum + value, 0);
  const percentage = scores.length ? total / scores.length : null;
  return <div className="exam-portal">
    <header className="exam-record-head">
      <div><h2 id="results-heading">Semester results</h2><p>{record.student.name} · {record.student.registrationNumber}</p></div>
      {onClose && <button className="exam-secondary" type="button" onClick={onClose}>{closeLabel}</button>}
    </header>
    <dl className="exam-totals">
      <div><dt>Weighted marks</dt><dd>{total.toFixed(2)} / {scores.length * 100}</dd></div>
      <div><dt>Percentage</dt><dd>{percentage === null ? '—' : percentage.toFixed(2) + '%'}</dd></div>
      <div><dt>CGPA</dt><dd>{percentage === null ? '—' : (percentage / 10).toFixed(2)}</dd></div>
      <div><dt>Grade to date</dt><dd>{percentage === null ? '—' : gradeFor(percentage)}</dd></div>
      <div><dt>Conduct</dt><dd className={percentage === null ? 'exam-conduct-badge default' :
          percentage < 40 ? 'exam-conduct-badge fail' : percentage >= 90 ? 'exam-conduct-badge distinction' : 'exam-conduct-badge default'}>
          {percentage === null ? '—' : conductFor(percentage)}</dd></div>
    </dl>
    <section className="exam-register" aria-label="Semester marks">
      {terms.length ? <>
        <div className="exam-toolbar"><label>Semester <select disabled={busy} value={term} onChange={e => { setPage(1); setTerm(e.target.value); setEditor(null); setError(''); }}>
          {terms.map(value => <option key={value} value={value}>Semester {value}</option>)}
        </select></label>
          <PageSizeControl pageSize={pageSize} onChange={size => { setPageSize(size); setPage(1); }} />
        </div>
        {isAdmin && editor && <form key={editor.markId} className="exam-editor" onSubmit={save}>
          <h3>Edit marks · {editor.subjectName}</h3>
          <label>Course marks (out of 100)<input name="score" type="number" min="0" max="100" required defaultValue={editor.score} /></label>
          <label>Internal marks (out of 40)<input name="internal" type="number" min="0" max="40" defaultValue={editor.internalMark ?? ''} /></label>
          <div className="exam-editor-actions"><button className="exam-primary" disabled={busy}>Save marks</button>
            <button type="button" className="exam-secondary" disabled={busy} onClick={() => { setEditor(null); setError(''); }}>Cancel</button></div>
        </form>}
        {error && <p role="alert" className="exam-error">{error}</p>}
        <div className="exam-table-scroll"><table>
          <caption className="sr-only">Semester {term} marks for {record.student.name}</caption>
          <thead><tr><th>Subject</th><th>Weighted marks</th>{isAdmin && <th>Internal marks</th>}<th>Grade</th>{isAdmin && <th>Action</th>}</tr></thead>
          <tbody>{rows.slice((page - 1) * pageSize, page * pageSize).map(row => {
            const score = scoreOf(row);
            const grade = score === null ? null : gradeFor(score);
            return <tr key={row.markId ?? row.subjectId}>
              <th scope="row"><span>{displayCode(row)}</span>{row.subjectName}</th>
              <td>{score === null ? row.score ?? '—' : score.toFixed(2) + ' / 100'}</td>
              {isAdmin && <td>{row.internalMark == null ? 'Not recorded' : row.internalMark + ' / ' + (row.maxInternal ?? 40)}</td>}
              <td><span className={'exam-grade ' + (grade === null ? 'pending' : grade === 'Fail' ? 'failed' : '')}>{grade ?? '—'}</span></td>
              {isAdmin && <td><button type="button" className="exam-edit" disabled={busy} aria-label={'Edit marks for ' + row.subjectName} onClick={() => {
                if (row.subjectId != null) onEditSemester(record.student, Number(term));
                else { setEditor(row); setError(''); }
              }}>Edit</button></td>}
            </tr>;
          })}</tbody>
        </table></div>
        <PageNavigation page={page} lastPage={Math.ceil(rows.length / pageSize)} setPage={setPage} label="Semester results pagination" />
      </> : <p className="exam-empty">No marks recorded.</p>}
    </section>
  </div>;
}

function Marksheet({ record, canEdit, close }) {
  const [semester, setSemester] = useState(() => Math.max(1, ...record.marks.map((row) => Number(row.semester))));
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [marks, setMarks] = useState(record.marks);
  const [subjects, setSubjects] = useState([]);
  const [catalogVersion, setCatalogVersion] = useState(0);
  const [catalogState, setCatalogState] = useState('loading');
  const [editor, setEditor] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const heading = useRef(null);
  const writePending = useRef(false);

  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const controller = new AbortController();
    setCatalogState('loading');
    api.get('/results/subjects', { signal: controller.signal })
      .then(({ data }) => {
        if (!Array.isArray(data)) throw new Error('Invalid subject list');
        if (!controller.signal.aborted) {
          setSubjects(data.filter(subject => subject.departmentId == null || subject.departmentId === record.student.departmentId));
          setCatalogState('ready');
        }
      })
      .catch(() => { if (!controller.signal.aborted) setCatalogState('error'); });
    return () => controller.abort();
  }, [catalogVersion, record.student.departmentId]);

  const termMarks = marks.filter(mark => Number(mark.semester) === semester);
  const bySubject = new Map(termMarks.map(mark => [mark.subjectId, mark]));
  const courses = subjects.filter(subject => Number(subject.semester) === semester);
  // A published result remains readable if the separate subject catalogue is unavailable.
  const catalogIds = new Set(courses.map(subject => subject.id));
  for (const mark of termMarks) {
    if (!catalogIds.has(mark.subjectId)) courses.push({
      id: mark.subjectId, name: mark.subjectName, code: mark.subjectCode,
      maxInternal: mark.maxInternal, maxSemester: mark.maxSemester,
    });
  }
  const total = termMarks.reduce((sum, row) => sum + Number(row.total), 0);
  const max = termMarks.length * 100;
  const percentage = max ? total / termMarks.length : null;

  function changeEditor(value) {
    setEditor(value);
    setError('');
    setMessage('');
  }

  async function save(event) {
    event.preventDefault();
    if (writePending.current) return;
    const form = Object.fromEntries(new FormData(event.currentTarget));
    writePending.current = true;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      if (editor === 'subject') {
        const { data: subject } = await api.post('/results/subjects', {
          name: form.name.trim(), code: form.code.trim().toUpperCase(), semester,
          maxInternal: 40, maxSemester: 80,
        });
        setSubjects(current => [...current.filter(item => item.id !== subject.id), subject]);
        setEditor(null);
        setMessage('Subject saved.');
        // The API upserts by code. Re-read graded marks in case the subject's maxima or semester changed.
        try {
          const { data } = await api.get('/results/marks', { params: { studentId: record.student.id } });
          setMarks(data);
        } catch {
          setError('The subject was saved. Reopen this marksheet to refresh grades.');
        }
      } else {
        const { data: mark } = await api.post('/results/marks', {
          studentId: record.student.id, subjectId: editor.id,
          internalMark: Number(form.internalMark), semesterMark: Number(form.semesterMark),
        });
        setMarks(current => [...current.filter(item => item.subjectId !== mark.subjectId), mark]);
        setEditor(null);
        setMessage('Marks saved.');
      }
    } catch (err) {
      setError(errorMessage(err, 'Could not save your changes. Please try again.'));
    } finally {
      writePending.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="exam-portal">
      <header className="exam-record-head">
        <div>
          <h2 id="results-heading" ref={heading} tabIndex={-1}>Semester results</h2>
          <p>{record.student.name} <span aria-hidden="true">·</span> {record.student.registrationNumber}</p>
        </div>
        {close && <button className="exam-secondary" type="button" disabled={saving} onClick={close}>Close marksheet</button>}
      </header>

      <dl className="exam-totals">
        <div><dt>Published marks</dt><dd>{max ? <>{total}<small> / {max}</small></> : '—'}</dd></div>
        <div><dt>Percentage</dt><dd>{percentage === null ? '—' : percentage.toFixed(2) + '%'}</dd></div>
        <div><dt>CGPA</dt><dd>{percentage === null ? '—' : (percentage / 10).toFixed(2)}</dd></div>
        <div><dt>Grade to date</dt><dd>{percentage === null ? '—' : gradeFor(percentage)}</dd></div>
        <div><dt>Conduct</dt><dd className={percentage === null ? 'exam-conduct-badge default' :
          percentage < 40 ? 'exam-conduct-badge fail' : percentage >= 90 ? 'exam-conduct-badge distinction' : 'exam-conduct-badge default'}>
          {percentage === null ? '—' : (percentage >= 90 ? 'Passed With Distinction' : percentage >= 80 ? 'Excellent' :
            percentage >= 70 ? 'Great' : percentage >= 60 ? 'Good' : percentage >= 40 ? 'Satisfactory' : 'FAIL')}</dd></div>
      </dl>

      <section className="exam-register" aria-label="Semester marks">
        <div className="exam-toolbar">
          <label>Semester <select value={semester} disabled={saving} onChange={event => {
            setPage(1); setSemester(Number(event.target.value)); changeEditor(null);
          }}>
            {semesters.map(n => <option key={n} value={n}>Semester {n}</option>)}
          </select></label>
          <PageSizeControl pageSize={pageSize} onChange={size => { setPageSize(size); setPage(1); }} />
          {canEdit && !editor && <button className="exam-secondary" type="button" disabled={catalogState === 'loading'}
            onClick={() => changeEditor('subject')}>Add subject</button>}
        </div>
        {editor && canEdit && (
          <form className="exam-editor" key={editor.id ?? 'subject'} onSubmit={save}>
            <h3>{editor === 'subject' ? 'Add subject' : 'Edit marks · ' + editor.name}</h3>
            {editor === 'subject' ? (
              <>
                <label>Subject name<input name="name" minLength={2} maxLength={120} required /></label>
                <label>Subject code<input name="code" minLength={2} maxLength={30} pattern="[A-Za-z0-9._\-]+" required /></label>
                <p>Marks are out of 40 internal and 80 exam.</p>
              </>
            ) : (
              <>
                <label>Internal mark (out of {editor.maxInternal})<input name="internalMark" type="number" min="0"
                  max={editor.maxInternal} defaultValue={bySubject.get(editor.id)?.internalMark ?? ''} required /></label>
                <label>Exam mark (out of {editor.maxSemester})<input name="semesterMark" type="number" min="0"
                  max={editor.maxSemester} defaultValue={bySubject.get(editor.id)?.semesterMark ?? ''} required /></label>
              </>
            )}
            <div className="exam-editor-actions">
              <button className="exam-primary" disabled={saving} type="submit">{saving ? 'Saving…' : 'Save'}</button>
              <button className="exam-secondary" disabled={saving} type="button" onClick={() => changeEditor(null)}>Cancel</button>
            </div>
          </form>
        )}
        {error && <p role="alert" className="exam-error">{error}</p>}
        {message && <p role="status" className="exam-notice">{message}</p>}
        {catalogState === 'error' && <p role="alert" className="exam-error">The subject list could not be loaded.{' '}
          <button type="button" onClick={() => setCatalogVersion(n => n + 1)}>Try again</button></p>}
        {courses.length > 0 ? (
          <div className="exam-table-scroll" tabIndex={0} role="region" aria-label="Subject marks table">
            <table>
              <caption className="sr-only">Semester {semester} marks for {record.student.name}</caption>
              <thead><tr><th scope="col">Subject</th><th scope="col">Internal</th><th scope="col">Exam</th><th scope="col">Weighted total</th><th scope="col">Grade</th>{canEdit && <th scope="col">Action</th>}</tr></thead>
              <tbody>{courses.slice((page - 1) * pageSize, page * pageSize).map(course => {
                const mark = bySubject.get(course.id);
                return <tr key={course.id}>
                  <th scope="row"><span>{course.code}</span>{course.name}</th>
                  <td>{mark ? mark.internalMark + ' / ' + course.maxInternal : '—'}</td>
                  <td>{mark ? mark.semesterMark + ' / ' + course.maxSemester : '—'}</td>
                  <td>{mark ? mark.total + ' / 100' : '—'}</td>
                  <td><span className={'exam-grade ' + (!mark ? 'pending' : mark.grade === 'Fail' ? 'failed' : '')}>{mark?.grade ?? 'Pending'}</span></td>
                  {canEdit && <td><button className="exam-edit" type="button" disabled={saving} aria-label={'Edit marks for ' + course.name} onClick={() => changeEditor(course)}>Edit</button></td>}
                </tr>;
              })}</tbody>
            </table>
          </div>
        ) : catalogState !== 'error' && <p className="exam-empty" role="status">{catalogState === 'loading' ? 'Loading subjects…' : 'No subjects have been added for this semester.'}</p>}
        <PageNavigation page={page} lastPage={Math.ceil(courses.length / pageSize)} setPage={setPage} label="Semester results pagination" />
      </section>
    </div>
  );
}
