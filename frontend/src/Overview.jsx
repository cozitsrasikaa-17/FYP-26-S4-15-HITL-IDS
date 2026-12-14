import { useState } from 'react'
import { Link } from 'react-router-dom'
import { alertDetailPath } from './alertApi.js'
import { ListFilter } from 'lucide-react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import './Overview.css'

const number = new Intl.NumberFormat('en')
const reviewDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const captureDay = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const captureHour = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
const alertTime = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'UTC',
})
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
  const change = trend && Math.round((trend.at(-1) / trend[0] - 1) * 100)
  const points = trend?.map((count) => ({ count }))

  return (
    <div className="overview-metric">
      <dt>{label}</dt>
      <dd className="overview-metric-value">{number.format(value)}</dd>
      <dd className="overview-muted overview-metric-detail">
        {trend ? `${change > 0 ? '+' : ''}${change}% vs last import` : detail}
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

function AlertVolume({ series, ticks }) {
  const counts = series.map(({ count }) => count).filter((count) => count != null)
  const midpoint = median(counts)
  const threshold = midpoint + 3 * median(counts.map((count) => Math.abs(count - midpoint)))
  const points = series.map((point) => ({ ...point, outlier: point.count > threshold }))

  return (
    <>
      <div className="overview-volume-chart">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={points} margin={{ top: 10, right: 12, bottom: 2, left: 0 }} aria-label="Hourly sample alert volume">
            <CartesianGrid vertical={false} stroke="var(--ov-border)" strokeDasharray="3 3" />
            <XAxis dataKey="time" type="number" domain={['dataMin', 'dataMax']} ticks={ticks} tickFormatter={(time) => captureDay.format(time)} tickLine={false} tickMargin={8} fontSize={11} />
            <YAxis tickLine={false} axisLine={false} width={33} fontSize={11} allowDecimals={false} />
            <Tooltip content={<VolumeTooltip />} />
            <ReferenceLine y={threshold} stroke="var(--ov-red)" strokeDasharray="4 3" />
            <Area dataKey="count" type="linear" fill="var(--ov-blue)" fillOpacity={.16} stroke="var(--ov-blue)" strokeWidth={2} dot={<VolumeOutlier />} isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <p className="overview-volume-caption">Capture time (UTC) · Wed–Thu not replayed · Outlier threshold {threshold}</p>
    </>
  )
}

function LiveVolume({ hours, missing, open }) {
  const [choice, select] = useState(null)
  if (!hours.length) return <p className="overview-muted">No alerts have a usable event time with a UTC offset.</p>
  const counts = hours.map((row) => row.count)
  const middle = median(counts)
  const threshold = middle + 3 * median(counts.map((count) => Math.abs(count - middle)))
  const points = hours.map(({ hour, count }) => ({ hour, time: hour * 1000, count, outlier: count > threshold }))
  const selected = points.find((point) => point.hour === choice) ?? points.at(-1)
  return <>
    <div className="overview-volume-chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} aria-label="Alerts per active capture hour" onClick={(state) => {
          const point = points[state?.activeTooltipIndex]
          if (point) select(point.hour)
        }}>
          <CartesianGrid vertical={false} stroke="var(--ov-border)" strokeDasharray="3 3" />
          <XAxis dataKey="time" tickFormatter={(time) => captureDay.format(time) + ' ' + captureHour.format(time)} fontSize={11} minTickGap={30} />
          <YAxis allowDecimals={false} domain={[0, 'dataMax']} width={36} fontSize={11} />
          <Tooltip content={<VolumeTooltip />} />
          <Bar dataKey="count" maxBarSize={48} isAnimationActive={false} cursor="pointer"
            shape={({ x, y, width, height, payload }) => <rect x={x} y={y} width={width} height={height} rx={2}
              fill={payload.outlier ? 'var(--ov-red)' : 'var(--ov-blue)'} opacity={payload.hour === selected.hour ? 1 : 0.65} />} />
        </BarChart>
      </ResponsiveContainer>
    </div>
    <div className="workspace-actions">
      <select className="overview-queue-link" aria-label="Capture hour" value={selected.hour} onChange={(event) => select(Number(event.target.value))}>
        {points.map(({ hour, time, count }) => <option key={hour} value={hour}>{new Date(time).toISOString().slice(0, 13).replace('T', ' ')}:00 UTC · {count}</option>)}
      </select>
      <button type="button" className="overview-queue-link" onClick={() => open({ hour: selected.hour })}>View alerts in this interval</button>
      <span className="overview-muted">Outliers above {threshold} · {missing} without a usable time</span>
    </div>
  </>
}

function ReviewActivity({ activity }) {
  if (!activity.length) return <p className="overview-muted overview-table-message">No reviews saved in this range.</p>

  return (
    <div className="overview-activity-chart">
      <ResponsiveContainer width="100%" height={193} minWidth={0}>
        <BarChart data={activity} margin={{ top: 8, right: 4, left: -12, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#e4ebf3" strokeDasharray="3 3" />
          <XAxis dataKey="date" tickFormatter={(date) => reviewDay.format(new Date(date))} tickLine={false} axisLine={false} fontSize={11} tickMargin={9} />
          <YAxis allowDecimals={false} domain={[0, 'dataMax']} tickLine={false} axisLine={false} fontSize={11} width={43} />
          <Tooltip cursor={{ fill: '#edf3fa' }} labelFormatter={(date) => reviewDay.format(new Date(date))} />
          <Bar dataKey="count" name="Reviews saved" fill="#1461df" radius={[5, 5, 0, 0]} maxBarSize={36} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

function addressWithPort(ip, port) {
  if (!ip) return '—'
  if (port == null) return ip
  return `${ip.includes(':') ? `[${ip}]` : ip}:${port}`
}

function LatestAlerts({ alerts, live }) {
  if (!alerts.length) {
    return <p className="overview-muted overview-table-message">No unreviewed severity-1 alerts in this range.</p>
  }
  return (
    <div className="overview-table-scroll">
      <table className="overview-table">
        <thead><tr><th scope="col">Time (UTC)</th><th scope="col">Signature</th><th scope="col">Source → destination</th><th scope="col">Status</th></tr></thead>
        <tbody>
          {alerts.map(({ id, event_timestamp, signature, src_ip, src_port, dest_ip, dest_port }) => (
            <tr key={id}>
              <td>{event_timestamp && Number.isFinite(Date.parse(event_timestamp)) ? alertTime.format(new Date(event_timestamp)) : '—'}</td>
              <td>{live ? <Link className="workspace-link" to={alertDetailPath(id)}>{signature}</Link> : signature}</td>
              <td>{addressWithPort(src_ip, src_port)} → {addressWithPort(dest_ip, dest_port)}</td>
              <td><span className="overview-status-tag">Unreviewed</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function Overview({ data, range, onRangeChange, onOpenQueue, demoCharts, previewControl, live = false }) {
  const topSignatures = live ? data.top_signatures.map((row) => ({ ...row, id: row.label })) : demoCharts?.topSignatures
  const reviewCounts = data.review_status_counts ?? {}
  const reviewRows = statuses
    .map((status) => ({ ...status, key: status.id.replace('-', '_') }))
    .filter(({ key }) => !live || Object.hasOwn(reviewCounts, key))
    .map((status) => ({ ...status, count: reviewCounts[status.key] ?? 0 }))
  const severityRows = severities.map((row) => ({ ...row, count: data.severity_counts[row.id] ?? 0 }))
  const total = data.total_alerts
  const otherSeverity = total - severityRows.reduce((sum, { count }) => sum + count, 0)
  if (live && otherSeverity > 0) severityRows.push({ id: 'other', label: 'Other or missing', color: 'var(--ov-neutral)', count: otherSeverity })
  const reviewed = reviewCounts.reviewed ?? 0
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

      <dl className="overview-metrics" data-empty={!total} data-live={live}>
        <MetricCard label="Total alerts" value={total} detail={total ? rangeCaption : 'No alerts imported'} color="var(--ov-blue)" trend={demoCharts?.trends.total} />
        {reviewRows.map(({ id, label, color, count }) => (
          <MetricCard
            key={id}
            label={label}
            value={count}
            detail={total ? `${((count / total) * 100).toFixed(1)}% of total` : 'No alerts imported'}
            color={id === 'unreviewed' ? 'var(--ov-amber)' : color}
            trend={demoCharts?.trends[id]}
          />
        ))}
      </dl>

      {total ? (
        <>
          {live && <Panel title="Alert Volume Over Time" description="Latest 168 hours with alerts, in capture order (UTC). Red bars exceed the median by more than three median absolute deviations.">
            <LiveVolume hours={data.hourly} missing={data.missing_time} open={onOpenQueue} />
          </Panel>}
          {demoCharts && <Panel
            title="Alert Volume Over Time"
            description="Alerts per hour across replayed capture days. Outliers exceed the median by more than three median absolute deviations."
            action={<div className="overview-volume-legend"><span>Alerts per hour</span><span>Outlier</span></div>}
          >
            <AlertVolume series={demoCharts.alertVolume} ticks={demoCharts.volumeTicks} />
          </Panel>}
          <div className="overview-distributions" data-signatures={Boolean(topSignatures)} data-live={live} data-has-reviews={reviewRows.length > 0}>
            <Panel title="By original severity">
              <DistributionDonut rows={severityRows} value={number.format(total)} caption={total === 1 ? 'alert' : 'alerts'} onSelect={queueAction('severity')} />
            </Panel>
            <Panel title="By category">
              <BarRows rows={data.category_counts.map(({ category, count }) => ({ id: category, label: category, count, color: 'var(--ov-blue)' }))} onSelect={queueAction('category')} />
            </Panel>
            {topSignatures && <Panel title="Top signatures">
              <BarRows onSelect={queueAction('signature')} rows={topSignatures.map((row) => ({ ...row, color: 'var(--ov-sky)' }))} />
            </Panel>}
            {reviewRows.length > 0 && <Panel title="By review status">
              <DistributionDonut rows={reviewRows} value={`${Math.round((reviewed / total) * 100)}%`} caption="reviewed" onSelect={queueAction('reviewStatus')} />
            </Panel>}
          </div>

          {data.reviews_per_day && <div className="overview-activity-grid">
            <Panel title="Review activity" description={live ? 'Visible saves including revisions · last 7 days (UTC)' : 'Reviews saved per day · last 7 days'}>
              <ReviewActivity activity={data.reviews_per_day} />
            </Panel>
            <Panel
              title="Latest unreviewed severity-1 alerts"
              action={onOpenQueue && <button className="overview-queue-link" type="button" onClick={() => onOpenQueue({ severity: 1, reviewStatus: 'unreviewed' })}>View in queue</button>}
            >
              <LatestAlerts live={live} alerts={data.latest_unreviewed_severity_1_alerts} />
            </Panel>
          </div>}
        </>
      ) : (
        <section className="overview-empty">
          <div>
            <span className="overview-empty-icon"><ListFilter size={25} aria-hidden="true" /></span>
            <h2>No alerts yet</h2>
            <p className="overview-muted">{live ? 'Alert counts will appear after the first import.' : 'Charts and review activity will appear after the first import.'}</p>
            <p className="overview-muted">A System Admin can add alerts through Data Import → Upload Suricata EVE JSON.</p>
          </div>
        </section>
      )}
    </main>
  )
}
