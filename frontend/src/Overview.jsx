import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Area, AreaChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import './Overview.css'

const number = new Intl.NumberFormat('en')
const captureDay = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const captureHour = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
const ranges = [
  { id: 'latest', label: 'Last import', caption: 'From the last import' },
  { id: 'week', label: 'Last 7 days', caption: 'Imported in the last 7 days' },
  { id: 'all', label: 'All imported', caption: 'Across all imports' },
]
const statuses = [
  { id: 'unreviewed', label: 'Unreviewed', color: 'var(--ov-neutral)' },
  { id: 'in-review', label: 'In Review', color: 'var(--ov-blue)' },
  { id: 'reviewed', label: 'Reviewed', color: 'var(--ov-green)' },
]
const severities = [
  { id: 1, label: 'High', color: 'var(--ov-red)' },
  { id: 2, label: 'Medium', color: 'var(--ov-amber)' },
  { id: 3, label: 'Low', color: 'var(--ov-slate)' },
]

function MetricCard({ label, value, detail, color, trend }) {
  const previous = trend?.length > 1 ? trend.at(-2) : null
  const change = previous ? Math.round((trend.at(-1) / previous - 1) * 100) : null
  const points = trend?.length > 1 ? trend.map((count) => ({ count })) : null
  const changeText = change == null ? (trend?.length === 1 ? 'First import' : detail)
    : `${change > 0 ? '▲' : change < 0 ? '▼' : '■'} ${Math.abs(change)}% vs last import`

  return (
    <div className="overview-metric">
      <dt>{label}</dt>
      <dd className="overview-metric-value">{number.format(value)}</dd>
      <dd className="overview-muted overview-metric-detail">
        <span data-change={change > 0 ? 'up' : change < 0 ? 'down' : undefined}>{changeText}</span>
        {points && <div className="overview-sparkline" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={points} margin={{ top: 4, right: 4, bottom: 4, left: 4 }} accessibilityLayer={false}>
              <YAxis hide domain={['dataMin', 'dataMax']} />
              <Line dataKey="count" stroke={color} strokeWidth={1.5} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>}
      </dd>
    </div>
  )
}

function Panel({ title, description, action, children }) {
  return (
    <section className="overview-panel">
      <div className="overview-panel-heading">
        <div>
          <h2>{title}</h2>
          {description && <p className="overview-muted">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

function BarRows({ rows, onSelect }) {
  const max = Math.max(1, ...rows.map(({ count }) => count))

  return (
    <ul className="overview-bar-list">
      {rows.map(({ id, label, count, color }) => {
        const bar = (
          <>
            <span>{label}</span>
            <span className="overview-bar-track" aria-hidden="true">
              <span style={{ width: `${(count / max) * 100}%`, background: color }} />
            </span>
            <strong>{number.format(count)}</strong>
          </>
        )
        return (
          <li key={id}>
            {onSelect ? (
              <button type="button" className="overview-bar-row" onClick={() => onSelect(id)}>
                {bar}
              </button>
            ) : (
              <div className="overview-bar-row">{bar}</div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function donutFill(rows) {
  const total = rows.reduce((sum, { count }) => sum + count, 0)
  if (!total) return 'var(--ov-neutral)'

  const segments = []
  let angle = 0
  for (const { count, color } of rows) {
    if (!count) continue
    const end = angle + (count / total) * 360
    segments.push(`${color} ${angle}deg ${end}deg`)
    angle = end
  }
  return `conic-gradient(${segments.join(', ')})`
}

function DistributionDonut({ rows, value, caption, onSelect }) {
  return (
    <>
      <div className="overview-donut" style={{ background: donutFill(rows) }}>
        <div><strong>{value}</strong><span>{caption}</span></div>
      </div>
      <ul className="overview-status-list">
        {rows.map(({ id, label, count, color }) => {
          const item = (
            <>
              <span className="overview-swatch" style={{ background: color }} aria-hidden="true" />
              <span>{label}</span>
              <strong>{number.format(count)}</strong>
            </>
          )
          return (
            <li key={id}>
              {onSelect ? (
                <button type="button" onClick={() => onSelect(id)}>{item}</button>
              ) : (
                <div>{item}</div>
              )}
            </li>
          )
        })}
      </ul>
    </>
  )
}

function median(values) {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return (sorted[middle] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2
}

function VolumeTooltip({ active, payload }) {
  const point = payload?.[0]?.payload
  if (!active || point?.count == null) return null
  return (
    <div className="overview-volume-tooltip">
      <strong>{captureDay.format(point.time)} · {captureHour.format(point.time)}–{captureHour.format(point.time + 3600000)} UTC</strong>
      <span>{number.format(point.count)} alerts{point.outlier && ' · Outlier'}</span>
    </div>
  )
}

function VolumeOutlier({ cx, cy, payload }) {
  if (!payload.outlier || cx == null || cy == null) return null
  return <circle cx={cx} cy={cy} r={5} fill="var(--ov-white)" stroke="var(--ov-red)" strokeWidth={2} />
}

const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' })

function gapCaption(ticks = []) {
  const day = 86400000
  const gaps = ticks.slice(1).flatMap((time, index) => {
    const before = ticks[index]
    if (time - before <= day) return []
    const first = weekday.format(before + day)
    const last = weekday.format(time - day)
    return [first === last ? first : `${first}–${last}`]
  })
  return gaps.length ? ` · ${gaps.join(', ')} not replayed` : ''
}

function AlertVolume({ series, ticks, onOpenInterval }) {
  const [pinned, setPinned] = useState(null)
  const counts = series.map(({ count }) => count).filter((count) => count != null)
  const midpoint = median(counts)
  const threshold = Math.round(midpoint + 3 * Math.max(1, median(counts.map((count) => Math.abs(count - midpoint))))) // MAD at least 1, as on every chart
  const points = series.map((point) => ({ ...point, outlier: point.count > threshold }))

  return (
    <>
      <div className="overview-volume-chart">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={points} margin={{ top: 10, right: 12, bottom: 2, left: 0 }} aria-label="Alerts per hour across capture days"
            style={{ cursor: 'pointer' }}
            onClick={(state) => {
              const point = points[Number(state?.activeTooltipIndex ?? state?.activeIndex)]
              if (point?.count != null) setPinned((current) => (current?.time === point.time ? null : point))
            }}>
            <CartesianGrid vertical={false} stroke="var(--ov-border)" strokeDasharray="3 3" />
            <XAxis dataKey="time" type="number" domain={['dataMin', 'dataMax']} ticks={ticks} tickFormatter={(time) => captureDay.format(time)} tickLine={false} tickMargin={8} fontSize={11} />
            <YAxis tickLine={false} axisLine={false} width={33} fontSize={11} allowDecimals={false} />
            <Tooltip content={<VolumeTooltip />} />
            <ReferenceLine y={threshold} stroke="var(--ov-red)" strokeDasharray="4 3"
              label={{ value: `median + 3×MAD (${threshold})`, position: 'insideTopLeft', fill: 'var(--ov-red)', fontSize: 11 }} />
            {pinned && <ReferenceLine x={pinned.time} stroke="var(--ov-red)" strokeDasharray="3 3" />}
            <Area dataKey="count" type="linear" fill="var(--ov-blue)" fillOpacity={.16} stroke="var(--ov-blue)" strokeWidth={2} dot={<VolumeOutlier />} isAnimationActive={false} connectNulls={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      {pinned && <div className="overview-volume-callout" role="status">
        <div>
          <strong>{captureDay.format(pinned.time)} {new Date(pinned.time).getUTCFullYear()} · {captureHour.format(pinned.time)}–{captureHour.format(pinned.time + 3600000)} UTC</strong>
          <span>{number.format(pinned.count)} alerts · {pinned.count - midpoint >= 0 ? '+' : ''}{number.format(pinned.count - midpoint)} vs median ({number.format(midpoint)}){pinned.outlier ? ' · Outlier' : ''}</span>
        </div>
        {onOpenInterval && <button type="button" onClick={() => onOpenInterval(pinned.time)}>View alerts in this interval</button>}
        <button type="button" className="overview-callout-close" aria-label="Close" onClick={() => setPinned(null)}>×</button>
      </div>}
      <p className="overview-volume-caption">Capture time (UTC){gapCaption(ticks)} · click an hour for details · outlier threshold {threshold}</p>
    </>
  )
}

export default function Overview({ data, range, role, onRangeChange, onOpenQueue, onOpenInterval, demoCharts, previewControl }) {
  const reviewRows = statuses.map((status) => ({ ...status, count: data.review_status_counts[status.id.replace('-', '_')] ?? 0 }))
  const severityRows = severities.map((row) => ({ ...row, count: data.severity_counts[row.id] ?? 0 }))
  const total = data.total_alerts
  const reviewed = reviewRows.find(({ id }) => id === 'reviewed').count
  const rangeCaption = ranges.find(({ id }) => id === range)?.caption
  const queueAction = (filter) => onOpenQueue && ((value) => onOpenQueue({ [filter]: value }))

  return (
    <main className="overview-page" id="overview">
      <div className="overview-page-heading">
        <h1>Overview</h1>
        <div className="overview-page-controls">
          {onRangeChange && <div className="overview-range" role="group" aria-label="Import range">
            {ranges.map(({ id, label }) => (
              <button key={id} type="button" aria-pressed={range === id} onClick={() => onRangeChange(id)}>{label}</button>
            ))}
          </div>}
          {previewControl}
        </div>
      </div>

      <dl className="overview-metrics" data-empty={!total}>
        <MetricCard label="Total alerts" value={total} detail={total ? rangeCaption : ''} color="var(--ov-blue)" trend={demoCharts?.trends.total} />
        {reviewRows.map(({ id, label, color, count }) => (
          <MetricCard
            key={id}
            label={label}
            value={count}
            detail={total ? `${((count / total) * 100).toFixed(1)}% of total` : ''}
            color={id === 'unreviewed' ? 'var(--ov-amber)' : color}
            trend={demoCharts?.trends[id]}
          />
        ))}
      </dl>

      {total ? (
        <>
          {demoCharts && <Panel
            title="Alert Volume Over Time"
            description="Alerts per hour · replayed capture days, event time (UTC) · circled hours are above median + 3×MAD"
            action={<div className="overview-volume-legend"><span>Alerts per hour</span><span>Outlier</span></div>}
          >
            <AlertVolume series={demoCharts.alertVolume} ticks={demoCharts.volumeTicks} onOpenInterval={onOpenInterval} />
          </Panel>}
          <div className="overview-distributions" data-signatures={Boolean(demoCharts)}>
            <Panel title="By original severity">
              <DistributionDonut rows={severityRows} value={number.format(total)} caption="alerts" onSelect={queueAction('severity')} />
            </Panel>
            <Panel title="By category">
              <BarRows rows={data.category_counts.map(({ category, count }) => ({ id: category, label: category, count, color: 'var(--ov-blue)' }))} onSelect={queueAction('category')} />
            </Panel>
            {demoCharts && <Panel title="Top signatures">
              <BarRows rows={demoCharts.topSignatures.map((row) => ({ ...row, color: 'var(--ov-sky)' }))} onSelect={queueAction('signature')} />
            </Panel>}
            <Panel title="By review status">
              <DistributionDonut rows={reviewRows} value={`${Math.round((reviewed / total) * 100)}%`} caption="reviewed" onSelect={queueAction('reviewStatus')} />
            </Panel>
          </div>

        </>
      ) : (
        <section className="overview-empty" aria-label="No alerts yet">
          {/* Wireframe 06: a faint chart outline stands in for the charts that appear after the first import. */}
          <svg className="overview-empty-chart" viewBox="0 0 1000 300" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 30H1000M0 112H1000M0 194H1000" />
            <polygon points="0,210 80,186 160,200 240,162 320,180 400,138 480,158 560,124 640,98 720,134 800,104 880,128 950,100 1000,110 1000,300 0,300" />
          </svg>
          <div className="overview-empty-text">
            <h2>No alerts yet</h2>
            <p>Charts appear here after alerts are imported.</p>
            {role === 'admin'
              ? <p>Import an EVE file on <Link to="/admin/imports">Data Import</Link>.</p>
              : <p>Ask a System Admin to import an EVE file.</p>}
          </div>
        </section>
      )}
    </main>
  )
}
