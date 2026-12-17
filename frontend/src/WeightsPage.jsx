// Scoring Weights (System Admin, wireframe 31, C-SC-02, P-10, PUM 4.13.1)
import { useState } from 'react'
import { api, formatTime, useApi } from './api.js'
import { StateBox } from './WireframeUI.jsx'
import './Admin.css'

const KEYS = ['severity', 'category', 'recurrence']
const LABELS = { severity: 'w1 Original severity', category: 'w2 Category weight', recurrence: 'w3 Recurrence' }
const SHORT = { severity: 'Original severity', category: 'Category weight', recurrence: 'Recurrence' }
const COLORS = { severity: '#3b6ea8', category: '#5d80a8', recurrence: '#93abc6' }
const two = (n) => Number(n).toFixed(2)

// Same arithmetic as the backend: each contribution is rounded to 0.1 before adding (scoring.baseline).
function sBase([sev, cat, rec], w) {
  const part = (weight, factor) => Math.round(100 * weight * factor * 10) / 10
  return part(w.severity, sev) + part(w.category, cat) + part(w.recurrence, rec)
}

function histogram(factors, w) {
  const bins = Array(10).fill(0)
  for (const f of factors) bins[Math.min(9, Math.floor(sBase(f, w) / 10))] += 1
  return bins
}

function problem(draft) {
  for (const key of KEYS) {
    const text = draft[key].trim()
    const value = Number(text)
    if (text === '' || Number.isNaN(value)) return `${LABELS[key]} must be a number between 0 and 1.`
    if (value < 0 || value > 1) return `${LABELS[key]} must be between 0 and 1 (it is ${text}).`
  }
  const total = KEYS.reduce((sum, key) => sum + Number(draft[key]), 0)
  if (Math.abs(total - 1) > 1e-6) return `The three weights must add up to 1.0; they add up to ${Number(total.toFixed(4))}.`
  return null
}

function Distribution({ factors, saved, draft, savedLabel }) {
  const bars = histogram(factors, saved)
  const line = draft ? histogram(factors, draft) : null
  const top = Math.max(1, ...bars, ...(line ?? []))
  const W = 760, H = 210, left = 40, bottom = 22, plotW = W - left - 8, plotH = H - bottom - 10
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(top * t))
  const x = (i) => left + (plotW / 10) * i
  const y = (v) => 10 + plotH - (v / top) * plotH
  return <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`S_base distribution of the last import: ${bars.join(', ')} alerts per 10-point band under ${savedLabel}${line ? `; preview ${line.join(', ')}` : ''}`}>
    {ticks.map((t) => <g key={t}>
      <line x1={left} x2={W - 8} y1={y(t)} y2={y(t)} stroke="#d5d9dd" strokeDasharray="4 4" />
      <text x={left - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#555">{t}</text>
    </g>)}
    {bars.map((v, i) => <rect key={i} x={x(i) + 1} y={y(v)} width={plotW / 10 - 2} height={Math.max(0, 10 + plotH - y(v))} fill="#3b6ea8"><title>{`${i * 10}–${i * 10 + 9}: ${v} alerts (saved)${line ? ` · ${line[i]} (preview)` : ''}`}</title></rect>)}
    {line && line.map((v, i) => <line key={i} x1={x(i) + 2} x2={x(i + 1) - 2} y1={y(v)} y2={y(v)} stroke="#111" strokeWidth="3" />)}
    {bars.map((_, i) => <text key={i} x={x(i) + plotW / 20} y={H - 6} textAnchor="middle" fontSize="11" fill="#555">{i * 10}</text>)}
  </svg>
}

export function ScoringWeights() {
  const { data, error, reload } = useApi('/weights')
  const [draft, setDraft] = useState(null)
  const [message, setMessage] = useState(null)
  const [saving, setSaving] = useState(false)
  if (error) return <main className="wf-page"><h1>Scoring Weights</h1><StateBox title="Could not load the scoring weights" onRetry={reload} tall>{error.message}</StateBox></main>
  if (!data) return <main className="wf-page"><h1>Scoring Weights</h1><StateBox title="Loading scoring weights…" /></main>

  const saved = data.current
  const values = draft ?? Object.fromEntries(KEYS.map((key) => [key, two(saved[key])]))
  const invalid = problem(values)
  const preview = invalid ? null : Object.fromEntries(KEYS.map((key) => [key, Number(values[key])]))
  const changed = preview && KEYS.some((key) => Math.abs(preview[key] - saved[key]) > 1e-9)
  const shown = preview ?? saved
  const total = KEYS.reduce((sum, key) => sum + (Number(values[key]) || 0), 0)
  const last = data.last_import

  async function save() {
    setMessage(null)
    if (invalid) return setMessage({ tone: 'error', text: invalid })
    setSaving(true)
    try {
      const result = await api('/weights', { method: 'POST', body: { ...preview, version: saved.version } })
      setDraft(null)
      setMessage({ tone: 'success', text: `Saved as ${result.version}. It applies to alerts imported from now on; alerts already imported keep their S_base and weights version.` })
      reload()
    } catch (failure) {
      setMessage({ tone: 'error', text: failure.message })
    } finally {
      setSaving(false)
    }
  }

  return <main className="wf-page">
    <h1>Scoring Weights</h1>
    <p className="wf-info">ⓘ S_base = 100 × (w1 · mapped severity + w2 · category weight + w3 · recurrence). Each weight is between 0 and 1 and together they add up to 1.0. A change is saved as a new version and applies only to newly imported alerts.</p>
    {data.frozen && <p className="ad-lock">🔒 The evaluation configuration is frozen. The weights cannot be changed until the evaluation is complete.</p>}
    <form className="ad-weights" onSubmit={(event) => { event.preventDefault(); save() }}>
      {KEYS.map((key) => <label key={key}>{LABELS[key]} (saved {two(saved[key])})
        <input inputMode="decimal" value={values[key]} disabled={data.frozen || saving} aria-invalid={Boolean(invalid && invalid.startsWith(LABELS[key]))}
          onChange={(event) => { setMessage(null); setDraft({ ...values, [key]: event.target.value }) }} />
      </label>)}
      <div className="wf-actions">
        <button type="button" className="wf-button" disabled={data.frozen || saving || !draft} onClick={() => { setDraft(null); setMessage(null) }}>Reset</button>
        <button type="submit" className="wf-button primary" disabled={data.frozen || saving || !changed}>{saving ? 'Saving…' : 'Save'}</button>
      </div>
    </form>
    {invalid && draft && <p className="ad-error" role="alert">⚠ {invalid}</p>}
    {message && <p className={message.tone === 'error' ? 'ad-error' : 'ad-success'} role={message.tone === 'error' ? 'alert' : 'status'}>{message.text}</p>}

    <div className="ad-grid-2-3">
      <section className="wf-card" aria-labelledby="split-title">
        <h2 id="split-title">Weight split ({changed ? 'preview' : 'saved'})</h2>
        <p className="wf-sub">{KEYS.map((key) => two(Number(values[key]) || 0)).join(' + ')} = {total.toFixed(2)} {invalid ? <span className="ad-bad">✗</span> : <span className="ad-ok">✓</span>}</p>
        <div className="adm-split" aria-hidden="true">{KEYS.map((key) => <span key={key} style={{ width: `${shown[key] * 100}%`, background: COLORS[key] }} />)}</div>
        <ul className="ad-dots">{KEYS.map((key) => <li key={key}><i style={{ background: COLORS[key] }} />{SHORT[key]} {two(shown[key])}</li>)}</ul>
      </section>
      <section className="wf-card" aria-labelledby="dist-title">
        <h2 id="dist-title">Baseline score distribution · last import</h2>
        {last ? <>
          <p className="wf-sub">Bars = saved weights {saved.version} (effective {formatTime(saved.created_at)}) · {changed ? 'dark line = unsaved preview' : 'change a weight to see the preview line'} · import #{last.id} {last.file_name}, {last.alerts.toLocaleString()} alerts (scored with {last.weights_version})</p>
          <Distribution factors={last.factors} saved={saved} draft={changed ? preview : null} savedLabel={saved.version} />
        </> : <StateBox title="No import yet">The distribution appears after the first EVE import.</StateBox>}
      </section>
    </div>

    <h2 className="wf-section-title">Version history</h2>
    <div className="wf-table-wrap"><table className="wf-table">
      <thead><tr><th>Version</th><th>Saved by</th><th>Time</th><th>w1 / w2 / w3</th><th>Applies to</th></tr></thead>
      <tbody>{data.versions.map((v, index) => <tr key={v.version}>
        <td>{v.version}{v.current ? ' (current)' : ''}</td><td>{v.created_by}</td><td>{formatTime(v.created_at)}</td>
        <td>{two(v.severity)} / {two(v.category)} / {two(v.recurrence)}</td>
        <td>{v.current ? 'Alerts imported after this time' : index === data.versions.length - 1 && v.created_by === 'System' ? 'Initial weights (params.yaml)' : 'Earlier imports'} · {v.alerts.toLocaleString()} alerts</td>
      </tr>)}</tbody>
    </table></div>
  </main>
}
