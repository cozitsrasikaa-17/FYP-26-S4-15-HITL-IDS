import { useEffect, useState } from 'react'
import { ListFilter } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import './Overview.css'

const number = new Intl.NumberFormat('en')
const ranges = [
  { id: 'latest', label: 'Last import', caption: 'From the last import' },
  { id: 'week', label: 'Last 7 days', caption: 'Imported in the last 7 days' },
  { id: 'all', label: 'All imported', caption: 'Across all imports' },
]
const statuses = [
  { id: 'unreviewed', label: 'Unreviewed', color: 'var(--ov-neutral)' },
  { id: 'in-review', label: 'In review', color: 'var(--ov-sky)' },
  { id: 'reviewed', label: 'Reviewed', color: 'var(--ov-green)' },
]
const severities = [
  { id: 1, label: '1 – High', color: 'var(--ov-red)' },
  { id: 2, label: '2 – Medium', color: 'var(--ov-amber)' },
  { id: 3, label: '3 – Low', color: 'var(--ov-sky)' },
]
const categories = [
  'Attempted Information Leak',
  'Attempted Denial of Service',
  'Attempted Admin Privilege Gain',
  'Potential Corporate Privacy Violation',
  'Misc activity',
]

function MetricCard({ label, value, detail, color }) {
  return (
    <div className="overview-metric">
      <dt>{label}{color && <span className="overview-dot" style={{ background: color }} />}</dt>
      <dd className="overview-metric-value">{value == null ? '—' : number.format(value)}</dd>
      <dd className="overview-muted">{detail}</dd>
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

function ReviewStatus({ rows, total, onSelect }) {
  return (
    <>
      <div className="overview-status-meter" aria-hidden="true">
        {rows.map(({ id, count, color }) => (
          <span key={id} style={{ width: `${(count / total) * 100}%`, background: color }} />
        ))}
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

function ReviewActivity({ activity }) {
  return (
    <div className="overview-activity-chart">
      <ResponsiveContainer width="100%" height={193} minWidth={0}>
        <BarChart data={activity} margin={{ top: 8, right: 4, left: -12, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#e4ebf3" strokeDasharray="3 3" />
          <XAxis dataKey="day" tickLine={false} axisLine={false} fontSize={11} tickMargin={9} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} width={43} />
          <Tooltip cursor={{ fill: '#edf3fa' }} />
          <Bar dataKey="reviews" name="Reviews saved" fill="#1461df" radius={[5, 5, 0, 0]} maxBarSize={36} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

function LatestAlerts({ alerts }) {
  if (!alerts.length) {
    return <p className="overview-muted overview-table-message">No unreviewed severity-1 alerts in this range.</p>
  }
  return (
    <div className="overview-table-scroll">
      <table className="overview-table">
        <thead><tr><th scope="col">Time (UTC)</th><th scope="col">Signature</th><th scope="col">Source → destination</th><th scope="col">Status</th></tr></thead>
        <tbody>
          {alerts.map(({ id, time, signature, source, destination }) => (
            <tr key={id}>
              <td>{time}</td><td>{signature}</td><td>{source} → {destination}</td>
              <td><span className="overview-status-tag">Unreviewed</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function DatabaseOverview() {
  const [requestNumber, setRequestNumber] = useState(0)
  const [result, setResult] = useState({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    async function loadTotal() {
      try {
        const response = await fetch('/api/stats/overview', {
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        })
        if (!response.ok) throw new Error('Overview request failed')
        const { total_alerts: total } = await response.json()
        if (!Number.isSafeInteger(total) || total < 0) throw new Error('Invalid alert count')
        if (!controller.signal.aborted) setResult({ status: 'ready', total })
      } catch {
        if (!controller.signal.aborted) setResult({ status: 'error' })
      }
    }

    loadTotal()
    return () => controller.abort()
  }, [requestNumber])

  const loading = result.status === 'loading'
  const failed = result.status === 'error'
  const detail = loading ? 'Loading alert count…' : failed ? 'Unavailable' : 'Across all imports'

  function refresh() {
    setResult({ status: 'loading' })
    setRequestNumber((current) => current + 1)
  }

  return (
    <main className="overview-page" id="overview">
      <div className="overview-page-heading">
        <div>
          <h1>Overview</h1>
          <p className="overview-muted">Imported Suricata alerts in the database</p>
        </div>
        <div className="overview-range"><button type="button" onClick={refresh} disabled={loading}>Refresh</button></div>
      </div>
      <dl className="overview-metrics" data-empty={result.total === 0} aria-live="polite" aria-busy={loading}>
        <MetricCard label="Total alerts" value={result.total} detail={detail} color={result.total > 0 ? 'var(--ov-blue)' : undefined} />
      </dl>
      {failed && <p className="overview-muted" role="alert">The alert count could not be loaded. Select Refresh to try again.</p>}
    </main>
  )
}

export default function Overview({ data, range, onRangeChange, onOpenQueue }) {
  const reviewRows = statuses.map((status, index) => ({ ...status, count: data.reviewStatusCounts[index] }))
  const total = reviewRows.reduce((sum, { count }) => sum + count, 0)
  const rangeCaption = ranges.find(({ id }) => id === range)?.caption
  const queueAction = (filter) => onOpenQueue && ((value) => onOpenQueue({ [filter]: value }))

  return (
    <main className="overview-page" id="overview">
      <div className="overview-page-heading">
        <div>
          <h1>Overview</h1>
          <p className="overview-muted">Summary of imported Suricata alerts and review progress</p>
        </div>
        <div className="overview-range" role="group" aria-label="Import range">
          {ranges.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={range === id} onClick={() => onRangeChange(id)}>{label}</button>
          ))}
        </div>
      </div>

      <dl className="overview-metrics" data-empty={!total}>
        <MetricCard label="Total alerts" value={total} detail={total ? rangeCaption : 'No alerts imported'} color={total ? 'var(--ov-blue)' : undefined} />
        {reviewRows.map(({ id, label, color, count }) => (
          <MetricCard
            key={id}
            label={label}
            value={count}
            detail={total ? `${((count / total) * 100).toFixed(1)}% of total` : 'No alerts imported'}
            color={total ? color : undefined}
          />
        ))}
      </dl>

      {total ? (
        <>
          <div className="overview-distributions">
            <Panel title="Original Suricata severity" description={onOpenQueue ? 'Select a bar to open the filtered queue' : 'Severity from the imported IDS records'}>
              <BarRows rows={severities.map((row, index) => ({ ...row, count: data.severityCounts[index] }))} onSelect={queueAction('severity')} />
              <p className="overview-muted overview-panel-note">Priority is shown separately from original severity.</p>
            </Panel>
            <Panel title="Alerts by category" description="Suricata alert category">
              <BarRows rows={categories.map((label, index) => ({ id: label, label, count: data.categoryCounts[index], color: index < 3 ? 'var(--ov-blue)' : 'var(--ov-sky)' }))} onSelect={queueAction('category')} />
            </Panel>
            <Panel title="Review status" description="Separate from classification">
              <ReviewStatus rows={reviewRows} total={total} onSelect={queueAction('reviewStatus')} />
            </Panel>
          </div>

          <div className="overview-activity-grid">
            <Panel title="Review activity" description="Reviews saved per day · last 7 days">
              <ReviewActivity activity={data.reviewActivity} />
            </Panel>
            <Panel
              title="Latest unreviewed severity-1 alerts"
              action={onOpenQueue && <button className="overview-queue-link" type="button" onClick={() => onOpenQueue({ severity: 1, reviewStatus: 'unreviewed' })}>View in queue</button>}
            >
              <LatestAlerts alerts={data.recentAlerts} />
            </Panel>
          </div>
        </>
      ) : (
        <section className="overview-empty">
          <div>
            <span className="overview-empty-icon"><ListFilter size={25} aria-hidden="true" /></span>
            <h2>No alerts yet</h2>
            <p className="overview-muted">Charts and review activity will appear after the first import.</p>
            <p className="overview-muted">A System Admin can add alerts through Data Import → Upload Suricata EVE JSON.</p>
          </div>
        </section>
      )}
    </main>
  )
}
