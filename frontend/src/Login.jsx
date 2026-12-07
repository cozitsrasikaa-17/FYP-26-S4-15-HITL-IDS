import { useEffect, useState } from 'react'
import {
  Hexagon,
  Check,
  Eye,
  EyeOff,
  AlertTriangle,
  Lock,
  Info,
} from 'lucide-react'
import './Login.css'

export default function Login() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loginStatus, setLoginStatus] = useState('normal')
  const [failedAttempts, setFailedAttempts] = useState(0)
  const [lockUntil, setLockUntil] = useState(null)
  const [remainingSeconds, setRemainingSeconds] = useState(0)

  const isLocked = loginStatus === 'locked'
  useEffect(() => {
    if (!isLocked || !lockUntil) return
  
    function updateCountdown() {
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
  
    const timer = setInterval(updateCountdown, 1000)
  
    return () => clearInterval(timer)
  }, [isLocked, lockUntil])
  const minutes = Math.floor(remainingSeconds / 60)
  const seconds = remainingSeconds % 60

useEffect(() => {
  if (loginStatus !== 'locked') return

  if (remainingSeconds <= 0) {
    setLoginStatus('normal')
    setFailedAttempts(0)
    setPassword('')
    return
  }

  const timer = setTimeout(() => {
    setRemainingSeconds((previous) => previous - 1)
  }, 1000)

  return () => clearTimeout(timer)
}, [loginStatus, remainingSeconds])

  function handleSubmit(event) {
    event.preventDefault()

    if (isLocked) return

    // Frontend demonstration only.
    // Real credential verification must be handled by the backend.
    const nextAttempts = failedAttempts + 1
    setFailedAttempts(nextAttempts)

    if (nextAttempts >= 5) {
      setUsername('analyst_e')
      setLockUntil(Date.now() + 15 * 60 * 1000)
      setRemainingSeconds(15 * 60)
      setLoginStatus('locked')
    } else {
      setUsername(username || 'analyst_a')
      setLoginStatus('error')
    }
  }

  function resetDemo() {
    setUsername('')
    setPassword('')
    setFailedAttempts(0)
    setLoginStatus('normal')
    setShowPassword(false)
    setLockUntil(null)
    setRemainingSeconds(0)
  }

  return (
    <main className="login-page">
      {/* Left information panel */}
      <section className="login-left">
        <div className="login-brand">
          <Hexagon aria-hidden="true" />
          <span>HITL IDS</span>
        </div>

        {/* Dashboard illustration */}
        <div className="login-illustration" aria-hidden="true">
          <div className="illustration-top">
            <div className="illustration-line" />
            <div className="illustration-pill" />
          </div>

          {[
            { color: '#f15b70', width: '65%' },
            { color: '#f5b942', width: '48%' },
            { color: '#52a8f5', width: '55%' },
            { color: '#20c997', width: '40%' },
          ].map((item, index) => (
            <div className="illustration-row" key={index}>
              <span
                className="illustration-dot"
                style={{ background: item.color }}
              />
              <div
                className="illustration-bar"
                style={{ width: item.width }}
              />
            </div>
          ))}

          <div className="illustration-shortcuts">
            <div className="illustration-shortcut">—　 Alerts</div>
            <div className="illustration-shortcut">—　 Unreviewed</div>
            <div className="illustration-shortcut">—　 Model</div>
          </div>
        </div>

        <div className="login-intro">
          <h1>
            Review IDS alerts with your team's judgement built in.
          </h1>

          <p>
            Suricata alerts, analyst feedback and explainable priority
            in one place.
          </p>

          <ul className="login-features">
            <li>
              <Check />
              Prioritised alert queue with original severity kept
            </li>
            <li>
              <Check />
              Structured feedback: classification, reason, confidence
            </li>
            <li>
              <Check />
              "Why This Priority?" explanation for every score
            </li>
            <li>
              <Check />
              Stable layout — the queue reorders only on Refresh
            </li>
          </ul>
        </div>

        <footer className="login-footer">
          FYP-26-S4-15 Prototype · Suricata alerts imported from
          CIC-IDS2017 captures
        </footer>
      </section>

      {/* Right login panel */}
      <section className="login-right">
        <div className="login-card">
          <h2>Sign in</h2>
          <p className="login-subtitle">
            Access the alert queue and analyst review tools.
          </p>

          {loginStatus === 'error' && (
            <div className="login-alert" role="alert">
              <AlertTriangle />
              <div>
                <strong>Incorrect username or password</strong>
                <p>
                  Check your details and try again. After 5 failed
                  attempts the account is locked for 15 minutes.
                </p>
              </div>
            </div>
          )}

          {loginStatus === 'locked' && (
            <div className="login-alert" role="alert">
              <Lock />
              <div>
                <strong>Account locked for 15 minutes</strong>
                <p>
                   5 failed sign-ins in a row. You can try again in{' '}
                   {Math.floor(remainingSeconds / 60)}:
                   {String(remainingSeconds % 60).padStart(2, '0')}.
                   The lockout is recorded in the audit trail.
                </p>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div className="login-field">
              <label htmlFor="login-username">Username</label>
              <input
                id="login-username"
                className="login-input"
                type="text"
                placeholder="Enter your username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
                required
                disabled={isLocked}
              />
            </div>

            <div className="login-field">
              <label htmlFor="login-password">Password</label>

              <div className="login-input-wrap">
                <input
                  id="login-password"
                  className="login-input login-password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  minLength={12}
                  required
                  disabled={isLocked}
                />

                <button
                  type="button"
                  className="login-password-toggle"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  disabled={isLocked}
                >
                  {showPassword ? <EyeOff /> : <Eye />}
                </button>
              </div>

              <p className="login-hint">Minimum 12 characters</p>
            </div>

            <button
              type="submit"
              className="login-submit"
              disabled={isLocked}
            >
              Sign in
            </button>
          </form>

          <p className="login-forgot">
            Forgot password? Contact your System Administrator.
          </p>

          <div className="login-pdpa">
            <Info />
            <div>
              <strong>Personal data notice (PDPA)</strong>
              <p>
                We hold your name, username, role and the reviews you
                record — used only for alert review, feedback and
                prioritisation. Sessions end after 30 min idle.
              </p>
            </div>
          </div>

          {/* Demo controls for testing the three Figma states */}
          {loginStatus !== 'normal' && (
            <button
              type="button"
              onClick={resetDemo}
              style={{
                marginTop: '14px',
                width: '100%',
                border: '1px solid #d7e0ec',
                borderRadius: '6px',
                padding: '9px',
                background: '#ffffff',
                color: '#475569',
                fontSize: '10px',
                cursor: 'pointer',
              }}
            >
              Reset Demo Login
            </button>
          )}
        </div>
      </section>
    </main>
  )
}

