import { useState } from 'react';
import { api } from './services/api';
import './academics.css';

/**
 * Public page opened from a staff setup / reset link: /set-password?token=…
 * The token is single-use; the server stores only its hash and the new password as a bcrypt hash.
 */
export default function SetPassword({ onDone, endedSession = false }) {
  const token = new URLSearchParams(window.location.search).get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [state, setState] = useState({ status: 'idle', message: '' });

  async function submit(event) {
    event.preventDefault();
    if (password !== confirm) { setState({ status: 'error', message: 'The two passwords do not match.' }); return; }
    setState({ status: 'busy', message: '' });
    try {
      await api.post('/users/set-password', { token, newPassword: password });
      setState({ status: 'done', message: 'Your password is set. You can sign in now.' });
    } catch (e) {
      const message = e?.response?.data?.message;
      setState({ status: 'error', message: (Array.isArray(message) ? message.join(' ') : message) || 'Could not set the password.' });
    }
  }

  return (
    <main className="grid min-h-screen place-items-center p-4">
      <section className="forum-section" style={{ width: 'min(28rem, 100%)' }} aria-labelledby="set-password-heading">
        <h1 id="set-password-heading" style={{ marginTop: 0 }}>Set your password</h1>
        {endedSession && (
          <p role="status" className="forum-notice">
            The account that was signed in on this browser has been signed out. This link only sets the password for the new account.
          </p>
        )}
        {!token ? (
          <p role="alert" className="forum-error">This link is incomplete. Ask your administrator or department head for a new setup link.</p>
        ) : state.status === 'done' ? (
          <>
            <p role="status" className="forum-notice">{state.message}</p>
            <button type="button" className="ac-primary" onClick={onDone}>Go to sign in</button>
          </>
        ) : (
          <form className="forum-form" onSubmit={submit}>
            <label>New password
              <input type="password" required minLength={8} maxLength={72} autoComplete="new-password"
                value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <label>Confirm password
              <input type="password" required minLength={8} maxLength={72} autoComplete="new-password"
                value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </label>
            <p className="forum-hint">8 to 72 characters. The link works once.</p>
            {state.status === 'error' && <p role="alert" className="forum-error">{state.message}</p>}
            <button type="submit" className="ac-primary" disabled={state.status === 'busy'}>
              {state.status === 'busy' ? 'Saving…' : 'Set password'}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
