import { forwardRef } from 'react';

/**
 * Shared theme switch component used on both the login page and workspace sidebar.
 * Renders a toggle switch with the same visual design and accessible behavior.
 *
 * @param {boolean} isDark - Current theme state
 * @param {function} onToggle - Callback when theme is toggled
 * @param {string} [className] - Optional additional CSS classes
 * @param {string} [ariaLabel] - Optional custom aria-label (default: "Dark mode")
 */
export const ThemeSwitch = forwardRef(function ThemeSwitch({ isDark, onToggle, className = '', ariaLabel = 'Dark mode' }, ref) {
  return (
    <label
      ref={ref}
      className={`auth-theme-control ${className}`}
      title={isDark ? 'Use light mode' : 'Use dark mode'}
    >
      <input
        type="checkbox"
        role="switch"
        aria-label={ariaLabel}
        className="sr-only"
        checked={isDark}
        onChange={onToggle}
      />
      <span className="auth-theme-track" aria-hidden="true">
        <svg className="auth-theme-stars" viewBox="0 0 26 26" focusable="false">
          <path className="auth-theme-star" d="M7 4.5Q7 8 10.5 8Q7 8 7 11.500Q7 8 3.500 8Q7 8 7 4.500Z" />
          <path className="auth-theme-star" d="M17 12Q17 14.500 19.500 14.500Q17 14.500 17 17Q17 14.500 14.500 14.500Q17 14.500 17 12Z" />
          <path className="auth-theme-star" d="M8.500 17Q8.500 19 10.500 19Q8.500 19 8.500 21Q8.500 19 6.500 19Q8.500 19 8.500 17Z" />
          <circle className="auth-theme-star" cx="15.500" cy="6" r=".8" />
        </svg>
        <svg className="auth-theme-clouds" viewBox="0 0 26 26" focusable="false">
          <g className="auth-theme-cloud">
            <g className="auth-theme-cloud__drift">
              <circle cx="14" cy="16" r="3.600" />
              <circle cx="18.800" cy="17.200" r="2.600" />
              <circle cx="10.400" cy="17.400" r="2.300" />
              <rect x="10.400" y="17.400" width="8.400" height="2.400" />
            </g>
          </g>
          <g className="auth-theme-cloud">
            <g className="auth-theme-cloud__drift">
              <circle cx="7.500" cy="8" r="2.200" />
              <circle cx="10.600" cy="8.600" r="1.700" />
              <circle cx="5" cy="8.900" r="1.400" />
              <rect x="5" y="8.900" width="5.600" height="1.400" />
            </g>
          </g>
        </svg>
        <span className="auth-theme-orb">
          <svg className="auth-theme-icon auth-theme-icon--sun" viewBox="0 0 24 24" focusable="false">
            <circle cx="12" cy="12" r="4.300" fill="currentColor" />
            <path
              d="M12 2.500v2.800M12 18.700v2.800M2.500 12h2.800M18.700 12h2.800M5.300 5.300l2 2M16.700 16.700l2 2M5.300 18.700l2-2M16.700 7.300l2-2"
              fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
            />
          </svg>
          <svg className="auth-theme-icon auth-theme-icon--moon" viewBox="0 0 24 24" focusable="false">
            <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" fill="currentColor" />
          </svg>
        </span>
      </span>
    </label>
  );
});

ThemeSwitch.displayName = 'ThemeSwitch';