// Model Versions (wireframe 32) and Model Candidate Activation (wireframe 33), System Admin. C-LN-01 to C-LN-03, PUM 4.13.2–4.13.3.
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, LabelList, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api, formatDayShort, formatTime, useApi } from './api.js'
import { HBars, StateBox } from './WireframeUI.jsx'
import { DataTable, Facts, Modal } from './WorkspaceUI.jsx'
import './Admin.css'

const two = (v) => (v == null ? '—' : v.toFixed(2))
const day = (iso) => (iso ? formatDayShort(iso.slice(0, 10)) : '—')  // short UTC day, as in wireframe 32
const label = (m) => m.version ?? `Run ${day(m.created_at)}`

function StatusCell({ m, gate, onRestore, onOpen }) {
  if (m.active) return <span className="ad-status-ok">● Active · Validated</span>
  if (m.status === 'Validated') {
    return <span className="wf-muted">Validated · {m.can_restore
      ? <button type="button" className="wf-small-button" onClick={onRestore}>Restore</button>
      : <button type="button" className="wf-small-button" onClick={onOpen}>Activate</button>}</span>
  }
  if (m.status === 'Failed validation') {
    const ba = m.metrics.balanced_accuracy
    return <span className="ad-bad">Failed validation{ba != null && ba < gate ? ` · ${two(ba)} is below ${two(gate)}` : ' · one class never predicted'}</span>
  }
  if (m.status.startsWith('Not validated')) {
    const v = m.metrics.validation
    return <span className="ad-warn">Not validated – insufficient data{v ? ` (${Math.min(v.confirmed_threat, v.false_positive)} ${v.confirmed_threat < v.false_positive ? 'CT' : 'FP'} labels)` : ''}</span>
  }
  return <span className="ad-warn" title={m.reason}>Not trained – {m.reason?.includes('at least') ? 'not enough eligible labels' : 'only one class to learn from'}</span>
}

function GateBars({ models, gate }) {
  const rows = []
  for (const [key, name] of [['balanced_accuracy', 'Balanced accuracy'], ['recall_confirmed_threat', 'Recall · Confirmed Threat'], ['recall_false_positive', 'Recall · False Positive']]) {
    models.forEach((m, index) => rows.push({ key: `${key}-${m.id}`, label: index === 0 ? name : '', value: m.metrics[key] ?? null,
      tone: models.length === 1 ? ['', 'mid', 'light'][rows.length] : index === 0 ? 'light' : '' }))
  }
  return <HBars rows={rows} max={1} gate={gate} labelWidth={170} format={two} />
}

function Checks({ m, both }) {
  const v = m.metrics.validation ?? { confirmed_threat: 0, false_positive: 0 }
  const predictedBoth = (m.metrics.predicted?.confirmed_threat ?? 0) > 0 && (m.metrics.predicted?.false_positive ?? 0) > 0
  const perClass = Math.min(v.confirmed_threat, v.false_positive) >= 5
  return <div className="ad-chips">
    <span className={`ad-chip${predictedBoth ? '' : ' bad'}`}>{predictedBoth ? '✓' : '✗'} Both classes predicted{both ?? ''}</span>
    <span className={`ad-chip${m.integrity === 'OK' ? '' : ' bad'}`}>{m.integrity === 'OK' ? '✓ Model file hash matches' : `✗ ${m.integrity ?? 'No model file'}`}</span>
    <span className={`ad-chip${perClass ? '' : ' bad'}`}>{perClass ? '✓' : '✗'} Labels per class: CT {v.confirmed_threat} · FP {v.false_positive} (≥ 5)</span>
  </div>
}

function PredictedClasses({ m }) {
  const v = m.metrics.validation, p = m.metrics.predicted
  if (!v || !p) return <StateBox title="No validation set">This run was not trained.</StateBox>
  const top = Math.max(v.confirmed_threat, v.false_positive, p.confirmed_threat, p.false_positive, 1)
  return <>
    <div className="wf-legend"><span><i style={{ background: '#c9d0d8' }} />Actual</span><span><i style={{ background: '#3b6ea8' }} />Predicted</span></div>
    <div className="ad-pairs">
      <h3>Confirmed Threat</h3>
      <HBars rows={[{ label: '', value: v.confirmed_threat, tone: 'grey', key: 'a' }, { label: '', value: p.confirmed_threat, key: 'p' }]} max={top} labelWidth={0} />
      <h3>False Positive</h3>
      <HBars rows={[{ label: '', value: v.false_positive, tone: 'grey', key: 'a' }, { label: '', value: p.false_positive, key: 'p' }]} max={top} labelWidth={0} />
    </div>
  </>
}

function ByVersion({ models, gate }) {
  const data = models.filter((m) => m.version && m.metrics.balanced_accuracy != null).reverse()
    .map((m) => ({ version: m.version, ba: m.metrics.balanced_accuracy, low: Math.min(m.metrics.recall_confirmed_threat, m.metrics.recall_false_positive) }))
  if (!data.length) return <StateBox title="No validated metrics yet">Train a model from a checkpoint first.</StateBox>
  return <ResponsiveContainer width="100%" height={230}>
    <BarChart data={data} margin={{ top: 34, right: 8, left: -18, bottom: 0 }}>
      <CartesianGrid vertical={false} stroke="#eef0f2" />
      <XAxis dataKey="version" tickLine={false} />
      <YAxis domain={[0, 1]} ticks={[0, 0.6, 1]} tickLine={false} />
      <Tooltip formatter={(value) => two(value)} />
      <Legend verticalAlign="top" height={30} iconType="circle" wrapperStyle={{ top: 0 }} />
      <ReferenceLine y={gate} stroke="#c0392b" strokeDasharray="5 4" label={{ value: `gate ${two(gate)}`, fill: '#c0392b', fontSize: 11, position: 'insideTopRight' }} />
      <Bar dataKey="ba" name="Balanced acc." fill="#3b6ea8" isAnimationActive={false}><LabelList dataKey="ba" position="top" formatter={two} fontSize={11} /></Bar>
      <Bar dataKey="low" name="Lowest class recall" fill="#93abc6" isAnimationActive={false}><LabelList dataKey="low" position="top" formatter={two} fontSize={11} /></Bar>
    </BarChart>
  </ResponsiveContainer>
}

function ModelDetail({ model, close }) {
  const m = model.metrics
  return <Modal title={`Model ${label(model)}`} description={`Checkpoint ${model.checkpoint} · cutoff ${formatTime(model.cutoff)}`} onClose={close} wide>
    <div className="workspace-stack">
      {model.reason && <p className="ad-lock">{model.reason}</p>}
      {m.train && <Facts items={[
        ['Status', model.status],
        ['Training labels', `${m.train.labels} (${m.train.confirmed_threat} Confirmed Threat · ${m.train.false_positive} False Positive)`],
        ['Validation labels (latest 20%)', `${m.validation.labels} (${m.validation.confirmed_threat} CT · ${m.validation.false_positive} FP)`],
        ['Tree', `${m.leaves} leaves · max_depth ${model.parameters.max_depth} · min_samples_leaf ${model.parameters.min_samples_leaf} · balanced class weight · random_state ${model.parameters.random_state}`],
        ['SHA-256', <code key="h">{model.sha256}</code>],
      ]} />}
      {model.sha256 && <a className="workspace-link" href={`/api/models/${model.id}/artifact.json`}>Download the stored model file</a>}
      {m.feature_importances?.length > 0 && <DataTable caption="Feature importances" rows={m.feature_importances.map((f) => ({ ...f, id: f.feature }))}
        columns={[{ key: 'feature', label: 'Feature' }, { key: 'importance', label: 'Importance', render: (row) => row.importance.toFixed(3) }]} />}
    </div>
  </Modal>
}

export function ModelVersions() {
  const navigate = useNavigate()
  const models = useApi('/models')
  const [detail, setDetail] = useState(null)
  const [message, setMessage] = useState(null)
  const [working, setWorking] = useState(false)

  if (models.error) return <main className="wf-page"><h1>Model Versions</h1><StateBox title="Could not load model versions" onRetry={models.reload} tall>{models.error.message}</StateBox></main>
  if (!models.data) return <main className="wf-page"><h1>Model Versions</h1><StateBox title="Loading model versions…" /></main>
  const gate = models.data.gate.min_balanced_accuracy
  const items = models.data.items
  const ordered = [...items.filter((m) => m.active), ...items.filter((m) => !m.active)]
  const focus = items.find((m) => m.active) ?? items.find((m) => m.version) ?? null
  const candidate = items.find((m) => m.can_activate)
  const status = models.data.status

  async function run(action, success) {
    setWorking(true)
    setMessage(null)
    try {
      const result = await action()
      setMessage({ tone: 'success', text: success(result) })
      models.reload()
    } catch (failure) {
      setMessage({ tone: 'error', text: failure.message })
    } finally {
      setWorking(false)
    }
  }
  const restore = (m) => !working && run(() => api(`/models/${m.id}/restore`, { method: 'POST' }),
    ({ model: r, summary: s }) => `${r.version} is active again after its hash check. ${s.rose} alerts rose and ${s.fell} fell by 5 points or more. Analysts see the new order when they refresh the queue.`)

  return <main className="wf-page">
    <h1>Model Versions</h1>
    {!status.active && <p className="wf-info">ⓘ Baseline fallback · {status.fallback}. Priority uses the base score (S_base) until a validated model is activated.</p>}
    {message && <p className={message.tone === 'error' ? 'ad-error' : 'ad-success'} role={message.tone === 'error' ? 'alert' : 'status'}>{message.text}</p>}

    <div className="wf-table-wrap"><table className="wf-table">
      <thead><tr><th>Version</th><th>Trained</th><th>Cutoff</th><th>Eligible labels</th><th>Balanced acc.</th><th>Recall CT / FP</th><th>Integrity</th><th>Status</th></tr></thead>
      <tbody>{ordered.length ? ordered.map((m) => <tr key={m.id} className={m.active ? 'ad-row-active' : undefined}>
        <td><button type="button" className="wf-link-button" title="Details" onClick={() => setDetail(m)}>{label(m)}{m.can_activate ? ' (candidate)' : ''}</button></td>
        <td>{day(m.created_at)}</td><td>{day(m.cutoff)}</td><td>{m.checkpoint_labels}</td>
        <td>{two(m.metrics.balanced_accuracy)}</td>
        <td>{m.metrics.recall_confirmed_threat == null ? '—' : `${two(m.metrics.recall_confirmed_threat)} / ${two(m.metrics.recall_false_positive)}`}</td>
        <td>{m.integrity ?? '—'}</td>
        <td><StatusCell m={m} gate={gate} onRestore={() => restore(m)} onOpen={() => navigate(`/admin/models/candidate?id=${m.id}`)} /></td>
      </tr>) : <tr className="muted"><td colSpan={8}>No training runs yet. Close a review round, then press Create checkpoint on Review Rounds: it snapshots the eligible labels and trains a candidate.</td></tr>}</tbody>
    </table></div>

    {focus && <div className="ad-grid-3">
      <section className="wf-card">
        <h2>Validation gate · {label(focus)}{focus.active ? ' (active)' : ''}</h2>
        <p className="wf-sub">Latest 20% of {focus.checkpoint_labels} labels ({focus.validation_labels ?? 0}) · dashed = gate {two(gate)}</p>
        <GateBars models={[focus]} gate={gate} />
        <Checks m={focus} />
      </section>
      <section className="wf-card">
        <h2>Predicted classes · {label(focus)}</h2>
        <p className="wf-sub">Validation set · {focus.validation_labels ?? 0} labels</p>
        <PredictedClasses m={focus} />
      </section>
      <section className="wf-card">
        <h2>Validation by version</h2>
        <p className="wf-sub">Balanced acc. and lowest class recall · dashed = {two(gate)}</p>
        <ByVersion models={items} gate={gate} />
      </section>
    </div>}
    <p className="wf-muted" style={{ fontSize: 14 }}>New candidates come from Create checkpoint on Review Rounds and need at least {models.data.gate.min_labels} eligible labels of both classes (earliest 80% train, latest 20% validate). Only a Validated model whose file hash matches can be activated.</p>
    {candidate && <div className="wf-actions"><button type="button" className="wf-button primary" onClick={() => navigate(`/admin/models/candidate?id=${candidate.id}`)}>Open candidate {candidate.version}</button></div>}

    {detail && <ModelDetail model={detail} close={() => setDetail(null)} />}
  </main>
}

function Step({ number, title, state, tone }) {
  return <div className={`ad-step ${tone ?? ''}`}><span>{number} {title}<br />{state}</span></div>
}

export function ModelCandidate() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const id = params.get('id')
  const { data, error, reload } = useApi(id ? `/models/${encodeURIComponent(id)}` : null)
  const [result, setResult] = useState(null)
  const [failure, setFailure] = useState('')
  const [working, setWorking] = useState(false)
  if (!id) return <main className="wf-page"><h1>Model Candidate Activation</h1><StateBox title="No candidate chosen">Open a validated model from <button type="button" className="wf-link-button" onClick={() => navigate('/admin/models')}>Model Versions</button>.</StateBox></main>
  if (error) return <main className="wf-page"><h1>Model Candidate Activation</h1><StateBox title="Could not load this model" onRetry={reload} tall>{error.message}</StateBox></main>
  if (!data) return <main className="wf-page"><h1>Model Candidate Activation</h1><StateBox title="Loading the candidate…" /></main>

  const m = data.model, active = data.active, gate = data.gate.min_balanced_accuracy
  const name = label(m)
  const restore = m.can_restore
  const v = m.metrics.validation
  const c = m.metrics.confusion
  const trained = Boolean(m.version)
  const validated = m.status === 'Validated'
  const isActive = m.active || Boolean(result)

  async function activate() {
    setWorking(true)
    setFailure('')
    try {
      setResult(await api(`/models/${m.id}/${restore ? 'restore' : 'activate'}`, { method: 'POST' }))
      reload()
    } catch (problem) {
      setFailure(problem.message)
    } finally {
      setWorking(false)
    }
  }

  return <main className="wf-page">
    <h1>Model Candidate Activation · {name}</h1>
    <div className="ad-steps">
      <Step number={1} title="Snapshot" state={`✓ ${m.checkpoint}`} tone="done" />
      <Step number={2} title="Training" state={trained ? '✓ Done' : '✗ Not trained'} tone={trained ? 'done' : 'failed'} />
      <Step number={3} title="Validation" state={validated ? '✓ Validated' : `✗ ${m.status}`} tone={validated ? 'done' : 'failed'} />
      <Step number={4} title="Activation" state={isActive ? '✓ Active' : validated ? '○ Waiting' : '— Not possible'} tone={isActive ? 'done' : undefined} />
    </div>
    <p className="wf-info">ⓘ {isActive ? `${name} is the active model.` : `The current model (${active?.version ?? 'the base score, S_base'}) stays active until you ${restore ? 'restore' : 'activate'} ${name}. Activation checks the file hash, then re-scores the alerts.`}</p>
    {m.reason && !validated && <p className="ad-error">{m.reason}</p>}
    {failure && <p className="ad-error" role="alert">{failure}</p>}
    {result && <p className="ad-success" role="status">{result.model.version} is active. {result.summary.rose} alerts rose and {result.summary.fell} fell by 5 points or more; {result.summary.open_moved} of {result.summary.open_alerts} open alerts moved ({(result.summary.open_moved_share * 100).toFixed(1)}%). Analysts see the new order when they press Refresh.</p>}

    <div className="ad-grid-3">
      <section className="wf-card">
        <h2>Validation gate · {active ? `${active.version} vs ${name}` : name}</h2>
        <p className="wf-sub">Validation gate: balanced accuracy ≥ {two(gate)} (dashed line), both classes predicted, ≥ {data.gate.min_validation_per_class} labels per class</p>
        {active && <div className="wf-legend"><span><i style={{ background: '#93abc6' }} />{active.version} (active)</span><span><i style={{ background: '#3b6ea8' }} />{name} (candidate)</span></div>}
        <GateBars models={active ? [active, m] : [m]} gate={gate} />
        <Checks m={m} both={active ? ` (${active.version} and ${name})` : ''} />
      </section>
      <section className="wf-card">
        <h2>Confusion matrix · {name}</h2>
        <p className="wf-sub">Validation set: latest 20% of {m.checkpoint_labels} labels = {m.validation_labels ?? 0}</p>
        {c ? <>
          <div className="ad-matrix" role="table" aria-label="Confusion matrix, rows actual, columns predicted">
            <span className="axis" role="rowheader">Actual FP</span><span className="cell right" role="cell">{c.fp_fp}</span><span className="cell wrong" role="cell">{c.fp_ct}</span>
            <span className="axis" role="rowheader">Actual CT</span><span className="cell wrong" role="cell">{c.ct_fp}</span><span className="cell right" role="cell">{c.ct_ct}</span>
          </div>
          <p className="wf-muted" style={{ textAlign: 'center' }}>Predicted: FP | CT</p>
          <p style={{ margin: '6px 0 0', textAlign: 'center', fontWeight: 700, fontSize: 14 }}>Balanced acc. = ({c.fp_fp}/{c.fp_fp + c.fp_ct} + {c.ct_ct}/{c.ct_ct + c.ct_fp}) ÷ 2 = {two(m.metrics.balanced_accuracy)}</p>
        </> : <StateBox title="No validation result">This run has no validation set.</StateBox>}
      </section>
      <section className="wf-card">
        <h2>Checks</h2>
        <ul className="ad-checks">
          <li><strong className="ad-ok">✓ Snapshot of feedback</strong><span>{m.checkpoint_labels} eligible labels · cutoff {formatTime(m.cutoff)}</span></li>
          <li><strong className={trained ? 'ad-ok' : 'ad-bad'}>{trained ? '✓' : '✗'} Training</strong><span>{trained ? `depth ${m.metrics.depth ?? m.parameters.max_depth}, ${m.metrics.leaves} leaves` : m.reason}</span></li>
          <li><strong className={validated ? 'ad-ok' : 'ad-bad'}>{validated ? '✓' : '✗'} Validation</strong><span>balanced acc. {two(m.metrics.balanced_accuracy)} {m.metrics.balanced_accuracy >= gate ? '≥' : '<'} {two(gate)}{v ? ` · CT ${v.confirmed_threat} · FP ${v.false_positive}` : ''}</span></li>
          <li><strong className={m.integrity === 'OK' ? 'ad-ok' : 'ad-bad'}>{m.integrity === 'OK' ? '✓' : '✗'} Integrity check</strong><span>{m.integrity === 'OK' ? 'file hash matches' : m.integrity ?? 'no model file'}</span></li>
        </ul>
      </section>
    </div>

    <div className="ad-grid-1-1">
      <section className="wf-card">
        <h2>Predicted class distribution · {active ? `${active.version} vs ${name}` : name}</h2>
        <p className="wf-sub">Share of validation labels the model predicts as each class</p>
        <div className="wf-legend"><span><i style={{ background: '#3b6ea8' }} />Confirmed Threat</span><span><i style={{ background: '#c9d4e2' }} />False Positive</span></div>
        {[active, m].filter(Boolean).filter((x) => x.metrics.predicted).map((x) => {
          const p = x.metrics.predicted, total = p.confirmed_threat + p.false_positive || 1
          return <div className="ad-dist" key={x.id}><b>{x.version} ({total})</b><div>
            <span className="ct" style={{ width: `${(p.confirmed_threat / total) * 100}%` }}>CT {p.confirmed_threat}</span>
            <span className="fp" style={{ width: `${(p.false_positive / total) * 100}%` }}>FP {p.false_positive}</span>
          </div></div>
        })}
      </section>
      <p className="wf-info" style={{ alignSelf: 'start' }}>ⓘ {restore ? 'Restoring' : 'Activating'} {name} will re-score {data.rescore_alerts.toLocaleString()} alerts. Priorities in the Alert Queue change only when an analyst presses Refresh.</p>
    </div>
    <div className="wf-actions">
      <button type="button" className="wf-button" onClick={() => navigate('/admin/models')}>{isActive ? 'Back to Model Versions' : 'Cancel'}</button>
      {!isActive && <button type="button" className="wf-button primary" disabled={working || !validated} onClick={activate}>{working ? 'Checking hash…' : `${restore ? 'Restore' : 'Activate'} ${name}`}</button>}
    </div>
  </main>
}
