// Users and Roles (wireframe 34) and Add User (wireframe 35), System Admin. A-AC-02, A07-FR03, A07-FR05, PUM 4.13.4–4.13.5.
import { useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { api, formatDate, formatTime, useApi } from './api.js'
import { HBars, StateBox } from './WireframeUI.jsx'
import { Button, Facts, Modal, Notice, SelectField } from './WorkspaceUI.jsx'
import './Admin.css'

const roleOptions = [
  { value: 'analyst', label: 'Security Analyst' },
  { value: 'lead', label: 'Senior Analyst / SOC Lead' },
  { value: 'admin', label: 'System Admin' },
]
const roleLabel = Object.fromEntries(roleOptions.map(({ value, label }) => [value, label]))
const doneText = { role: 'role changed', deactivate: 'deactivated', reactivate: 'reactivated', reset: 'password reset' }
// What each role can do (wireframe 34), as the API enforces it.
const capabilities = [
  ['Review and classify alerts', true, true, false],
  ['Adjudicate, assign, override priority', false, true, false],
  ['Evaluation and ML Insights', false, true, false],
  ['Import, zones, weights, models', false, false, true],
  ['Users, review rounds, checkpoints', false, false, true],
  ['Audit Log', false, true, true],
]
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
function newPassword(length = 16) {
  const bytes = new Uint32Array(length)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (n) => ALPHABET[n % ALPHABET.length]).join('')
}

function TemporaryPassword({ result, close }) {
  const [copied, setCopied] = useState(false)
  return <Modal title="Temporary password" onClose={close}
    description="Shown only once. Give it to the user; they must choose their own password at first sign-in.">
    <div className="workspace-stack">
      <Facts items={[['Username', result.user.username], ['Temporary password', <code key="pw">{result.temporary_password}</code>]]} />
      <div className="workspace-actions">
        <Button onClick={() => navigator.clipboard?.writeText(result.temporary_password).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy'}</Button>
        <Button kind="primary" onClick={close}>Done</Button>
      </div>
    </div>
  </Modal>
}

function ConfirmAction({ action, close }) {
  const [role, setRole] = useState(action.user.role)
  const [error, setError] = useState('')
  const { user, kind } = action
  const text = {
    role: ['Edit role', `Choose the new role for ${user.username}. It applies to their next request and is recorded in the Audit Log.`, 'Save role'],
    deactivate: ['Deactivate user', `${user.username} is signed out and cannot sign in. Their past decisions keep their name.`, 'Deactivate'],
    reactivate: ['Reactivate user', `${user.username} can sign in again.`, 'Reactivate'],
    reset: ['Reset password', `${user.username} is signed out, gets a temporary password, and any lock is cleared.`, 'Reset password'],
  }[kind]
  async function run() {
    try {
      const path = `/users/${encodeURIComponent(user.username)}`
      close(kind === 'role' ? await api(`${path}/role`, { method: 'PATCH', body: { role } })
        : await api(`${path}/${kind === 'reset' ? 'reset-password' : kind}`, { method: 'POST' }))
    } catch (failure) {
      setError(failure.message)
    }
  }
  return <Modal title={text[0]} description={text[1]} onClose={() => close()}>
    <div className="workspace-form">
      {kind === 'role' && <SelectField label="Role" options={roleOptions} value={role} onChange={setRole} />}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="workspace-actions"><Button kind={kind === 'deactivate' ? 'danger' : 'primary'} onClick={run}>{text[2]}</Button><Button onClick={() => close()}>Cancel</Button></div>
    </div>
  </Modal>
}

function Pill({ status }) {
  return <span className={`adm-pill ${status.toLowerCase()}`}>{status === 'Locked' ? 'Locked now' : status}</span>
}

export function UsersRoles({ actor }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { data, error, reload } = useApi('/users')
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const [action, setAction] = useState(null)
  const [secret, setSecret] = useState(null)
  const [message, setMessage] = useState(location.state?.created ?? '')
  const items = useMemo(() => data?.items ?? [], [data])
  const shown = items.filter((u) => (!search.trim() || `${u.username} ${u.display_name}`.toLowerCase().includes(search.trim().toLowerCase()))
    && (!role || u.role === role) && (!status || u.status === status))
  if (error) return <main className="wf-page"><h1>Users and Roles</h1><StateBox title="Could not load users" onRetry={reload} tall>{error.message}</StateBox></main>
  if (!data) return <main className="wf-page"><h1>Users and Roles</h1><StateBox title="Loading users…" /></main>

  const count = (s) => items.filter((u) => u.status === s).length
  const deactivated = items.filter((u) => u.status === 'Deactivated')
  const reviewers = items.filter((u) => u.role !== 'admin' || u.decisions > 0).sort((a, b) => b.decisions - a.decisions)
  function finish(result, note) {
    if (!result) return
    if (result.temporary_password) setSecret(result)
    setMessage(note)
    reload()
  }

  return <main className="wf-page">
    <h1>Users and Roles</h1>
    <p className="wf-info">ⓘ Deactivated users cannot sign in. Their earlier decisions keep their name. Accounts are never deleted.</p>
    {message && <p className="ad-success" role="status">{message}</p>}
    <div className="wf-stat-row">
      <div className="wf-stat green"><span>Active accounts</span><strong>{count('Active') + count('Locked')}</strong></div>
      <div className="wf-stat grey"><span>Deactivated</span><strong>{count('Deactivated')}</strong></div>
      <div className="wf-stat red"><span>Locked right now</span><strong>{count('Locked')}</strong></div>
      <div className="wf-stat blue"><span>Supported roles</span><strong>{Object.keys(data.roles).length}</strong></div>
    </div>
    <div className="ad-filters">
      <input type="search" aria-label="Search username" placeholder="Search username" value={search} onChange={(event) => setSearch(event.target.value)} />
      <select aria-label="Role filter" value={role} onChange={(event) => setRole(event.target.value)}>
        <option value="">All roles</option>{roleOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <select aria-label="Status filter" value={status} onChange={(event) => setStatus(event.target.value)}>
        <option value="">All statuses</option><option>Active</option><option value="Locked">Locked now</option><option>Deactivated</option>
      </select>
      <span />
      <button type="button" className="wf-button primary" onClick={() => navigate('/admin/users/new')}>+ Add user</button>
    </div>

    <div className="wf-table-wrap"><table className="wf-table">
      <thead><tr><th>Username</th><th>Display name</th><th>Role</th><th>Status</th><th>Last sign-in (UTC)</th><th>Decisions</th><th>Actions</th></tr></thead>
      <tbody>{shown.length ? shown.map((u) => {
        const links = []
        if (u.status !== 'Deactivated') links.push(['Edit role', 'role'])
        if (u.status !== 'Deactivated' && u.username !== actor.username) links.push(['Deactivate', 'deactivate'])
        if (u.status === 'Deactivated') links.push(['Reactivate', 'reactivate'])
        if (u.username !== actor.username) links.push([u.status === 'Locked' ? 'Unlock / reset password' : 'Reset password', 'reset'])
        return <tr key={u.username}>
          <td>{u.username}</td><td>{u.display_name}</td><td>{roleLabel[u.role]}</td>
          <td><Pill status={u.status} />{u.must_change_password && u.status !== 'Deactivated' && <small>new password due</small>}</td>
          <td>{u.last_sign_in_at ? formatTime(u.last_sign_in_at, { timeZone: 'UTC', zone: false }) : 'never'}</td>
          <td>{u.role === 'admin' && !u.decisions ? '—' : u.decisions}</td>
          <td><span className="ad-actions">{links.map(([text, kind], index) => <span key={kind}>
            {index > 0 && <span aria-hidden="true"> · </span>}<button type="button" onClick={() => setAction({ kind, user: u })}>{text}</button>
          </span>)}</span></td>
        </tr>
      }) : <tr className="muted"><td colSpan={7}>No accounts match. Clear the search or filters.</td></tr>}</tbody>
    </table></div>
    {deactivated.length > 0 && <p className="wf-muted">{deactivated.map((u) => `${u.username} deactivated${u.deactivated_at ? ` ${formatDate(u.deactivated_at)}` : ''} · ${u.decisions} decisions kept`).join(' · ')}</p>}

    <div className="ad-grid-1-1">
      <section className="wf-card">
        <h2>Decisions saved per user · all rounds</h2>
        {reviewers.some((u) => u.decisions) ? <HBars labelWidth={170} rows={reviewers.map((u) => ({ key: u.username, label: `${u.username}${u.status === 'Deactivated' ? ' (deactivated)' : ''}`, value: u.decisions, tone: u.status === 'Deactivated' ? 'muted' : '' }))} />
          : <p className="wf-muted">No decisions saved yet.</p>}
      </section>
      <section className="wf-card">
        <h2>What each role can do</h2>
        <table className="wf-table ad-cap">
          <thead><tr><th>Capability</th><th>Analyst</th><th>Senior</th><th>Admin</th></tr></thead>
          <tbody>{capabilities.map(([name, ...cells]) => <tr key={name}><td>{name}</td>
            {cells.map((yes, index) => <td key={index} aria-label={yes ? 'yes' : 'no'}>{yes ? '✓' : '—'}</td>)}</tr>)}</tbody>
        </table>
      </section>
    </div>
    {action && <ConfirmAction action={action} close={(result) => { const done = action; setAction(null); finish(result, `${done.user.username}: ${doneText[done.kind]}.`) }} />}
    {secret && <TemporaryPassword result={secret} close={() => setSecret(null)} />}
  </main>
}

export function AddUser() {
  const navigate = useNavigate()
  const { data } = useApi('/users')
  const minimum = data?.min_password_length ?? 12
  const [form, setForm] = useState({ username: '', display_name: '', role: 'analyst' })
  const [password, setPassword] = useState(() => newPassword())
  const [visible, setVisible] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const set = (key) => (event) => { setError(''); setForm((current) => ({ ...current, [key]: event.target.value })) }

  async function submit(event) {
    event.preventDefault()
    setWorking(true)
    setError('')
    try {
      const result = await api('/users', { method: 'POST', body: { ...form, username: form.username.trim(), temporary_password: password } })
      navigate('/admin/users', { state: { created: `${result.user.username} created as ${roleLabel[result.user.role]}. The user must set a new password at first sign-in.` } })
    } catch (failure) {
      setError(failure.message)
      setWorking(false)
    }
  }
  return <main className="wf-page">
    <h1>Users and Roles – Add User</h1>
    <form className="ad-form" onSubmit={submit}>
      <h2>New account</h2>
      <label htmlFor="new-username">Username</label>
      <input id="new-username" type="text" value={form.username} onChange={set('username')} autoComplete="off" required maxLength={32} />
      <small>Must be unique · 3–32 lower-case letters, digits, dot, dash or underscore</small>
      <label htmlFor="new-display" style={{ marginTop: 8 }}>Display name</label>
      <input id="new-display" type="text" value={form.display_name} onChange={set('display_name')} required maxLength={120} />
      <fieldset>
        <legend>Role</legend>
        {roleOptions.map((o) => <label key={o.value}><input type="radio" name="role" value={o.value} checked={form.role === o.value} onChange={set('role')} />
          {form.role === o.value ? <strong>{o.label}</strong> : o.label}</label>)}
        <small>The role can be changed later. Each change is recorded in the Audit Log.</small>
      </fieldset>
      <label htmlFor="new-password" style={{ marginTop: 10 }}>Temporary password</label>
      <div className="ad-secret-row">
        <output id="new-password" className="ad-secret">{visible ? <code>{password}</code> : `${'•'.repeat(password.length)} (${password.length} characters, shown once)`}</output>
        <button type="button" className="wf-button" onClick={() => navigator.clipboard?.writeText(password).then(() => setCopied(true), () => setVisible(true))}>{copied ? 'Copied' : 'Copy'}</button>
      </div>
      <div className="ad-actions">
        <button type="button" onClick={() => setVisible((v) => !v)}>{visible ? 'Hide' : 'Show'}</button><span aria-hidden="true"> · </span>
        <button type="button" onClick={() => { setPassword(newPassword()); setCopied(false) }}>Generate another</button>
      </div>
      <label className="ad-check"><input type="checkbox" checked readOnly disabled /> User must set a new password at first sign-in</label>
      <small>At least {minimum} characters. The temporary password is not stored in plain text and is not shown again after you leave this page.</small>
      {error && <p className="ad-error" role="alert">⚠ {error}</p>}
      <div className="wf-actions" style={{ marginTop: 8 }}>
        <button type="button" className="wf-button" onClick={() => navigate('/admin/users')}>Cancel</button>
        <button type="submit" className="wf-button primary" disabled={working}>{working ? 'Creating…' : 'Create user'}</button>
      </div>
    </form>
  </main>
}
