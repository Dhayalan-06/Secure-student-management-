import { useRef } from 'react';

/**
 * Primary call-to-action button with a right-arrow icon and a radial glow
 * that tracks the cursor via CSS custom properties --mx / --my.
 *
 * Usage:
 *   <CtaButton type="submit" disabled={busy}>Save record</CtaButton>
 *   <CtaButton onClick={fn}>Issue ticket</CtaButton>
 */
export default function CtaButton({ children, className = '', type = 'button', ...props }) {
  const ref = useRef(null);

  function onMouseMove(e) {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${((e.clientX - r.left) / r.width) * 100}%`);
    el.style.setProperty('--my', `${((e.clientY - r.top) / r.height) * 100}%`);
  }

  return (
    <button
      ref={ref}
      type={type}
      onMouseMove={onMouseMove}
      className={`cta-btn${className ? ` ${className}` : ''}`}
      {...props}
    >
      <span className="cta-btn__text">{children}</span>
      <span className="cta-btn__arrow" aria-hidden="true">
        <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
          <path
            d="M2.5 7.5h10M8.5 3.5l4 4-4 4"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </button>
  );
}
