import { useState } from 'react'
import { Bar, BarChart, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { displayPreferences, formatDay, formatDayShort, formatRange, formatTime, query, useApi } from './api.js'
import { DateRangePicker } from './DateRangePicker.jsx'
import { Pager, StateBox } from './WireframeUI.jsx'
import './Admin.css'

const dayEnd = (date) => date && new Date(Date.parse(`${date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)

// System Admin view (wireframe 38, PUM 4.12.2): configuration and sign-in events with the value before and after.
const NOT_STATUS = '__not_status'
const utc = (iso) => formatTime(iso, { timeZone: 'UTC', zone: false })

function eventName(value) {
  if (value === NOT_STATUS) return 'All except status changes'
  if (!value) return 'All events'
  return value === 'Status change' ? 'Status changes' : value
}

export function AdminAuditLog() {
  const [filters, setFilters] = useState({ event: NOT_STATUS, user: '', from: '', to: '' })
  const [page, setPage] = useState(1)
  const params = { event: filters.event, user: filters.user, from: filters.from, to: dayEnd(filters.to) }
  const { data, error, loading, reload } = useApi(`/audit-log${query({ ...params, page, page_size: displayPreferences().rows_per_page })}`)
  const update = (key) => (event) => { setFilters((old) => ({ ...old, [key]: event.target.value })); setPage(1) }
  const setRange = (range) => { setFilters((old) => ({ ...old, ...range })); setPage(1) }
  const range = filters.from || filters.to ? formatRange(filters.from, filters.to) : 'any date'
  const summary = `Event: ${eventName(filters.event)} · User: ${filters.user || 'Any'} · ${range}`
  const nothing = filters.event === 'Status change' ? 'No status changes found' : filters.event && filters.event !== NOT_STATUS ? `No “${filters.event}” entries found` : 'No entries found'
  return <main className="wf-page">
    <h1>Audit Log – Configuration and Sign-in</h1>
    <p className="ad-lock">🔒 Read-only. Entries cannot be edited or deleted; an attempt is refused and recorded.</p>
    <div className="ad-audit-filters">
      <select aria-label="Event" value={filters.event} onChange={update('event')}>
        <option value={NOT_STATUS}>Event: All except status changes</option>
        <option value="">Event: All events</option>
        {(data?.events ?? []).map((name) => <option key={name} value={name}>Event: {eventName(name)}</option>)}
      </select>
      <select aria-label="User" value={filters.user} onChange={update('user')}>
        <option value="">User: Any</option>
        {(data?.users ?? []).map((name) => <option key={name} value={name}>User: {name}</option>)}
      </select>
      <DateRangePicker value={{ from: filters.from, to: filters.to }} onChange={setRange} align="right" />
      <a className="wf-button" href={`/api/audit-log/export.csv${query(params)}`}>Export CSV</a>
    </div>
    {error ? <StateBox title="Could not load the audit log" onRetry={reload} tall>{error.message}</StateBox>
      : !data ? <StateBox title="Loading the audit log…" />
      : data.items.length === 0 ? <div className="ad-empty" role="status">
        <p className="filters">{summary}</p>
        <strong>{nothing}</strong>
        <small>Try another user or a wider date range.</small>
      </div>
      : <>
        <div className="wf-table-wrap"><table className="wf-table ad-audit-table" aria-busy={loading}>
          <thead><tr><th>Time (UTC)</th><th>User</th><th>Event</th><th>Before → after</th><th>Details</th></tr></thead>
          <tbody>{data.items.map((row) => <tr key={row.id} className={row.refused ? 'ad-refused' : undefined}>
            <td>{utc(row.time)}</td><td>{row.user}</td><td>{row.event}</td>
            <td>{row.before || row.after ? `${row.before ?? '—'} → ${row.after ?? '—'}` : '—'}</td>
            <td>{[row.target && !(row.detail ?? '').includes(row.target) ? row.target : null, row.detail].filter(Boolean).join(' · ') || '—'}</td>
          </tr>)}</tbody>
        </table></div>
        <div className="di-pager-row"><span className="wf-muted">{data.total.toLocaleString()} entries · {summary}</span>
          <Pager page={page} pages={data.total_pages} onChange={setPage} /></div>
      </>}
  </main>
}

// Senior Analyst / SOC Lead view (wireframe 37, PUM 4.12.1): read-only, events per day by type, filters by event,
// user, alert and date, Export CSV.
const TYPE_COLOURS = [['Status change', '#3b6ea8'], ['Classification', '#2a9d8f'], ['Priority or override', '#6f4fa0'],
  ['Configuration', '#d98c2b'], ['Model', '#4a8c5c'], ['Sign-in', '#9ca3af']]

export function LeadAuditLog() {
  const [filters, setFilters] = useState({ event: '', user: '', alert: '', from: '', to: '' })
  const [page, setPage] = useState(1)
  const target = filters.alert.trim() ? `#${filters.alert.trim().replace(/^#/, '')}` : ''
  const params = { event: filters.event, user: filters.user, target, from: filters.from, to: dayEnd(filters.to) }
  const { data, error, loading, reload } = useApi(`/audit-log${query({ ...params, page, page_size: displayPreferences().rows_per_page })}`)
  const update = (key) => (event) => { setFilters((old) => ({ ...old, [key]: event.target.value })); setPage(1) }
  const setRange = (range) => { setFilters((old) => ({ ...old, ...range })); setPage(1) }
  const days = data?.per_day ?? []
  const range = days.length ? formatRange(days[0].day, days.at(-1).day) : ''
  return <main className="wf-page">
    <h1>Audit Log</h1>
    <p className="ad-lock">🔒 Read-only. Entries cannot be edited or deleted.</p>
    <section className="wf-card">
      <h2>Events per day · stacked by type</h2>
      {days.length ? <ResponsiveContainer width="100%" height={200}>
        <BarChart data={days.map((d) => ({ ...d, total: TYPE_COLOURS.reduce((s, [t]) => s + d[t], 0) }))} margin={{ top: 22, right: 8, left: -18, bottom: 0 }} maxBarSize={90}>
          <XAxis dataKey="day" tickLine={false} tickFormatter={formatDayShort} /><YAxis allowDecimals={false} tickLine={false} /><Tooltip labelFormatter={formatDay} />
          <Legend verticalAlign="top" align="right" height={36} iconType="square" wrapperStyle={{ top: -6 }} />
          {TYPE_COLOURS.map(([t, c], i) => <Bar key={t} dataKey={t} stackId="a" fill={c} isAnimationActive={false}>
            {i === TYPE_COLOURS.length - 1 && <LabelList dataKey="total" position="top" fontSize={11} />}</Bar>)}
        </BarChart>
      </ResponsiveContainer> : <p className="wf-muted">No events yet.</p>}
    </section>
    <div className="ad-audit-filters" style={{ gridTemplateColumns: 'minmax(200px,1.3fr) minmax(150px,1fr) minmax(150px,1fr) minmax(260px,1.3fr) auto', marginTop: 14 }}>
      <select aria-label="Event" value={filters.event} onChange={update('event')}>
        <option value="">Event: All</option>
        {(data?.events ?? []).map((name) => <option key={name} value={name}>Event: {name === 'Status change' ? 'Status changes' : name}</option>)}
      </select>
      <select aria-label="User" value={filters.user} onChange={update('user')}>
        <option value="">User: Any</option>{(data?.users ?? []).map((name) => <option key={name} value={name}>User: {name}</option>)}
      </select>
      <input className="wf-box" aria-label="Alert" placeholder="Alert: #id" value={filters.alert} onChange={update('alert')} />
      <DateRangePicker value={{ from: filters.from, to: filters.to }} onChange={setRange} align="right" />
      <a className="wf-button" href={`/api/audit-log/export.csv${query(params)}`}>Export CSV</a>
    </div>
    {error ? <StateBox title="Could not load the audit log" onRetry={reload} tall>{error.message}</StateBox>
      : !data ? <StateBox title="Loading the audit log…" />
      : data.items.length === 0 ? <div className="ad-empty" role="status"><strong>{filters.event === 'Status change' ? 'No status changes found' : 'No entries found'}</strong>
        <small>Try another user, alert or a wider date range.</small></div>
      : <>
        <div className="wf-table-wrap"><table className="wf-table ad-audit-table" aria-busy={loading}>
          <thead><tr><th>Time (UTC)</th><th>User</th><th>Event</th><th>Alert</th><th>Before → after</th><th>Details</th></tr></thead>
          <tbody>{data.items.map((row) => <tr key={row.id} className={row.refused ? 'ad-refused' : undefined}>
            <td>{utc(row.time)}</td><td>{row.user}</td><td>{row.event}</td><td>{row.target?.startsWith('#') ? row.target : '—'}</td>
            <td>{row.before || row.after ? `${row.before ?? '—'} → ${row.after ?? '—'}` : '—'}</td>
            <td>{[row.target && !row.target.startsWith('#') ? row.target : null, row.detail].filter(Boolean).join(' · ') || '—'}</td>
          </tr>)}</tbody>
        </table></div>
        <div className="di-pager-row"><span className="wf-muted">{data.total.toLocaleString()} {filters.event === 'Status change' ? 'status changes' : 'entries'}{target ? ` for ${target}` : ''} · newest first{range ? ` · the chart above shows all event types for ${range}` : ''}</span>
          <Pager page={page} pages={data.total_pages} onChange={setPage} /></div>
      </>}
  </main>
}
