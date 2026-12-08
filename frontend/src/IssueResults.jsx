import { useEffect, useState } from 'react';
import ResultsPanel from './ResultsPanel';
import { DEFAULT_PAGE_SIZE, PageNavigation, PageSizeControl } from './TablePagination';
import { api } from './services/api';
import { conductFor, gradeFor, gradePointFor, PASS_MARK, sgpaOf } from './resultGrades';
import Select from './Select.jsx';

const semesters = [1, 2, 3, 4, 5, 6, 7, 8];
const errorText = (error) => {
  const message = error?.response?.data?.message;
  return Array.isArray(message) ? message.join(' ') : message || 'Request failed. Please try again.';
};
/** Internal is out of 40 and counted in full; external is out of 100 and counts for 60%. */
const INTERNAL_MAX = 40;
const EXTERNAL_MAX = 100;
const score = (internal, external) => Number(internal) + Number(external) * 0.6;

async function loadPublicationStatuses(studentIds, signal) {
  if (!studentIds.length) return [];
  const params = { studentIds: studentIds.join(',') };
  try {
    const { data } = await api.get('/results/statuses', { params, signal });
    return data;
  } catch (error) {
    // Older servers require a numeric semester and return every student's status for that term.
    if (signal.aborted || error.response?.status !== 400 ||
        error.response.data?.message !== 'Validation failed (numeric string is expected)') throw error;
  }
  const visibleStudents = new Set(studentIds);
  const terms = await Promise.all(semesters.map(async semester => {
    const { data } = await api.get('/results/statuses', { params: { ...params, semester }, signal });
    return data.filter(row => visibleStudents.has(row.studentId)).map(row => ({ ...row, semester }));
  }));
  return terms.flat();
}

export default function IssueResults({ initialEdit = null }) {
  const [students, setStudents] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [totalPages, setTotalPages] = useState(1);
  const [selected, setSelected] = useState(initialEdit?.student ?? null);
  const [viewing, setViewing] = useState(null);
  const [statuses, setStatuses] = useState([]);
  const [semester, setSemester] = useState(initialEdit ? String(initialEdit.semester) : '');
  const [departmentId, setDepartmentId] = useState(String(initialEdit?.student.departmentId ?? ''));
  const [subjects, setSubjects] = useState([]);
  const [entries, setEntries] = useState({});
  const [savedMarks, setSavedMarks] = useState([]);
  const [lockedInternal, setLockedInternal] = useState([]);
  const [status, setStatus] = useState('Not issued yet');
  const [loading, setLoading] = useState(true);
  const [loadingMarks, setLoadingMarks] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [addingSubject, setAddingSubject] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    Promise.all([
      api.get('/students', { params: { page, limit: pageSize, search: search.trim() || undefined }, signal: controller.signal }),
      api.get('/results/departments', { signal: controller.signal }),
    ]).then(async ([studentsResponse, departmentsResponse]) => {
      const rows = studentsResponse.data.data ?? [];
      const ids = rows.map(student => student.id);
      const publications = await loadPublicationStatuses(ids, controller.signal);
      if (controller.signal.aborted) return;
      setStudents(rows);
      setStatuses(publications);
      const lastPage = Math.max(1, studentsResponse.data.totalPages ?? 1);
      setTotalPages(lastPage);
      if (page > lastPage) setPage(lastPage);
      setDepartments(departmentsResponse.data);
    }).catch((failure) => { if (!controller.signal.aborted) setError(errorText(failure)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, pageSize, search, revision]);

  useEffect(() => {
    setSubjects([]); setEntries({}); setSavedMarks([]); setLockedInternal([]); setStatus('Not issued yet');
    if (!selected || !semester || !departmentId) return;
    const controller = new AbortController();
    setLoadingMarks(true); setError('');
    Promise.all([
      api.get('/results/subjects', { params: { semester, departmentId }, signal: controller.signal }),
      api.get('/results/marks', { params: { studentId: selected.id, semester }, signal: controller.signal }),
      api.get('/results/imported-internal', { params: { studentId: selected.id, semester }, signal: controller.signal }),
      api.get('/results/statuses', { params: { semester, studentIds: String(selected.id) }, signal: controller.signal }),
    ]).then(([catalog, marks, imported, statuses]) => {
      if (controller.signal.aborted) return;
      const saved = marks.data.filter((mark) => Number(mark.departmentId) === Number(departmentId) ||
        catalog.data.some((subject) => subject.id === mark.subjectId));
      const savedById = new Map(saved.map((mark) => [mark.subjectId, mark]));
      const importedById = new Map(imported.data.map((mark) => [mark.subjectId, mark]));
      setLockedInternal(imported.data.map((mark) => mark.subjectId));
      setSubjects(catalog.data);
      setSavedMarks(saved);
      setEntries(Object.fromEntries(catalog.data.map((subject) => [subject.id, {
        internal: savedById.has(subject.id) ? String(savedById.get(subject.id).internalMark)
          : importedById.has(subject.id) ? String(importedById.get(subject.id).internalMark) : '',
        external: savedById.has(subject.id) ? String(savedById.get(subject.id).semesterMark) : '',
      }])));
      const result = statuses.data.find((item) => item.studentId === selected.id);
      setStatus(saved.some(mark => !mark.published) ? 'Draft' : result?.published ? 'Published' : 'Not issued yet');
    }).catch((failure) => { if (!controller.signal.aborted) setError(errorText(failure)); })
      .finally(() => { if (!controller.signal.aborted) setLoadingMarks(false); });
    return () => controller.abort();
  }, [selected, semester, departmentId, revision]);

  const valid = subjects.length > 0 && subjects.every((subject) => {
    const row = entries[subject.id];
    return row && row.internal !== '' && row.external !== '' &&
      Number.isInteger(Number(row.internal)) && Number.isInteger(Number(row.external)) &&
      Number(row.internal) >= 0 && Number(row.internal) <= INTERNAL_MAX &&
      Number(row.external) >= 0 && Number(row.external) <= EXTERNAL_MAX;
  });
  const changed = subjects.some((subject) => {
    const row = entries[subject.id];
    const saved = savedMarks.find((mark) => mark.subjectId === subject.id);
    return row && (row.internal !== '' || row.external !== '') &&
      (!saved || Number(row.internal) !== saved.internalMark || Number(row.external) !== saved.semesterMark);
  });
  const total = valid ? subjects.reduce((sum, subject) => sum + score(entries[subject.id].internal, entries[subject.id].external), 0) : null;
  const percentage = total === null ? null : total / subjects.length;
  const sgpa = total === null ? null : sgpaOf(subjects.map((subject) => {
    const value = score(entries[subject.id].internal, entries[subject.id].external);
    return { credits: subject.credits, gradePoint: gradePointFor(value), grade: gradeFor(value) };
  }));

  function openStudent(student, term = '') {
    setViewing(null); setAddingSubject(false);
    setSelected(student); setSemester(String(term)); setError(''); setNotice('');
    setDepartmentId(String(student.departmentId ?? departments.find((item) => item.name === student.department)?.id ?? ''));
  }

  function editMark(subjectId, field, value) {
    const maximum = field === 'internal' ? INTERNAL_MAX : EXTERNAL_MAX;
    const bounded = value === '' || !Number.isFinite(Number(value)) ? ''
      : String(Math.min(maximum, Math.max(0, Number(value))));
    setEntries((current) => ({ ...current, [subjectId]: { ...current[subjectId], [field]: bounded } }));
    setNotice('');
  }

  function updateStatus(published) {
    setStatuses(current => {
      const isTerm = row => row.studentId === selected.id && Number(row.semester) === Number(semester);
      const historical = current.find(isTerm)?.imported === true;
      return [...current.filter(row => !isTerm(row)), {
        studentId: selected.id, semester: Number(semester), published: published || historical, imported: historical,
      }];
    });
  }

  async function save(event) {
    event.preventDefault();
    if (!valid || !selected) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const saved = [];
      for (const subject of subjects) {
        const row = entries[subject.id];
        const response = await api.post('/results/marks', {
          studentId: selected.id, subjectId: subject.id,
          internalMark: Number(row.internal), semesterMark: Number(row.external),
        });
        saved.push(response.data);
      }
      setSavedMarks(saved);
      updateStatus(false);
      setStatus('Draft');
      setNotice('All subject marks saved as draft. Publish when ready.');
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  async function publish() {
    if (!selected || !semester || changed || savedMarks.length !== subjects.length) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api.post('/results/publish', { studentId: selected.id, semester: Number(semester) });
      updateStatus(true);
      setViewing({ ...selected, initialSemester: Number(semester) }); setSelected(null);
      setStatus('Published');
      setNotice('Result published. The student can see it in Semester Results.');
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  async function addSubject(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setError(''); setNotice('');
    try {
      const { data } = await api.post('/results/department-subjects', {
        departmentId: Number(departmentId), semester: Number(semester),
        name: String(form.get('name')).trim(), code: String(form.get('code')).trim(),
      });
      setSubjects((current) => [...current, data]);
      setEntries((current) => ({ ...current, [data.id]: { internal: '', external: '' } }));
      setAddingSubject(false);
      setNotice('Subject added to this department and semester.');
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  if (viewing) return <section aria-labelledby="issue-results-heading">
    <div className="student-register__header">
      <h2 id="issue-results-heading" tabIndex={-1}>Publish Result</h2>
      <button type="button" className="student-register__secondary" onClick={() => openStudent(viewing)}>Manage semesters</button>
    </div>
    <ResultsPanel key={viewing.id} registrationNumber={viewing.registrationNumber} initialSemester={viewing.initialSemester}
      isAdmin defaultView="detailed" onClose={() => { setViewing(null); setNotice(''); }}
      onEditSemester={(_, term) => openStudent(viewing, term)} />
    {notice && <p role="status" className="student-register__notice">{notice}</p>}
  </section>;

  return <section className="student-register" aria-labelledby="issue-results-heading">
    <div className="student-register__header"><h2 id="issue-results-heading" tabIndex={-1}>Publish Result</h2></div>
    {!selected && <div className="student-register__sheet">
      <div className="student-register__toolbar"><label className="student-register__search"><span className="sr-only">Search students for results</span>
        <input type="search" placeholder="Search students" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
      </label>
        <PageSizeControl pageSize={pageSize} onChange={size => { setPageSize(size); setPage(1); }} />
      </div>
      {loading && <p className="student-register__empty" role="status">Loading students…</p>}
      {!loading && !students.length && <p className="student-register__empty">No students found.</p>}
      {!loading && students.length > 0 && <div className="student-register__scroll" role="region" tabIndex={0} aria-label="Student result publications"><table>
        <thead><tr><th>Student</th><th>Registration no.</th><th>Department</th><th>Result status</th><th>Action</th></tr></thead>
        <tbody>{students.map((student) => {
          const terms = statuses.filter(item => item.studentId === student.id);
          const issued = terms.some(item => item.published);
          return <tr key={student.id}><th scope="row">{student.name}</th>
          <td data-label="Registration no.">{student.registrationNumber || 'Unassigned'}</td><td data-label="Department">{student.department || 'Unassigned'}</td>
          <td data-label="Result status"><span className={'publish-status publish-status--' + (issued ? 'published' : terms.length ? 'draft' : 'none')}>{issued ? 'Published' : terms.length ? 'Draft' : 'Not issued yet'}</span></td>
          <td data-label="Action"><button type="button" className="student-register__action" disabled={busy} onClick={() => {
            if (issued) { setSelected(null); setViewing(student); setNotice(''); setError(''); }
            else openStudent(student);
          }}>{issued ? 'Issued Results' : 'Issue Result'}</button></td>
        </tr>; })}</tbody>
      </table></div>}
      {!loading && <PageNavigation page={page} lastPage={totalPages} setPage={setPage} label="Publish Result pagination" />}
    </div>}
    {selected && <div className="student-register__editor">
      <div className="student-register__header"><h3>{selected.name} · {selected.registrationNumber || 'Registration number unassigned'}</h3>
        <button type="button" className="student-register__secondary" disabled={busy} onClick={() => setSelected(null)}>Close</button></div>
      <div className="student-register__fields">
        <label>Semester<Select disabled={busy} value={semester} onChange={(event) => setSemester(event.target.value)}><option value="">Select semester</option>
          {semesters.map((number) => <option key={number} value={number}>Semester {number}</option>)}</Select></label>
        <label>Department<Select disabled={busy} value={departmentId} onChange={(event) => setDepartmentId(event.target.value)}><option value="">Select department</option>
          {departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></label>
      </div>
      {semester && departmentId && <>
        <p>Result status: <strong className={'publish-status publish-status--' + (status === 'Published' ? 'published' : status === 'Draft' ? 'draft' : 'none')}>{status}</strong></p>
        {semester === '8' && <><button type="button" className="student-register__secondary" onClick={() => setAddingSubject((value) => !value)}>
          {addingSubject ? 'Cancel subject' : 'Add semester 8 subject'}</button>
          {addingSubject && <form onSubmit={addSubject}><div className="student-register__fields">
            <label>Subject name<input name="name" minLength="2" maxLength="120" required /></label>
            <label>Subject code<input name="code" minLength="2" maxLength="12" pattern="[A-Za-z0-9._\-]+" required /></label>
          </div><button className="student-register__primary" disabled={busy}>Save subject</button></form>}</>}
        {loadingMarks ? <p role="status">Loading department subjects…</p> : subjects.length === 0 ?
          <p>No subjects are configured for this department in semester {semester}.</p> :
          <form onSubmit={save}><div className="student-register__scroll" role="region" tabIndex={0} aria-label="Subject marks"><table>
            <thead><tr><th>Subject</th><th>Internal (40)</th><th>External (100, 60% counted)</th><th>Weighted total (100)</th></tr></thead>
            <tbody>{subjects.map((subject) => { const row = entries[subject.id] || { internal: '', external: '' };
              const rowValid = row.internal !== '' && row.external !== '' &&
                Number.isInteger(Number(row.internal)) && Number.isInteger(Number(row.external)) &&
                Number(row.internal) >= 0 && Number(row.internal) <= INTERNAL_MAX &&
                Number(row.external) >= 0 && Number(row.external) <= EXTERNAL_MAX;
              return <tr key={subject.id}><th scope="row">{subject.name} ({subject.code})</th>
                <td data-label="Internal (40)"><input aria-label={`${subject.name} internal marks`} type="number" min="0" max="40" step="1" required readOnly={lockedInternal.includes(subject.id)} value={row.internal} onChange={(event) => editMark(subject.id, 'internal', event.target.value)} /></td>
                <td data-label="External (100)"><input aria-label={`${subject.name} external marks`} type="number" min="0" max={EXTERNAL_MAX} step="1" required value={row.external} onChange={(event) => editMark(subject.id, 'external', event.target.value)} /></td>
                <td data-label="Weighted total" className="student-register__number">{rowValid ? score(row.internal, row.external).toFixed(2) : '—'}</td></tr>;
            })}</tbody>
          </table></div><button className="student-register__primary" disabled={busy || !valid || !changed}>Save draft marks</button></form>}
        <div className="exam-totals" style={{ marginTop: '1rem' }}>
          <div><dt>Weighted marks</dt><dd>{total === null ? '—' : `${total.toFixed(2)} / ${subjects.length * 100}`}</dd></div>
          <div><dt>Percentage</dt><dd>{percentage === null ? '—' : `${percentage.toFixed(2)}%`}</dd></div>
          <div><dt>SGPA</dt><dd>{sgpa === null ? '—' : sgpa.toFixed(2)}</dd></div>
          <div><dt>Grade</dt><dd>{percentage === null ? '—' : gradeFor(percentage)}</dd></div>
          <div><dt>Conduct</dt><dd className={percentage !== null && percentage < PASS_MARK ? 'exam-conduct-fail' : percentage !== null && percentage >= 90 ? 'exam-conduct-distinction' : ''}>{percentage === null ? '—' : conductFor(percentage)}</dd></div>
        </div>
        <button type="button" className="student-register__primary" disabled={busy || status === 'Published' || changed || !subjects.length || savedMarks.length !== subjects.length || !selected.registrationNumber} onClick={publish}>Publish Result</button>
        {changed && <p>Save all changed marks before publishing.</p>}
      </>}
    </div>}
    {error && <p role="alert" className="student-register__error">{error} <button type="button" onClick={() => setRevision((value) => value + 1)}>Retry</button></p>}
    {notice && <p role="status" className="student-register__notice">{notice}</p>}
  </section>;
}
