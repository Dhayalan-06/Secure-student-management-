import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from './services/api';
import { Attention, DashSection, Metric, inr, plural, shortDate } from './dashboardParts';
import './dashboard.css';

const longDate = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const stamp = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

const activityCopy = {
  'fee-paid': { label: 'Fee paid', tone: 'good' },
  'fee-added': { label: 'Fee added', tone: 'info' },
  'result-published': { label: 'Result published', tone: 'good' },
  'hallticket-issued': { label: 'Hall ticket issued', tone: 'info' },
};

function greeting(date) {
  const hour = date.getHours();
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

/** Builds the prioritised "needs attention" list purely from summary counts. */
function attentionItems(summary, admin) {
  const items = [];
  const { students, fees, results, halltickets } = summary;
  if (admin && fees?.overdue) items.push({ tone: 'danger', to: '/fees', title: `${plural(fees.overdue, 'fee')} overdue`, detail: `${inr.format(fees.overdueAmount)} past its due date`, action: 'Open fee ledger' });
  if (admin && fees?.dueSoon) items.push({ tone: 'warn', to: '/fees', title: `${plural(fees.dueSoon, 'fee')} due within ${fees.dueSoonDays} days`, detail: `${inr.format(fees.dueSoonAmount)} still unpaid`, action: 'Review dues' });
  if (admin && results?.draft) items.push({ tone: 'warn', to: '/issue-results', title: `${plural(results.draft, 'student semester')} waiting to publish`, detail: 'Marks are entered but students cannot see them yet', action: 'Publish results' });
  if (students.missingRegistration) items.push({ tone: 'warn', to: '/students', title: `${plural(students.missingRegistration, 'student')} without a registration number`, detail: admin ? 'Needed for results and hall tickets' : 'An administrator must assign these', action: 'Open register' });
  if (admin && halltickets?.sessionsWithoutTimetable) items.push({ tone: 'warn', to: '/hallticket-forum', title: `${plural(halltickets.sessionsWithoutTimetable, 'exam session')} without a timetable`, detail: 'No exam timetable rows match its department and semester, so tickets cannot be issued', action: 'View sessions' });
  if (admin && halltickets?.sessionsWithoutTickets) items.push({ tone: 'info', to: '/hallticket-forum', title: `${plural(halltickets.sessionsWithoutTickets, 'exam session')} with no tickets issued`, detail: 'Students in these sessions cannot download a ticket yet', action: 'Issue tickets' });
  if (admin && halltickets && !halltickets.templateConfigured) items.push({ tone: 'info', to: '/hallticket-forum', title: 'No hall ticket template uploaded', detail: 'Tickets use the built-in layout until one is added', action: 'Add template' });
  return items;
}

export default function WorkspaceHome({ user }) {
  const admin = user.role === 'ADMIN';
  const head = user.role === 'DEPARTMENT_HEAD';
  const finance = admin || head;
  const [state, setState] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const now = new Date();
  const name = (user.name || user.email.split('@')[0]).split(/\s+/)[0];

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    api.get('/dashboard/summary', { signal: controller.signal })
      .then(({ data }) => !controller.signal.aborted && setState({ status: 'ready', data }))
      .catch((error) => {
        if (controller.signal.aborted) return;
        setState({ status: 'error', message: error?.response?.data?.message || 'The overview could not be loaded.' });
      });
    return () => controller.abort();
  }, [attempt]);

  const summary = state.data;
  const loading = state.status === 'loading';
  const items = summary ? attentionItems(summary, finance) : [];

  return (
    <section className="dash" aria-labelledby="home-heading" aria-busy={state.status === 'loading'}>
      <header className="dash-head">
        <div>
          <p className="dash-eyebrow"><time dateTime={now.toISOString().slice(0, 10)}>{longDate.format(now)}</time></p>
          <h1 id="home-heading" tabIndex={-1}>{greeting(now)}, {name}</h1>
          <p className="dash-sub">{admin ? 'Here is what needs your attention in the registry today.' : 'Student records and course material at a glance.'}</p>
        </div>
        <div className="dash-head-actions">
          <Link className="dash-btn dash-btn--primary" to="/students">Manage students</Link>
          {admin && <Link className="dash-btn" to="/fees">Review fees</Link>}
        </div>
      </header>

      {state.status === 'error' && (
        <div className="dash-error" role="alert">
          <p>{state.message}</p>
          <button type="button" className="dash-btn" onClick={() => setAttempt((v) => v + 1)}>Try again</button>
        </div>
      )}

      <div className="dash-metrics" role="group" aria-label="Registry metrics">
        <Metric label="Registered students" value={summary?.students.total.toLocaleString('en-IN')} detail={summary && `${summary.scope?.departmentName ?? plural(summary.students.departments, 'department')} · ${summary.students.activeAccounts ?? 0} active, ${summary.students.inactiveAccounts ?? 0} inactive · ${(summary.students.total - summary.students.noAccount).toLocaleString('en-IN')} signed up`} to="/students" loading={loading} />
        {finance ? <>
          <Metric label="Pending fees" value={summary && inr.format(summary.fees.pendingAmount)} detail={summary && `${plural(summary.fees.pending, 'entry', 'entries')} unpaid`} tone={summary?.fees.overdue ? 'danger' : undefined} to="/fees" loading={loading} />
          <Metric label="Collected" value={summary && inr.format(summary.fees.paidAmount)} detail={summary && `${plural(summary.fees.paid, 'payment')} recorded`} to="/fees" loading={loading} />
          {head && summary?.results && <Metric label="Pass / fail" value={`${summary.results.passed} / ${summary.results.failed}`} detail="Published student semesters" tone={summary.results.failed ? 'warn' : undefined} to="/results" loading={loading} />}
          {head && summary?.faculty && <Metric label="Faculty today" value={`${summary.faculty.attendanceToday.present}/${summary.faculty.total}`} detail={`${summary.faculty.attendanceToday.unmarked} unmarked · ${summary.faculty.substitutions?.pending ?? 0} substitutions pending`} loading={loading} />}
          {head && summary?.timetable && <Metric label="Timetables" value={summary.timetable.configured.toLocaleString('en-IN')} detail={`${summary.timetable.upcomingOverrides} upcoming day overrides`} to="/timetable" loading={loading} />}
          <Metric label="Results to publish" value={summary && (summary.results ? summary.results.draft.toLocaleString('en-IN') : '—')} detail={summary && (summary.results ? `${summary.results.released.toLocaleString('en-IN')} student semesters released` : 'Results tables not set up')} tone={summary?.results?.draft ? 'warn' : undefined} to="/issue-results" loading={loading} />
        </> : <>
          <Metric label="Missing reg. no." value={summary?.students.missingRegistration.toLocaleString('en-IN')} detail="Assigned by an administrator" to="/students" loading={loading} />
          <Metric label="Course notes" value={summary && (summary.materials ? summary.materials.notes.toLocaleString('en-IN') : '—')} detail="In the Material Forum" to="/material-forum/notes" loading={loading} />
          <Metric label="PYQ & model papers" value={summary && (summary.materials ? (summary.materials.pyq + summary.materials.model).toLocaleString('en-IN') : '—')} detail="In the Material Forum" to="/material-forum/pyq" loading={loading} />
        </>}
      </div>

      <div className="dash-grid">
        <div className="dash-col">
          <DashSection title="Needs attention" count={summary ? items.length : undefined}>
            {state.status === 'loading' && <ul className="dash-list" aria-hidden="true">{[0, 1, 2].map((i) => <li key={i} className="dash-skeleton-row" />)}</ul>}
            {state.status === 'error' && <p className="dash-muted">Unavailable until the overview loads.</p>}
            {summary && (items.length ? (
              <ul className="dash-list">{items.map((item) => <Attention key={item.title} {...item} />)}</ul>
            ) : (
              <p className="dash-clear"><span aria-hidden="true">✓</span> Nothing needs attention right now.</p>
            ))}
          </DashSection>

          {admin && summary && (
            <DashSection title="Next fee dues" link={{ to: '/fees', label: 'Fee ledger' }}>
              {summary.upcomingDues.length ? (
                <div className="dash-table" role="region" aria-label="Next fee dues" tabIndex={0}>
                  <table>
                    <caption className="sr-only">Pending fees with the earliest due dates</caption>
                    <thead><tr><th scope="col">Student</th><th scope="col">Fee</th><th scope="col">Due</th><th scope="col" className="num">Amount</th></tr></thead>
                    <tbody>{summary.upcomingDues.map((due) => (
                      <tr key={due.id}>
                        <th scope="row">{due.studentName}<small>#{due.studentId}</small></th>
                        <td>{due.description?.trim() || <span className="dash-muted-inline">Untitled fee #{due.id}</span>}</td>
                        <td><span className={due.overdue ? 'dash-pill dash-pill--danger' : 'dash-pill'}>{due.overdue ? 'Overdue · ' : ''}{shortDate(due.dueDate)}</span></td>
                        <td className="num">{inr.format(due.amount)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              ) : <p className="dash-clear"><span aria-hidden="true">✓</span> No pending fees.</p>}
            </DashSection>
          )}
        </div>

        <div className="dash-col">
          <DashSection title="Workspaces">
            <nav aria-label="Workspaces" className="dash-actions">
              <Link to="/students"><strong>Student register</strong><small>{admin ? 'Add, edit and assign registration numbers' : 'Search and edit student records'}</small></Link>
              {admin && <Link to="/fees"><strong>Fee ledger</strong><small>Record fees and mark payments</small></Link>}
              <Link to="/results"><strong>Semester results</strong><small>Look up a marksheet</small></Link>
              {admin && <Link to="/issue-results"><strong>Publish result</strong><small>Enter marks and publish semesters</small></Link>}
              {admin && <Link to="/hallticket-forum"><strong>Hallticket Forum</strong><small>{summary?.halltickets ? `${plural(summary.halltickets.sessions, 'session')} · ${plural(summary.halltickets.issued, 'ticket')} issued` : 'Exam sessions and tickets'}</small></Link>}
              <Link to="/material-forum/notes"><strong>Material Forum</strong><small>{summary?.materials ? `${summary.materials.notes + summary.materials.pyq + summary.materials.model} files uploaded` : 'Notes, PYQs and model papers'}</small></Link>
            </nav>
          </DashSection>

          {admin && summary && (
            <DashSection title="Recent activity">
              {summary.activity.length ? (
                <ol className="dash-feed">{summary.activity.map((event, index) => {
                  const copy = activityCopy[event.kind] ?? { label: event.kind, tone: 'info' };
                  return (
                    <li key={index} className={`dash-feed--${copy.tone}`}>
                      <p><strong>{copy.label}</strong> · {event.studentName}</p>
                      <small>{event.detail}{event.amount != null && ` · ${inr.format(event.amount)}`}</small>
                      <time dateTime={event.at}>{stamp.format(new Date(event.at))}</time>
                    </li>
                  );
                })}</ol>
              ) : <p className="dash-muted">No recorded activity yet.</p>}
            </DashSection>
          )}
        </div>
      </div>
    </section>
  );
}
