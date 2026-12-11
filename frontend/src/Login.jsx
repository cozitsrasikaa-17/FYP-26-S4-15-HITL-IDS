import { useEffect, useState } from 'react'
import { AlertTriangle, Eye, EyeOff, Lock } from 'lucide-react'
import './Login.css'

const attemptLimit = 5
const lockMinutes = 15
const lockSeconds = lockMinutes * 60

export default function Login() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [failedAttempts, setFailedAttempts] = useState(0)
  const [lockUntil, setLockUntil] = useState(0)
  const [remainingSeconds, setRemainingSeconds] = useState(0)
  const isLocked = lockUntil > 0
  const hasError = failedAttempts > 0 && !isLocked
  const countdown = `${Math.floor(remainingSeconds / 60)}:${String(remainingSeconds % 60).padStart(2, '0')}`

  useEffect(() => {
    if (!lockUntil) return

    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((lockUntil - Date.now()) / 1000))
      setRemainingSeconds(remaining)
      if (remaining === 0) {
        setFailedAttempts(0)
        setLockUntil(0)
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [lockUntil])

  function handleSubmit(event) {
    event.preventDefault()
    if (isLocked) return

    // The prototype demonstrates failed sign-in and lockout with local state.
    const nextAttempts = failedAttempts + 1
    setFailedAttempts(nextAttempts)
    if (nextAttempts >= attemptLimit) {
      setPassword('')
      setShowPassword(false)
      setLockUntil(Date.now() + lockSeconds * 1000)
      setRemainingSeconds(lockSeconds)
    }
  }

  function resetDemo() {
    setUsername('')
    setPassword('')
    setShowPassword(false)
    setFailedAttempts(0)
    setLockUntil(0)
    setRemainingSeconds(0)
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
          {hasError && <div className="login-alert login-alert-error" role="alert">
            <AlertTriangle size={17} aria-hidden="true" />
            <span>Incorrect username or password.</span>
          </div>}
          {isLocked && <div className="login-alert login-alert-locked" role="alert">
            <Lock size={17} aria-hidden="true" />
            <div>
              <p>Account locked after {attemptLimit} failed sign-ins.</p>
              <p>Try again in <span role="timer" aria-label="Time until sign-in is available">{countdown}</span>.</p>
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
                    autoComplete="current-password" minLength={12} required />
                  <button className="login-password-toggle" type="button" onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}>
                    {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                  </button>
                </div>
              </div>
              <button className="login-submit" type="submit">Sign in</button>
            </fieldset>
          </form>
          {hasError && <p className="login-help">{attemptLimit} failed attempts lock the account for {lockMinutes} minutes.</p>}
          {isLocked && <p className="login-help">Need help? Contact the System Admin.</p>}
        </section>

        <p className="login-notice"><Lock size={13} aria-hidden="true" /> Authorised users only. Sign-in attempts and review decisions are recorded in the audit trail.</p>
        {failedAttempts > 0 && <button className="login-reset" type="button" onClick={resetDemo}>Reset demo login</button>}
      </main>

      <footer className="login-footer">
        Personal data notice (PDPA). The system stores your username, role and review decisions for audit.
        Your session ends after 30 minutes of inactivity. <span>v1.0 · © 2026 FYP-26-S4-15</span>
      </footer>
    </div>
  )
}
