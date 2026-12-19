// Feedback History (wireframes 24 and 25, B-FH-01/02). Every saved decision, newest first; blind-round rules
// are applied by the API, so open-round decisions of other reviewers never reach this page.
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Bar, CartesianGrid, ComposedChart, LabelList, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { displayPreferences, formatDay, formatDayShort, formatTime, query, useApi } from './api.js'
import { DateRangePicker } from './DateRangePicker.jsx'
import { Confidence, Pager, StateBox } from './WireframeUI.jsx'

const classifications = ['Confirmed Threat', 'False Positive', 'Needs Investigation']
const COLORS = { 'Confirmed Threat': '#3b6ea8', 'False Positive': '#9ca3ab', 'Needs Investigation': '#d89b2b' }
const dayEnd = (date) => date && new Date(Date.parse(`${date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)
const shortDay = (day, index) => (index === 0 || day.endsWith('-01') ? formatDayShort(day) : day.slice(8, 10))

function DecisionsPerDay({ daily }) {
  const rows = daily.map((day, index) => ({ ...day, label: shortDay(day.day, index) }))
  return <section className="wf-card fh-chart" aria-label="Decisions per day">
    <div className="fh-chart-head">
      <div>
        <h2 className="wf-card-title">Decisions per day</h2>
        <p className="wf-sub">Red line = conflicting decisions (count shown) · UTC days</p>
      </div>
      <div className="wf-legend">
        <span><i style={{ background: COLORS['Confirmed Threat'] }} />Threat</span>
        <span><i style={{ background: COLORS['False Positive'] }} />False Pos.</span>
        <span><i style={{ background: COLORS['Needs Investigation'] }} />Needs Inv.</span>
      </div>
    </div>
    <div style={{ height: 190 }}>
      <ResponsiveContainer>
        <ComposedChart data={rows} margin={{ top: 14, right: 8, bottom: 0, left: -18 }} barCategoryGap="22%">
          <CartesianGrid vertical={false} strokeDasharray="4 4" stroke="#d6dadf" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: '#9ca3af' }} fontSize={11} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} />
          <Tooltip formatter={(value, name) => [value, name === 'conflicting' ? 'Conflicting decisions' : name]}
            labelFormatter={(_, payload) => formatDay(payload?.[0]?.payload.day)} />
          {classifications.map((name) => <Bar key={name} dataKey={name} stackId="d" fill={COLORS[name]} isAnimationActive={false} />)}
          <Line dataKey="conflicting" stroke="#c0392b" strokeWidth={2} dot={{ r: 4, fill: '#fff', stroke: '#c0392b', strokeWidth: 2 }} isAnimationActive={false}>
            <LabelList dataKey="conflicting" position="top" fontSize={11} fill="#c0392b" formatter={(value) => (value ? value : '')} />
          </Line>
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  </section>
}

// "#1021: Original (analyst01) · Independent review (analyst02) · Adjudication (senior01). All three are kept."
function KeptNote({ items }) {
  const groups = new Map()
  for (const row of items) groups.set(row.alert_id, [...(groups.get(row.alert_id) ?? []), row])
  const [alertId, rows] = [...groups.entries()].find(([, list]) => list.length > 1) ?? []
  if (!rows) return null
  const ordered = [...rows].reverse()
  const count = { 2: 'Both', 3: 'All three', 4: 'All four' }[ordered.length] ?? `All ${ordered.length}`
  return <p className="wf-muted fh-note">#{alertId}: {ordered.map((r) => `${r.type} (${r.analyst})`).join(' · ')}. {count} are kept. Live = review outside a numbered round.</p>
}

export function FeedbackHistory({ actor }) {
  const [params] = useSearchParams()
  const initial = { classification: '', analyst: params.get('analyst') ?? '', round: '', from: '', to: '' }
  const [filters, setFilters] = useState(initial)
  const [conflicting, setConflicting] = useState(false)
  const [page, setPage] = useState(1)
  const isLead = actor.role === 'lead'
  const { data, error, reload } = useApi(`/feedback${query({ ...filters, to: dayEnd(filters.to), conflicting, page, page_size: displayPreferences().rows_per_page })}`)
  const filtered = conflicting || Object.values(filters).some(Boolean)
  const update = (key, value) => { setFilters((current) => ({ ...current, [key]: value })); setPage(1) }
  const reset = () => { setFilters({ classification: '', analyst: '', round: '', from: '', to: '' }); setConflicting(false); setPage(1) }

  return <main className="wf-page">
    <h1>Feedback History</h1>
    {data?.daily?.length > 0 && <DecisionsPerDay daily={data.daily} />}

    <div className="wf-filters" role="group" aria-label="Filters">
      <select aria-label="Classification" value={filters.classification} onChange={(event) => update('classification', event.target.value)}>
        <option value="">Any classification</option>
        {classifications.map((value) => <option key={value}>{value}</option>)}
      </select>
      <select aria-label="Analyst" value={filters.analyst} onChange={(event) => update('analyst', event.target.value)}>
        <option value="">Any analyst</option>
        {[...new Set([...(data?.analysts ?? []), ...(filters.analyst ? [filters.analyst] : [])])].map((value) => <option key={value}>{value}</option>)}
      </select>
      <select aria-label="Round" value={filters.round} onChange={(event) => update('round', event.target.value)}>
        <option value="">Any round</option>
        {(data?.rounds ?? []).map((value) => <option key={value}>{value}</option>)}
      </select>
      <DateRangePicker label="Saved" value={{ from: filters.from, to: filters.to }} onChange={(range) => { setFilters((current) => ({ ...current, ...range })); setPage(1) }} />
      {isLead && <div className="wf-box"><label><input type="checkbox" checked={conflicting} onChange={(event) => { setConflicting(event.target.checked); setPage(1) }} /> Conflicting only</label></div>}
    </div>

    {error ? <StateBox title="Could not load feedback history" onRetry={reload} tall />
      : !data ? <StateBox title="Loading feedback history…" tall />
      : !data.items.length ? (filtered
        ? <StateBox title="No decisions match these filters" tall>Clear the filters or widen the date range. <button type="button" className="wf-link-button" onClick={reset}>Clear filters</button></StateBox>
        : <StateBox title="No previous decisions" tall>Decisions appear here after the first review.</StateBox>)
      : <>
        <div className="wf-table-wrap">
          <table className="wf-table fh-table">
            <caption className="sr-only">Visible feedback records, newest first</caption>
            <thead><tr><th>Time (UTC)</th><th>Alert</th><th>Analyst</th><th>Classification</th><th>Reason code</th><th>Analyst confidence</th><th>Type</th><th>Round</th></tr></thead>
            <tbody>
              {data.items.map((row) => <tr key={row.id} className={row.type === 'Adjudication' ? 'shaded' : undefined}>
                <td className="wf-nowrap">{formatTime(row.time, { timeZone: 'UTC', zone: false })}</td>
                <td><Link className="workspace-link" to={`/alerts/${row.alert_id}`} title={row.signature}>{row.alert_ref}</Link></td>
                <td>{row.analyst}{row.simulated && <span className="wf-sim">Simulated</span>}{row.flagged && <span className="wf-sim wf-flagged" title="Left out of learning until a Senior Analyst clears the flag">Flagged</span>}</td>
                <td>{row.classification}</td>
                <td title={row.notes || undefined}>{row.reason_code}{row.notes && <small>{row.notes.length > 60 ? `${row.notes.slice(0, 60)}…` : row.notes}</small>}</td>
                <td><Confidence value={row.confidence} /></td>
                <td>{row.type}</td>
                <td>{row.round}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
        <KeptNote items={data.items} />
        <Pager page={page} pages={data.total_pages} onChange={setPage} label="Feedback pages" />
        <p className="wf-muted">Types: Original · Revision (the same analyst changes their own decision) · Independent review (second reviewer) · Adjudication (Senior Analyst resolves a conflict). During an open round, other reviewers’ decisions stay hidden until it closes.</p>
      </>}
  </main>
}
