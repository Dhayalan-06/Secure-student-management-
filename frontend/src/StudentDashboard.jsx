import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from './services/api';
import { Attention, DashSection, Metric, inr, plural, shortDate } from './dashboardParts';
import './dashboard.css';

const ticketCopy = {
  'missing-registration': { tone: 'warn', label: 'Waiting for registration number' },
  'tuition-pending': { tone: 'warn', label: 'Clear tuition fee to unlock' },
  'exam-fee-pending': { tone: 'warn', label: 'Pay exam fee to unlock' },
  'fee-pending': { tone: 'warn', label: 'Clear pending fees to unlock' },
  'attendance-shortage': { tone: 'warn', label: 'Attendance below the minimum' },
  'results-pending': { tone: 'info', label: 'Previous results not announced' },
  'no-session': { tone: 'info', label: 'No exam session yet' },
  'not-issued': { tone: 'info', label: 'Not issued yet' },
  issued: { tone: 'good', label: 'Ready to download' },
};

/** Personal summary shown above a student's own record. Data comes only from the student's own endpoints. */
export default function StudentDashboard() {
  const [state, setState] = useState({ status: 'loading' });
  const [ticket, setTicket] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    api.get('/dashboard/me', { signal: controller.signal })
      .then(({ data }) => !controller.signal.aborted && setState({ status: 'ready', data }))
      .catch((error) => !controller.signal.aborted && setState({ status: 'error', message: error?.response?.data?.message || 'Your summary could not be loaded.' }));
    api.get('/hallticket/mine', { signal: controller.signal })
      .then(({ data }) => !controller.signal.aborted && setTicket(data))
      .catch(() => !controller.signal.aborted && setTicket({ status: 'unavailable' }));
    return () => controller.abort();
  }, [attempt]);

  if (state.status === 'error') {
    return <div className="dash-error" role="alert"><p>{state.message}</p><button type="button" className="dash-btn" onClick={() => setAttempt((v) => v + 1)}>Try again</button></div>;
  }
  const data = state.data;
  if (data && !data.linked) return null; // the register below explains that the record is not linked

  const profile = data?.profile;
  const fees = data?.fees;
  const latest = data?.publishedSemesters.at(-1);
  const ticketInfo = ticket && ticketCopy[ticket.status];
  const dueName = fees?.nextDue?.description?.trim() || 'A fee';

  const todo = [];
  if (profile && !profile.registrationNumber) todo.push({ tone: 'warn', title: 'Registration number not assigned', detail: 'You need it for results and hall tickets. Contact the administration office.' });
  if (fees?.overdue) todo.push({ tone: 'danger', to: '/fees', title: `${plural(fees.overdue, 'fee')} overdue`, detail: fees.nextDue ? `${dueName} was due ${shortDate(fees.nextDue.dueDate)}` : 'Past its due date', action: 'Fee ledger' });
  else if (fees?.nextDue) todo.push({ tone: 'warn', to: '/fees', title: `${dueName} due ${shortDate(fees.nextDue.dueDate)}`, detail: `${inr.format(fees.nextDue.amount)} outstanding`, action: 'Fee ledger' });
  if (ticket?.status === 'issued') todo.push({ tone: 'good', to: '/hallticket-forum', title: `Hall ticket ready for ${ticket.sessionName}`, detail: 'Download and print it before your exam', action: 'Download' });
  else if (ticket && ['tuition-pending', 'exam-fee-pending', 'fee-pending'].includes(ticket.status)) todo.push({ tone: 'warn', to: '/fees', title: 'Hall ticket locked by a pending fee', detail: ticketInfo.label, action: 'Fee ledger' });
  else if (ticket?.status === 'attendance-shortage') todo.push({ tone: 'warn', to: '/attendance', title: 'Hall ticket locked by attendance', detail: ticket.message || ticketInfo.label, action: 'My attendance' });

  return (
    <div className="dash dash--student" aria-busy={state.status === 'loading'}>
      <header className="dash-id">
        <span className="dash-avatar" aria-hidden="true">{(profile?.name || '·').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()}</span>
        <div>
          <p className="dash-eyebrow">My profile</p>
          <p className="dash-id-name">{profile?.name ?? <span className="dash-skeleton" aria-label="Loading" />}</p>
          {profile && <p className="dash-id-meta">
            <span>ID #{profile.id}</span>
            <span>{profile.registrationNumber ? `Reg. ${profile.registrationNumber}` : <em className="dash-pill dash-pill--warn">Reg. no. pending</em>}</span>
            <span>{profile.department || 'No department'}</span>
            <span>Semester {profile.currentSemester}</span>
          </p>}
        </div>
      </header>

      <div className="dash-metrics" role="group" aria-label="My summary">
        <Metric label="CGPA" value={profile && (profile.cgpa > 0 ? profile.cgpa.toFixed(2) : '—')} detail={data && (latest ? `Latest result: semester ${latest}` : 'No results published yet')} to="/results" loading={!data} />
        <Metric label="Outstanding fees" value={fees && inr.format(fees.pendingAmount)} detail={fees && (fees.nextDue ? `Next due ${shortDate(fees.nextDue.dueDate)}` : 'Nothing due')} tone={fees?.overdue ? 'danger' : undefined} to="/fees" loading={!data} />
        <Metric label="Hall ticket" textValue value={ticketInfo?.label ?? (ticket ? 'Unavailable' : undefined)} detail={ticket?.sessionName} tone={ticketInfo?.tone === 'warn' ? 'warn' : undefined} to="/hallticket-forum" loading={!ticket} />
        <Metric label="Study material" value={data && (data.materials ? (data.materials.notes + data.materials.pyq + data.materials.model).toLocaleString('en-IN') : '—')} detail={data?.materials && `${data.materials.notes} notes · ${data.materials.pyq + data.materials.model} papers, up to sem ${profile.currentSemester}`} to="/material-forum/notes" loading={!data} />
      </div>

      {data && ticket && (
        <DashSection title="What to do next">
          {todo.length
            ? <ul className="dash-list">{todo.map((item) => <Attention key={item.title} {...item} />)}</ul>
            : <p className="dash-clear"><span aria-hidden="true">✓</span> You&apos;re all set. No fees due and nothing pending.</p>}
          <nav aria-label="Student services" className="dash-chips">
            <Link to="/results">Semester results</Link>
            <Link to="/fees">Fee ledger</Link>
            <Link to="/hallticket-forum">Hall ticket</Link>
            <Link to="/material-forum/notes">Course notes</Link>
            <Link to="/material-forum/pyq">PYQ &amp; model papers</Link>
          </nav>
        </DashSection>
      )}
    </div>
  );
}
