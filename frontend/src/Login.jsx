
import { useEffect, useState } from 'react'
import { AlertTriangle, LockKeyhole } from 'lucide-react'
import './Login.css'

export default function Login() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [loginStatus, setLoginStatus] = useState('normal')
  const [failedAttempts, setFailedAttempts] = useState(0)
  const [lockUntil, setLockUntil] = useState(null)
  const [remainingSeconds, setRemainingSeconds] = useState(0)

  const isLocked = loginStatus === 'locked'

  useEffect(() => {
    if (!isLocked || !lockUntil) return undefined

    const updateCountdown = () => {
      const remaining = Math.max(
        0,
        Math.ceil((lockUntil - Date.now()) / 1000)
      )

      setRemainingSeconds(remaining)

      if (remaining === 0) {
        setLoginStatus('normal')
        setFailedAttempts(0)
        setLockUntil(null)
        setPassword('')
      }
    }

    updateCountdown()
    const timer = window.setInterval(updateCountdown, 1000)

    return () => window.clearInterval(timer)
  }, [isLocked, lockUntil])

  function handleSubmit(event) {
    event.preventDefault()
    if (isLocked) return

    // Frontend demonstration only.
    // Real credential verification belongs on the backend.
    const nextAttempts = failedAttempts + 1
    setFailedAttempts(nextAttempts)

    if (nextAttempts >= 5) {
      setUsername(username || 'analyst01')
      setLockUntil(Date.now() + 15 * 60 * 1000)
      setRemainingSeconds(15 * 60)
      setLoginStatus('locked')
    } else {
      setUsername(username || 'analyst01')
      setLoginStatus('error')
    }
  }

  const minutes = Math.floor(remainingSeconds / 60)
  const seconds = String(remainingSeconds % 60).padStart(2, '0')

  return (
    <main className="login-page">

      {/* Top dark strip */}
      <header className="login-header" />

      {/* Main login content */}
      <div className="login-content">

        {/* TriageKite Logo */}
        <section className="login-brand">
          <div className="login-brand-row">
            
<svg
  className="login-logo"
  viewBox="0 0 52 52"
  fill="none"
  xmlns="http://www.w3.org/2000/svg"
  aria-hidden="true"
>
  <path
    d="M19 12 L37 4 L46 23 L25 39 L20 17 Z"
    fill="#202a34"
  />
  <path
  d="M25 39 C22 41 19 44 16 46 C12 49 9 50 5 50"
  stroke="#202a34"
  strokeWidth="1.5"
  strokeLinecap="round"
/>
</svg>

            <h1>
              Triage<span>Kite</span>
            </h1>
          </div>

          <p>Human-in-the-Loop Intrusion Detection Dashboard</p>
        </section>

        {/* Sign in card */}
        <section className="login-card" aria-label="Sign in">
          <h2>Sign in</h2>

          {loginStatus === 'error' && (
            <div className="login-alert login-alert-error" role="alert">
              <AlertTriangle size={14} />
              <strong>Incorrect username or password.</strong>
            </div>
          )}

          {isLocked && (
            <div className="login-alert login-alert-locked" role="alert">
              <LockKeyhole size={14} />
              <strong>
                Account locked after 5 failed sign-ins.
                Try again in {minutes}:{seconds}.
                This lockout is recorded in the audit trail.
              </strong>
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div className="login-field">
              <label htmlFor="login-username">Username</label>

              <input
                id="login-username"
                className="login-input"
                type="text"
                placeholder="[username]"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
                required
                disabled={isLocked}
              />
            </div>

            <div className="login-field">
              <label htmlFor="login-password">Password</label>

              <input
                id="login-password"
                className="login-input"
                type="password"
                placeholder="[password]"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
                disabled={isLocked}
              />
            </div>

            <button
              type="submit"
              className="login-submit"
              disabled={isLocked}
            >
              Sign in
            </button>
          </form>
        </section>

        {/* Authorised users notice */}
        <div className="login-authorised">
          <LockKeyhole size={10} />
          <span>
            Authorised users only. Sign-in attempts and review decisions
            are recorded in the audit trail.
          </span>
        </div>

      </div>

      {/* Bottom footer */}
      <footer className="login-footer">
        Personal data notice (PDPA): this system stores your username,
        role and review decisions for audit. Your session ends after
        30 minutes of inactivity. · v1.0 · © 2026 FYP-26-S4-15
      </footer>

    </main>
  )
}
