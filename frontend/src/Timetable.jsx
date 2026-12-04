import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './services/api';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CAL_DAY_NAMES = [...DAY_NAMES, 'Sun'];
const DAY_FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];
const PERIODS = 8;

const PERIOD_META = [
  { p: 1, time: '8:00–8:50' },
  { p: 2, time: '9:00–9:50' },
  { p: 3, time: '10:00–10:50' },
  { break: 'Short Break' },
  { p: 4, time: '11:10–12:00' },
  { p: 5, time: '12:10–1:00' },
  { break: 'Lunch Break' },
  { p: 6, time: '2:00–2:50' },
  { p: 7, time: '3:00–3:50' },
  { p: 8, time: '4:00–4:50' },
];

const SUBJECT_TONES = [
  'var(--accent)', 'var(--link)', 'var(--success-text)', 'var(--warning-text)',
  '#a87bd9', '#6ba3e0', '#8ca75b', '#d680a4',
];

function errorMessage(error, fallback) {
  const message = error?.response?.data?.message;
  return Array.isArray(message) ? message.join(' ') : message || fallback;
}

function sessionLabel(start) { return `${start}-${String((start + 1) % 100).padStart(2, '0')}`; }
function sessionForDate(date) { return sessionLabel(date.getMonth() >= 5 ? date.getFullYear() : date.getFullYear() - 1); }
function academicSessions(now = new Date()) {
  const current = now.getMonth() >= 5 ? now.getFullYear() : now.getFullYear() - 1;
  return { current: sessionLabel(current), all: [1, 0, -1, -2, -3].map((offset) => sessionLabel(current + offset)) };
}

function subjectColor(name) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) & 0x7fffffff;
  const tone = SUBJECT_TONES[h % SUBJECT_TONES.length];
  return {
    bg: `color-mix(in srgb, var(--raised) 88%, ${tone})`,
    fg: `color-mix(in srgb, var(--foreground) 60%, ${tone})`,
  };
}

/** Monday-first calendar weeks, including Sunday and padding outside the month. */
function calendarWeeks(year, month) {
  const weeks = [];
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  // Monday-offset: how many leading empty cells before the 1st
  const firstDow = first.getDay(); // 0=Sun
  const offset = firstDow === 0 ? 6 : firstDow - 1;
  let week = Array(offset).fill(null); // null = placeholder (no button)
  for (let d = 1; d <= last.getDate(); d++) {
    const date = new Date(year, month, d);
    week.push(date);
    if (date.getDay() === 0 || d === last.getDate()) {
      while (week.length < 7) week.push(null);
      weeks.push(week);
      week = [];
    }
  }
  return weeks;
}

function fmt(d) {
  return d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}
function addMonths(date, months) {
  const next = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
  next.setDate(Math.min(date.getDate(), lastDay));
  return next;
}
/** Monday of the week containing date. */
function weekStart(date) {
  const d = new Date(date);
  const dow = d.getDay();
  const toMon = dow === 0 ? -6 : -(dow - 1);
  d.setDate(d.getDate() + toMon);
  return d;
}
function weekDaysOf(date) {
  const mon = weekStart(date);
  return Array.from({ length: 6 }, (_, i) => { const d = new Date(mon); d.setDate(mon.getDate() + i); return d; });
}
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const sqlDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// ── Style tokens ──────────────────────────────────────────────────────────────
const neu_raised = '3px 3px 7px rgba(80,40,30,0.13), -2px -2px 5px rgba(255,245,238,0.65)';
const neu_inset = 'inset 2px 2px 5px rgba(80,40,30,0.12), inset -1px -1px 3px rgba(255,245,238,0.6)';
const shadow_sm = '0 1px 3px rgba(80,40,30,0.10), 0 1px 2px rgba(80,40,30,0.07)';

const S = {
  page: { padding: '0 0 56px' },
  head: { padding: '24px 24px 0', borderBottom: '1px solid var(--divider)' },
  eyebrow: {
    fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.12em',
    textTransform: 'uppercase', color: 'var(--accent)', fontFamily: 'var(--font-heading)',
  },
  title: {
    fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: '1.5rem', color: 'var(--foreground)',
    margin: '4px 0 16px', letterSpacing: '-0.02em',
  },
  filterRow: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', paddingBottom: 16 },
  filterLabel: {
    display: 'inline-flex', alignItems: 'center', gap: 8,
    fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--muted)',
  },
  scopeLine: { fontSize: '0.85rem', color: 'var(--muted)', margin: '0 0 16px' },
  select: {
    background: 'var(--surface)', border: '1.5px solid var(--divider)', borderRadius: 'var(--radius-pill)',
    padding: '5px 14px', fontSize: '0.83rem', fontWeight: 500, color: 'var(--foreground)',
    fontFamily: 'var(--font-body)', cursor: 'pointer', boxShadow: neu_raised,
    transition: 'box-shadow 0.14s, border-color 0.14s', textTransform: 'none', letterSpacing: 'normal',
  },
  // Calendar
  calWrap: { padding: '20px 24px 12px' },
  calNav: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 8 },
  calMonth: { fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: '1rem', color: 'var(--foreground)', margin: 0 },
  navBtn: {
    background: 'var(--surface)', border: '1.5px solid var(--divider)', borderRadius: 'var(--radius-sm)',
    padding: '4px 12px', cursor: 'pointer', color: 'var(--muted)', fontSize: '0.85rem',
    fontFamily: 'var(--font-body)', fontWeight: 600, boxShadow: neu_raised,
    transition: 'box-shadow 0.13s, transform 0.1s',
  },
  dayHeaders: { display: 'grid', gridTemplateColumns: 'repeat(7,minmax(0,1fr))', gap: 3, marginBottom: 4 },
  dayHd: {
    textAlign: 'center', fontSize: '0.63rem', fontWeight: 700, letterSpacing: '0.08em',
    textTransform: 'uppercase', color: 'var(--muted)', padding: '3px 0',
  },
  weekRow: { display: 'grid', gridTemplateColumns: 'repeat(7,minmax(0,1fr))', gap: 3, marginBottom: 3 },
  // Weekly grid
  gridWrap: { overflowX: 'auto', margin: '0 24px', borderTop: '1px solid var(--divider)', paddingTop: 16, paddingBottom: 4 },
  // Day detail (edit)
  detailWrap: { margin: '0 24px', borderTop: '1px solid var(--divider)', paddingTop: 20 },
  detailHead: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap', gap: 10 },
  detailDate: { fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '1rem', color: 'var(--foreground)', margin: 0 },
  editInput: {
    background: 'var(--raised)', border: '1.5px solid var(--divider)', borderRadius: 'var(--radius-sm)',
    padding: '5px 10px', fontSize: '0.82rem', color: 'var(--foreground)', fontFamily: 'var(--font-body)',
    boxShadow: neu_inset, width: '100%', transition: 'border-color 0.14s, box-shadow 0.14s',
  },
  editSaveBtn: {
    background: 'linear-gradient(135deg, var(--accent) 0%, color-mix(in srgb, var(--accent) 80%, var(--amber)) 100%)',
    color: '#fff', border: 'none', borderRadius: 'var(--radius-pill)', padding: '8px 22px',
    fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer',
    boxShadow: '0 2px 8px color-mix(in srgb, var(--accent) 40%, transparent)', letterSpacing: '0.02em',
    transition: 'opacity 0.13s, transform 0.1s',
  },
  editCancelBtn: {
    background: 'var(--surface)', color: 'var(--muted)', border: '1.5px solid var(--divider)',
    borderRadius: 'var(--radius-pill)', padding: '7px 18px', fontFamily: 'var(--font-body)',
    fontWeight: 600, fontSize: '0.83rem', cursor: 'pointer', boxShadow: neu_raised, transition: 'box-shadow 0.13s',
  },
  editDayBtn: {
    background: 'var(--accent)', color: '#28191c', border: '1.5px solid var(--accent)',
    borderRadius: 'var(--radius-pill)', padding: '8px 18px', fontFamily: 'var(--font-heading)',
    fontWeight: 700, fontSize: '0.85rem', letterSpacing: '0.02em', cursor: 'pointer', boxShadow: neu_raised,
    transition: 'background 0.13s, color 0.13s',
  },
  clearBtn: {
    background: 'none', border: 'none', color: 'var(--danger-text)', cursor: 'pointer', fontSize: '1rem',
    lineHeight: 1, padding: '2px 6px', borderRadius: 'var(--radius-sm)', fontFamily: 'var(--font-body)',
    transition: 'opacity 0.12s', flexShrink: 0,
  },
  fieldLabel: { display: 'block', fontSize: '0.63rem', fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 3 },
  emptyState: { textAlign: 'center', padding: '32px 16px', color: 'var(--muted)', fontSize: '0.9rem' },
};

function Notice({ tone, children }) {
  const styles = {
    error: { background: 'var(--danger-surface, #fdecec)', color: 'var(--danger-text)' },
    success: { background: 'var(--success-surface)', color: 'var(--success-text)' },
    info: { background: 'var(--raised)', color: 'var(--muted)' },
  }[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} style={{
      ...styles, borderRadius: 'var(--radius-md)', padding: '10px 14px', fontSize: '0.85rem',
      display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', margin: '12px 0',
    }}>{children}</div>
  );
}

// Defined at module level so component identity is stable across renders (no focus loss on re-render).
function ReadRow({ meta, slot, past }) {
  const col = slot ? subjectColor(slot.subject) : null;
  return (
    <div style={{
      display: 'grid', gridTemplateColumns: '56px 1fr', gap: 12, alignItems: 'center',
      background: slot ? 'var(--surface)' : 'var(--raised)', borderRadius: 'var(--radius-md)',
      padding: '10px 14px', opacity: past ? 0.72 : 1, boxShadow: slot ? shadow_sm : 'none',
      borderLeft: slot ? `3px solid ${col.fg}` : '3px solid transparent',
    }}>
      <div>
        <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: '0.85rem', color: 'var(--accent)' }}>P{meta.p}</div>
        <div style={{ fontSize: '0.63rem', color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>{meta.time}</div>
      </div>
      {slot ? (
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {slot.type === 'lab' && <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '2px 8px', borderRadius: 'var(--radius-pill)', background: col.bg, color: col.fg }}>Lab</span>}
            <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '0.9rem', color: 'var(--foreground)', overflowWrap: 'anywhere' }}>{slot.subject}</span>
          </div>
          {slot.teacher && <div style={{ fontSize: '0.78rem', color: 'var(--muted)', marginTop: 3 }}>{slot.teacher}</div>}
        </div>
      ) : (
        <div style={{ fontSize: '0.82rem', color: 'var(--muted)', fontStyle: 'italic' }}>Free period</div>
      )}
    </div>
  );
}

function EditRow({ meta, value, invalid, disabled, subjects = [], onChange, onClear }) {
  const type = value?.type ?? 'theory';
  const hasData = Boolean(value && (value.subject || value.teacher));
  const subjectId = `tt-subject-${meta.p}`;
  const errorId = `tt-error-${meta.p}`;
  const focusOn = (e) => { e.target.style.borderColor = 'var(--accent)'; e.target.style.boxShadow = neu_inset + ', 0 0 0 3px color-mix(in srgb, var(--accent) 22%, transparent)'; };
  const focusOff = (e) => { e.target.style.borderColor = invalid ? 'var(--danger-text)' : 'var(--divider)'; e.target.style.boxShadow = neu_inset; };
  return (
    <fieldset disabled={disabled} style={{
      background: 'var(--surface)', borderRadius: 'var(--radius-md)', padding: '10px 14px', boxShadow: shadow_sm,
      border: 0, borderLeft: `3px solid ${invalid ? 'var(--danger-text)' : 'var(--accent)'}`, margin: 0, minWidth: 0,
    }}>
      <legend className="sr-only">Period {meta.p}, {meta.time}</legend>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <div aria-hidden="true" style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: '0.85rem', color: 'var(--accent)', minWidth: 36 }}>P{meta.p}</div>
        <div aria-hidden="true" style={{ fontSize: '0.63rem', color: 'var(--muted)', fontVariantNumeric: 'tabular-nums', minWidth: 90 }}>{meta.time}</div>
        <div role="group" aria-label={`Period ${meta.p} type`} style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
          {['theory', 'lab'].map((tp) => (
            <button key={tp} type="button" aria-pressed={type === tp} onClick={() => onChange('type', tp)} style={{
              background: type === tp ? 'var(--accent-tint)' : 'var(--raised)',
              border: type === tp ? '1.5px solid var(--accent)' : '1.5px solid var(--divider)',
              borderRadius: 'var(--radius-pill)', padding: '3px 10px', fontSize: '0.72rem', fontWeight: 700,
              color: type === tp ? 'var(--accent)' : 'var(--muted)', cursor: 'pointer', fontFamily: 'var(--font-body)',
              textTransform: 'capitalize', transition: 'all 0.12s',
            }}>{tp}</button>
          ))}
        </div>
        {hasData && (
          <button type="button" style={S.clearBtn} onClick={onClear} aria-label={`Clear period ${meta.p}`} title="Clear period">×</button>
        )}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
        <label htmlFor={subjectId}>
          <span style={S.fieldLabel}>Subject</span>
          {subjects.length ? (
            <select id={subjectId} style={{ ...S.editInput, borderColor: invalid ? 'var(--danger-text)' : 'var(--divider)' }}
              value={value?.subject ?? ''} aria-invalid={invalid || undefined} aria-describedby={invalid ? errorId : undefined}
              onChange={(e) => onChange('subject', e.target.value)} onFocus={focusOn} onBlur={focusOff}>
              <option value="">Choose subject</option>
              {value?.subject && !subjects.some((subject) => subject.name === value.subject) && <option value={value.subject}>{value.subject} (existing)</option>}
              {subjects.map((subject) => <option key={subject.id} value={subject.name}>{subject.code} — {subject.name}</option>)}
            </select>
          ) : (
            <input id={subjectId} style={{ ...S.editInput, borderColor: invalid ? 'var(--danger-text)' : 'var(--divider)' }}
              placeholder="e.g. Data Structures" maxLength={120} value={value?.subject ?? ''}
              aria-invalid={invalid || undefined} aria-describedby={invalid ? errorId : undefined}
              onChange={(e) => onChange('subject', e.target.value)} onFocus={focusOn} onBlur={focusOff} />
          )}
        </label>
        <label>
          <span style={S.fieldLabel}>Teacher</span>
          <input style={S.editInput} placeholder="e.g. Dr. Priya S." maxLength={120} value={value?.teacher ?? ''}
            onChange={(e) => onChange('teacher', e.target.value)} onFocus={focusOn} onBlur={focusOff} />
        </label>
      </div>
      {invalid && <p id={errorId} style={{ color: 'var(--danger-text)', fontSize: '0.75rem', margin: '6px 0 0' }}>Enter a subject, or clear this period.</p>}
    </fieldset>
  );
}

/** Compact month calendar — only renders buttons for days in the current month. */
function Calendar({ today, selected, viewYear, viewMonth, onSelect, onMonth }) {
  const weeks = useMemo(() => calendarWeeks(viewYear, viewMonth), [viewYear, viewMonth]);
  const cells = useRef(new Map());
  const pendingFocus = useRef(false);

  useEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    cells.current.get(dayKey(selected))?.focus();
  }, [selected, viewYear, viewMonth]);

  function move(date) { pendingFocus.current = true; onSelect(date); }
  function onKeyDown(event, date) {
    const keys = {
      ArrowRight: () => addDays(date, 1), ArrowLeft: () => addDays(date, -1),
      ArrowDown: () => addDays(date, 7), ArrowUp: () => addDays(date, -7),
      PageDown: () => addMonths(date, 1), PageUp: () => addMonths(date, -1),
    };
    if (!keys[event.key]) return;
    event.preventDefault();
    move(keys[event.key]());
  }

  return (
    <div style={S.calWrap}>
      <div style={S.calNav}>
        <button type="button" style={S.navBtn} onClick={() => onMonth(-1)} aria-label="Previous month">← Prev</button>
        <h3 style={{ ...S.calMonth }} aria-live="polite">{MONTH_NAMES[viewMonth]} {viewYear}</h3>
        <button type="button" style={S.navBtn} onClick={() => onMonth(1)} aria-label="Next month">Next →</button>
      </div>
      <p className="sr-only" id="tt-cal-help">Arrow keys move between days; Page Up/Down changes month.</p>
      <div style={S.dayHeaders} aria-hidden="true">
        {CAL_DAY_NAMES.map((d) => <div key={d} style={S.dayHd}>{d}</div>)}
      </div>
      <div role="group" aria-label={`${MONTH_NAMES[viewMonth]} ${viewYear}`} aria-describedby="tt-cal-help">
        {weeks.map((week, wi) => (
          <div key={wi} style={S.weekRow}>
            {week.map((date, ci) => {
              if (!date) {
                // Placeholder for days outside this month (start/end padding)
                return <div key={ci} aria-hidden="true" style={{ minHeight: 36 }} />;
              }
              const isT = sameDay(date, today);
              const isSel = sameDay(date, selected);
              const past = date < today && !isT;
              return (
                <button type="button" key={dayKey(date)}
                  ref={(node) => { if (node) cells.current.set(dayKey(date), node); else cells.current.delete(dayKey(date)); }}
                  className="tt-day"
                  tabIndex={isSel ? 0 : -1}
                  aria-pressed={isSel}
                  aria-current={isT ? 'date' : undefined}
                  aria-label={fmt(date)}
                  onClick={() => onSelect(date)}
                  onKeyDown={(e) => onKeyDown(e, date)}
                  style={{
                    borderRadius: 'var(--radius-sm)', padding: '5px 4px', minHeight: 36, cursor: 'pointer',
                    border: isSel ? '2px solid var(--accent)' : isT ? '2px solid var(--amber)' : '1.5px solid var(--divider)',
                    background: isSel ? 'var(--accent-tint)' : isT ? 'var(--warning-surface)' : 'var(--surface)',
                    opacity: past && !isSel ? 0.5 : 1, boxShadow: isSel || isT ? shadow_sm : 'none',
                    transition: 'all 0.13s', textAlign: 'center', minWidth: 0, font: 'inherit', color: 'inherit',
                  }}>
                  <span style={{
                    fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: '0.88rem', lineHeight: 1,
                    color: isT ? 'var(--amber)' : isSel ? 'var(--accent)' : 'var(--foreground)',
                  }}>{date.getDate()}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Weekly grid showing Mon–Sat × periods. The selected day's column is highlighted. */
function WeekGrid({ weekDays, today, selected, schedule, onSelect }) {
  const timeColW = 72;
  const dayColW = 130;
  const totalW = timeColW + dayColW * 6;

  function slotCell(date, slot) {
    const isT = sameDay(date, today);
    const isSel = sameDay(date, selected);
    const col = slot ? subjectColor(slot.subject) : null;
    return (
      <div style={{
        width: dayColW, flexShrink: 0, padding: '6px 8px', boxSizing: 'border-box',
        background: isSel ? 'color-mix(in srgb, var(--accent-tint) 60%, transparent)' : isT ? 'color-mix(in srgb, var(--warning-surface) 50%, transparent)' : 'transparent',
        borderRight: '1px solid var(--divider)',
      }}>
        {slot ? (
          <div style={{ borderRadius: 'var(--radius-sm)', padding: '5px 7px', background: col.bg, borderLeft: `3px solid ${col.fg}` }}>
            {slot.type === 'lab' && <div style={{ fontSize: '0.68rem', fontWeight: 700, color: col.fg, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Lab</div>}
            <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '0.82rem', color: 'var(--foreground)', overflowWrap: 'anywhere', marginTop: 2 }}>{slot.subject}</div>
            {slot.teacher && <div style={{ fontSize: '0.68rem', color: 'var(--muted)', marginTop: 2 }}>{slot.teacher}</div>}
          </div>
        ) : (
          <div style={{ fontSize: '0.72rem', color: 'var(--muted)', fontStyle: 'italic', textAlign: 'center', paddingTop: 6 }}>—</div>
        )}
      </div>
    );
  }

  return (
    <div style={{ overflowX: 'auto' }}>
      <div style={{ minWidth: totalW, display: 'flex', flexDirection: 'column' }}>
        {/* Day header row */}
        <div style={{ display: 'flex', borderBottom: '2px solid var(--divider)' }}>
          <div style={{ width: timeColW, flexShrink: 0, padding: '8px', borderRight: '1px solid var(--divider)' }} aria-hidden="true" />
          {weekDays.map((date, d) => {
            const isT = sameDay(date, today);
            const isSel = sameDay(date, selected);
            return (
              <button key={d} type="button"
                onClick={() => onSelect(date)}
                aria-pressed={isSel}
                aria-current={isT ? 'date' : undefined}
                aria-label={`Select ${fmt(date)}`}
                style={{
                  width: dayColW, flexShrink: 0, padding: '8px 6px', boxSizing: 'border-box',
                  background: isSel ? 'var(--accent-tint)' : isT ? 'var(--warning-surface)' : 'var(--raised)',
                  borderRight: '1px solid var(--divider)', border: 'none',
                  borderBottom: isSel ? '2px solid var(--accent)' : isT ? '2px solid var(--amber)' : '2px solid transparent',
                  cursor: 'pointer', font: 'inherit', color: 'inherit', textAlign: 'center',
                  transition: 'background 0.13s',
                }}>
                <div style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: isT ? 'var(--amber)' : isSel ? 'var(--accent)' : 'var(--muted)' }}>
                  {DAY_NAMES[d]}
                </div>
                <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: '1rem', color: isT ? 'var(--amber)' : isSel ? 'var(--accent)' : 'var(--foreground)', marginTop: 2 }}>
                  {date.getDate()}
                </div>
              </button>
            );
          })}
        </div>

        {/* Period rows */}
        {PERIOD_META.map((meta, i) => {
          if (meta.break) {
            return (
              <div key={i} style={{ display: 'flex', background: 'var(--warning-surface)', borderTop: '1px solid var(--divider)', borderBottom: '1px solid var(--divider)' }}>
                <div style={{ width: timeColW, flexShrink: 0, padding: '4px 8px', borderRight: '1px solid var(--divider)', display: 'flex', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.63rem', fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--warning-text)' }}>Break</span>
                </div>
                <div style={{ flex: 1, padding: '4px 10px', fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--warning-text)', display: 'flex', alignItems: 'center' }}>
                  {meta.break}
                </div>
              </div>
            );
          }
          const pIdx = meta.p - 1;
          return (
            <div key={i} style={{ display: 'flex', borderBottom: '1px solid var(--divider)' }}>
              <div style={{ width: timeColW, flexShrink: 0, padding: '8px', borderRight: '1px solid var(--divider)', background: 'var(--raised)' }}>
                <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: '0.78rem', color: 'var(--accent)' }}>P{meta.p}</div>
                <div style={{ fontSize: '0.6rem', color: 'var(--muted)', marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>{meta.time}</div>
              </div>
              {weekDays.map((date, d) => {
                const slot = schedule ? schedule[d][pIdx] : null;
                return <div key={d}>{slotCell(date, slot)}</div>;
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function Timetable({ isAdmin, isStudent }) {
  const today = useMemo(() => new Date(), []);
  const sessions = useMemo(() => academicSessions(today), [today]);
  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selected, setSelected] = useState(today);

  // Admin scope filters.
  const [session, setSession] = useState(sessions.current);
  const [departments, setDepartments] = useState({ status: isAdmin ? 'loading' : 'idle', list: [], error: '' });
  const [departmentId, setDepartmentId] = useState('');
  const [semester, setSemester] = useState('1');
  const [deptAttempt, setDeptAttempt] = useState(0);

  const [load, setLoad] = useState({ status: 'idle', data: null, error: '' });
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [editDraft, setEditDraft] = useState(null);
  const [invalid, setInvalid] = useState([]);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  const editMode = editDraft !== null;
  const selectedWeekStart = sqlDate(weekDaysOf(selected)[0]);
  const dayOfWeek = selected.getDay() === 0 ? null : selected.getDay() - 1;
  const dirty = editMode && JSON.stringify(editDraft) !== JSON.stringify(
    load.data?.days?.[dayOfWeek ?? 0] ?? []
  );

  useEffect(() => {
    if (!isAdmin) return undefined;
    const controller = new AbortController();
    setDepartments((d) => ({ ...d, status: 'loading', error: '' }));
    api.get('/timetable/departments', { signal: controller.signal })
      .then(({ data }) => {
        if (!Array.isArray(data)) throw new Error('Invalid department list');
        setDepartments({ status: 'ready', list: data, error: '' });
        setDepartmentId((current) => current || (data[0] ? String(data[0].id) : ''));
      })
      .catch((e) => { if (!controller.signal.aborted) setDepartments({ status: 'error', list: [], error: errorMessage(e, 'Could not load departments.') }); });
    return () => controller.abort();
  }, [isAdmin, deptAttempt]);

  useEffect(() => {
    if (!isAdmin && !isStudent) return undefined;
    if (isAdmin && !departmentId) {
      setLoad({ status: 'idle', data: null, error: '' });
      return undefined;
    }
    const controller = new AbortController();
    setLoad({ status: 'loading', data: null, error: '' });
    setEditDraft(null);
    setInvalid([]);
    const request = isAdmin
      ? api.get('/timetable', { params: { academicSession: session, departmentId, semester, weekStart: selectedWeekStart }, signal: controller.signal })
      : api.get('/timetable/mine', { params: { weekStart: selectedWeekStart }, signal: controller.signal });
    request
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (data?.status !== 'unavailable' && !Array.isArray(data?.days)) throw new Error('Invalid timetable');
        setLoad({ status: 'ready', data, error: '' });
      })
      .catch((e) => {
        if (!controller.signal.aborted) setLoad({ status: 'error', data: null, error: errorMessage(e, 'Could not load the timetable.') });
      });
    return () => controller.abort();
  }, [isAdmin, isStudent, session, departmentId, semester, selectedWeekStart, loadAttempt]);

  const schedule = load.status === 'ready' && Array.isArray(load.data?.days) ? load.data.days : null;
  const weekDays = useMemo(() => weekDaysOf(selected), [selected]);
  const daySlots = dayOfWeek !== null && schedule ? schedule[dayOfWeek] : [];
  const isPast = selected < today && !sameDay(selected, today);
  const isToday = sameDay(selected, today);

  function confirmDiscard() {
    return !dirty || window.confirm('Discard the unsaved changes for this day?');
  }
  function selectDay(date) {
    if (editMode && !sameDay(date, selected)) {
      if (!confirmDiscard()) return;
      setEditDraft(null);
      setInvalid([]);
    }
    if (!sameDay(date, selected)) setNotice(null);
    setSelected(date);
    if (isAdmin) setSession(sessionForDate(date));
    if (date.getMonth() !== viewMonth || date.getFullYear() !== viewYear) {
      setViewYear(date.getFullYear());
      setViewMonth(date.getMonth());
    }
  }
  function changeMonth(delta) {
    const next = new Date(viewYear, viewMonth + delta, 1);
    const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
    selectDay(new Date(next.getFullYear(), next.getMonth(), Math.min(selected.getDate(), lastDay)));
  }
  function changeScope(setter) {
    return (event) => {
      if (!confirmDiscard()) return;
      setNotice(null);
      setter(event.target.value);
    };
  }
  function changeSession(event) {
    if (!confirmDiscard()) return;
    const nextSession = event.target.value;
    const startYear = Number(nextSession.slice(0, 4));
    const year = selected.getMonth() >= 5 ? startYear : startYear + 1;
    const lastDay = new Date(year, selected.getMonth() + 1, 0).getDate();
    const date = new Date(year, selected.getMonth(), Math.min(selected.getDate(), lastDay));
    setNotice(null);
    setSession(nextSession);
    setSelected(date);
    setViewYear(date.getFullYear());
    setViewMonth(date.getMonth());
  }

  function enterEdit() {
    setEditDraft((daySlots || []).map((slot) => (slot ? { ...slot } : null)));
    setInvalid([]);
    setNotice(null);
  }
  function cancelEdit() {
    if (!confirmDiscard()) return;
    setEditDraft(null);
    setInvalid([]);
    setNotice(null);
  }
  function draftSet(index, field, value) {
    setEditDraft((prev) => prev.map((slot, i) => (i === index ? { subject: '', teacher: '', type: 'theory', ...slot, [field]: value } : slot)));
    if (field === 'subject') setInvalid((list) => list.filter((n) => n !== index));
  }
  function draftClear(index) {
    setEditDraft((prev) => prev.map((slot, i) => (i === index ? null : slot)));
    setInvalid((list) => list.filter((n) => n !== index));
  }
  function clearDay() {
    setEditDraft(Array.from({ length: PERIODS }, () => null));
    setInvalid([]);
  }

  async function saveEdit() {
    const cleaned = editDraft.map((slot) => {
      if (!slot) return null;
      const subject = slot.subject.trim();
      const teacher = slot.teacher.trim();
      return subject || teacher ? { subject, teacher, type: slot.type } : null;
    });
    const missing = cleaned.flatMap((slot, i) => (slot && !slot.subject ? [i] : []));
    if (missing.length) {
      setInvalid(missing);
      setNotice({ tone: 'error', text: `Enter a subject for period ${missing.map((i) => i + 1).join(', ')}, or clear ${missing.length > 1 ? 'those periods' : 'that period'}.` });
      document.getElementById(`tt-subject-${missing[0] + 1}`)?.focus();
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const { data } = await api.put('/timetable/day', {
        academicSession: session, departmentId: Number(departmentId), semester: Number(semester),
        date: sqlDate(selected), slots: cleaned,
      });
      setLoad({ status: 'ready', data: { ...load.data, ...data }, error: '' });
      setEditDraft(null);
      setNotice({ tone: 'success', text: `${fmt(selected)} updated for ${data.departmentName} · Semester ${ROMAN[data.semester - 1]}.` });
    } catch (e) {
      setNotice({ tone: 'error', text: errorMessage(e, 'Could not save the timetable. Your changes are still here.'), retry: true });
    } finally {
      setSaving(false);
    }
  }

  async function saveSuggestedWeek() {
    if (!load.data?.suggestedDays?.flat().some(Boolean)) return;
    if (load.data.saved && !window.confirm('Replace the saved class week with a new week based on this department’s subjects?')) return;
    setSaving(true);
    setNotice(null);
    try {
      const { data } = await api.put('/timetable', {
        academicSession: session, departmentId: Number(departmentId), semester: Number(semester), days: load.data.suggestedDays,
      });
      setLoad({ status: 'ready', data: { ...load.data, ...data }, error: '' });
      setNotice({ tone: 'success', text: `Subject-based week saved for ${data.departmentName} · Semester ${ROMAN[data.semester - 1]}.` });
      setLoadAttempt((n) => n + 1);
    } catch (e) {
      setNotice({ tone: 'error', text: errorMessage(e, 'Could not save the subject-based week.') });
    } finally {
      setSaving(false);
    }
  }

  const departmentName = departments.list.find((d) => String(d.id) === departmentId)?.name;

  return (
    <div style={S.page} className="tt-page">
      <div style={S.head}>
        <div style={S.eyebrow} aria-hidden="true">{'// Timetable'}</div>
        <h2 id="timetable-heading" style={S.title}>Class Schedule</h2>

        {isAdmin && (
          <div style={S.filterRow} role="group" aria-label="Timetable scope">
            <label style={S.filterLabel}>Session
              <select style={S.select} value={session} disabled={saving} onChange={changeSession}>
                {sessions.all.map((s) => <option key={s} value={s}>{s}{s === sessions.current ? ' (current)' : ''}</option>)}
              </select>
            </label>
            <label style={{ ...S.filterLabel, marginLeft: 8 }}>Dept
              <select style={S.select} value={departmentId} disabled={saving || departments.status !== 'ready'} onChange={changeScope(setDepartmentId)}>
                {departments.status === 'loading' && <option value="">Loading…</option>}
                {departments.list.map((d) => <option key={d.id} value={String(d.id)}>{d.name}</option>)}
              </select>
            </label>
            <label style={{ ...S.filterLabel, marginLeft: 8 }}>Semester
              <select style={S.select} value={semester} disabled={saving} onChange={changeScope(setSemester)}>
                {SEMESTERS.map((n) => <option key={n} value={String(n)}>{ROMAN[n - 1]}</option>)}
              </select>
            </label>
            <button type="button" style={{ ...S.navBtn, marginLeft: 8 }} disabled={saving || load.status === 'loading' || !departmentId}
              onClick={() => { if (confirmDiscard()) { setNotice(null); setLoadAttempt((n) => n + 1); } }}>
              {load.status === 'loading' ? 'Loading…' : 'Load'}
            </button>
          </div>
        )}
        {isAdmin && departments.status === 'error' && (
          <Notice tone="error">{departments.error}
            <button type="button" style={S.editCancelBtn} onClick={() => setDeptAttempt((n) => n + 1)}>Retry</button></Notice>
        )}
        {isAdmin && load.status === 'ready' && (
          <p style={S.scopeLine} role="status">
            {load.data.saved
              ? <>Saved · {departmentName} · Semester {ROMAN[Number(semester) - 1]} · {session}{load.data.updatedAt ? ` · updated ${new Date(load.data.updatedAt).toLocaleString('en-IN')}` : ''}</>
              : <>No timetable saved yet for {departmentName} · Semester {ROMAN[Number(semester) - 1]} · {session}. Click a day below to start.</>}
          </p>
        )}
        {isAdmin && load.status === 'ready' && load.data.subjects?.length > 0 && (
          <button type="button" style={S.navBtn} disabled={saving || editMode} onClick={saveSuggestedWeek}>
            {load.data.saved ? 'Replace week using subjects' : 'Save subject-based week'}
          </button>
        )}
        {isStudent && load.status === 'ready' && load.data.status === 'ready' && (
          <p style={S.scopeLine}>{load.data.departmentName} · Semester {ROMAN[load.data.semester - 1]} · {load.data.academicSession}</p>
        )}
      </div>

      {!isAdmin && !isStudent ? (
        <div style={S.emptyState}>The class timetable is available to administrators and students.</div>
      ) : (
        <>
          <div style={{ padding: '0 24px' }}>
            {load.status === 'loading' && <Notice tone="info">Loading timetable…</Notice>}
            {load.status === 'error' && (
              <Notice tone="error">{load.error}
                <button type="button" style={S.editCancelBtn} onClick={() => setLoadAttempt((n) => n + 1)}>Retry</button></Notice>
            )}
            {isStudent && load.status === 'ready' && load.data.status === 'unavailable' && (
              <Notice tone="info">
                The department timetable for {load.data.departmentName} · Semester {ROMAN[load.data.semester - 1]} is unavailable. Please ask an administrator to check its subjects and schedule.
              </Notice>
            )}
            {notice && (
              <Notice tone={notice.tone}>{notice.text}
                {notice.retry && <button type="button" style={S.editCancelBtn} disabled={saving} onClick={saveEdit}>Retry save</button>}
              </Notice>
            )}
          </div>

          {/* Compact month calendar for navigation */}
          <Calendar today={today} selected={selected} viewYear={viewYear} viewMonth={viewMonth}
            onSelect={selectDay} onMonth={changeMonth} />

          {/* Day detail — edit mode for admin, read view for students */}
          {schedule && (
            <section style={S.detailWrap} aria-labelledby="tt-day-heading">
              <div style={S.detailHead}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
                  <h3 id="tt-day-heading" style={S.detailDate}>{fmt(selected)}</h3>
                  <span style={{
                    fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase',
                    padding: '3px 10px', borderRadius: 'var(--radius-pill)',
                    background: isToday ? 'var(--warning-surface)' : isPast ? 'var(--raised)' : 'var(--success-surface)',
                    color: isToday ? 'var(--warning-text)' : isPast ? 'var(--muted)' : 'var(--success-text)',
                  }}>{isToday ? 'Today' : isPast ? 'Past' : 'Upcoming'}</span>
                </div>
                {isAdmin && dayOfWeek !== null && !editMode && (
                  <button type="button" style={S.editDayBtn} disabled={!load.data.saved && !load.data.subjects?.length}
                    title={!load.data.saved && !load.data.subjects?.length ? 'Add department subjects before editing' : `Edit ${DAY_FULL[dayOfWeek]}'s periods`}
                    onClick={enterEdit}>Edit {DAY_FULL[dayOfWeek]}</button>
                )}
              </div>

              {dayOfWeek === null ? (
                <div style={S.emptyState}>Sunday — No classes scheduled</div>
              ) : (
                <>
                  {!editMode && daySlots.every((slot) => !slot) && (
                    <p style={{ ...S.scopeLine, textAlign: 'center' }}>No periods are scheduled on {DAY_FULL[dayOfWeek]}.</p>
                  )}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    {PERIOD_META.map((meta, i) => {
                      if (meta.break) {
                        return (
                          <div key={i} style={{
                            textAlign: 'center', padding: '7px', fontSize: '0.68rem', fontWeight: 700,
                            letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--warning-text)',
                            background: 'var(--warning-surface)', borderRadius: 'var(--radius-sm)', margin: '2px 0',
                          }}>{meta.break}</div>
                        );
                      }
                      const index = meta.p - 1;
                      return editMode
                        ? <EditRow key={`period-${meta.p}`} meta={meta} value={editDraft[index]} invalid={invalid.includes(index)} disabled={saving}
                          subjects={load.data.subjects}
                          onChange={(field, value) => draftSet(index, field, value)} onClear={() => draftClear(index)} />
                        : <ReadRow key={`period-${meta.p}`} meta={meta} slot={daySlots[index]} past={isPast} />;
                    })}
                  </div>

                  {editMode && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
                      <button type="button" style={{ ...S.editSaveBtn, opacity: saving ? 0.7 : 1 }} disabled={saving} onClick={saveEdit}>
                        {saving ? 'Saving…' : 'Save Changes'}
                      </button>
                      <button type="button" style={S.editCancelBtn} disabled={saving} onClick={cancelEdit}>Cancel</button>
                      <button type="button" style={{ ...S.editCancelBtn, color: 'var(--danger-text)' }} disabled={saving} onClick={clearDay}>
                        Clear day
                      </button>
                      <span style={{ fontSize: '0.72rem', color: 'var(--muted)', fontStyle: 'italic', marginLeft: 4 }}>
                        Changes apply only to {fmt(selected)}
                      </span>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {/* Weekly schedule follows the selected day's detail. */}
          {schedule && (
            <div style={{ margin: '0 24px', borderTop: '1px solid var(--divider)', paddingTop: 16, paddingBottom: 4 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
                <h3 style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '0.95rem', color: 'var(--foreground)', margin: 0 }}>
                  Week of {weekDays[0].toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – {weekDays[5].toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                </h3>
                <button type="button" style={{ ...S.navBtn, fontSize: '0.78rem', padding: '3px 10px' }}
                  onClick={() => selectDay(today)}>
                  Today
                </button>
              </div>
              <WeekGrid weekDays={weekDays} today={today} selected={selected} schedule={schedule} onSelect={selectDay} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
