import { useRef, useState } from 'react';

export default function FeeStudentCombobox({ students, status, value, onChange, onRetry }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);
  const selected = students.find((student) => String(student.id) === String(value));
  const search = query.trim().toLowerCase();
  const matches = search
    ? students.filter((student) => [student.name, student.id, student.email, student.department?.name ?? student.department].some((part) =>
      String(part ?? '').toLowerCase().includes(search)))
    : students;

  function deptLabel(student) {
    return student?.department?.name ?? (typeof student?.department === 'string' ? student.department : '') ?? '';
  }

  function choose(student) {
    onChange(String(student.id));
    setQuery('');
    setOpen(false);
    setActiveIndex(0);
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape') {
      setOpen(false);
      setQuery('');
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setQuery('');
        setActiveIndex(0);
      } else if (matches.length) {
        setActiveIndex((index) => (index + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length);
      }
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      if (matches[activeIndex]) choose(matches[activeIndex]);
    }
  }

  return (
    <div className="relative text-sm font-medium text-foreground" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) {
        setOpen(false);
        setQuery('');
      }
    }}>
      <label htmlFor="fee-student" className="block">Student</label>
      <div className="mt-1 flex rounded-xl border border-control bg-surface focus-within:border-blue-500">
        <input
          ref={inputRef}
          id="fee-student"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls="fee-student-options"
          aria-activedescendant={open && matches[activeIndex] ? `fee-student-option-${matches[activeIndex].id}` : undefined}
          className="min-w-0 flex-1 rounded-l-xl bg-transparent p-3 text-sm font-normal outline-none"
          placeholder="Select or search a student"
          autoComplete="off"
          value={open ? query : selected ? `${selected.name} (#${selected.id})` : ''}
          onFocus={() => { setOpen(true); setQuery(''); setActiveIndex(0); }}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
            setOpen(true);
            onChange('');
          }}
          onKeyDown={handleKeyDown}
        />
        <button
          type="button"
          aria-label="Show students"
          aria-expanded={open}
          className="px-3 text-muted cursor-pointer"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (open) setOpen(false);
            else {
              setQuery('');
              setActiveIndex(0);
              setOpen(true);
              inputRef.current?.focus();
            }
          }}
        >
          <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2"><path d="m5 7 5 5 5-5" /></svg>
        </button>
      </div>
      {open && (
        <div id="fee-student-options" role="listbox" aria-label="Students" className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-control bg-surface p-1 shadow-lg">
          {status === 'loading' && <p className="p-2 text-muted">Loading students…</p>}
          {status === 'error' && <p className="p-2 text-muted">Failed to load students</p>}
          {status === 'ready' && matches.length === 0 && <p className="p-2 text-muted">No students found</p>}
          {status === 'ready' && matches.map((student, index) => (
            <div
              key={student.id}
              id={`fee-student-option-${student.id}`}
              role="option"
              aria-selected={String(value) === String(student.id)}
              className={`cursor-pointer rounded-lg px-3 py-2 font-normal ${index === activeIndex ? 'bg-raised' : ''}`}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => choose(student)}
            >
              <span>{student.name}</span>
              <span className="ml-1.5 text-xs text-muted">(#{student.id})</span>
            </div>
          ))}
        </div>
      )}
      {status === 'error' && (
        <button type="button" aria-label="Retry loading students" onClick={onRetry} className="mt-1 water-bubble-btn rounded-lg border border-divider px-3 py-1 text-xs font-medium hover:bg-raised cursor-pointer">
          Retry
        </button>
      )}
    </div>
  );
}
