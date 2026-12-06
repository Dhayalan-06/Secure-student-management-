import { useEffect, useState } from 'react';
import { api } from './services/api';
import Select from './Select.jsx';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

function safeFilename(name) {
  return (name || 'Student').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '_') || 'Student';
}

function readText(blob) {
  if (typeof blob.text === 'function') return blob.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

// PDF requests ask for a Blob, so an API error arrives as a Blob too: read its JSON message.
async function errorMessage(error, fallback) {
  let data = error?.response?.data;
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    try { data = JSON.parse(await readText(data)); } catch { data = null; }
  }
  const message = data?.message;
  return Array.isArray(message) ? message.join(' ') : message || fallback;
}

const pct = (totals) => (totals.percentage === null ? '—' : `${totals.percentage.toFixed(2)}%`);
const gpa = (value) => (value === null || value === undefined ? '—' : Number(value).toFixed(2));
const mark = (value, max) => (value === null || value === undefined ? '—' : max ? `${value} / ${max}` : String(value));
const semesterName = (n) => `Semester ${n} (${ROMAN[n - 1] ?? n})`;

/**
 * Loads the released semester marksheets and CMM availability from POST /results/sheets,
 * which applies the same access rules as lookup (students: own record, published only).
 */
export function useResultSheets(registrationNumber) {
  const [state, setState] = useState({ status: 'loading', sheets: null, error: '' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading', sheets: null, error: '' });
    api.post('/results/sheets', { registrationNumber }, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (!data?.student || !Array.isArray(data.semesters) || !data.cmm) throw new Error('Invalid marksheet data');
        setState({ status: 'ready', sheets: data, error: '' });
      })
      .catch(async (err) => {
        if (controller.signal.aborted) return;
        setState({ status: 'error', sheets: null, error: await errorMessage(err, 'Could not load the marksheets.') });
      });
    return () => controller.abort();
  }, [registrationNumber, attempt]);
  return { ...state, retry: () => setAttempt((n) => n + 1) };
}

/** Preview opens the server PDF in a new tab; Download saves it. Both share one busy flag. */
function PdfActions({ registrationNumber, studentName, kind, semester, label }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { setError(''); }, [kind, semester]);

  async function open(download) {
    setBusy(download ? 'download' : 'preview');
    setError('');
    try {
      const body = kind === 'cmm' ? { registrationNumber, kind } : { registrationNumber, kind, semester };
      const { data } = await api.post('/results/sheets/pdf', body, {
        params: { mode: download ? 'download' : 'read' }, responseType: 'blob',
      });
      const url = URL.createObjectURL(data);
      if (download) {
        const link = document.createElement('a');
        link.href = url;
        link.download = `${safeFilename(studentName)}_${kind === 'cmm' ? 'CMM' : `Semester_${semester}`}_XYZ_University.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
      } else {
        window.open(url, '_blank', 'noopener');
      }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      setError(await errorMessage(err, download ? `Could not download the ${label} PDF.` : `Could not open the ${label} preview.`));
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="rs-doc-actions">
      <div className="forum-paper-actions rs-actions">
        <button type="button" className="water-bubble-btn bg-primary" disabled={Boolean(busy)} onClick={() => open(false)}
          aria-label={`Preview ${label} PDF`}>
          {busy === 'preview' ? 'Opening…' : 'Preview'}
        </button>
        <button type="button" disabled={Boolean(busy)} onClick={() => open(true)} aria-label={`Download ${label} PDF`}>
          {busy === 'download' ? 'Preparing…' : 'Download PDF'}
        </button>
      </div>
      {error && <p role="alert" className="forum-error">{error}</p>}
    </div>
  );
}

function SheetHead({ student, title, extra }) {
  return (
    <>
      <header className="rs-bar">
        <img src="/brand/xyz-logo-128.png" alt="" width="40" height="40" />
        <div>
          <strong>XYZ UNIVERSITY</strong>
          <span>Office of the Controller of Examinations</span>
        </div>
      </header>
      <h3 className="rs-title">{title}</h3>
      <dl className="rs-details">
        <div><dt>Register Number :</dt><dd className="rs-reg">{student.registrationNumber}</dd></div>
        <div><dt>Name :</dt><dd>{student.name.toUpperCase()}</dd></div>
        <div><dt>Branch :</dt><dd>{student.branch}</dd></div>
        {extra}
      </dl>
    </>
  );
}

function Figures({ items }) {
  return (
    <dl className="rs-figures">
      {items.map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd className={value === 'RA' ? 'rs-fail' : undefined}>{value}</dd></div>
      ))}
    </dl>
  );
}

function SheetFoot({ sheets }) {
  return (
    <>
      <h4 className="rs-legend-title">Legends</h4>
      <p className="rs-legend">{sheets.legend}</p>
      <p className="rs-disclaimer"><strong>Disclaimer:</strong> {sheets.disclaimer}</p>
      <p className="rs-stamp">System-generated on {sheets.generatedAt} · XYZ University</p>
    </>
  );
}

/** One released semester: only that semester's subjects and marks. */
export function SemesterMarksheet({ sheets, semester, onSemesterChange }) {
  const sheet = sheets.semesters.find((item) => item.semester === semester) ?? sheets.semesters[sheets.semesters.length - 1];
  const { student } = sheets;
  const t = sheet.totals;
  return (
    <>
      <div className="rs-toolbar">
        <label>Semester
          <Select compact value={sheet.semester} onChange={(event) => onSemesterChange(Number(event.target.value))}>
            {sheets.semesters.map((item) => <option key={item.semester} value={item.semester}>{semesterName(item.semester)}</option>)}
          </Select>
        </label>
        <PdfActions registrationNumber={student.registrationNumber} studentName={student.name}
          kind="semester" semester={sheet.semester} label={`semester ${sheet.semester} marksheet`} />
      </div>
      <article className="rs-sheet" aria-labelledby="rs-title-semester">
        <SheetHead student={student} title={<span id="rs-title-semester">Semester Marksheet</span>}
          extra={<div><dt>Semester :</dt><dd>{semesterName(sheet.semester)}</dd></div>} />
        <div className="rs-table-wrap" tabIndex={0} role="region" aria-label={`Semester ${sheet.semester} marks table`}>
          <table className="rs-table rs-table--stack">
            <caption className="sr-only">Semester {sheet.semester} marksheet for {student.name}</caption>
            <thead>
              <tr>
                <th scope="col">Subject Code</th><th scope="col">Subject Title</th><th scope="col">Internal</th>
                <th scope="col">External</th><th scope="col">Total / 100</th><th scope="col">Credits</th>
                <th scope="col">Grade</th><th scope="col">Grade point</th><th scope="col">Result</th>
              </tr>
            </thead>
            <tbody>
              {sheet.rows.map((row, index) => (
                <tr key={`${row.subjectCode}-${index}`} className={row.result === 'RA' ? 'rs-ra' : undefined}>
                  <td data-label="Code">{row.subjectCode}</td>
                  <td data-label="Subject" className="rs-subject">{row.subjectName}</td>
                  <td data-label="Internal">{mark(row.internal, row.maxInternal)}</td>
                  <td data-label="External">{mark(row.external, row.maxExternal)}</td>
                  <td data-label="Total">{row.total === null ? '—' : row.total.toFixed(2)}</td>
                  <td data-label="Credits">{row.credits ?? '—'}</td>
                  <td data-label="Grade">{row.grade ?? '—'}</td>
                  <td data-label="Grade point">{row.gradePoint ?? '—'}</td>
                  <td data-label="Result">{row.result}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Figures items={[
          ['Subjects', String(t.subjects)], ['Passed', String(t.passed)], ['Re-appearance', String(t.reappear)],
          ['Percentage', pct(t)], ['Credits earned', String(t.credits ?? '—')], ['SGPA', gpa(t.sgpa)],
          ['CGPA to date', gpa(sheets.cumulative?.cgpa)], ['Result', t.result],
        ]} />
        {t.hasArrears && (
          <p className="rs-note">Subjects marked RA are kept out of the SGPA and CGPA until they are cleared.</p>
        )}
        {sheet.source === 'imported' && (
          <p className="rs-note">Historical marksheet: the external mark is out of 100 and carries 60% of the total when an internal mark is recorded.</p>
        )}
        <SheetFoot sheets={sheets} />
      </article>
    </>
  );
}

/** All eight semesters, 1 → 8, in one printable memo. Rendered only when every semester is released. */
export function ConsolidatedMemo({ sheets }) {
  const { student } = sheets;
  const ordered = [...sheets.semesters].sort((a, b) => a.semester - b.semester);
  // Totals come from the service so the screen, the PDF and the grade rules always agree.
  const o = sheets.cmm.overall;
  return (
    <>
      <div className="rs-toolbar">
        <p className="rs-toolbar-note">All 8 semesters released · {o.subjects} subjects</p>
        <PdfActions registrationNumber={student.registrationNumber} studentName={student.name} kind="cmm" label="CMM" />
      </div>
      <article className="rs-sheet" aria-labelledby="rs-title-cmm">
        <SheetHead student={student} title={<span id="rs-title-cmm">Consolidated Marks Memo</span>}
          extra={<div><dt>Semesters :</dt><dd>I to VIII (all released)</dd></div>} />
        <div className="rs-table-wrap" tabIndex={0} role="region" aria-label="Consolidated marks table">
          <table className="rs-table rs-table--stack">
            <caption className="sr-only">Consolidated marks memo for {student.name}</caption>
            <thead>
              <tr><th scope="col">Subject Code</th><th scope="col">Subject Title</th><th scope="col">Total / 100</th><th scope="col">Grade</th><th scope="col">Result</th></tr>
            </thead>
            {ordered.map((sheet) => (
              <tbody key={sheet.semester}>
                <tr className="rs-band">
                  <th scope="rowgroup" colSpan={5}>
                    {semesterName(sheet.semester)} · {sheet.totals.subjects} subject{sheet.totals.subjects === 1 ? '' : 's'} · {pct(sheet.totals)} · SGPA {gpa(sheet.totals.sgpa)} · {sheet.totals.result}
                  </th>
                </tr>
                {sheet.rows.map((row, index) => (
                  <tr key={`${row.subjectCode}-${index}`} className={row.result === 'RA' ? 'rs-ra' : undefined}>
                    <td data-label="Code">{row.subjectCode}</td>
                    <td data-label="Subject" className="rs-subject">{row.subjectName}</td>
                    <td data-label="Total">{row.total === null ? '—' : row.total.toFixed(2)}</td>
                    <td data-label="Grade">{row.grade ?? '—'}</td>
                    <td data-label="Result">{row.result}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
        <Figures items={[
          ['Subjects', String(o.subjects)], ['Passed', String(o.passed)], ['Re-appearance', String(o.reappear)],
          ['Credits', String(o.credits ?? '—')], ['Percentage', pct(o)],
          ['CGPA', gpa(o.cgpa)], ['Grade', o.grade ?? '—'], ['Result', o.result],
        ]} />
        <SheetFoot sheets={sheets} />
      </article>
    </>
  );
}
