import { useEffect, useState } from 'react';
import { api } from './services/api';

function errorMessage(error, fallback) {
  const message = error?.response?.data?.message;
  return Array.isArray(message) ? message.join(' ') : message || fallback;
}

function safeFilename(name) {
  return (name || 'Student').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '_') || 'Student';
}

/**
 * Printable results statement in the university's exam-results layout.
 * Rows come from POST /results/summary, which applies the same access rules as lookup.
 */
export default function ResultsSummary({ registrationNumber, viewSwitch, onClose, closeLabel }) {
  const [summary, setSummary] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    setError('');
    api.post('/results/summary', { registrationNumber }, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (!data?.student || !Array.isArray(data.rows)) throw new Error('Invalid results summary');
        setSummary(data);
        setStatus('ready');
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(errorMessage(err, 'Could not load the results sheet.'));
        setStatus('error');
      });
    return () => controller.abort();
  }, [registrationNumber, retry]);

  async function openPdf(download) {
    setBusy(download ? 'download' : 'preview');
    setError('');
    try {
      const { data } = await api.post('/results/summary/pdf', { registrationNumber }, {
        params: { mode: download ? 'download' : 'read' }, responseType: 'blob',
      });
      const url = URL.createObjectURL(data);
      if (download) {
        const link = document.createElement('a');
        link.href = url;
        link.download = `${safeFilename(summary?.student.name)}_Results_XYZ_University.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
      } else {
        window.open(url, '_blank', 'noopener');
      }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      setError(errorMessage(err, download ? 'Could not download the results PDF.' : 'Could not open the results preview.'));
    } finally {
      setBusy('');
    }
  }

  const student = summary?.student;
  return (
    <div className="exam-portal forum-page rs-page">
      <div className="forum-header results-record-head">
        <div>
          <h2 id="results-heading" tabIndex={-1}>Semester Results</h2>
          {student && <p>{student.name} · {student.registrationNumber}</p>}
        </div>
        <div className="forum-paper-actions rs-actions">
          <button type="button" className="water-bubble-btn bg-primary" disabled={status !== 'ready' || Boolean(busy)} onClick={() => openPdf(false)}>
            {busy === 'preview' ? 'Opening…' : 'Preview'}
          </button>
          <button type="button" disabled={status !== 'ready' || Boolean(busy)} onClick={() => openPdf(true)}>
            {busy === 'download' ? 'Preparing…' : 'Download PDF'}
          </button>
          {onClose && <button type="button" onClick={onClose}>{closeLabel}</button>}
        </div>
      </div>

      {viewSwitch}
      {error && <p role="alert" className="forum-error">{error}
        {status === 'error' && <> <button type="button" className="forum-link-btn" onClick={() => setRetry((n) => n + 1)}>Try again</button></>}
      </p>}
      {status === 'loading' && <p className="forum-hint" role="status">Preparing your results sheet…</p>}

      {status === 'ready' && (
        <article className="rs-sheet" aria-labelledby="rs-title">
          <header className="rs-bar">
            <img src="/brand/xyz-logo-128.png" alt="" width="40" height="40" />
            <div>
              <strong>XYZ UNIVERSITY</strong>
              <span>Pre-Examination Monitoring System · Exam Results</span>
            </div>
          </header>
          <h3 id="rs-title" className="rs-title">Statement of Semester Results</h3>
          <dl className="rs-details">
            <div><dt>Register Number :</dt><dd className="rs-reg">{student.registrationNumber}</dd></div>
            <div><dt>Name :</dt><dd>{student.name.toUpperCase()}</dd></div>
            <div><dt>Branch :</dt><dd>{student.branch}</dd></div>
          </dl>
          <div className="rs-table-wrap" tabIndex={0} role="region" aria-label="Results table">
            <table className="rs-table">
              <caption className="sr-only">Results for {student.name}</caption>
              <thead>
                <tr><th scope="col">Semester</th><th scope="col">Subject Code</th><th scope="col">Subject Title</th><th scope="col">Grade</th><th scope="col">Result</th></tr>
              </thead>
              <tbody>
                {summary.rows.length === 0 && (
                  <tr><td colSpan={5} className="rs-none">No published results are available yet.</td></tr>
                )}
                {summary.rows.map((row, index) => (
                  <tr key={`${row.semester}-${row.subjectCode}-${index}`} className={row.result === 'RA' ? 'rs-ra' : undefined}>
                    <td>{String(row.semester).padStart(2, '0')}</td>
                    <td>{row.subjectCode}</td>
                    <td className="rs-subject">{row.subjectName}</td>
                    <td>{row.grade ?? '—'}</td>
                    <td>{row.result}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="rs-counts">
            Subjects: {summary.counts.subjects} · Passed: {summary.counts.passed} · Re-appearance (RA): {summary.counts.reappear}
          </p>
          <h4 className="rs-legend-title">Legends</h4>
          <p className="rs-legend">{summary.legend}</p>
          <p className="rs-disclaimer"><strong>Disclaimer:</strong> {summary.disclaimer}</p>
          <p className="rs-stamp">System-generated on {summary.generatedAt} · XYZ University</p>
        </article>
      )}
    </div>
  );
}
