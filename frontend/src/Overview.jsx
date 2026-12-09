import { ListFilter } from 'lucide-react'
import {
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import './Overview.css'

const number = new Intl.NumberFormat('en')

const metricDefinitions = [
  { id: 'total', label: 'Total alerts', color: '#3975c6' },
  { id: 'unreviewed', label: 'Unreviewed', color: '#e99428' },
  { id: 'inReview', label: 'In Review', color: '#3975c6' },
  { id: 'reviewed', label: 'Reviewed', color: '#4b9562' },
]

const severityDefinitions = [
  { label: 'High', color: '#bd3d3d' },
  { label: 'Medium', color: '#efb344' },
  { label: 'Low', color: '#cbd3dc' },
]

const categories = [
  'Attempted Info Leak',
  'Policy Violation',
  'Denial of Service',
  'Misc Activity',
  'Other',
]

const severityColors = severityDefinitions.map(({ color }) => color)
const statusColors = ['#d9dee3', '#3975b5', '#4b9562']

function MetricCard({ definition, value, change, sparkline }) {
  const isNegative = change < 0

  return (
    <article className="overview-metric">
      <span className="overview-metric-label">{definition.label}</span>
      <strong className="overview-metric-value">{number.format(value)}</strong>

      {value > 0 && sparkline.length > 0 && (
        <div className="overview-sparkline">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={sparkline.map((point, index) => ({ index, value: point }))}>
              <Line
                type="monotone"
                dataKey="value"
                stroke={definition.color}
                strokeWidth={1.4}
                dot={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      {value > 0 && (
        <span className={`overview-metric-change ${isNegative ? 'is-down' : ''}`}>
          {isNegative ? '▼' : '▲'} {Math.abs(change)}% vs last import
        </span>
      )}
    </article>
  )
}

function VolumeChart({ data, threshold }) {
  return (
    <div className="overview-volume-chart">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 12, right: 12, left: 0, bottom: 8 }}>
          <CartesianGrid stroke="#dce3eb" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="time"
            tickLine={false}
            axisLine={{ stroke: '#9ba8b7' }}
            tick={{ fontSize: 10, fill: '#53647e' }}
            interval={7}
          />
          <YAxis
            domain={[0, 120]}
            ticks={[0, 30, 60, 90, 120]}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 10, fill: '#53647e' }}
            width={30}
          />
          <Tooltip
            formatter={(value) => [value, 'Alerts per hour']}
            labelFormatter={(label) => label}
          />
          <ReferenceLine
            y={threshold}
            stroke="#e23b32"
            strokeDasharray="4 3"
            label={{
              value: `median + 3×MAD (${threshold})`,
              position: 'insideTopLeft',
              fill: '#e23b32',
              fontSize: 10,
            }}
          />
          <Line
            type="monotone"
            dataKey="alerts"
            stroke="#3975b5"
            strokeWidth={2}
            dot={({ cx, cy, payload }) =>
              payload.outlier ? (
                <circle
                  cx={cx}
                  cy={cy}
                  r={5}
                  fill="#fff"
                  stroke="#df332b"
                  strokeWidth={2}
                />
              ) : null
            }
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

function DonutChart({ values, colors, total, centerLabel, centerValue }) {
  const rows = values.map((value, index) => ({
    name: index,
    value,
  }))

  return (
    <div className="overview-donut-wrap">
      <div className="overview-donut">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={rows}
              dataKey="value"
              nameKey="name"
              innerRadius="68%"
              outerRadius="94%"
              paddingAngle={1}
              stroke="none"
              isAnimationActive={false}
            >
              {rows.map((row, index) => (
                <Cell key={row.name} fill={colors[index]} />
              ))}
            </Pie>
            <Tooltip formatter={(value) => number.format(value)} />
          </PieChart>
        </ResponsiveContainer>
        <div className="overview-donut-center">
          <strong>{centerValue ?? number.format(total)}</strong>
          <span>{centerLabel}</span>
        </div>
      </div>
    </div>
  )
}

function Legend({ items }) {
  return (
    <ul className="overview-legend">
      {items.map(({ label, count, color }) => (
        <li key={label}>
          <span className="overview-legend-swatch" style={{ background: color }} />
          <span>{label}</span>
          <strong>{number.format(count)}</strong>
        </li>
      ))}
    </ul>
  )
}

function HorizontalBars({ rows }) {
  const max = Math.max(1, ...rows.map(({ count }) => count))

  return (
    <ul className="overview-horizontal-bars">
      {rows.map(({ label, count }) => (
        <li key={label}>
          <span className="overview-horizontal-label">{label}</span>
          <span className="overview-horizontal-track">
            <span style={{ width: `${(count / max) * 100}%` }} />
          </span>
          <strong>{number.format(count)}</strong>
        </li>
      ))}
    </ul>
  )
}

function Panel({ title, children }) {
  return (
    <section className="overview-panel">
      <h2>{title}</h2>
      {children}
    </section>
  )
}

function EmptyOverview() {
  return (
    <section className="overview-empty">
      <div className="overview-empty-chart">
        <div className="overview-empty-y-labels">
          <span>100</span>
          <span>66</span>
          <span>33</span>
          <span>0</span>
        </div>
        <div className="overview-empty-grid">
          <span />
          <span />
          <span />
          <span />
          <div className="overview-empty-x-axis" />
        </div>
      </div>

      <div className="overview-empty-copy">
        <h2>No alerts yet</h2>
        <p>
          Charts appear here after alerts are imported.
          Ask a System Admin to import an EVE file.
        </p>
        <small>
          Users with import permission (System Admin) see an Import EVE file
          button here.
        </small>
      </div>
    </section>
  )
}

export default function Overview({ data, range, onRangeChange, onOpenQueue }) {
  const reviewRows = [
    { label: 'Unreviewed', count: data.reviewStatusCounts[0], color: statusColors[0] },
    { label: 'In Review', count: data.reviewStatusCounts[1], color: statusColors[1] },
    { label: 'Reviewed', count: data.reviewStatusCounts[2], color: statusColors[2] },
  ]

  const total = reviewRows.reduce((sum, row) => sum + row.count, 0)

  const severityRows = severityDefinitions.map((item, index) => ({
    ...item,
    count: data.severityCounts[index],
  }))

  const categoryRows = categories.map((label, index) => ({
    label,
    count: data.categoryCounts[index],
  }))

  const queueAction = (filter) =>
    onOpenQueue && ((value) => onOpenQueue({ [filter]: value }))

  return (
    <main className="overview-page" id="overview">
      <div className="overview-page-heading">
        <h1>Overview</h1>
        <span className="overview-sample-label">
          {total > 0 ? 'Sample data' : ''}
        </span>
      </div>

      <div className="overview-metrics">
        {metricDefinitions.map((definition, index) => {
          const value = index === 0
            ? total
            : reviewRows[index - 1].count

          return (
            <MetricCard
              key={definition.id}
              definition={definition}
              value={value}
              change={data.metricChanges?.[definition.id] ?? 0}
              sparkline={data.sparklineData?.[definition.id] ?? []}
            />
          )
        })}
      </div>

      {total > 0 ? (
        <>
          <Panel title="Alert Volume Over Time">
            <p className="overview-chart-description">
              Alerts per hour · replayed capture days, event time (UTC) ·
              circled hours are above median + 3×MAD (P-29)
            </p>
            <div className="overview-chart-legend">
              <span><i /> Alerts per hour</span>
              <span><i className="outlier-key" /> Outlier</span>
            </div>
            <VolumeChart
              data={data.alertVolume}
              threshold={data.volumeThreshold}
            />
            <p className="overview-chart-axis-label">Capture time (UTC)</p>
          </Panel>

          <div className="overview-analysis-grid">
            <Panel title="By original severity">
              <DonutChart
                values={data.severityCounts}
                colors={severityColors}
                total={total}
                centerLabel="alerts"
              />
              <Legend items={severityRows} />
            </Panel>

            <Panel title="By category">
              <HorizontalBars rows={categoryRows} />
            </Panel>

            <Panel title="Top signatures">
              <HorizontalBars rows={data.topSignatures.map((item) => ({
                label: item.name,
                count: item.count,
              }))} />
            </Panel>

            <Panel title="By review status">
              <DonutChart
                values={data.reviewStatusCounts}
                colors={statusColors}
                total={total}
                centerLabel="reviewed"
                centerValue={`${Math.round((reviewRows[2].count / total) * 100)}%`}
              />
              <Legend items={reviewRows} />
            </Panel>
          </div>
        </>
      ) : (
        <EmptyOverview />
      )}
    </main>
  )
}

