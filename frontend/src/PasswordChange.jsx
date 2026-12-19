import { useState } from 'react'
import { KeyRound } from 'lucide-react'
import { api } from './api.js'
import { Button, Field, Notice } from './WorkspaceUI.jsx'
import './Workspace.css'
import './Login.css'

// Shared form: the server checks the current password and the 12-character rule (NFR-SEC-05).
export function PasswordForm({ onChanged, onCancel, minLength = 12, submitLabel = 'Change password' }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)

  async function submit(event) {
    event.preventDefault()
    if (next !== repeat) return setError('The new passwords do not match.')
    if (next.length < minLength) return setError(`Use at least ${minLength} characters.`)
    setWorking(true)
    setError('')
    try {
      const user = await api('/auth/password', { method: 'POST', body: { current_password: current, new_password: next } })
      onChanged(user)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setWorking(false)
    }
  }

  return <form className="workspace-form" noValidate onSubmit={submit}>
    <Field label="Current password"><input type="password" autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} required /></Field>
    <Field label="New password" hint={`At least ${minLength} characters`}><input type="password" autoComplete="new-password" value={next} onChange={(event) => setNext(event.target.value)} required /></Field>
    <Field label="Confirm new password"><input type="password" autoComplete="new-password" value={repeat} onChange={(event) => setRepeat(event.target.value)} required /></Field>
    {error && <Notice tone="error">{error}</Notice>}
    <div className="workspace-actions">
      <Button kind="primary" type="submit" disabled={working}>{working ? 'Saving…' : submitLabel}</Button>
      {onCancel && <Button onClick={onCancel} disabled={working}>Cancel</Button>}
    </div>
  </form>
}

// Shown instead of the dashboard until a temporary password is replaced (wireframe 35, PUM 4.13.5).
export function ForcedPasswordChange({ user, onChanged, onSignOut }) {
  return <div className="login-page">
    <div className="login-topbar" aria-hidden="true" />
    <main className="login-content">
      <h1 className="login-brand"><span className="triagekite-mark" aria-hidden="true" /><span>Triage<span className="login-brand-accent">Kite</span></span></h1>
      <section className="login-card login-card-wide" aria-labelledby="new-password-heading">
        <h2 id="new-password-heading"><KeyRound size={18} aria-hidden="true" />Set a new password</h2>
        <p className="login-intro">Signed in as <strong>{user.username}</strong>. Your account was given a temporary password, so choose your own before continuing.</p>
        <PasswordForm minLength={user.security?.min_password_length ?? 12} submitLabel="Save and continue" onChanged={onChanged} />
        <button className="login-reset" type="button" onClick={onSignOut}>Sign out</button>
      </section>
    </main>
  </div>
}
