// Evaluation (wireframes 49–51, C-EV-01 to C-EV-03, PUM 4.10) and ML Insights (wireframe 52, PUM 4.11), live data.
import { useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { Area, CartesianGrid, Cell, ComposedChart, Legend, Line, LineChart, Pie, PieChart, ReferenceLine,
  ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts'
import { api, formatTime, useApi } from './api.js'
import { Info } from 'lucide-react'
import { HBars, StateBox } from './WireframeUI.jsx'
import './Admin.css'
import './Lead.css'
import './Analytics.css'

const NAMES = { severity: 'Original severity', baseline: 'Baseline score', adaptive: 'Adaptive priority' }
const COLOURS = { severity: '#9ca3af', baseline: '#5d80a8', adaptive: '#2f5d95' }
const num = (v) => (v == null ? 'N/A' : v.toFixed(2))
const effort = (m, matched) => (m.effort90 == null ? 'N/A' : `${m.effort90} alerts (${(m.effort90 / matched * 100).toFixed(1)}%)`)

const TABS = [['results', 'Results'], ['details', 'Run details'], ['ranking', 'Ranking changes & learning curve']]
const runLink = (id, tab = 'results') => `/evaluation?run=${id}${tab === 'results' ? '' : `&tab=${tab}`}`

function GroundTruth({ data, reload }) {
  const [message, setMessage] = useState(null)
  async function upload(event) {
    const file = event.target.files?.[0]
    if (!file) return
    const form = new FormData()
    form.append('file', file)
    try {
      const r = await api('/evaluation/ground-truth', { method: 'POST', form })
      setMessage({ ok: true, text: `${r.file_name}: ${r.rows} rows · ${r.matched} alerts matched · ${r.ambiguous} ambiguous · ${r.invalid_rows} rows without a valid label.` })
      reload()
    } catch (failure) {
      setMessage({ ok: false, text: failure.message })
    }
    event.target.value = ''
  }
  const gt = data.ground_truth
  return <section className="wf-card ld-gt">
    <h2>Ground truth</h2>
    <p className="wf-sub">Ground-truth labels (LYCOS-IDS2017 for the corpus; the sample file in sample_data is synthetic), CSV with label (malicious / benign) and flow_id or src_ip, src_port, dest_ip, dest_port. Used only here, never for training.
      A new file replaces the one in use for later runs; earlier runs keep the file they used.</p>
    <div className="ld-gt-row">
      <p>{gt ? <><b>In use:</b> {gt.file_name} · {gt.matched} alerts matched · {gt.ambiguous} ambiguous · loaded by {gt.uploaded_by}, {formatTime(gt.created_at, { timeZone: 'UTC' })}</> : 'No ground-truth file loaded yet.'}</p>
      <label className="wf-button"><input type="file" accept=".csv,text/csv" onChange={upload} hidden />{gt ? 'Load another file' : 'Load ground-truth file'}</label>
    </div>
    {message && <p className={message.ok ? 'ld-success' : 'ld-error'} role="status">{message.text}</p>}
  </section>
}

function Results({ run }) {
  const r = run.results
  const curve = r.metrics.adaptive.curve.map(([k], i) => ({ k, adaptive: r.metrics.adaptive.curve[i]?.[1], baseline: r.metrics.baseline.curve[i]?.[1], severity: r.metrics.severity.curve[i]?.[1] }))
  return <>
    <div className="ld-wide-narrow" style={{ marginTop: 0 }}>
      <section className="wf-card"><h2>Recall vs alerts reviewed</h2>
        <p className="wf-sub">Matched alerts only ({r.matched}) · {r.malicious} malicious by ground-truth label</p>
        <ResponsiveContainer width="100%" height={330}>
          <LineChart data={curve} margin={{ top: 10, right: 16, left: -8, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#eef0f2" strokeDasharray="4 4" />
            <XAxis dataKey="k" type="number" domain={[0, r.matched]} tickLine={false} /><YAxis domain={[0, 1]} tickFormatter={(v) => `${v * 100}%`} tickLine={false} />
            <Tooltip formatter={(v) => `${Math.round(v * 100)}%`} /><Legend verticalAlign="top" height={28} />
            <ReferenceLine y={0.9} stroke="#c0392b" strokeDasharray="6 4" label={{ value: '90% recall', position: 'insideTopRight', fill: '#c0392b', fontSize: 12 }} />
            {['severity', 'baseline', 'adaptive'].map((c) => <Line key={c} dataKey={c} name={NAMES[c]} stroke={COLOURS[c]} dot={false} strokeWidth={c === 'adaptive' ? 3 : 2}
              strokeDasharray={c === 'severity' ? '6 4' : undefined} isAnimationActive={false} />)}
          </LineChart>
        </ResponsiveContainer>
      </section>
      <section className="wf-card"><h2>Precision@20</h2>
        <HBars labelWidth={90} max={1} format={num} rows={['severity', 'baseline', 'adaptive'].map((c) => ({ label: { severity: 'Severity', baseline: 'Baseline', adaptive: 'Adaptive' }[c], value: r.metrics[c].precision20, tone: c === 'severity' ? 'grey' : c === 'baseline' ? 'mid' : '' }))} />
        <p>Adaptive ranking puts {r.metrics.adaptive.top20_malicious ?? 0} malicious alerts (ground-truth label) in its top 20; the baseline puts {r.metrics.baseline.top20_malicious ?? 0}.</p>
      </section>
    </div>
    <div className="wf-table-wrap" style={{ marginTop: 16 }}><table className="wf-table">
      <thead><tr><th>Ranking condition</th><th>Precision@20</th><th>Effort to 90% recall (of {r.matched} matched)</th><th>Matched alerts</th></tr></thead>
      <tbody>{['severity', 'baseline', 'adaptive'].map((c) => <tr key={c} className={c === 'adaptive' ? 'ld-row-main' : undefined}>
        <td>{NAMES[c]}{c === 'adaptive' ? ` (${run.model_version ?? 'baseline fallback'})` : ''}</td><td>{num(r.metrics[c].precision20)}</td>
        <td>{effort(r.metrics[c], r.matched)}{r.metrics[c].reason ? ` · ${r.metrics[c].reason}` : ''}</td><td>{r.matched}</td></tr>)}</tbody>
    </table></div>
    <p className="ld-note">Batch {run.batch} · the same {r.matched} matched alerts in every figure. Effort = alerts reviewed to find 90% of the {r.malicious} malicious alerts. Labels: ground-truth file {r.ground_truth?.file ?? 'in use'}.</p>
  </>
}

function RunDetails({ run }) {
  const r = run.results
  const e = r.errors
  const share = [{ name: 'Matched', value: r.matched, fill: '#4a8c5c' }, { name: 'Unmatched', value: r.unmatched, fill: '#c0392b' }]
  const frac = (pair) => (pair ? `${(pair[0] / Math.max(1, pair[1])).toFixed(2)} (${pair[0]} of ${pair[1]})` : 'N/A')
  return <>
    <div className="ld-stats" style={{ gridTemplateColumns: 'repeat(4, minmax(0,1fr))' }}>
      <div><span>Batch</span><strong>{run.batch}</strong></div><div><span>Alerts</span><strong>{r.alerts}</strong></div>
      <div><span>Weights / model</span><strong>{run.weights_version} / {run.model_version ?? 'baseline'}</strong></div>
      <div><span>Match rate to ground truth</span><strong>{(r.match_rate * 100).toFixed(1)}%</strong></div>
    </div>
    <h2 className="wf-section-title">Metrics by condition</h2>
    <div className="wf-table-wrap"><table className="wf-table">
      <thead><tr><th>Condition</th><th>Precision@20</th><th>Effort to 90% recall</th><th>Reason</th></tr></thead>
      <tbody>{['severity', 'baseline', 'adaptive'].map((c) => <tr key={c}><td>{NAMES[c]}{c === 'adaptive' ? ` (${run.model_version ?? 'baseline fallback'})` : ''}</td>
        <td>{num(r.metrics[c].precision20)}</td><td>{effort(r.metrics[c], r.matched)}</td><td>{r.metrics[c].reason ?? ''}</td></tr>)}</tbody>
    </table></div>
    <p className="ld-note">Matched alerts {r.matched} · malicious by ground-truth label: {r.malicious} · ground truth {r.ground_truth.file} · parameters {r.params_version}</p>
    <div className="ld-two">
      <section className="wf-card"><h2>Match between file and ground truth</h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <div style={{ position: 'relative', width: 180, height: 180 }}>
            <ResponsiveContainer><PieChart><Pie data={share} dataKey="value" innerRadius={60} outerRadius={84} isAnimationActive={false}>{share.map((s) => <Cell key={s.name} fill={s.fill} />)}</Pie></PieChart></ResponsiveContainer>
            <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}><div><b style={{ fontSize: 22 }}>{(r.match_rate * 100).toFixed(1)}%</b><br /><small>matched</small></div></div>
          </div>
          <ul className="ad-dots"><li><i style={{ background: '#4a8c5c' }} />Matched {r.matched}</li><li><i style={{ background: '#c0392b' }} />Unmatched {r.unmatched}</li></ul>
        </div>
      </section>
      <section className="wf-card ld-why"><h2>Adaptive condition · extra measures</h2>
        <p>Top-20 ranking gain: <b>{r.top20_gain.length}</b> malicious alerts moved into the top 20<br />
          Top-20 ranking loss: <b>{r.top20_loss.length}</b> ranked lower · <Link to={runLink(run.id, 'ranking')}>list</Link><br />
          Severity-1 demotions: <b>{r.severity1_demotions}</b><br />
          Fallback events: <b>{r.fallback.baseline + r.fallback.low_support}</b> ({r.fallback.baseline} baseline fallback · {r.fallback.low_support} low model support)</p>
        <p><b>Model errors</b><br />{e ? <>· vs ground truth: malicious predicted benign {frac(e.malicious_predicted_benign)} · benign predicted malicious {frac(e.benign_predicted_malicious)}<br />
          · vs analyst labels: {e.analyst_labels ?? `Confirmed Threat agreement ${frac(e.ct_agreement)} · False Positive agreement ${frac(e.fp_agreement)}`}</> : 'N/A: no model was used (baseline fallback).'}</p>
      </section>
    </div>
  </>
}

function LossTable({ rows }) {
  return <div className="wf-table-wrap"><table className="wf-table">
    <thead><tr><th>Alert</th><th>Signature</th><th>Rank (baseline)</th><th>Rank (adaptive)</th><th>Loss</th><th>Ground-truth label</th></tr></thead>
    <tbody>{rows.length ? rows.map((x) => <tr key={x.alert_id}><td><Link to={`/alerts/${x.alert_id}`}>#{x.alert_id}</Link></td><td>{x.signature}</td><td>#{x.rank_baseline}</td><td>#{x.rank_adaptive}</td>
      <td>▼ {x.loss}</td><td>{x.label === 'malicious' ? 'Malicious' : 'Benign'}</td></tr>) : <tr className="muted"><td colSpan={6}>None.</td></tr>}</tbody>
  </table></div>
}

function RankingChanges({ run }) {
  const curve = useApi('/evaluation/learning-curve')
  const r = run?.results
  const points = (curve.data?.points ?? []).map((p) => ({ ...p, band: p.band ?? [p.adaptive, p.adaptive] }))
  const maxRank = r ? Math.max(10, ...r.scatter.map(([x, y]) => Math.max(x, y))) : 100
  return <>
    <div className="ld-two" style={{ gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1fr)', marginTop: 0 }}>
      <section className="wf-card"><h2>Learning curve · Precision@20</h2>
        <p className="wf-sub">Every validated version on the {curve.data?.batch ?? 'B5'} holdout, run once after the configuration freeze · band = bootstrap interval{curve.data?.incomplete && points.length ? ' · incomplete (fewer than 4 checkpoints)' : ''}</p>
        {points.length ? <ResponsiveContainer width="100%" height={300}>
          <ComposedChart data={points} margin={{ top: 10, right: 16, left: -14, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#eef0f2" strokeDasharray="4 4" /><XAxis dataKey="version" tickLine={false} /><YAxis domain={[0, 1]} tickLine={false} />
            <Tooltip /><Legend verticalAlign="top" height={26} />
            <Area dataKey="band" name="Bootstrap band" stroke="none" fill="#dbe4f0" isAnimationActive={false} />
            <Line dataKey="adaptive" name="Adaptive" stroke="#2f5d95" strokeWidth={3} isAnimationActive={false} />
            <Line dataKey="baseline" name="Baseline" stroke="#5d80a8" strokeDasharray="6 4" dot={false} isAnimationActive={false} />
            <Line dataKey="severity" name="Severity" stroke="#9ca3af" strokeDasharray="6 4" dot={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer> : <StateBox title="No learning curve yet">{curve.data?.frozen ? `Run an evaluation on ${curve.data.batch} for each validated version.` : `The curve uses the ${curve.data?.batch ?? 'B5'} holdout, which can be evaluated only after the configuration freeze.`}</StateBox>}
        {curve.data?.note && <p className="ld-note">{curve.data.note}</p>}
      </section>
      <section className="wf-card"><h2>Rank change per alert{run ? ` · run #${run.id}` : ''}</h2>
        <p className="wf-sub">Above the line = ranked lower · x: baseline rank, y: adaptive rank · circled = top-20 loss</p>
        {r ? <ResponsiveContainer width="100%" height={300}>
          <ScatterChart margin={{ top: 10, right: 10, left: -14, bottom: 0 }}>
            <CartesianGrid stroke="#eef0f2" /><XAxis type="number" dataKey="x" domain={[0, maxRank]} tickLine={false} name="Baseline rank" />
            <YAxis type="number" dataKey="y" domain={[0, maxRank]} tickLine={false} name="Adaptive rank" /><ZAxis range={[20, 20]} /><Tooltip cursor={false} />
            <ReferenceLine segment={[{ x: 0, y: 0 }, { x: maxRank, y: maxRank }]} stroke="#9ca3af" strokeDasharray="5 4" />
            <Scatter data={r.scatter.map(([x, y, mal, loss]) => ({ x, y, mal, loss }))} isAnimationActive={false}>
              {r.scatter.map(([, , mal, loss], i) => <Cell key={i} fill={loss ? '#fff' : mal ? '#2f5d95' : '#9db1cc'} stroke={loss ? '#c0392b' : 'none'} strokeWidth={loss ? 3 : 0} r={loss ? 9 : 3} />)}
            </Scatter>
          </ScatterChart>
        </ResponsiveContainer> : <StateBox title="No run yet">Run an evaluation to see its rank changes.</StateBox>}
      </section>
    </div>
    {r && <>
      <h2 className="wf-section-title">Top-20 ranking loss (run #{run.id} · {run.batch}): {r.top20_loss.length} malicious alerts by ground-truth label moved out of the adaptive top 20</h2>
      <LossTable rows={r.top20_loss} />
      <h2 className="wf-section-title">Other demotions (not counted in the Top-20 loss)</h2>
      <LossTable rows={r.other_demotions} />
    </>}
  </>
}

export function Evaluation() {
  const [params, setParams] = useSearchParams()
  const { data, error, reload } = useApi('/evaluation')
  const [batch, setBatch] = useState('')
  const [model, setModel] = useState('')
  const [failure, setFailure] = useState('')
  const [working, setWorking] = useState(false)
  const latest = data?.runs?.[0]?.id
  const runId = params.get('run') ?? (latest ? String(latest) : '')
  const tab = TABS.some(([id]) => id === params.get('tab')) ? params.get('tab') : 'results'
  const run = useApi(runId ? `/evaluation/runs/${runId}` : null)
  const go = (id, nextTab = tab) => setParams(Object.fromEntries([['run', String(id)], ...(nextTab === 'results' ? [] : [['tab', nextTab]])]))
  if (error) return <main className="wf-page"><h1>Evaluation</h1><StateBox title="Could not load Evaluation" onRetry={reload} tall>{error.message}</StateBox></main>
  if (!data) return <main className="wf-page"><h1>Evaluation</h1><StateBox title="Loading…" /></main>
  const version = model || data.active
  const choice = batch || data.batches.find((b) => !b.refusal)?.batch || 'B2'
  async function start() {
    setWorking(true); setFailure('')
    try {
      const made = await api('/evaluation/runs', { method: 'POST', body: { batch: choice, model: model || null } })
      reload()
      go(made.id, 'results')
    } catch (problem) {
      setFailure(problem.message)
    } finally {
      setWorking(false)
    }
  }
  const shown = run.data
  return <main className="wf-page">
    <h1>Evaluation</h1>
    <div className="an-controls ld-controls">
      <select className="ld-control-select" aria-label="Batch" value={choice} onChange={(e) => setBatch(e.target.value)}>
        {data.batches.map((b) => <option key={b.batch} value={b.batch}>Batch: {b.batch} · {b.alerts} alerts{b.matched ? ` · ${b.matched} matched` : ''}{b.refusal ? ' · refused' : ''}</option>)}
      </select>
      <select className="ld-control-select" aria-label="Model" value={version ?? ''} onChange={(e) => setModel(e.target.value)}>
        {!data.models.length && <option value="">No validated model (baseline only)</option>}
        {data.models.map((m) => <option key={m} value={m}>Model {m}{m === data.active ? ' (active)' : ''}</option>)}
      </select>
      <button type="button" className="ld-control-button primary" disabled={working || !data.ground_truth} onClick={start}>{working ? 'Running…' : 'Run evaluation'}</button>
      <p className="an-info"><Info size={14} aria-hidden="true" />B0 and training batches are refused · B5 {data.frozen ? 'can run (configuration frozen)' : 'runs after the freeze'}</p>
    </div>
    {failure && <p className="ld-error" role="alert">{failure}</p>}
    {!data.ground_truth && <GroundTruth data={data} reload={reload} />}
    {!runId ? <StateBox title="No evaluation run yet" tall>{data.ground_truth ? 'Choose a batch and a model, then select Run evaluation. Each run is recorded with the batch, model, weights and ground-truth file so it can be repeated.' : 'Load a ground-truth file first, then run an evaluation.'}</StateBox>
      : <section className="ld-run">
        <div className="ld-run-head">
          <nav className="ld-tabs ld-run-tabs" aria-label="Run views">{TABS.map(([id, label]) =>
            <Link key={id} to={runLink(runId, id)} aria-current={tab === id ? 'page' : undefined}>{label}</Link>)}</nav>
          {shown && <p className="ld-run-label">Run #{shown.id}{String(shown.id) === String(latest) ? ' (latest)' : ''} · {shown.batch} · {shown.model_version ?? 'baseline'} · {shown.created_by}, {formatTime(shown.created_at, { timeZone: 'UTC' })}
            <a className="wf-button" href={`/api/evaluation/runs/${shown.id}/export.csv`}>Export CSV</a></p>}
        </div>
        {run.error ? <StateBox title="Could not load this run" onRetry={run.reload} tall>{run.error.message}</StateBox>
          : !shown ? <StateBox title="Loading the run…" />
          : tab === 'details' ? <RunDetails run={shown} /> : tab === 'ranking' ? <RankingChanges run={shown} /> : <Results run={shown} />}
      </section>}
    {data.runs.length > 0 && <>
      <h2 className="wf-section-title">Runs ({data.runs.length}) · newest first</h2>
      <div className="wf-table-wrap"><table className="wf-table ld-runs">
        <thead><tr><th>Run</th><th>Batch</th><th>Model</th><th>P@20 severity / baseline / adaptive</th><th>Matched</th><th>By</th><th>Time (UTC)</th><th>Open</th></tr></thead>
        <tbody>{data.runs.map((x) => <tr key={x.id} className={String(x.id) === String(runId) ? 'ld-row-selected' : undefined} aria-current={String(x.id) === String(runId) ? 'true' : undefined}>
          <td>#{x.id}{String(x.id) === String(runId) && <span className="ld-shown">Shown above</span>}</td><td>{x.batch}</td><td>{x.model_version ?? 'baseline'}</td>
          <td>{num(x.precision20.severity)} / {num(x.precision20.baseline)} / {num(x.precision20.adaptive)}</td><td>{x.matched}</td><td>{x.created_by}</td>
          <td className="wf-nowrap">{formatTime(x.created_at, { timeZone: 'UTC', zone: false })}</td>
          <td className="ld-run-actions"><Link to={runLink(x.id)}>Results</Link><Link to={runLink(x.id, 'details')}>Details</Link>
            <Link to={runLink(x.id, 'ranking')}>Ranking changes</Link><a href={`/api/evaluation/runs/${x.id}/export.csv`}>CSV</a></td></tr>)}</tbody>
      </table></div>
    </>}
    {data.ground_truth && <GroundTruth data={data} reload={reload} />}
  </main>
}

// Older links (/evaluation/runs/:id and /evaluation/ranking?run=) open the same run on the Evaluation page.
export function EvaluationRun() {
  const { runId } = useParams()
  return <Navigate to={runLink(runId, 'details')} replace />
}

export function EvaluationRanking() {
  const [params] = useSearchParams()
  const runId = params.get('run')
  return <Navigate to={runId ? runLink(runId, 'ranking') : '/evaluation?tab=ranking'} replace />
}

// ---------------------------------------------------------------- ML Insights (wireframe 52)

function TreeDiagram({ nodes }) {
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]))
  const depth = Math.max(...nodes.map((n) => n.depth))
  const leaves = nodes.filter((n) => n.leaf)
  const x = {}
  leaves.forEach((n, i) => { x[n.id] = i })
  const place = (id) => {
    const n = byId[id]
    if (n.leaf) return x[id]
    x[id] = (place(n.left) + place(n.right)) / 2
    return x[id]
  }
  place(0)
  const W = Math.max(760, leaves.length * 92), H = (depth + 1) * 92 + 20
  const px = (id) => 46 + (x[id] / Math.max(1, leaves.length - 1)) * (W - 92)
  const py = (id) => 30 + byId[id].depth * 92
  return <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`Decision tree with ${leaves.length} leaves`}>
    {nodes.filter((n) => !n.leaf).flatMap((n) => [[n.left, n.left_label], [n.right, n.right_label]].map(([c, label]) =>
      <g key={`${n.id}-${c}`}><line x1={px(n.id)} y1={py(n.id) + 16} x2={px(c)} y2={py(c) - 16} stroke="#7f9cc0" strokeWidth={1.5} />
        <text x={(px(n.id) + px(c)) / 2} y={(py(n.id) + py(c)) / 2} fontSize="10.5" fill="#2f5d95" textAnchor="middle">{String(label).slice(0, 22)}</text></g>))}
    {nodes.map((n) => <g key={n.id} transform={`translate(${px(n.id)},${py(n.id)})`}>
      <rect x={-44} y={-16} width={88} height={32} rx={6} fill={n.leaf ? '#fff' : '#dfe8f3'} stroke={n.leaf ? '#9ca3af' : '#3b6ea8'} />
      <text textAnchor="middle" y={n.leaf ? -2 : 4} fontSize="10.5" fontWeight={n.leaf ? 400 : 700}>{n.leaf ? `Leaf #${n.id}` : n.question.slice(0, 18)}</text>
      {n.leaf && <text textAnchor="middle" y={11} fontSize="10">n {n.n} · p {n.p.toFixed(2)}</text>}
    </g>)}
  </svg>
}

export function MlInsights() {
  const [version, setVersion] = useState('')
  const { data, error, reload } = useApi(`/insights/model${version ? `?version=${encodeURIComponent(version)}` : ''}`)
  if (error) return <main className="wf-page"><h1>ML Insights</h1><StateBox title="Could not load ML Insights" onRetry={reload} tall>{error.message}</StateBox></main>
  if (!data) return <main className="wf-page"><h1>ML Insights</h1><StateBox title="Loading…" /></main>
  if (!data.model) return <main className="wf-page"><h1>ML Insights</h1><StateBox title="No active model" tall>{data.message}</StateBox></main>
  const m = data.model
  const used = data.importance.filter((f) => f.importance > 0)
  const unused = data.importance.filter((f) => !f.importance).map((f) => f.feature)
  return <main className="wf-page">
    <div className="wf-head"><h1>ML Insights</h1><span className="wf-spacer" />
      <select aria-label="Model version" value={version || m.version} onChange={(e) => setVersion(e.target.value)}>
        {data.versions.map((v) => <option key={v} value={v}>Model {v}</option>)}</select></div>
    <div className="ld-wide-narrow" style={{ marginTop: 0 }}>
      <section className="wf-card"><h2>Decision tree · model {m.version}{m.active ? ' (active)' : ''}</h2>
        <p className="wf-sub">{m.leaves} leaves · depth {m.depth} · checkpoint {m.checkpoint}</p>
        <div className="ld-tree"><TreeDiagram nodes={data.nodes} /></div>
        {data.example && <p className="ld-note">Alert #{data.example.alert_id} → Leaf #{data.example.leaf} (n {data.example.n}, p {data.example.p}): A_learned = {data.c} × (2 × {data.example.p} − 1) = {data.example.a_learned > 0 ? '+' : ''}{data.example.a_learned}.</p>}
      </section>
      <section className="wf-card"><h2>Feature importance</h2>
        <HBars labelWidth={140} max={Math.max(0.01, ...used.map((f) => f.importance))} format={(v) => v.toFixed(2)} rows={used.map((f, i) => ({ label: f.feature, value: f.importance, tone: i < 2 ? '' : i < 3 ? 'mid' : 'light' }))} />
        <p className="ld-note">Uses eight features.{unused.length ? ` ${unused.join(', ')}: 0.00 (not used in this tree).` : ''}</p>
      </section>
    </div>
    <div className="ld-two" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.5fr)' }}>
      <section className="wf-card"><h2>Calibration</h2>
        <p className="wf-sub">Predicted vs observed p(Confirmed Threat) · validation set ({data.validation_labels} labels)</p>
        {data.calibration.length ? <ResponsiveContainer width="100%" height={300}>
          <LineChart data={data.calibration} margin={{ top: 10, right: 16, left: -14, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#eef0f2" strokeDasharray="4 4" /><XAxis dataKey="predicted" type="number" domain={[0, 1]} tickLine={false} />
            <YAxis domain={[0, 1]} tickLine={false} /><Tooltip />
            <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 1, y: 1 }]} stroke="#9ca3af" strokeDasharray="5 4" />
            <Line dataKey="observed" name="Observed" stroke="#2f5d95" strokeWidth={2} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer> : <p className="wf-muted">No validation labels.</p>}
        <p className="ld-note">A probability from the tree is not automatically calibrated and is not the true chance that an alert is malicious.</p>
      </section>
      <section className="wf-card"><h2>Leaves of the decision tree</h2>
        <div className="wf-table-wrap"><table className="wf-table">
          <thead><tr><th>Leaf</th><th>Rule path</th><th>n</th><th>p(threat)</th><th>A_learned</th></tr></thead>
          <tbody>{data.leaves.map((l) => <tr key={l.leaf}><td>#{l.leaf}</td><td>{l.path.join(' → ') || '(root)'}</td><td>{l.n}</td><td>{l.p.toFixed(2)}</td>
            <td>{l.low_support ? '0 (low support)' : `${l.a_learned > 0 ? '+' : ''}${l.a_learned}`}</td></tr>)}</tbody>
        </table></div>
        <p className="ld-note">A_learned = {data.c} × (2p − 1), where p = p(Confirmed Threat). A leaf with fewer than {data.support} examples gives 0.</p>
      </section>
    </div>
  </main>
}
