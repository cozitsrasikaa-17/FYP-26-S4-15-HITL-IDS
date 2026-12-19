import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Lock } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api, formatTime, useApi } from './api.js'
import { PasswordForm } from './PasswordChange.jsx'
import { Button, EmptyState, Modal, Notice } from './WorkspaceUI.jsx'
import './Profile.css'

const CLASS_COLOURS = { 'False Positive': '#9ca3af', 'Confirmed Threat': '#3b6ea8', 'Needs Investigation': '#e0982e' }
const DOTS = { Low: '●○○', Medium: '●●○', High: '●●●' }
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function Card({ title, subtitle, children, className = '' }) {
  return <section className={`pf-card ${className}`}>
    <h2>{title}</h2>
    {subtitle && <p className="pf-sub">{subtitle}</p>}
    {children}
  </section>
}

function ActivityCalendar({ days }) {
  const max = Math.max(1, ...days.map(({ count }) => count))
  return <div className="pf-calendar" role="table" aria-label="Decisions per day, last 5 weeks">
    <div className="pf-calendar-row" role="row">{WEEKDAYS.map((day) => <span key={day} role="columnheader" className="pf-calendar-head">{day}</span>)}</div>
    {[0, 1, 2, 3, 4].map((week) => <div className="pf-calendar-row" role="row" key={week}>
      {days.slice(week * 7, week * 7 + 7).map(({ date, count, future }) => (
        <span key={date} role="cell" className="pf-calendar-cell" data-future={future || undefined}
          style={{ '--level': count ? 0.18 + 0.82 * (count / max) : 0 }}
          title={`${date}: ${count} decision${count === 1 ? '' : 's'}`}
          aria-label={`${date}: ${count} decisions`} />
      ))}
    </div>)}
  </div>
}

export function MyProfile({ user, roleLabel }) {
  const [changing, setChanging] = useState(false)
  const [message, setMessage] = useState('')
  const reviews = user.role !== 'admin'
  const activity = useApi(reviews ? '/analytics/me' : null)
  const data = activity.data
  const classes = data ? Object.entries(data.classifications).sort((a, b) => b[1] - a[1]) : []
  const maxClass = Math.max(1, ...classes.map(([, n]) => n))

  return <main className="workspace-page pf-page">
    <h1 className="pf-title">My Profile</h1>
    {message && <Notice tone="success">{message}</Notice>}
    <div className="pf-grid">
      <Card title="Account">
        <dl className="pf-facts">
          <dt>Username</dt><dd>{user.username}</dd>
          <dt>Role</dt><dd>{roleLabel}</dd>
          <dt>Last sign-in</dt><dd>{formatTime(user.last_sign_in_at)}</dd>
          <dt>Session timeout</dt><dd>{user.security?.idle_timeout_minutes ?? 30} minutes idle</dd>
        </dl>
        <button type="button" className="pf-button" onClick={() => setChanging(true)}>Change password</button>
      </Card>

      {reviews && <Card title="My review activity" subtitle="Own decisions only · last 5 weeks">
        {data ? <ActivityCalendar days={data.calendar} /> : <p className="pf-sub">{activity.error ? activity.error.message : 'Loading…'}</p>}
      </Card>}

      {reviews && <Card title="Average analyst confidence" subtitle="Last 5 weeks · 1 = Low, 2 = Medium, 3 = High">
        <div className="pf-chart">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data?.confidence_by_week ?? []} margin={{ top: 8, right: 12, bottom: 0, left: -18 }}>
              <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="week" tickLine={false} fontSize={11} />
              <YAxis domain={[0, 3]} ticks={[0, 1, 2, 3]} tickFormatter={(v) => v.toFixed(1)} tickLine={false} axisLine={false} fontSize={11} />
              <Tooltip formatter={(value, _name, item) => [value == null ? 'No decisions' : value.toFixed(2), `${item.payload.decisions} decisions`]} />
              <Line dataKey="average" stroke="#3b6ea8" strokeWidth={2} dot={{ r: 3 }} connectNulls isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>}

      {reviews && <Card title="My classifications" subtitle="Your latest decision on each alert">
        <div className="pf-bars">
          {classes.map(([label, count]) => <div key={label} className="pf-bar-row">
            <span>{label}</span>
            <span className="pf-bar-track"><i style={{ width: `${(count / maxClass) * 100}%`, background: CLASS_COLOURS[label] }} /></span>
            <strong>{count}</strong>
          </div>)}
        </div>
      </Card>}
    </div>

    {reviews && <section className="pf-recent">
      <h2>Recent decisions</h2>
      {data && !data.recent.length ? <EmptyState title="No decisions yet">Decisions you save on Alert Details appear here.</EmptyState>
        : <table className="pf-table">
          <thead><tr><th>Time (UTC)</th><th>Alert</th><th>Classification</th><th>Confidence</th><th>Round</th></tr></thead>
          <tbody>{(data?.recent ?? []).map((row) => <tr key={row.id}>
            <td>{formatTime(row.time, { timeZone: 'UTC', zone: false })}</td>
            <td><Link to={`/alerts/${row.alert_id}`}>{row.alert_ref}</Link></td>
            <td>{row.classification}{row.type === 'Revision' ? ' (revision)' : ''}</td>
            <td>{row.confidence ? <><span className="pf-dots" aria-hidden="true">{DOTS[row.confidence]}</span> {row.confidence}</> : '—'}</td>
            <td>{row.round}</td>
          </tr>)}</tbody>
        </table>}
      <p className="pf-sub">Only your own decisions are shown.{data ? ` ${data.decisions} decision${data.decisions === 1 ? '' : 's'} in total, ${data.revisions} revision${data.revisions === 1 ? '' : 's'}.` : ''}</p>
    </section>}

    {changing && <Modal title="Change password" description="Other signed-in sessions of this account end when the password changes." onClose={() => setChanging(false)}>
      <PasswordForm minLength={user.security?.min_password_length ?? 12} onCancel={() => setChanging(false)}
        onChanged={() => { setChanging(false); setMessage('Password changed.') }} />
    </Modal>}
  </main>
}

const DATE_FORMAT_EXAMPLE = { 'DD MMM YYYY': '07 Jul 2017', 'YYYY-MM-DD': '2017-07-07', 'DD/MM/YYYY': '07/07/2017', 'MM/DD/YYYY': '07/07/2017' }

export function Preferences({ user, onSaved }) {
  const options = useApi('/auth/options')
  const initial = user.preferences ?? { timezone: 'UTC', rows_per_page: 25, date_format: 'DD MMM YYYY' }
  const [form, setForm] = useState(initial)
  const [message, setMessage] = useState(null)
  const [saving, setSaving] = useState(false)
  const changed = JSON.stringify(form) !== JSON.stringify(initial)
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: key === 'rows_per_page' ? Number(event.target.value) : event.target.value }))
  const security = user.security ?? {}

  async function save(event) {
    event.preventDefault()
    setSaving(true)
    try {
      const updated = await api('/auth/preferences', { method: 'PUT', body: form })
      onSaved(updated)
      setMessage({ tone: 'success', text: 'Preferences saved. They apply on every device you sign in from.' })
    } catch (failure) {
      setMessage({ tone: 'error', text: failure.message })
    } finally {
      setSaving(false)
    }
  }

  return <main className="workspace-page pf-page">
    <h1 className="pf-title">Preferences</h1>
    <form className="pf-prefs" onSubmit={save}>
      <h2>Display options</h2>
      <div className="pf-pref-row">
        <label>Time zone
          <select value={form.timezone} onChange={set('timezone')}>
            {(options.data?.timezones ?? [form.timezone]).map((zone) => <option key={zone} value={zone}>{zone === 'UTC' ? 'UTC (default)' : zone.replaceAll('_', ' ')}</option>)}
          </select>
        </label>
        <label>Rows per page
          <select value={form.rows_per_page} onChange={set('rows_per_page')}>
            {(options.data?.rows_per_page ?? [10, 25, 50, 100]).map((rows) => <option key={rows} value={rows}>{rows}</option>)}
          </select>
        </label>
        <label>Date format
          <select value={form.date_format} onChange={set('date_format')}>
            {(options.data?.date_formats ?? Object.keys(DATE_FORMAT_EXAMPLE)).map((format) => <option key={format} value={format}>{format} · {DATE_FORMAT_EXAMPLE[format]}</option>)}
          </select>
        </label>
      </div>

      <h2>Fixed by the system (cannot be changed here)</h2>
      <div className="pf-pref-row">
        <label>Idle timeout<span className="pf-locked">{security.idle_timeout_minutes ?? 30} minutes <Lock size={13} aria-label="fixed" /></span></label>
        <label>Minimum password length<span className="pf-locked">{security.min_password_length ?? 12} characters <Lock size={13} aria-label="fixed" /></span></label>
        <label>Account lockout<span className="pf-locked">{security.lockout_failures ?? 5} failures / {security.lockout_minutes ?? 15} min <Lock size={13} aria-label="fixed" /></span></label>
      </div>
      <p className="pf-sub">Event times are stored in UTC. Your time zone and date format change how times are shown; chart axes stay in UTC.</p>

      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <div className="pf-actions">
        <Button onClick={() => { setForm(initial); setMessage(null) }} disabled={!changed || saving}>Cancel</Button>
        <Button kind="primary" type="submit" disabled={!changed || saving}>{saving ? 'Saving…' : 'Save'}</Button>
      </div>
    </form>
  </main>
}
