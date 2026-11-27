import { useId, useState } from 'react';
import './student-register.css';

export const DEFAULT_PAGE_SIZE = 12;
const MAX_PAGE_SIZE = 100;

// Build a compact set of page links: [1, …, 4, 5, 6, …, 20]
function renderPageNumbers(currentPage, lastPage) {
  const pages = [];
  const maxVisible = 5;
  let start = Math.max(1, currentPage - Math.floor(maxVisible / 2));
  let end = Math.min(lastPage, start + maxVisible - 1);
  if (end - start + 1 < maxVisible) {
    start = Math.max(1, end - maxVisible + 1);
  }
  if (start > 1) {
    pages.push({ type: 'button', page: 1 });
    if (start > 2) pages.push({ type: 'ellipsis' });
  }
  for (let i = start; i <= end; i++) {
    pages.push({ type: 'button', page: i });
  }
  if (end < lastPage) {
    if (end < lastPage - 1) pages.push({ type: 'ellipsis' });
    pages.push({ type: 'button', page: lastPage });
  }
  return pages;
}

export function PageSizeControl({ pageSize, onChange }) {
  const id = useId();
  const [pageSizeInput, setPageSizeInput] = useState(String(pageSize));
  const [pageSizeError, setPageSizeError] = useState('');
  function commitPageSize(next) {
    const raw = String(next).trim();
    // A temporarily empty field must never become a limit-0 request.
    if (raw === '') {
      setPageSizeError('Rows per page must be a whole number from 1 to 100.');
      setPageSizeInput(String(pageSize));
      return;
    }
    const asNumber = Number(raw);
    if (!Number.isInteger(asNumber) || asNumber < 1 || asNumber > MAX_PAGE_SIZE) {
      // Reject decimals, negatives, out-of-range, and malformed input.
      setPageSizeError('Enter a whole number from 1 to 100.');
      setPageSizeInput(String(pageSize));
      return;
    }

    setPageSizeError('');
    onChange(asNumber);
    setPageSizeInput(String(asNumber));
  }
  return (
    <label className="student-register__page-size">
      <span className="sr-only">Rows per page</span>
      Rows per page
      <input
        id={id}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        min="1"
        max={MAX_PAGE_SIZE}
        value={pageSizeInput}
        aria-label="Rows per page"
        aria-invalid={pageSizeError ? 'true' : 'false'}
        aria-errormessage={pageSizeError ? id + '-error' : undefined}
        onChange={(event) => { setPageSizeInput(event.target.value); setPageSizeError(''); }}
        onBlur={() => commitPageSize(pageSizeInput)}
        onKeyDown={(event) => event.key === 'Enter' && commitPageSize(pageSizeInput)}
      />
      {pageSizeError && <span id={id + '-error'} className="student-register__page-size-error" role="alert">{pageSizeError}</span>}
    </label>
  );
}

export function PageNavigation({ page, lastPage, setPage, label }) {
  if (lastPage <= 1) return null;
  return (
    <div className="student-register__footer" role="navigation" aria-label={label}>
      <button type="button" className="student-register__secondary student-register__page-btn" disabled={page === 1} aria-label="Previous page" onClick={() => setPage(page - 1)}>Previous</button>
      <div className="student-register__page-numbers" aria-label="Page numbers">
        {renderPageNumbers(page, lastPage).map((item, idx) => {
          if (item.type === 'ellipsis') {
            return <span key={idx} className="student-register__ellipsis" aria-hidden="true">…</span>;
          }
          const isCurrent = item.page === page;
          return (
            <button
              key={idx}
              type="button"
              className={`student-register__page-btn${isCurrent ? ' student-register__page-btn--current' : ''}`}
              aria-label={`Page ${item.page}`}
              aria-current={isCurrent ? 'page' : undefined}
              onClick={() => setPage(item.page)}
            >
              {item.page}
            </button>
          );
        })}
      </div>
      <button type="button" className="student-register__secondary student-register__page-btn" disabled={page === lastPage} aria-label="Next page" onClick={() => setPage(page + 1)}>Next</button>
    </div>
  );
}
