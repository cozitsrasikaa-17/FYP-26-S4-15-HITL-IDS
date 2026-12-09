import { useEffect, useState } from 'react'
import { ShieldCheck, AlertTriangle, LockKeyhole } from 'lucide-react'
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
      const remaining = Math.max(0, Math.ceil((lockUntil - Date.now()) / 1000))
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

    // Frontend demonstration only. Real credential verification belongs on the backend.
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
      <header className="login-header">
        <a className="login-header-brand" href="/" aria-label="HITL IDS Dashboard home">
          <ShieldCheck size={16} strokeWidth={2.3} />
          <strong>HITL IDS Dashboard</strong>
        </a>
      </header>

      <div className="login-content">
        <section className="login-intro" aria-label="About HITL IDS">
          <div className="login-intro-copy">
            <h1>Human-in-the-Loop Intrusion Detection Dashboard</h1>
            <p>Import Suricata alerts, review them as a team, and see alert priority adapt to analyst feedback.</p>
            <ul className="login-features">
              <li>✓ <span>Original IDS fields are never changed</span></li>
              <li>✓ <span>Every decision is kept in an audit trail</span></li>
            </ul>
          </div>

          <div className="login-authorised">
            <strong>🔒 Authorised users only</strong>
            <p>Access is limited to registered accounts. Sign-in attempts and review decisions are recorded in the audit trail.</p>
          </div>
        </section>

        <section className="login-panel" aria-label="Sign in">
          <div className="login-card">
            <h2>Sign in</h2>

            {loginStatus === 'error' && (
              <div className="login-alert login-alert-error" role="alert">
                <AlertTriangle size={13} />
                <strong>Incorrect username or password.</strong>
              </div>
            )}

            {isLocked && (
              <div className="login-alert login-alert-locked" role="alert">
                <LockKeyhole size={14} />
                <strong>
                  Account locked after 5 failed sign-ins. Try again after 15 minutes.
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
                  placeholder={loginStatus === 'normal' ? '[username]' : ''}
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
                  placeholder={loginStatus === 'normal' ? '[password]' : ''}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                  disabled={isLocked}
                />
              </div>

              <button type="submit" className="login-submit" disabled={isLocked}>
                Sign in
              </button>
            </form>

            {loginStatus === 'error' ? (
              <p className="login-state-note">5 failed attempts lock the account for 15 minutes.</p>
            ) : isLocked ? (
              <p className="login-state-note">Need help? Contact the System Admin.</p>
            ) : null}
          </div>

          <div className="login-pdpa">
            <p>Personal data notice (PDPA): this system stores your username, role and review decisions for audit. Your session ends after 30 minutes of inactivity.</p>
          </div>
        </section>
      </div>
    </main>
  )
}

