import { Link } from 'react-router-dom';

export const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const dateOnly = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** Formats a YYYY-MM-DD calendar date without shifting it across time zones. */
export const shortDate = (value) => dateOnly.format(new Date(`${String(value).slice(0, 10)}T12:00:00`));
export const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-IN')} ${n === 1 ? one : many}`;

export function Metric({ label, value, detail, to, tone, loading, textValue }) {
  const body = <>
    <span className="dash-metric-label">{label}</span>
    <strong className="dash-metric-value">{loading ? <span className="dash-skeleton" aria-label="Loading" /> : value ?? '—'}</strong>
    {detail && <small>{detail}</small>}
  </>;
  return (
    <div className={`dash-metric${tone ? ` dash-metric--${tone}` : ''}${textValue ? ' dash-metric--text' : ''}`}>
      {to && !loading ? <Link to={to} className="dash-metric-link">{body}<span aria-hidden="true" className="dash-arrow">→</span></Link> : body}
    </div>
  );
}

export function DashSection({ title, count, link, className = '', children }) {
  const id = `dash-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  return (
    <section className={`dash-section ${className}`} aria-labelledby={id}>
      <header>
        <h2 id={id}>{title}{count != null && <span className="dash-count">{count}</span>}</h2>
        {link && <Link to={link.to} className="dash-link">{link.label} <span aria-hidden="true">→</span></Link>}
      </header>
      {children}
    </section>
  );
}

export function Attention({ tone, to, title, detail, action }) {
  return (
    <li className={`dash-item dash-item--${tone}`}>
      <span className="dash-dot" aria-hidden="true" />
      <div><strong>{title}</strong><small>{detail}</small></div>
      {to && <Link to={to} className="dash-link">{action}<span className="sr-only">: {title}</span> <span aria-hidden="true">→</span></Link>}
    </li>
  );
}
