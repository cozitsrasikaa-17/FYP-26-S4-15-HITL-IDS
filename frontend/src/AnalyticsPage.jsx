import { Link, useSearchParams } from 'react-router-dom'
import { Info } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, Area, Cell } from 'recharts'
import { formatDayShort, formatRange, query, useApi } from './api.js'
import { DateRangePicker } from './DateRangePicker.jsx'
import { Button, EmptyState } from './WorkspaceUI.jsx'
import './Analytics.css'
import { isSamplePath, SHOW_SAMPLES } from './samples.js'

const COLOURS = { 'Confirmed Threat': '#3b6ea8', 'False Positive': '#9ca3af', 'Needs Investigation': '#e0982e', Unclassified: '#9ca3af' }
const SOURCES = [['simulated', 'Simulated'], ['real', 'Real'], ['all', 'All']]
const SLOW = 90
const shortDay = (day, first) => (first ? formatDayShort(day) : day.slice(8, 10))
const isoDay = (iso) => (iso ? iso.slice(0, 10) : '')
const median = (values) => {
  if (!values.length) return 0
  const sorted = [...values].sort((x, y) => x - y)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export function AnalyticsTabBar({ role, current = 'overview' }) {
  const tabs = [
    ['overview', 'Overview', '/analytics?view=overview'],
    ['before-after', 'Before / After', '/analytics/before-after', ['lead']],
    ['analyst', 'Analyst View', '/analytics?view=analyst', ['lead']], // wireframe 46 · Senior only (C-AN-01 is the analyst's story)
    ['heatmap', 'Heatmap', '/analytics?view=heatmap', ['lead']],
    ['round-quality', 'Round Quality', '/reports/round-quality', ['lead']],
  ].filter(([, , to, roles]) => (!roles || roles.includes(role)) && (SHOW_SAMPLES || !isSamplePath(to)))
  return <nav className="an-tabs" aria-label="Analytics views">
    {tabs.map(([id, label, to]) => <Link key={id} to={to} aria-current={current === id ? 'page' : undefined}>{label}</Link>)}
  </nav>
}

function Sparkline({ values, colour }) {
  if (!values || values.length < 2) return null
  return <div className="an-spark" aria-hidden="true">
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={values.map((v, i) => ({ i, v }))} margin={{ top: 4, right: 6, bottom: 4, left: 2 }}>
        <YAxis hide domain={['dataMin', 'dataMax']} />
        <Line dataKey="v" stroke={colour} strokeWidth={1.5} isAnimationActive={false}
          dot={({ index, cx, cy }) => index === values.length - 1 ? <circle key={index} cx={cx} cy={cy} r={3} fill={colour} /> : <g key={index} />} />
      </LineChart>
    </ResponsiveContainer>
  </div>
}

function Chart({ title, subtitle, legend, children, className = '' }) {
  return <section className={`an-card ${className}`}>
    <header><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{legend && <div className="an-legend">{legend}</div>}</header>
    {children}
  </section>
}

export function AnalyticsOverview({ actor }) {
  const [params, setParams] = useSearchParams()
  const source = SOURCES.some(([id]) => id === params.get('source')) ? params.get('source') : 'all'
  const range = { from: params.get('from') ?? '', to: params.get('to') ?? '' }
  const { data, error, reload } = useApi(`/analytics/overview${query({ source, ...range })}`)
  const update = (changes) => {
    const next = new URLSearchParams(params)
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)))
    next.set('view', 'overview')
    setParams(next, { replace: true })
  }

  if (error) return <main className="workspace-page"><EmptyState title="Could not load analytics" error action={<Button onClick={reload}>Retry</Button>}>{error.message}</EmptyState></main>
  if (!data) return <main className="workspace-page"><p role="status">Loading analytics…</p></main>

  const total = data.total_alerts || 1
  const days = data.reviews_per_day
  const counts = days.map((d) => d.count)
  const threshold = Math.round(median(counts) + 3 * median(counts.map((c) => Math.abs(c - median(counts)))))
  const perDay = days.map((d, i) => ({ ...d, label: shortDay(d.date, i === 0), spike: d.count > threshold && d.count > 0 }))
  const classesPerDay = data.classifications_per_day.map((d, i) => ({ ...d, label: shortDay(d.date, i === 0) }))
  const bins = Array.from({ length: 12 }, (_, i) => ({ from: i * 10, count: 0 }))
  data.minutes_to_review.forEach((m) => { bins[Math.min(11, Math.floor(m / 10))].count += 1 })
  const maxAnalyst = Math.max(1, ...data.reviews_per_analyst.map((a) => a.count))
  const noReviews = !counts.some(Boolean)

  return <main className="workspace-page an-page">
    <h1 className="an-title">Analytics</h1>
    <AnalyticsTabBar role={actor.role} />
    <div className="an-controls">
      <div className="an-segment" role="group" aria-label="Feedback source">
        {SOURCES.map(([id, label]) => <button key={id} type="button" aria-pressed={source === id} onClick={() => update({ source: id === 'all' ? '' : id })}>{label}</button>)}
      </div>
      <DateRangePicker value={range} onChange={(r) => update(r)} latest={data.reviews_range.last}
        note="Classification counts use alert timestamps. Review activity uses the time each decision was saved." />
      <p className="an-info"><Info size={14} aria-hidden="true" />
        {data.open_rounds.length ? `Round ${data.open_rounds.join(', ')} is open · its decisions are left out until it closes.` : 'No round open · figures use closed rounds.'}
      </p>
    </div>
    <p className="an-scope">{data.range_set
      ? <>Alerts in range: <b>{data.total_alerts.toLocaleString()}</b> of {data.all_alerts.toLocaleString()} · Decisions saved in range: <b>{data.reviews_in_window.toLocaleString()}</b></>
      : <>All {data.all_alerts.toLocaleString()} alerts ({formatRange(isoDay(data.alerts_range.first), isoDay(data.alerts_range.last)) || 'none yet'}) · charts show the latest 7 days with reviews ({formatRange(data.window.from, data.window.to)})</>}</p>
    {data.range_set && data.reviews_in_window === 0 && <div className="an-empty-period" role="status"><strong>No feedback in this period</strong> Figures show 0 for the chosen dates and source.</div>}

    <div className="an-cards">
      {['Confirmed Threat', 'False Positive', 'Needs Investigation', 'Unclassified'].map((label) => (
        <div className="an-card an-stat" key={label}>
          <span>{label}</span>
          <strong>{data.cards[label].toLocaleString()}</strong>
          <small>{((data.cards[label] / total) * 100).toFixed(1)}% of {data.range_set ? 'alerts in range' : 'all alerts'}</small>
          <Sparkline values={data.trends[label]} colour={label === 'Unclassified' ? '#9ca3af' : COLOURS[label]} />
        </div>
      ))}
    </div>
    <p className="an-note">Cards count each alert once (latest classification) · charts count review decisions, including revisions
      {data.conflicting ? ` · ${data.conflicting} conflicting alert(s) count as Needs Investigation until adjudicated` : ''}</p>

    <div className="an-grid">
      <Chart title="Reviews per day" subtitle="Dashed = 7-day average · circled = day above median + 3×MAD"
        legend={<><span className="an-key" style={{ '--c': '#3b6ea8' }}>Reviews</span><span className="an-key an-key-dash">7-day avg</span></>}>
        {noReviews ? <EmptyState title="No feedback in this period" /> : <div className="an-chart">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={perDay} margin={{ top: 10, right: 14, bottom: 0, left: -14 }}>
              <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="label" tickLine={false} fontSize={11} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} />
              <Tooltip labelFormatter={(_, p) => p?.[0]?.payload.date} />
              {threshold > 0 && <ReferenceLine y={threshold} stroke="#dc2626" strokeDasharray="4 3" label={{ value: `median + 3×MAD (${threshold})`, position: 'insideTopLeft', fill: '#dc2626', fontSize: 11 }} />}
              <Area dataKey="count" name="Reviews" type="linear" stroke="#3b6ea8" strokeWidth={2} fill="#dbe5f3" isAnimationActive={false}
                dot={({ cx, cy, payload, index }) => payload.spike ? <circle key={index} cx={cx} cy={cy} r={7} fill="none" stroke="#dc2626" strokeWidth={2} /> : <g key={index} />} />
              <Line dataKey="avg7" name="7-day avg" stroke="#9ca3af" strokeDasharray="5 4" dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>}
      </Chart>

      <Chart title="Time to review (minutes)" subtitle={`Bins of 10 min · slow reviews (> ${SLOW} min) flagged · from setting In Review to saving the decision`}>
        {data.minutes_to_review.length ? <div className="an-chart">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={bins} margin={{ top: 10, right: 10, bottom: 0, left: -14 }} barCategoryGap={1}>
              <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="from" tickLine={false} fontSize={11} tickFormatter={(v) => (v === 110 ? '110+' : v)} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} />
              <Tooltip labelFormatter={(v) => (v === 110 ? '110 min or more' : `${v}–${v + 10} min`)} formatter={(v) => [v, 'Reviews']} />
              <ReferenceLine x={SLOW} stroke="#dc2626" strokeDasharray="4 3" label={{ value: `> ${SLOW} min`, position: 'insideTopRight', fill: '#dc2626', fontSize: 11 }} />
              <Bar dataKey="count" isAnimationActive={false}>
                {bins.map((b) => <Cell key={b.from} fill={b.from >= SLOW ? '#c0392b' : '#3b6ea8'} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div> : <EmptyState title="No timed reviews yet">Set an alert to In Review before saving the decision to time it.</EmptyState>}
      </Chart>

      <Chart title="Classifications per day" subtitle="Stacked by classification"
        legend={<><span className="an-key" style={{ '--c': COLOURS['Confirmed Threat'] }}>Threat</span><span className="an-key" style={{ '--c': COLOURS['False Positive'] }}>False Pos.</span><span className="an-key" style={{ '--c': COLOURS['Needs Investigation'] }}>Needs Inv.</span></>}>
        {noReviews ? <EmptyState title="No feedback in this period" /> : <div className="an-chart">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={classesPerDay} margin={{ top: 10, right: 10, bottom: 0, left: -14 }}>
              <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="label" tickLine={false} fontSize={11} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} />
              <Tooltip labelFormatter={(_, p) => p?.[0]?.payload.date} />
              {['Confirmed Threat', 'False Positive', 'Needs Investigation'].map((c) => <Bar key={c} dataKey={c} stackId="a" fill={COLOURS[c]} isAnimationActive={false} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>}
      </Chart>

      <Chart title="Reviews per analyst" subtitle="Decisions saved in the selected review dates">
        {data.reviews_per_analyst.length ? <div className="an-bars">
          {data.reviews_per_analyst.map(({ analyst, count }) => <div key={analyst} className="an-bar-row">
            <span>{analyst}</span><span className="an-bar-track"><i style={{ width: `${(count / maxAnalyst) * 100}%` }} /></span><strong>{count}</strong>
          </div>)}
        </div> : <EmptyState title="No feedback in this period" />}
      </Chart>
    </div>
  </main>
}
