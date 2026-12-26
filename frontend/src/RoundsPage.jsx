import { useState } from 'react'
import { api, formatDayShort, formatTime, useApi } from './api.js'
import { HBars, StateBox } from './WireframeUI.jsx'
import { Button, DataTable, Field, Modal, Notice } from './WorkspaceUI.jsx'
import './Admin.css'

const reasonLabel = {
  open_round_decisions: 'decisions in an open round', needs_investigation: 'Needs Investigation', conflicting: 'unadjudicated conflicts',
  batch_B0: 'B0 alerts', batch_B5: 'B5 alerts', batch_none: 'alerts outside any batch',
}
const shortDay = (iso) => (iso ? formatDayShort(iso.slice(0, 10)) : '')

function CsvImport({ round, close }) {
  const [file, setFile] = useState(null)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  async function upload(event) {
    event.preventDefault()
    if (!file) return
    setWorking(true)
    setError('')
    const form = new FormData()
    form.append('file', file)
    try {
      setResult(await api(`/rounds/${round.id}/feedback-csv`, { method: 'POST', form }))
    } catch (failure) {
      setError(failure.message)
    } finally {
      setWorking(false)
    }
  }
  return <Modal title={`Import decisions for ${round.label} (batch ${round.batch})`} wide onClose={() => close(Boolean(result))}
    description="Each row becomes an attributed, simulated decision, exactly as if the analyst saved it in the review panel. Rows with a problem are listed and skipped.">
    {!result ? <form className="workspace-form" onSubmit={upload}>
      <Field label="Decisions CSV" hint="Columns: analyst, classification, reason_code, confidence, notes, optional status (Unreviewed, In Review or Reviewed), and alert_id (from the template) or flow_id + signature_id + timestamp">
        <input type="file" accept=".csv,text/csv" onChange={(event) => setFile(event.target.files[0] ?? null)} />
      </Field>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="workspace-actions">
        <Button kind="primary" type="submit" disabled={!file || working}>{working ? 'Importing…' : 'Import'}</Button>
        <a className="workspace-link" href={`/api/rounds/${round.id}/template.csv`}>Download the template</a>
      </div>
    </form> : <div className="workspace-stack">
      <Notice tone={result.rejected_count ? 'warning' : 'success'}>
        {result.imported} decisions imported · {result.rejected_count} rejected · {result.blank_rows} blank rows skipped.
      </Notice>
      {result.rejected_count > 0 && <DataTable caption="Rejected rows" rows={result.rejected.map((row) => ({ ...row, id: row.line }))} columns={[
        { key: 'line', label: 'Line' }, { key: 'reason', label: 'Reason' },
        { key: 'content', label: 'Row', render: (row) => <code className="workspace-code-cell">{row.content}</code> },
      ]} />}
      <div className="workspace-actions"><Button kind="primary" onClick={() => close(true)}>Done</Button></div>
    </div>}
  </Modal>
}

export function ReviewRounds() {
  const rounds = useApi('/rounds')
  const checkpoints = useApi('/checkpoints')
  const [selected, setSelected] = useState(null)
  const [splitting, setSplitting] = useState(false)
  const [creating, setCreating] = useState(false)
  const [batch, setBatch] = useState('')
  const [closing, setClosing] = useState(null)
  const [importing, setImporting] = useState(null)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')

  if (rounds.error) return <main className="wf-page"><h1>Review Rounds and Checkpoints</h1><StateBox title="Could not load review rounds" onRetry={rounds.reload} tall>{rounds.error.message}</StateBox></main>
  if (!rounds.data) return <main className="wf-page"><h1>Review Rounds and Checkpoints</h1><StateBox title="Loading review rounds…" /></main>

  const byId = Object.fromEntries(rounds.data.items.map((r) => [r.id, r]))
  const share = Math.round(rounds.data.double_review_share * 100)
  const free = rounds.data.batches.filter((b) => !b.round_id && !b.holdout)
  const current = byId[selected] ?? [...rounds.data.items].reverse().find((r) => r.status === 'Open') ?? rounds.data.items.at(-1)
  const anyOpen = rounds.data.items.some((r) => r.status === 'Open')
  const cps = checkpoints.data?.items ?? []
  const minimum = checkpoints.data?.minimum_labels ?? 60
  const latest = cps[0]
  const waiting = checkpoints.data?.now_excluded ?? {}

  async function run(action, text) {
    setFailure('')
    setMessage('')
    try {
      const row = await action()
      setMessage(text(row))
      setBatch('')
      setCreating(false)
      rounds.reload()
      checkpoints.reload()
      return row
    } catch (problem) {
      setFailure(problem.message)
      return null
    }
  }

  const canSplit = rounds.data.unbatched_alerts === 0 && rounds.data.items.length === 2 &&
    rounds.data.items.every(r => r.status === 'Open') &&
    rounds.data.batches.every(b => b.alerts === (['B0', 'B1'].includes(b.batch) ? 5000 : 0))

  async function splitPilot() {
    if (!window.confirm('Move 7,000 unreviewed alerts to B2–B5? Existing decisions stay in B0 and B1. Replace old reviewer CSV templates after this change.')) return
    setSplitting(true)
    try {
      await run(() => api('/rounds/split-pilot', { method: 'POST', body: {} }),
        () => '10,000 alerts across six batches. Download fresh review templates before continuing.')
    } finally {
      setSplitting(false)
    }
  }

  function statusText(b, r) {
    if (b.holdout) return 'Reserved for final evaluation · never reviewed'
    if (!r) return b.alerts ? 'No round yet' : 'No alerts imported yet'
    if (r.status === 'Open') return `Open since ${shortDay(r.opened_at)} · blind`
    const waiting = r.open_conflicts ? ` · ${r.open_conflicts} conflict${r.open_conflicts === 1 ? '' : 's'} still need${r.open_conflicts === 1 ? 's' : ''} adjudication` : ''
    return `Closed ${shortDay(r.closed_at)}${b.batch === 'B0' ? ' · calibration only, not used for learning' : ''}${waiting}`
  }

  const checkpointRows = [...cps].reverse().map((c) => {
    const validated = c.runs.find((m) => m.status === 'Validated')
    const activeRun = c.runs.find((m) => m.active)
    const name = activeRun ? `${activeRun.version} (active)` : validated ? validated.version : c.runs.length ? 'run' : c.version
    return { key: c.id, label: `${shortDay(c.cutoff)} · ${name}`, value: c.labels, tone: activeRun ? '' : validated ? 'light' : 'grey' }
  })
  const leftOut = Object.entries(latest?.excluded ?? {}).filter(([, n]) => n).map(([k, n]) => `${n} ${reasonLabel[k] ?? k}`).join(', ')

  return <main className="wf-page">
    <div className="wf-head"><h1>Review Rounds and Checkpoints</h1><span className="wf-spacer" />
      <button type="button" className="wf-button" disabled={!free.length} onClick={() => setCreating(true)}>+ New round</button></div>
    <p className="wf-info">ⓘ One batch per round · {share}% double-reviewed · decisions stay hidden until the round closes.</p>
    {message && <p className="ad-success" role="status">{message}</p>}
    {failure && <p className="ad-error" role="alert">{failure}</p>}
    {canSplit && <section className="wf-card">
      <h2>Split the 10,000 existing alerts</h2>
      <p>B0 and B5 will each have 1,000 alerts. B1 through B4 will each have 2,000.
        B5 is reserved for evaluation. These alerts were previously available in the queue.</p>
      <p>Pause reviews first. This saves the original assignments and keeps existing decisions.
        After the split, replace old CSV templates and open new rounds separately.</p>
      <button type="button" className="wf-button" disabled={splitting} onClick={splitPilot}>
        {splitting ? 'Saving…' : 'Split into six batches'}
      </button>
    </section>}
    {creating && <section className="wf-card">
      <h2>New round</h2>
      <p className="wf-sub">{share}% of the batch is picked at random for independent double review and the seed is recorded. Decisions are labelled Simulated and stay hidden from other reviewers until the round closes.</p>
      <form className="wf-filters" onSubmit={(event) => {
        event.preventDefault()
        if (batch) run(() => api('/rounds', { method: 'POST', body: { batch } }), (r) => `Round ${r.label} is open for batch ${r.batch}: ${r.alerts} alerts, ${r.sample_size} picked for double review (seed ${r.sample_seed}).`).then((r) => r && setSelected(r.id))
      }}>
        <select aria-label="Batch" value={batch} onChange={(event) => setBatch(event.target.value)}>
          <option value="">Choose batch</option>
          {free.map((b) => <option key={b.batch} value={b.batch} disabled={!b.alerts}>{b.batch}{b.batch === 'B0' ? ' · pilot' : ''} · {b.alerts ? `${b.alerts} alerts` : 'no alerts imported'}</option>)}
        </select>
        <button type="submit" className="wf-button primary" disabled={!batch}>Open round</button>
        <button type="button" className="wf-button" onClick={() => setCreating(false)}>Cancel</button>
      </form>
    </section>}

    <div className="wf-table-wrap"><table className="wf-table">
      <thead><tr><th>Round</th><th>Batch</th><th>Alerts</th><th>Selected for double review</th><th>Progress</th><th>Status</th></tr></thead>
      <tbody>{rounds.data.batches.map((b) => {
        const r = byId[b.round_id]
        const pick = () => r && setSelected(r.id)
        return <tr key={b.batch} className={`${r ? 'clickable' : ''} ${r && current?.id === r.id ? 'ad-selected' : ''}`} tabIndex={r ? 0 : undefined}
          onClick={pick} onKeyDown={(event) => { if (event.key === 'Enter') pick() }}>
          <td>{b.holdout ? 'Holdout' : r ? `${r.label}${b.batch === 'B0' ? ' · pilot' : ''}` : '—'}</td>
          <td>{b.batch}</td><td>{b.alerts}</td>
          <td>{r ? `${r.sample_size} (${Math.round(r.sample_share * 100)}%)` : '—'}</td>
          <td>{r ? <div className="ad-progress"><span><i style={{ width: `${r.alerts ? (r.reviewed_alerts / r.alerts) * 100 : 0}%` }} /></span><small>{r.reviewed_alerts}/{r.alerts}</small></div>
            : <span className="wf-muted">not reviewed</span>}</td>
          <td>{statusText(b, r)}</td>
        </tr>
      })}</tbody>
    </table></div>
    <p className="wf-muted">{free.length ? `Batches without a round: ${free.map((b) => b.batch).join(', ')}.` : 'No batch left for a new round: B0–B4 have rounds and B5 is the holdout.'}
      {rounds.data.unbatched_alerts > 0 && ` ${rounds.data.unbatched_alerts} alerts were imported before batches were required; they are in no round and never train.`}</p>

    <div className="ad-grid-1-1">
      <section className="wf-card">
        {current ? <>
          <h2>Round {current.label} · details</h2>
          <dl className="ad-facts">
            <dt>Opened · closed</dt><dd>{formatTime(current.opened_at)} · {current.closed_at ? `${formatTime(current.closed_at)} by ${current.closed_by}` : 'still open'}</dd>
            <dt>Reviewers</dt><dd>{current.reviewers.length ? current.reviewers.map((r) => r.username).join(' · ') : 'no decisions yet'}</dd>
            <dt>Double-review sample</dt><dd>{current.double_reviewed} of {current.sample_size} completed · random seed {current.sample_seed ?? '—'}</dd>
            <dt>Review workload</dt><dd>{current.alerts} first reviews + {current.sample_size} independent second reviews = {current.alerts + current.sample_size} planned decisions</dd>
            <dt>Decisions</dt><dd>{current.decisions} · {current.simulated === current.decisions ? 'labelled simulated' : `${current.simulated} labelled simulated`}, round {current.label}</dd>
            <dt>After closing</dt><dd>{current.status === 'Open' ? 'Round still open' : `${current.late_refused} late decision${current.late_refused === 1 ? '' : 's'} refused and recorded`}</dd>
          </dl>
          <h3 className="wf-section-title" style={{ fontSize: 15 }}>Decisions per reviewer · {current.label}</h3>
          {current.reviewers.length ? <HBars labelWidth={120} rows={current.reviewers.map((r) => ({ key: r.username, label: `${r.username}${r.deactivated ? ' (deactivated)' : ''}`, value: r.decisions, tone: r.deactivated ? 'muted' : '' }))} />
            : <p className="wf-muted">No decisions saved in this round yet.</p>}
          <div className="ad-checkpoint-actions">
            <a className="workspace-link" href={`/api/rounds/${current.id}/template.csv`}>Download template CSV</a>
            {current.status === 'Open' && <button type="button" className="wf-button" onClick={() => setImporting(current)}>Import decisions…</button>}
            {current.status === 'Open' ? <button type="button" className="wf-button" onClick={() => setClosing(current)}>Close round…</button> : <span className="wf-muted">Closed rounds are never reopened.</span>}
          </div>
        </> : <StateBox title="No rounds yet">Import a batch on Data Import, then press + New round.</StateBox>}
      </section>

      <section className="wf-card">
        <h2>Checkpoints (feedback snapshots)</h2>
        <p className="wf-sub">Eligible labels at each cutoff · grey = run did not give a validated model</p>
        {checkpointRows.length ? <HBars labelWidth={150} rows={checkpointRows} max={Math.max(minimum * 1.2, ...checkpointRows.map((r) => r.value))} gate={minimum} gateLabel={`${minimum} minimum`} />
          : <p className="wf-muted">No checkpoints yet. Close a round, then create one.</p>}
        {latest && <p className="wf-muted" style={{ marginTop: 8 }}>Latest: cutoff {formatTime(latest.cutoff)} · CT {latest.confirmed_threat} · FP {latest.false_positive}. {leftOut ? `Left out: ${leftOut}.` : 'Nothing left out.'}</p>}
        <p className="wf-muted" style={{ marginTop: 8 }}>Create checkpoint saves the eligible labels and trains a candidate model on them. Activate it on Model Versions.</p>
        {anyOpen && <p className="wf-muted ad-warn">A round is open. Its decisions are not eligible until it closes.</p>}
        <div className="ad-checkpoint-actions">
          <button type="button" className="wf-button" onClick={() => run(() => api('/checkpoints', { method: 'POST' }),
            (c) => `Checkpoint ${c.version}: ${c.labels} eligible labels (${c.confirmed_threat} Confirmed Threat, ${c.false_positive} False Positive). ${c.model.version
              ? `Candidate ${c.model.version} trained: ${c.model.status}.${c.model.status === 'Validated' ? ' Open it on Model Versions to activate it.' : ''}`
              : `No model trained: ${c.model.reason}`} The active model does not change until you activate a candidate.`)}>Create checkpoint</button>
          {waiting.conflicting > 0 && <span className="wf-muted">Tip: adjudicate the {waiting.conflicting} open conflict{waiting.conflicting === 1 ? '' : 's'} first</span>}
        </div>
      </section>
    </div>

    {importing && <CsvImport round={importing} close={(changed) => { setImporting(null); if (changed) { rounds.reload(); checkpoints.reload() } }} />}
    {closing && <Modal title={`Close round ${closing.label}?`} onClose={() => setClosing(null)}
      description="Reviews in this batch stop immediately, and closed rounds cannot be reopened. Later decisions are refused and recorded. Other reviewers' decisions and conflict flags become visible.">
      <div className="workspace-actions">
        <Button kind="danger" onClick={() => { const row = closing; setClosing(null); run(() => api(`/rounds/${row.id}/close`, { method: 'POST' }), (r) => `Round ${r.label} is closed. Its decisions can now go into a checkpoint.`) }}>Close round</Button>
        <Button onClick={() => setClosing(null)}>Cancel</Button>
      </div>
    </Modal>}
  </main>
}
