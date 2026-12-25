import { useEffect, useState } from 'react'
import { AlertTriangle, Eye, EyeOff, Info, Lock } from 'lucide-react'
import { api } from './api.js'
import './Login.css'

const attemptLimit = 5
const lockMinutes = 15

// Why the user is back on the login page (set by App when the server ends a session).
const sessionMessages = {
  session_expired: 'Your session ended after 30 minutes of inactivity. Sign in again.',
  account_deactivated: 'This account has been deactivated. Contact the System Admin.',
  signed_out: 'You have signed out.',
}

export default function Login({ onLogin, reason }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const [lockUntil, setLockUntil] = useState(0)
  const [remainingSeconds, setRemainingSeconds] = useState(0)
  const isLocked = lockUntil > 0
  const hasError = Boolean(error) && !isLocked
  const countdown = `${Math.floor(remainingSeconds / 60)}:${String(remainingSeconds % 60).padStart(2, '0')}`

  useEffect(() => {
    if (!lockUntil) return

    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((lockUntil - Date.now()) / 1000))
      setRemainingSeconds(remaining)
      if (remaining === 0) {
        setError('')
        setLockUntil(0)
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [lockUntil])

  async function handleSubmit(event) {
    event.preventDefault()
    if (isLocked || working) return
    setWorking(true)
    try {
      // The server checks the password, counts failures per account and locks it (NFR-SEC-05).
      const session = await api('/auth/login', { method: 'POST', body: { username, password } })
      setError('')
      onLogin?.(session)
    } catch (failure) {
      setPassword('')
      if (failure.code === 'account_locked') {
        const seconds = failure.body.retry_after_seconds ?? lockMinutes * 60
        setShowPassword(false)
        setUsername('')  // wireframe 04: the locked form is left empty
        setLockUntil(Date.now() + seconds * 1000)
        setRemainingSeconds(seconds)
        setError('locked')
      } else {
        setError(failure.code === 'invalid_credentials' ? 'Incorrect username or password.' : failure.message)
      }
    } finally {
      setWorking(false)
    }
  }

  return (
    <div className="login-page">
      <div className="login-topbar" aria-hidden="true" />
      <main className="login-content">
        <h1 className="login-brand">
          <span className="triagekite-mark" aria-hidden="true" />
          <span>Triage<span className="login-brand-accent">Kite</span></span>
        </h1>
        <p className="login-product">Human-in-the-Loop Intrusion Detection Dashboard</p>

        <section className="login-card" aria-labelledby="sign-in-heading">
          <h2 id="sign-in-heading">Sign in</h2>
          {reason && sessionMessages[reason] && !error && <div className="login-alert login-alert-info" role="status">
            <Info size={17} aria-hidden="true" />
            <span>{sessionMessages[reason]}</span>
          </div>}
          {hasError && <div className="login-alert login-alert-error" role="alert">
            <AlertTriangle size={17} aria-hidden="true" />
            <span>{error}</span>
          </div>}
          {isLocked && <div className="login-alert login-alert-locked" role="alert">
            <Lock size={17} aria-hidden="true" />
            <div>
              <p>Account locked after {attemptLimit} failed sign-ins.</p>
              <p>Try again in <span role="timer" aria-label="Time until sign-in is available">{countdown}</span>.</p>
              <p>This lockout is recorded in the audit trail.</p>
            </div>
          </div>}

          <form className="login-form" onSubmit={handleSubmit}>
            <fieldset disabled={isLocked}>
              <div className="login-field">
                <label htmlFor="login-username">Username</label>
                <input id="login-username" type="text" placeholder="Enter your username"
                  value={username} onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username" required />
              </div>
              <div className="login-field">
                <label htmlFor="login-password">Password</label>
                <div className="login-password-wrap">
                  <input id="login-password" type={showPassword ? 'text' : 'password'} placeholder="Enter your password"
                    value={password} onChange={(event) => setPassword(event.target.value)}
                    autoComplete="current-password" required />
                  <button className="login-password-toggle" type="button" onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}>
                    {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                  </button>
                </div>
              </div>
              <button className="login-submit" type="submit" disabled={working}>{working ? 'Signing in…' : 'Sign in'}</button>
            </fieldset>
          </form>
          {hasError && <p className="login-help">{attemptLimit} failed attempts lock the account for {lockMinutes} minutes.</p>}
          {isLocked && <p className="login-help">Need help? Contact the System Admin.</p>}
        </section>

        <p className="login-notice"><Lock size={13} aria-hidden="true" /> Authorised users only. Sign-in attempts and review decisions are recorded in the audit trail.</p>
      </main>

      <footer className="login-footer">
        Personal data notice (PDPA). The system stores your username, role and review decisions for audit.
        Your session ends after 30 minutes of inactivity. <span>v1.0 · © 2026 FYP-26-S4-15</span>
      </footer>
    </div>
  )
}
