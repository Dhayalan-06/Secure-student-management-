import { useEffect, useRef, useState } from 'react';
import { api } from './services/api';
import CtaButton from './CtaButton';
import Select from './Select.jsx';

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
    link.download = filename || 'document.pdf';
    document.body.appendChild(link);
    link.click();
    link.remove();
  } else {
    window.open(blobUrl, '_blank', 'noopener');
  }
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
}

export default function MaterialForum({ isAdmin, isStudent, students, activeTab, onSwitchTab }) {
  const canChooseDepartment = !isStudent;
  const ownProfile = isStudent ? students[0] : null;
  const [departments, setDepartments] = useState([]);
  const [department, setDepartment] = useState('');
  const [semester, setSemester] = useState('');
  const [subjects, setSubjects] = useState([]);
  const [subjectId, setSubjectId] = useState('');
  const [subjectsStatus, setSubjectsStatus] = useState('idle');
  const [materials, setMaterials] = useState([]);
  const [materialsStatus, setMaterialsStatus] = useState('idle');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [refresh, setRefresh] = useState(0);
  const studentSemesters = ownProfile ? SEMESTERS.filter((n) => n <= (ownProfile.currentSemester || 1)) : [];

  useEffect(() => {
    if (!canChooseDepartment) return;
    const controller = new AbortController();
    api.get('/materials/departments', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setDepartments(data); })
      .catch((e) => { if (!controller.signal.aborted) setError(errorMessage(e, 'Could not load departments')); });
    return () => controller.abort();
  }, [canChooseDepartment]);

  useEffect(() => {
    if (isStudent) {
      setSemester((current) => current || (ownProfile?.currentSemester ? String(ownProfile.currentSemester) : ''));
    }
  }, [isStudent, ownProfile]);

  useEffect(() => {
    setSubjectId('');
    setSubjects([]);
    if (canChooseDepartment && (!department || !semester)) return;
    if (isStudent && !semester) return;
    const controller = new AbortController();
    setSubjectsStatus('loading');
    api.get('/materials/subjects', {
      params: canChooseDepartment ? { departmentId: department, semester } : { semester },
      signal: controller.signal,
    })
      .then(({ data }) => { if (!controller.signal.aborted) { setSubjects(data); setSubjectsStatus('ready'); } })
      .catch((e) => { if (!controller.signal.aborted) { setSubjectsStatus('error'); setError(errorMessage(e, 'Could not load subjects')); } });
    return () => controller.abort();
  }, [canChooseDepartment, isStudent, department, semester]);

  useEffect(() => {
    if (!subjectId) { setMaterials([]); return; }
    const controller = new AbortController();
    setMaterialsStatus('loading');
    api.get('/materials', { params: { subjectId }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) { setMaterials(data); setMaterialsStatus('ready'); } })
      .catch((e) => { if (!controller.signal.aborted) { setMaterialsStatus('error'); setError(errorMessage(e, 'Could not load materials')); } });
    return () => controller.abort();
  }, [subjectId, refresh]);

  const notes = materials.filter((m) => m.materialType === 'note');
  const papers = materials.filter((m) => m.materialType === 'pyq' || m.materialType === 'model');

  async function read(id) {
    setError('');
    try { await openBlob(`/materials/${id}/file?mode=read`); } catch (e) { setError(errorMessage(e, 'Could not open this document')); }
  }
  async function download(id, filename) {
    setError('');
    try { await openBlob(`/materials/${id}/file?mode=download`, { download: true, filename }); } catch (e) { setError(errorMessage(e, 'Could not download this document')); }
  }
  async function remove(id) {
    setError(''); setMessage('');
    try { await api.delete(`/materials/${id}`); setMessage('Removed.'); setRefresh((v) => v + 1); } catch (e) { setError(errorMessage(e, 'Could not delete this item')); }
  }

  return (
    <div className="forum-page mat-page">
      <header className="forum-header">
        <h2 id={activeTab === 'notes' ? 'material-notes-heading' : 'material-pyq-heading'} tabIndex={-1}>{activeTab === 'pyq' ? "PYQ's" : 'Material Forum'}</h2>
        <p>{activeTab === 'pyq' ? 'Previous Year Question Papers and practice papers.' : 'Course notes for your subjects.'}</p>
      </header>

      {/* ── centered filter bar ── */}
      <div className="mat-filter-bar">
        {canChooseDepartment && (
          <label className="mat-filter-field">
            <span>Department</span>
            <Select value={department} onChange={(e) => { setDepartment(e.target.value); setSemester(''); }}>
              <option value="">All departments</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </label>
        )}
        {isStudent && ownProfile && (
          <label className="mat-filter-field">
            <span>Department</span>
            <input value={ownProfile.department || '—'} readOnly />
          </label>
        )}
        <label className="mat-filter-field">
          <span>Semester</span>
          <Select value={semester} onChange={(e) => setSemester(e.target.value)} disabled={canChooseDepartment && !department}>
            <option value="">Pick semester</option>
            {(isStudent ? studentSemesters : SEMESTERS).map((n) => <option key={n} value={n}>Semester {n}</option>)}
          </Select>
        </label>
        <label className="mat-filter-field">
          <span>Subject</span>
          <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} disabled={subjectsStatus !== 'ready' || !subjects.length}>
            <option value="">{subjectsStatus === 'loading' ? 'Loading…' : 'Pick subject'}</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
          </Select>
        </label>
      </div>

      {subjectsStatus === 'ready' && semester && !subjects.length && (
        <p className="forum-hint" style={{ textAlign: 'center' }}>No subjects set up for this department and semester yet.</p>
      )}

      {message && <p role="status" className="forum-notice">{message}</p>}
      {error && <p role="alert" className="forum-error">{error}</p>}

      <div className="forum-tabs" role="tablist" aria-label="Material Forum sections">
        <button type="button" role="tab" aria-selected={activeTab === 'notes'} className={activeTab === 'notes' ? 'forum-tab active' : 'forum-tab'} onClick={() => onSwitchTab('notes')}>Course Notes</button>
        <button type="button" role="tab" aria-selected={activeTab === 'pyq'} className={activeTab === 'pyq' ? 'forum-tab active' : 'forum-tab'} onClick={() => onSwitchTab('pyq')}>PYQ&apos;s</button>
      </div>

      {subjectId && (
        activeTab === 'notes'
          ? <CourseNotes key={subjectId} isAdmin={isAdmin} subjectId={subjectId} notes={notes} status={materialsStatus}
              onRead={read} onDownload={download} onDelete={remove} onSaved={() => { setMessage('Note saved.'); setRefresh((v) => v + 1); }} setError={setError} />
          : <PyqModelPapers key={subjectId} isAdmin={isAdmin} subjectId={subjectId} papers={papers} status={materialsStatus}
              onRead={read} onDownload={download} onDelete={remove} onSaved={() => { setMessage('Paper saved.'); setRefresh((v) => v + 1); }} setError={setError} />
      )}
      {!subjectId && selectedSubjectHint(canChooseDepartment, department, semester)}
    </div>
  );
}

function selectedSubjectHint(canChooseDepartment, department, semester) {
  if (canChooseDepartment && !department) return <p className="forum-hint">Select a department to get started.</p>;
  if (!semester) return <p className="forum-hint">Select a semester to get started.</p>;
  return <p className="forum-hint">Select a subject to view its materials.</p>;
}

function CourseNotes({ isAdmin, subjectId, notes, status, onRead, onDownload, onDelete, onSaved, setError }) {
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  return (
    <section aria-label="Course notes" className="forum-section">
      {isAdmin && (
        <div className="forum-toolbar">
          <button type="button" className="mat-add-btn" onClick={() => { setEditing(null); setShowForm((v) => !v); }}>
            {showForm ? '✕ Cancel' : '+ Add note'}
          </button>
        </div>
      )}
      {isAdmin && showForm && (
        <MaterialForm key={editing?.id ?? 'new'} subjectId={subjectId} materialType="note" editing={editing}
          onDone={() => { setShowForm(false); setEditing(null); onSaved(); }} setError={setError} />
      )}
      {status === 'loading' && <p className="forum-hint">Loading notes…</p>}
      {status === 'ready' && !notes.length && <p className="forum-empty">No notes have been uploaded for this subject yet.</p>}
      {status === 'ready' && notes.length > 0 && (
        <ul className="mat-notes-list">
          {notes.map((note, i) => (
            <li key={note.id} className="mat-note-row" style={{ '--i': i }}>
              <span className="mat-note-icon" aria-hidden="true">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                  <polyline points="14 2 14 8 20 8"/>
                  <line x1="16" y1="13" x2="8" y2="13"/>
                  <line x1="16" y1="17" x2="8" y2="17"/>
                </svg>
              </span>
              <span className="mat-note-title">{note.title}</span>
              <span className="mat-note-actions">
                <button type="button" className="mat-note-btn" onClick={() => onRead(note.id)}>Read</button>
                <button type="button" className="mat-note-btn" onClick={() => onDownload(note.id, note.originalFilename)}>Download</button>
                {isAdmin && <button type="button" className="mat-note-btn" onClick={() => { setEditing(note); setShowForm(true); }}>Replace</button>}
                {isAdmin && <button type="button" className="mat-note-btn danger" onClick={() => onDelete(note.id)}>Delete</button>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PyqModelPapers({ isAdmin, subjectId, papers, status, onRead, onDownload, onDelete, onSaved, setError }) {
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [selectedId, setSelectedId] = useState('');
  useEffect(() => { if (papers.length && !papers.some((p) => String(p.id) === selectedId)) setSelectedId(String(papers[0].id)); }, [papers]);
  const selected = papers.find((p) => String(p.id) === selectedId);
  const paperLabel = (p) => `${p.paperLabel ? p.paperLabel + ' — ' : ''}${p.materialType === 'pyq' ? 'Previous Year Paper' : 'Practice Paper'}${p.paperLabel ? '' : ' — ' + (p.materialType === 'model' ? p.title.replace(/Model Paper/gi, 'Practice Paper') : p.title)}`;

  return (
    <section aria-label="PYQ's and practice papers" className="forum-section">
      {isAdmin && (
        <div className="forum-toolbar">
          <button type="button" className="mat-add-btn" onClick={() => { setEditing(null); setShowForm((v) => !v); }}>
            {showForm ? '✕ Cancel' : '+ Add paper'}
          </button>
        </div>
      )}
      {isAdmin && showForm && (
        <PaperForm key={editing?.id ?? 'new'} subjectId={subjectId} editing={editing}
          onDone={() => { setShowForm(false); setEditing(null); onSaved(); }} setError={setError} />
      )}
      {status === 'loading' && <p className="forum-hint">Loading papers…</p>}
      {status === 'ready' && !papers.length && <p className="forum-empty">No PYQ&apos;s or practice papers have been uploaded for this subject yet.</p>}
      {status === 'ready' && papers.length > 0 && (
        <>
          <label className="forum-paper-select">Choose a paper
            <Select value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
              {papers.map((p) => <option key={p.id} value={p.id}>{paperLabel(p)}</option>)}
            </Select>
          </label>
          {selected && (
            <div className="forum-paper-actions">
              <button type="button" onClick={() => onRead(selected.id)}>Preview</button>
              <button type="button" onClick={() => onDownload(selected.id, selected.materialType === 'model' ? selected.originalFilename.replace(/_Model_/g, '_Practice_') : selected.originalFilename)}>Download</button>
              {isAdmin && <button type="button" onClick={() => { setEditing(selected); setShowForm(true); }}>Replace</button>}
              {isAdmin && <button type="button" className="forum-danger" onClick={() => onDelete(selected.id)}>Delete</button>}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function MaterialForm({ subjectId, materialType, editing, onDone, setError }) {
  const [title, setTitle] = useState(editing?.title || '');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      const form = new FormData();
      form.append('subjectId', subjectId);
      form.append('materialType', materialType);
      form.append('title', title.trim());
      if (fileRef.current?.files?.[0]) form.append('file', fileRef.current.files[0]);
      if (editing) await api.patch(`/materials/${editing.id}`, form);
      else await api.post('/materials', form);
      onDone();
    } catch (e2) {
      setError(e2?.response?.data?.message || 'Could not save this note');
    } finally { setBusy(false); }
  }
  return (
    <form className="forum-form" onSubmit={submit}>
      <label>Title<input value={title} onChange={(e) => setTitle(e.target.value)} required minLength={2} maxLength={200} /></label>
      <label>PDF file<input ref={fileRef} type="file" accept="application/pdf" required={!editing} /></label>
      {editing && <p className="forum-hint">Choosing a new file replaces the existing one; leave empty to keep it.</p>}
      <CtaButton type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save note'}</CtaButton>
    </form>
  );
}

function PaperForm({ subjectId, editing, onDone, setError }) {
  const [title, setTitle] = useState(editing?.title || '');
  const [paperType, setPaperType] = useState(editing?.materialType || 'pyq');
  const [paperLabel, setPaperLabel] = useState(editing?.paperLabel || '');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      const form = new FormData();
      form.append('subjectId', subjectId);
      form.append('materialType', paperType);
      form.append('title', title.trim());
      if (paperLabel.trim()) form.append('paperLabel', paperLabel.trim());
      if (fileRef.current?.files?.[0]) form.append('file', fileRef.current.files[0]);
      if (editing) await api.patch(`/materials/${editing.id}`, form);
      else await api.post('/materials', form);
      onDone();
    } catch (e2) {
      setError(e2?.response?.data?.message || 'Could not save this paper');
    } finally { setBusy(false); }
  }
  return (
    <form className="forum-form" onSubmit={submit}>
      <label>Paper type
        <Select value={paperType} onChange={(e) => setPaperType(e.target.value)} disabled={Boolean(editing)}>
          <option value="pyq">Previous Year Paper</option>
          <option value="model">Practice Paper</option>
        </Select>
      </label>
      <label>Year / session label (optional)<input value={paperLabel} onChange={(e) => setPaperLabel(e.target.value)} maxLength={120} placeholder="e.g. Nov 2025" /></label>
      <label>Title<input value={title} onChange={(e) => setTitle(e.target.value)} required minLength={2} maxLength={200} placeholder="e.g. Practice Paper 1" /></label>
      <label>PDF file<input ref={fileRef} type="file" accept="application/pdf" required={!editing} /></label>
      {editing && <p className="forum-hint">Choosing a new file replaces the existing one; leave empty to keep it.</p>}
      <CtaButton type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save paper'}</CtaButton>
    </form>
  );
}
