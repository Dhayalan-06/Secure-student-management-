/**
 * Glass call-to-action button used for the auth submit. The light sweep plays
 * once on hover/focus; a pointer-tracked glow follows the cursor.
 */
export default function InteractiveCTAButton({
  children,
  busy = false,
  busyText = 'Logging in…',
  type = 'submit',
  disabled = false,
  className = '',
  onClick,
  ...props
}) {
  const handleMouseMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--cursor-x', `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty('--cursor-y', `${e.clientY - rect.top}px`);
  };

  return (
    <button
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      onClick={onClick}
      onMouseMove={handleMouseMove}
      className={`group interactive-cta-btn glass-cta ${className}`}
      {...props}
    >
      <span aria-hidden="true" className="glass-cta__glow" />
      <span aria-hidden="true" className="glass-cta__shine" />
      <span className="glass-cta__label">
        {busy ? (
          <>
            <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden="true">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-80" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
            </svg>
            <span>{busyText}</span>
          </>
        ) : (
          <>
            <span>{children}</span>
            <svg className="glass-cta__arrow h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
            </svg>
          </>
        )}
      </span>
    </button>
  );
}
