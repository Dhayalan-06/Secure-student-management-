import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import LoginFeatures from './LoginFeatures';
import InteractiveCTAButton from './InteractiveCTAButton';
import { GoogleLogin } from '@react-oauth/google';
import { ThemeSwitch } from './ThemeSwitch';
import { DEPARTMENTS } from './departments';

function UniversityLogo({ size = 36 }) {
  return <img src="/brand/xyz-logo-128.png" alt="" width={size} height={size} className="shrink-0 drop-shadow-sm" />;
}

// A pill-shaped track on the wrapper's edge (corner radius = half the fixed
// height). pathLength=100 lets one light line travel the perimeter at constant
// speed while its colour drifts from the theme accent through Google's colours.
function GoogleRing() {
  const rect = { x: 0, y: 0, width: '100%', height: '100%', rx: 25, ry: 25, pathLength: 100, fill: 'none' };
  return (
    <svg aria-hidden="true" focusable="false" className="google-ring">
      <rect {...rect} className="google-ring__track" />
      <rect {...rect} className="google-ring__line google-ring__line--halo" />
      <rect {...rect} className="google-ring__line google-ring__line--tail" />
      <rect {...rect} className="google-ring__line google-ring__line--head" />
    </svg>
  );
}

// Google renders its own button in an iframe; only its supported appearance
// options are set here and the glass treatment lives on the surrounding halo.
function GoogleButtonHalo({ isDark, busy, children }) {
  const frame = useRef(null);
  const [width, setWidth] = useState(320);
  useEffect(() => {
    const node = frame.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.max(200, Math.min(400, Math.floor((entry.contentRect.width) / 10) * 10));
      setWidth((current) => (current === next ? current : next));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={frame} className="auth-google-halo" data-busy={busy || undefined}>
      <GoogleRing />
      <div className="auth-google-halo__button">
        {children({ width, theme: 'outline' })}
      </div>
    </div>
  );
}

/* ─── Main AuthPage ──────────────────────────────────────────────────────────*/
export default function AuthPage({
  mode,
  email,
  setEmail,
  password,
  setPassword,
  registrationProfile,
  setRegistrationProfile,
  rememberMe,
  setRememberMe,
  busy,
  error,
  message,
  setError,
  setMessage,
  onSubmit,
  onSubmitGoogleCredential,
  isDark,
  onToggleTheme,
  isExiting = false,
}) {
  const [showPassword, setShowPassword] = useState(false);

  function handleSubmit(e) {
    e.preventDefault();
    onSubmit(e);
  }

  const inputCls = 'auth-field';

  return (
    <main
      className={`auth-page relative flex min-h-screen w-full items-center justify-center p-4 sm:p-6 lg:p-10 overflow-hidden${isExiting ? ' auth-zoom-exit' : ''}`}
      data-campus-lighting={isDark ? 'night' : 'day'}
    >
      {/* Outer card shell */}
      <div
        className="auth-card relative z-10 w-full max-w-[1060px] rounded-[2.25rem]"
      >
        <div className="flex flex-col md:flex-row items-stretch min-h-[580px]">

          {/* ── LEFT: Form ── */}
          <div className="relative flex w-full flex-col justify-center md:w-[48%] px-8 py-10 sm:px-9 sm:py-10">

            {/* Logo + wordmark */}
            <div className="mb-7 flex items-center gap-2.5 border-b border-divider pb-4">
              <UniversityLogo size={44} />
              <span className="flex flex-col leading-tight">
                <span className="font-display text-base font-bold tracking-tight text-foreground">XYZ University</span>
                <span className="text-xs font-medium text-muted">Student Management</span>
              </span>
              <ThemeSwitch isDark={isDark} onToggle={onToggleTheme} aria-label="Dark mode" />
            </div>

            {/* Heading */}
            <div className="mb-7">
              <h1
                id={`${mode}-heading`}
                tabIndex={-1}
                className="auth-title text-[clamp(1.9rem,3.4vw,2.6rem)] text-foreground"
              >
                {mode === 'login' ? 'Login' : 'Create an account'}
              </h1>
              <p className="mt-2.5 text-sm text-muted">
                {mode === 'login'
                  ? 'Access your student records.'
                  : 'Register as a student to get started'}
              </p>
            </div>

            {/* Alerts */}
            {message && (
              <div role="status" className="auth-alert auth-alert--success">
                <svg className="h-4 w-4 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                </svg>
                {message}
              </div>
            )}
            {error && (
              <div role="alert" className="auth-alert auth-alert--error">
                <svg className="h-4 w-4 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                </svg>
                {error}
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleSubmit} className="space-y-4">

              {/* Registration-only fields */}
              {mode === 'register' && (
                <>
                  <div>
                    <label htmlFor="auth-full-name" className="auth-label">
                      Full name
                    </label>
                    <input
                      id="auth-full-name"
                      className={inputCls}
                      type="text"
                      placeholder="John Doe"
                      minLength={2}
                      required
                      value={registrationProfile.name}
                      onChange={(e) => setRegistrationProfile((c) => ({ ...c, name: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-department" className="auth-label">
                      Department
                    </label>
                    <select
                      id="auth-department"
                      className={inputCls}
                      required
                      value={registrationProfile.department}
                      onChange={(e) => {
                        const department = e.target.value;
                        setRegistrationProfile((c) => ({ ...c, department }));
                      }}
                    >
                      <option value="">Select a department</option>
                      {DEPARTMENTS.map((department) => (
                        <option key={department} value={department}>{department}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="auth-age" className="auth-label">Age</label>
                    <input
                      id="auth-age"
                      className={inputCls}
                      type="number"
                      min="16"
                      max="100"
                      placeholder="20"
                      required
                      value={registrationProfile.age}
                      onChange={(e) => setRegistrationProfile((c) => ({ ...c, age: e.target.value }))}
                    />
                  </div>
                </>
              )}

              {/* Email */}
              <div>
                <label htmlFor="auth-email" className="auth-label">
                  Email
                </label>
                <input
                  id="auth-email"
                  className={inputCls}
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.edu"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              {/* Password */}
              <div>
                <label htmlFor="auth-password" className="auth-label">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="auth-password"
                    className={inputCls + ' pr-11'}
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    placeholder="••••••••"
                    minLength={8}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full text-muted transition-colors hover:bg-surface hover:text-foreground"
                  >
                    {showPassword ? (
                      <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8"
                          d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" />
                      </svg>
                    ) : (
                      <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8"
                          d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>

              {/* Remember me row */}
              <div className="flex items-center justify-between pt-0.5">
                <label className="inline-flex cursor-pointer select-none items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="h-4 w-4 cursor-pointer rounded"
                  />
                  <span className="text-sm text-muted">Remember me</span>
                </label>
              </div>

              {/* Interactive CTA Submit Button with Cursor Glow & Arrow */}
              <div className="pt-1">
                <InteractiveCTAButton
                  type="submit"
                  disabled={busy}
                  busy={busy}
                  busyText={mode === 'login' ? 'Logging in…' : 'Creating Account…'}
                  className="w-full"
                >
                  {mode === 'login' ? 'Login' : 'Create Account'}
                </InteractiveCTAButton>
              </div>
            </form>

            {/* Google in login mode */}
            {mode === 'login' && (
              <div className="mt-5">
                <div className="relative my-4 flex items-center">
                  <div className="flex-1 border-t border-divider" />
                  <span className="mx-3 text-[11px] font-medium uppercase tracking-wider text-muted">or continue with</span>
                  <div className="flex-1 border-t border-divider" />
                </div>

                <GoogleButtonHalo isDark={isDark} busy={busy}>
                  {({ width, theme }) => (
                    <GoogleLogin
                      key={theme}
                      text="continue_with"
                      shape="pill"
                      size="large"
                      theme={theme}
                      logo_alignment="center"
                      width={width}
                      onSuccess={onSubmitGoogleCredential}
                      onError={() => setError('Google sign-in failed. Please try again.')}
                    />
                  )}
                </GoogleButtonHalo>
              </div>
            )}

            {/* Switch mode */}
            <p className="mt-6 text-center text-sm text-muted">
              {mode === 'login' ? (
                <>
                  New to the portal?{' '}
                  <Link
                    to="/register"
                    viewTransition
                    onClick={() => { setError(''); setMessage(''); }}
                    className="auth-link font-semibold text-link"
                  >
                    Create an account
                  </Link>
                </>
              ) : (
                <>
                  Already a member?{' '}
                  <Link
                    to="/"
                    viewTransition
                    onClick={() => { setError(''); setMessage(''); }}
                    className="auth-link font-semibold text-link"
                  >
                    Sign in
                  </Link>
                </>
              )}
            </p>

          </div>

          {/* ── RIGHT: Slideshow ── */}
          <div className="flex w-full min-w-0 md:w-[52%] p-2.5">
            <LoginFeatures />
          </div>
        </div>
      </div>
    </main>
  );
}
