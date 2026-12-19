// Senior Analyst analytics on live data: Before / After (wireframe 45), Analyst View (46), Heatmap (47),
// Review-Round Quality Report (48). C-AN-01 to C-AN-03, PUM 4.9.
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Info } from 'lucide-react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Line, LineChart, Pie, PieChart, ReferenceDot, ReferenceLine,
  ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts'
import { formatDay, formatDayShort, formatTime, query, useApi } from './api.js'
import { DateRangePicker } from './DateRangePicker.jsx'
import { downloadCsv } from './fileDownload.js'
import { AnalyticsTabBar } from './AnalyticsPage.jsx'
import { HBars, StateBox } from './WireframeUI.jsx'
import './Admin.css'
import './Lead.css'

const COLORS = { 'Confirmed Threat': '#3b6ea8', 'False Positive': '#9ca3af', 'Needs Investigation': '#e0a23a', Conflicting: '#c0392b', Unclassified: '#e5e7eb' }
const SHORT = { 'Confirmed Threat': 'Threat', 'False Positive': 'False Pos.', 'Needs Investigation': 'Needs Inv.' }
const utc = (iso) => (iso ? formatTime(iso, { timeZone: 'UTC', zone: false }) : '—')
const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`)

function Page({ title, tab, children }) {
  return <main className="wf-page ld-an-page"><h1>{title}</h1><AnalyticsTabBar role="lead" current={tab} />{children}</main>
}

function Card({ title, sub, children, className = '' }) {
  return <section className={`wf-card ${className}`}>{title && <h2>{title}</h2>}{sub && <p className="wf-sub">{sub}</p>}{children}</section>
}

// ---------------------------------------------------------------- Before / After (wireframe 45)

export function BeforeAfter() {
  const { data, error, reload } = useApi('/insights/before-after')
  const title = 'Analytics – Before / After'
  if (error) return <Page title={title} tab="before-after"><StateBox title="Could not load the comparison" onRetry={reload} tall>{error.message}</StateBox></Page>
  if (!data) return <Page title={title} tab="before-after"><StateBox title="Loading…" /></Page>
  if (!data.activation) return <Page title={title} tab="before-after"><StateBox title="Nothing to compare yet" tall>{data.message}</StateBox></Page>
  const a = data.activation
  const bars = data.histogram.map((b) => ({ ...b, tone: Math.abs(b.delta) >= 35 ? '#c0392b' : b.delta <= -data.threshold ? '#e0a23a' : b.delta >= data.threshold ? '#3b6ea8' : '#9ca3af' }))
  const outliers = new Set(data.outliers.map((o) => `${o.rank_before}-${o.rank_after}`))
  const maxRank = Math.max(10, ...data.scatter.flat())
  return <Page title={title} tab="before-after">
    <div className="ld-bar-row">
      <p className="wf-info">ⓘ Model {a.previous} → {a.version} · {a.event.toLowerCase()} {utc(a.time)}</p>
      <a className="wf-button" href="/api/insights/before-after/export.csv">Export ranking changes (CSV)</a>
    </div>
    <div className="ld-stats">
      <div><span>Rose</span><strong>{data.rose}</strong></div>
      <div className="fell"><span>Fell</span><strong>{data.fell}</strong></div>
      <div className="same"><span>Stayed the same</span><strong>{data.same}</strong></div>
    </div>
    <div className="ld-wide-narrow">
      <Card title="Priority Score Change" sub={`${a.version} score − ${a.previous} score per alert · ${data.compared} compared (${data.rose} + ${data.fell} + ${data.same})${data.not_compared ? `; ${data.not_compared} not scored before` : ''} · under ${data.threshold} points = unchanged`}>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={bars} margin={{ top: 10, right: 8, left: -14, bottom: 14 }}>
            <CartesianGrid vertical={false} stroke="#eef0f2" />
            <XAxis dataKey="delta" tickLine={false} tickFormatter={(v) => (v > 0 ? `+${v}` : v)} label={{ value: `Score change (${a.version} − ${a.previous})`, position: 'insideBottom', offset: -8, fontSize: 12 }} />
            <YAxis allowDecimals={false} tickLine={false} /><Tooltip />
            <Bar dataKey="count" name="Alerts" isAnimationActive={false}>{bars.map((b) => <Cell key={b.delta} fill={b.tone} />)}</Bar>
          </BarChart>
        </ResponsiveContainer>
      </Card>
      <Card title="Rank before vs after" sub="Far from the diagonal = outlier (circled)">
        <ResponsiveContainer width="100%" height={260}>
          <ScatterChart margin={{ top: 10, right: 10, left: -14, bottom: 0 }}>
            <CartesianGrid stroke="#eef0f2" />
            <XAxis type="number" dataKey="x" name={`Rank ${a.previous}`} domain={[0, maxRank]} tickLine={false} />
            <YAxis type="number" dataKey="y" name={`Rank ${a.version}`} domain={[0, maxRank]} tickLine={false} reversed={false} />
            <ZAxis range={[18, 18]} /><Tooltip cursor={false} />
            <ReferenceLine segment={[{ x: 0, y: 0 }, { x: maxRank, y: maxRank }]} stroke="#9ca3af" strokeDasharray="5 4" />
            <Scatter data={data.scatter.map(([x, y]) => ({ x, y }))} fill="#7f9cc0" isAnimationActive={false}>
              {data.scatter.map(([x, y], i) => <Cell key={i} fill={outliers.has(`${x}-${y}`) ? '#c0392b' : '#7f9cc0'} />)}
            </Scatter>
          </ScatterChart>
        </ResponsiveContainer>
      </Card>
    </div>
    <div className="ld-two">
      <Card title={`Top 20 alerts under ${a.version} (${Math.min(6, data.top.length)} shown)`}>
        <table className="wf-table"><thead><tr><th>Alert</th><th>Signature</th><th>Rank {a.previous}</th><th>Rank {a.version}</th><th>Δ</th></tr></thead>
          <tbody>{data.top.slice(0, 6).map((r) => <tr key={r.alert_id}><td><Link to={`/alerts/${r.alert_id}`}>#{r.alert_id}</Link></td><td>{r.signature}</td>
            <td>#{r.rank_before}</td><td>#{r.rank_after}</td><td>{r.change > 0 ? `▲ ${r.change}` : r.change < 0 ? `▼ ${-r.change}` : '— 0'}</td></tr>)}</tbody></table>
      </Card>
      <div>
        <Card title="Signal vs noise per activation" sub="Badge counts after each activation">
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={data.signal} margin={{ top: 18, right: 8, left: -18, bottom: 0 }}>
              <XAxis dataKey="version" tickLine={false} /><YAxis allowDecimals={false} tickLine={false} /><Tooltip /><Legend iconType="square" />
              {[['rose', 'Rose', '#3b6ea8'], ['fell', 'Fell', '#c0392b'], ['suggests_fp', 'Model suggests FP', '#9ca3af'], ['no_adjustment', 'Low support / protected', '#e0a23a']].map(([k, n, c]) =>
                <Bar key={k} dataKey={k} name={n} fill={c} isAnimationActive={false}><LabelList dataKey={k} position="top" fontSize={11} /></Bar>)}
            </BarChart>
          </ResponsiveContainer>
        </Card>
        <p className="wf-info">ⓘ Ranking changes only. Accuracy against ground truth is on the Evaluation page.</p>
      </div>
    </div>
  </Page>
}

// ---------------------------------------------------------------- Analyst View (wireframe 46)

const SOURCES = [['simulated', 'Simulated'], ['real', 'Real'], ['all', 'All']]

export function AnalystView() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const source = SOURCES.some(([id]) => id === params.get('source')) ? params.get('source') : 'all'
  const range = { from: params.get('from') ?? '', to: params.get('to') ?? '' }
  const { data, error, reload } = useApi(`/insights/analysts${query({ source, ...range })}`)
  const update = (changes) => {
    const next = new URLSearchParams(params)
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)))
    next.set('view', 'analyst')
    setParams(next, { replace: true })
  }
  const title = 'Analytics – Analyst View'
  const controls = <>
    <div className="an-controls ld-controls">
      <div className="an-segment" role="group" aria-label="Feedback source">{SOURCES.map(([v, l]) =>
        <button type="button" key={v} aria-pressed={source === v} onClick={() => update({ source: v === 'all' ? '' : v })}>{l}</button>)}</div>
      <DateRangePicker value={range} onChange={(r) => update(r)}
        note="Classification counts use alert timestamps. Decisions and conflicts use the time each decision was saved." />
      <p className="an-info"><Info size={14} aria-hidden="true" />
        {data?.open_rounds?.length ? `Round ${data.open_rounds.join(', ')} is open · its decisions are left out until it closes.` : 'No round open · figures use closed rounds and live reviews.'}</p>
    </div>
    {data && range.from + range.to !== '' && data.decisions === 0 && <div className="an-empty-period" role="status"><strong>No feedback in this period</strong> Figures show 0 for the chosen dates and source.</div>}
  </>
  if (error) return <Page title={title} tab="analyst">{controls}<StateBox title="Could not load the analyst view" onRetry={reload} tall>{error.message}</StateBox></Page>
  if (!data) return <Page title={title} tab="analyst">{controls}<StateBox title="Loading…" /></Page>
  const share = data.share.filter((s) => s.count > 0)
  return <Page title={title} tab="analyst">
    {controls}
    <div className="ld-two" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.4fr)', marginTop: 0 }}>
      <Card title="Classification share" sub="Each alert is counted once">
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <div style={{ position: 'relative', width: 220, height: 220 }}>
            <ResponsiveContainer><PieChart><Pie data={share} dataKey="count" nameKey="label" innerRadius={70} outerRadius={100} isAnimationActive={false}>
              {share.map((s) => <Cell key={s.label} fill={COLORS[s.label]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer>
            <div className="ld-donut-centre" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}><div><b style={{ fontSize: 24 }}>{data.total_alerts.toLocaleString()}</b><br /><small>alerts</small></div></div>
          </div>
          <ul className="ad-dots">{data.share.map((s) => <li key={s.label}><i style={{ background: COLORS[s.label] }} />{SHORT[s.label] ?? s.label} {s.count}</li>)}</ul>
        </div>
        <p className="wf-muted">Latest classification per alert · {data.total_alerts.toLocaleString()} {data.range_set ? 'alerts timestamped in the range' : 'alerts in total'}
          {data.conflicting ? ` · ${data.conflicting} conflicting alert(s) count as Needs Investigation until adjudicated` : ''}</p>
      </Card>
      <Card title="Decisions per analyst" sub="Stacked by classification">
        {data.per_analyst.length ? <ResponsiveContainer width="100%" height={250}>
          <BarChart data={data.per_analyst} margin={{ top: 10, right: 8, left: -14, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#eef0f2" /><XAxis dataKey="analyst" tickLine={false} /><YAxis allowDecimals={false} tickLine={false} /><Tooltip /><Legend iconType="square" />
            {['Confirmed Threat', 'False Positive', 'Needs Investigation'].map((k) => <Bar key={k} dataKey={k} name={SHORT[k]} stackId="a" fill={COLORS[k]} isAnimationActive={false} />)}
          </BarChart>
        </ResponsiveContainer> : <p className="wf-muted">No decisions for this source and date range.</p>}
      </Card>
    </div>
    <div className="ld-two">
      <Card title="Conflicting alerts per day" sub={`Dashed red = review threshold${data.threshold != null ? `: ${data.threshold} conflicts/day` : ''} (median + 3×MAD)`}>
        {data.conflicts_per_day.length ? <ResponsiveContainer width="100%" height={250}>
          <AreaChart data={data.conflicts_per_day} margin={{ top: 10, right: 12, left: -14, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#eef0f2" /><XAxis dataKey="day" tickLine={false} tickFormatter={formatDayShort} /><YAxis allowDecimals={false} tickLine={false} /><Tooltip />
            {data.threshold != null && <ReferenceLine y={data.threshold} stroke="#c0392b" strokeDasharray="6 4" label={{ value: 'review threshold', position: 'insideTopLeft', fill: '#c0392b', fontSize: 12 }} />}
            <Area dataKey="count" name="Conflicting alerts" stroke="#c0392b" fill="#f6d5d1" dot={{ r: 4, fill: '#c0392b' }} isAnimationActive={false} />
            {data.conflicts_per_day.filter((d) => data.threshold != null && d.count > data.threshold).map((d) => <ReferenceDot key={d.day} x={d.day} y={d.count} r={8} fill="none" stroke="#c0392b" strokeWidth={2} />)}
          </AreaChart>
        </ResponsiveContainer> : <p className="wf-muted">No conflicts in this period.</p>}
      </Card>
      <Card title="Adjudication work" sub={`${data.waiting.length} still need a decision${data.last_resolved ? ` · last resolved #${data.last_resolved.alert_id} by ${data.last_resolved.by}, ${utc(data.last_resolved.time)}` : ''}`}>
        <table className="wf-table"><thead><tr><th>Alert</th><th>Conflict</th><th>Waiting</th><th /></tr></thead>
          <tbody>{data.waiting.length ? data.waiting.slice(0, 8).map((w) => <tr key={w.alert_id}><td>#{w.alert_id}</td><td>Threat vs FP · {w.round}</td><td>{w.days} d</td>
            <td><button type="button" className="wf-small-button" onClick={() => navigate(`/conflicts/${w.alert_id}`, { state: { from: '/analytics?view=analyst', fromLabel: 'Analyst View' } })}>Open</button></td></tr>)
            : <tr className="muted"><td colSpan={4}>No conflict is waiting.</td></tr>}</tbody></table>
      </Card>
    </div>
  </Page>
}

// ---------------------------------------------------------------- Heatmap (wireframe 47)

const SHADES = ['#eef2f8', '#dbe4f0', '#c5d3e6', '#adc1dc', '#94aed1', '#7b9bc5', '#6288ba', '#4a75ae', '#2f5d95']
const shade = (rate) => SHADES[Math.min(SHADES.length - 1, Math.floor((rate / 0.75) * (SHADES.length - 1)))]

export function Heatmap() {
  const navigate = useNavigate()
  // The checkpoint and the chosen cell live in the address, so Back from the queue reopens the same cell.
  const [params, setParams] = useSearchParams()
  const checkpoint = params.get('cp') ?? ''
  // undefined = open the top hot spot (wireframe 47) · null = closed · object = the chosen cell
  const cell = params.get('sig') && params.get('zone') ? { signature_id: Number(params.get('sig')), zone: params.get('zone') }
    : params.get('cell') === 'closed' ? null : undefined
  function change(values) {
    const next = new URLSearchParams(params)
    Object.entries(values).forEach(([key, value]) => (value === null || value === '' ? next.delete(key) : next.set(key, value)))
    setParams(next, { replace: true })
  }
  const setCheckpoint = (value) => change({ cp: value, sig: null, zone: null, cell: null })
  const setCell = (value) => change(value ? { sig: String(value.signature_id), zone: value.zone, cell: null } : { sig: null, zone: null, cell: 'closed' })
  const { data, error, reload } = useApi(`/insights/heatmap${query({ checkpoint, signature_id: cell?.signature_id, zone: cell?.zone, default_cell: cell === undefined ? 'true' : '' })}`)
  const title = 'Analytics – Heatmap Cell Details'
  if (error) return <Page title={title} tab="heatmap"><StateBox title="Could not load the heatmap" onRetry={reload} tall>{error.message}</StateBox></Page>
  if (!data) return <Page title={title} tab="heatmap"><StateBox title="Loading…" /></Page>
  if (!data.checkpoint) return <Page title={title} tab="heatmap"><StateBox title="No checkpoint yet" tall>{data.message}</StateBox></Page>
  const d = data.details
  const shown = d ? { signature_id: d.signature_id, zone: d.zone } : null
  return <Page title={title} tab="heatmap">
    <div className={d ? 'ld-wide-narrow ld-heat-layout' : ''} style={{ marginTop: 0 }}>
      <Card>
        <div className="wf-head"><h2 style={{ margin: 0 }}>Signatures by source zone</h2><span className="wf-spacer" />
          <select aria-label="Checkpoint" value={checkpoint || data.checkpoint.id} onChange={(e) => setCheckpoint(e.target.value)}>
            {data.checkpoints.map((c) => <option key={c.id} value={c.id}>Checkpoint: {c.model ? `${c.model} snapshot` : c.version} · cutoff {formatDay(c.cutoff.slice(0, 10))}</option>)}
          </select></div>
        <p className="wf-sub">Top {data.rows.length} signatures by number of alerts at the cutoff · each alert counted once. Cell = FP rate · eligible labels;
          FP rate = FP ÷ (Confirmed Threat + FP). Under {data.minimum} labels: Low label count. — = no labels in that zone. Select a cell to see its details.</p>
        <div className="wf-table-wrap"><table className="ld-heat"><thead><tr><th>Signature <small>(alerts)</small></th>{data.zones.map((z) => <th key={z}>{z}</th>)}</tr></thead>
          <tbody>{data.rows.map((r) => <tr key={r.signature_id}><th scope="row" title={`${r.signature} · ${r.alerts} alerts`}><span>{r.signature}</span><small>{r.alerts.toLocaleString()}</small></th>
            {data.zones.map((z) => {
              const c = r.cells[z]
              if (!c) return <td key={z} className="none" aria-label={`${r.signature} × ${z}: no labels`}>—</td>
              const chosen = shown?.signature_id === r.signature_id && shown?.zone === z
              if (c.fp_rate == null) return <td key={z} className="low"><button type="button" className="low" aria-pressed={chosen} onClick={() => setCell({ signature_id: r.signature_id, zone: z })}>Low label count<br />({c.labels} of {data.minimum})</button></td>
              return <td key={z}><button type="button" aria-pressed={chosen} style={{ background: shade(c.fp_rate), color: c.fp_rate > 0.45 ? '#fff' : '#1d2733' }}
                onClick={() => setCell({ signature_id: r.signature_id, zone: z })}>{pct(c.fp_rate)} · {c.labels}</button></td>
            })}</tr>)}</tbody></table></div>
        <div className="ld-scale">False-positive rate <span>{SHADES.map((s) => <i key={s} style={{ background: s }} />)}</span> 0% – 75%+</div>
      </Card>
      {d ? <Card title={`${d.signature} × ${d.zone}`} sub={d.cell ? `FP rate ${pct(d.cell.fp_rate)} (${d.cell.fp} FP of ${d.cell.labels} resolved labels)` : ''}>
        <h3 style={{ margin: '8px 0 0', fontSize: 15 }}>FP rate by round</h3>
        <ResponsiveContainer width="100%" height={150}>
          <LineChart data={d.by_round.map((r) => ({ ...r, rate: Math.round(r.fp_rate * 100) }))} margin={{ top: 10, right: 10, left: -24, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#eef0f2" /><XAxis dataKey="round" tickLine={false} /><YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickLine={false} /><Tooltip />
            <Line dataKey="rate" name="FP rate %" stroke="#3b6ea8" strokeWidth={2} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
        <table className="wf-table"><thead><tr><th>Group</th><th>Labels</th></tr></thead>
          <tbody><tr><td>Resolved</td><td>{d.groups.resolved}</td></tr><tr><td>Needs Investigation</td><td>{d.groups.needs_investigation}</td></tr><tr><td>Conflicting</td><td>{d.groups.conflicting}</td></tr></tbody></table>
        <div className="wf-actions ld-cell-actions">
          <button type="button" className="wf-button" title={`${d.signature} · ${d.zone}`} onClick={() => navigate(`/queue${query({ q: String(d.signature_id), src_zone: d.zone, from: 'heatmap', cp: checkpoint })}`)}>Open these alerts in the queue</button>
          <button type="button" className="wf-button" onClick={() => setCell(null)}>Close cell details</button>
        </div>
      </Card>
        : null}
    </div>
    <Card title="Hot spots" className="ld-hot">
      {data.hot.length ? <HBars labelWidth={260} max={1} format={pct} rows={data.hot.map((h) => ({ key: `${h.signature_id}-${h.zone}`, label: `${h.signature} × ${h.zone}`, value: h.fp_rate }))} />
        : <p className="wf-muted">No cell has {data.minimum} or more labels yet.</p>}
    </Card>
  </Page>
}

// ---------------------------------------------------------------- Review-Round Quality Report (wireframe 48)

function exportReport(r, coverage) {
  const names = ['Threat', 'False Pos.', 'Needs Inv.']
  const summary = coverage ? [[], ['Review coverage (all imported alerts)', ''], ['Imported alerts', coverage.total_alerts],
    ['Reviewed alerts', coverage.reviewed_alerts], ['Saved decisions', coverage.saved_decisions], ['Revisions', coverage.revisions],
    ['Adjudications', coverage.adjudications], ['Coverage %', coverage.coverage],
    ...coverage.classifications.map(({ label, count }) => [`Latest: ${label}`, count])] : []
  if (!r) return downloadCsv('round-quality-coverage.csv', summary.slice(1))
  downloadCsv(`round-quality-${r.round}.csv`, [['Round', r.round], ['Batch', r.batch], ['Alerts in round', r.alerts],
    ['Double-review sample', r.sample_size], ['Double-reviewed pairs', r.pairs], ['Agreements', r.agreements],
    ['Percentage agreement', r.agreement ?? 'N/A'], ['Fleiss kappa', r.fleiss_kappa ?? 'N/A'], ...Object.entries(r.class_balance),
    ['Not reviewed', r.not_reviewed], ['Conflicts', r.conflicts.length], ['Adjudicated', r.adjudicated], [],
    ['Reviewer A / Reviewer B', ...names], ...r.matrix.map((row, i) => [names[i], ...row]), [],
    ['Alert', 'Signature', 'Reviewer A', 'Reviewer B', 'Status'],
    ...r.conflicts.map((c) => [`#${c.alert_id}`, c.signature, c.reviews[0]?.classification, c.reviews[1]?.classification, c.status]), ...summary])
}

const KAPPA = [['below 0.4', '#e5e7eb'], ['0.4–0.6', '#c5d3e6'], ['0.6–0.8', '#3b6ea8'], ['above 0.8', '#1f3a5f']]

export function RoundQuality() {
  const [round, setRound] = useState('')
  const { data, error, reload } = useApi(`/reports/round-quality${query({ round })}`)
  const coverage = useApi('/reports/review-summary')
  const title = 'Review-Round Quality Report'
  if (error) return <Page title={title} tab="round-quality"><StateBox title="Could not load the report" onRetry={reload} tall>{error.message}</StateBox></Page>
  if (!data) return <Page title={title} tab="round-quality"><StateBox title="Loading…" /></Page>
  const r = data.report
  const k = r?.fleiss_kappa
  const max = r ? Math.max(1, ...r.matrix.flat()) : 1
  const agreeCount = r ? r.agreements : 0
  const label = { 'Confirmed Threat': 'Threat', 'False Positive': 'False Pos.', 'Needs Investigation': 'Needs Inv.' }
  return <Page title={title} tab="round-quality">
    <div className="an-controls ld-controls">
      {data.rounds.length > 0 && <select className="ld-control-select" aria-label="Round" value={round || data.selected || ''} onChange={(e) => setRound(e.target.value)}>
        {data.rounds.map((x) => <option key={x.label} value={x.label}>Round {x.label} ({x.status.toLowerCase()})</option>)}
      </select>}
      <p className="an-info"><Info size={14} aria-hidden="true" />
        {(() => {
          const open = data.rounds.filter((x) => x.status === 'Open').map((x) => x.label)
          return `Reports cover closed rounds only${open.length ? ` · Round ${open.join(', ')} is open and its report appears after it closes` : ''}.`
        })()}</p>
      <button type="button" className="ld-control-button" disabled={!r && !coverage.data} onClick={() => exportReport(r, coverage.data)}>Export CSV</button>
    </div>
    {!r ? <StateBox title="No report for this round" tall>{data.reason ?? (data.rounds.length ? 'Close a round to see its quality report.' : 'No review round yet. Export CSV still gives the review coverage of all imported alerts.')}</StateBox> : <>
      <div className="ld-stats" style={{ gridTemplateColumns: 'repeat(3, minmax(0,1fr)) minmax(0,1.9fr)', marginTop: 14 }}>
        <div><span>Double-reviewed alerts</span><strong>{r.pairs}</strong></div>
        <div><span>Percentage agreement</span><strong>{r.agreement == null ? 'N/A' : `${r.agreement}%`}</strong></div>
        <div><span>Fleiss' kappa</span><strong>{k == null ? 'N/A' : k.toFixed(2)}</strong></div>
        <div><span style={{ fontSize: 18, fontWeight: 700, color: '#1d2733' }}>Fleiss' kappa scale</span>
          <div className="ld-kappa">{KAPPA.map(([l, c]) => <span key={l} style={{ background: c }} />)}</div>
          {k != null && <div className="ld-kappa-mark"><i style={{ left: `${Math.max(0, Math.min(1, k)) * 100}%` }} /></div>}
          <div className="ld-kappa-labels">{KAPPA.map(([l]) => <span key={l}>{l}</span>)}</div></div>
      </div>
      <div className="ld-two" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.4fr)' }}>
        <Card title="Agreement matrix" sub="Reviewer A (rows) vs Reviewer B (columns)">
          <div className="ld-matrix"><span className="head" />{r.classes.map((c) => <span key={c} className="head">{label[c]}</span>)}
            {r.matrix.map((row, i) => [<span key={`h${i}`} className="row">{label[r.classes[i]]}</span>,
              ...row.map((v, j) => <span key={`${i}-${j}`} style={{ background: `rgba(59,110,168,${0.18 + 0.8 * (v / max)})`, color: v / max > 0.55 ? '#fff' : '#1d2733', fontWeight: i === j ? 700 : 400 }}>{v}</span>)])}
          </div>
        </Card>
        <Card title="Agreement by round" sub="Closed rounds only">
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={data.agreement_by_round} margin={{ top: 20, right: 20, left: -14, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#eef0f2" strokeDasharray="4 4" /><XAxis dataKey="round" tickLine={false} /><YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickLine={false} /><Tooltip />
              <Line dataKey="agreement" name="% agreement" stroke="#3b6ea8" strokeWidth={2} dot={{ r: 5 }} isAnimationActive={false}>
                <LabelList dataKey="agreement" position="top" formatter={(v) => `${v}%`} fontSize={12} /></Line>
            </LineChart>
          </ResponsiveContainer>
        </Card>
      </div>
      <h2 className="wf-section-title">Conflicting alerts in this round ({r.conflicts.length} Confirmed Threat vs False Positive · {r.conflicts.filter((c) => c.status === 'Adjudicated').length} adjudicated, {r.conflicts.filter((c) => c.status !== 'Adjudicated').length} pending)</h2>
      <div className="wf-table-wrap"><table className="wf-table">
        <thead><tr><th>Alert</th><th>Signature</th><th>Reviewer A</th><th>Reviewer B</th><th>Status</th></tr></thead>
        <tbody>{r.conflicts.length ? r.conflicts.map((c) => <tr key={c.alert_id}><td><Link to={c.status === 'Adjudicated' ? `/alerts/${c.alert_id}` : `/conflicts/${c.alert_id}`}
          state={{ from: '/reports/round-quality', fromLabel: 'Round Quality' }}>#{c.alert_id}</Link></td>
          <td>{c.signature}</td><td>{c.reviews[0]?.classification}</td><td>{c.reviews[1]?.classification}</td><td>{c.status}</td></tr>)
          : <tr className="muted"><td colSpan={5}>No conflicts in this round.</td></tr>}</tbody>
      </table></div>
      <p className="ld-note">{r.conflicts.length} conflicts · {r.pairs} double-reviewed: {agreeCount} agree, {r.pairs - agreeCount} disagree · {r.not_reviewed} alerts not reviewed</p>
    </>}
  </Page>
}
