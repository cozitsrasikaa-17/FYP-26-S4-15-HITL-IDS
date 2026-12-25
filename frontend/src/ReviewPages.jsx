// Review Management for the Senior Analyst / SOC Lead: Conflicts and Adjudicate (wireframe 40), Assign Needs
// Investigation (41), Candidate Recurring Groups (42) and Flagged Feedback (39). B-FH-02, B-FH-03, C-AV-08, NFR-SEC-13.
import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api, formatTime, useApi } from './api.js'
import { HBars, StateBox } from './WireframeUI.jsx'
import './Admin.css'
import './Lead.css'

const utc = (iso) => (iso ? formatTime(iso, { timeZone: 'UTC', zone: false }) : '—')
const REASONS = {
  'Confirmed Threat': ['Confirmed malicious', 'Policy violation', 'Other'],
  'False Positive': ['Known scanner', 'Internal admin tool', 'Authorised test', 'Other'],
}
const SEVERITY = { 1: 'High', 2: 'Medium', 3: 'Low' }
const DOTS = { High: '●●●', Medium: '●●○', Low: '●○○' }

export function ReviewTabs({ current }) {
  const { data } = useApi('/review/summary')
  const tabs = [['conflicts', 'Conflicts', '/conflicts', data?.conflicts], ['ni', 'Needs Investigation', '/review/needs-investigation', data?.needs_investigation],
    ['groups', 'Candidate Groups', '/review/groups', data?.candidate_groups]]
  return <nav className="ld-tabs" aria-label="Review Management">
    {tabs.map(([id, label, to, n]) => <Link key={id} to={to} aria-current={current === id ? 'page' : undefined}>{label}{n != null ? ` (${n})` : ''}</Link>)}
  </nav>
}

function Message({ value }) {
  if (!value) return null
  return <p className={value.tone === 'error' ? 'ld-error' : 'ld-success'} role={value.tone === 'error' ? 'alert' : 'status'}>{value.text}</p>
}

// ---------------------------------------------------------------- Conflicts list and Adjudicate (wireframe 40)

export function ConflictsPage() {
  const navigate = useNavigate()
  const { data, error, reload } = useApi('/conflicts')
  return <main className="wf-page">
    <h1>Review Management – Conflicts</h1>
    <ReviewTabs current="conflicts" />
    <p className="wf-info">ⓘ A Conflicting alert is left out of learning until you save a deciding classification. Both earlier decisions are kept.</p>
    {error ? <StateBox title="Could not load conflicts" onRetry={reload} tall>{error.message}</StateBox>
      : !data ? <StateBox title="Loading conflicts…" />
      : <>
        <div className="wf-table-wrap"><table className="wf-table">
          <thead><tr><th>Alert</th><th>Signature</th><th>Decisions</th><th>Round</th><th>Waiting since</th><th /></tr></thead>
          <tbody>{data.open.length ? data.open.map((c) => <tr key={c.alert_id}>
            <td>#{c.alert_id}</td><td>{c.signature}</td>
            <td>{c.reviews.map((r) => `${r.analyst}: ${r.classification}`).join(' · ')}</td>
            <td>{c.round}</td><td>{utc(c.detected)}</td>
            <td><button type="button" className="wf-button" onClick={() => navigate(`/conflicts/${c.alert_id}`)}>Adjudicate ▸</button></td>
          </tr>) : <tr className="muted"><td colSpan={6}>No conflicts waiting. Conflicts appear when a round closes or two live reviews disagree.</td></tr>}</tbody>
        </table></div>
        {data.resolved.length > 0 && <>
          <h2 className="wf-section-title">Adjudicated</h2>
          <div className="wf-table-wrap"><table className="wf-table">
            <thead><tr><th>Alert</th><th>Signature</th><th>Deciding classification</th><th>By</th><th>Time (UTC)</th><th>Note</th></tr></thead>
            <tbody>{data.resolved.map((c) => <tr key={c.alert_id}><td><Link to={`/alerts/${c.alert_id}`}>#{c.alert_id}</Link></td><td>{c.signature}</td>
              <td>{c.resolution.classification}</td><td>{c.resolution.by}</td><td>{utc(c.resolution.time)}</td><td>{c.resolution.notes}</td></tr>)}</tbody>
          </table></div>
        </>}
      </>}
  </main>
}

function ReviewCard({ record, label }) {
  const tone = record.classification === 'Confirmed Threat' ? 'threat' : record.classification === 'False Positive' ? 'fp' : 'ni'
  return <section className="wf-card">
    <h2>{record.analyst} · {label}</h2>
    <p className="wf-sub">{utc(record.time)}{record.round !== 'Live' ? ` · round ${record.round}` : ''}</p>
    <span className={`ld-class ${tone}`}>{record.classification}</span>
    <dl className="ld-facts">
      <dt>Reason code</dt><dd>{record.reason_code}</dd>
      <dt>Confidence</dt><dd>{record.confidence ? `${DOTS[record.confidence]} ${record.confidence}` : '—'}</dd>
      <dt>Note</dt><dd>{record.notes || '—'}</dd>
    </dl>
  </section>
}

export function Adjudicate() {
  const { alertId } = useParams()
  const navigate = useNavigate()
  // Cancel and Save return to the page that opened this one (e.g. Analyst View); Conflicts by default.
  const location = useLocation()
  const back = location.state?.from ?? '/conflicts'
  const backLabel = location.state?.fromLabel ?? 'Conflicts'
  const detail = useApi(`/alerts/${alertId}`)
  const feedback = useApi(`/alerts/${alertId}/feedback`)
  const similar = useApi(`/alerts/${alertId}/similar`)
  const quality = useApi('/reports/round-quality')
  const [form, setForm] = useState({ classification: 'Confirmed Threat', reason_code: 'Confirmed malicious', notes: '' })
  const [message, setMessage] = useState(null)
  const [saving, setSaving] = useState(false)
  if (detail.error || feedback.error) return <main className="wf-page"><h1>Review Management – Adjudicate #{alertId}</h1><StateBox title="Could not load this alert" onRetry={() => { detail.reload(); feedback.reload() }} tall>{(detail.error ?? feedback.error).message}</StateBox></main>
  if (!detail.data || !feedback.data) return <main className="wf-page"><h1>Review Management – Adjudicate #{alertId}</h1><StateBox title="Loading…" /></main>
  const a = detail.data
  const info = feedback.data
  const latest = {}
  for (const r of [...info.items].reverse()) if (r.type !== 'Adjudication') latest[r.analyst] = r
  const reviews = Object.values(latest)
  const s = a.score
  const counts = similar.data?.counts
  const roundAgreement = quality.data?.agreement_by_round?.find((r) => r.round === reviews[0]?.round)

  async function save(event) {
    event.preventDefault()
    if (!form.notes.trim()) return setMessage({ tone: 'error', text: 'A note is required: explain the deciding classification.' })
    setSaving(true)
    setMessage(null)
    try {
      await api(`/alerts/${alertId}/feedback`, { method: 'POST', body: { ...form, confidence: 'High', adjudicate: true, status: 'Reviewed' } })
      navigate(back, { replace: true })
    } catch (failure) {
      setMessage({ tone: 'error', text: failure.message })
      setSaving(false)
    }
  }
  return <main className="wf-page">
    <h1>Review Management – Adjudicate #{a.id}</h1>
    <div className="ld-tabs-row">
      <ReviewTabs current="conflicts" />
      <Link className="ld-back-link" to={back}>← Back to {backLabel}</Link>
    </div>
    <section className="wf-card ld-alert-head">
      <div><h2>#{a.id} · {a.signature}</h2>
        <p className="wf-sub">{a.src_ip}{a.src_port != null ? `:${a.src_port}` : ''} → {a.dest_ip}{a.dest_port != null ? `:${a.dest_port}` : ''} · {utc(a.event_time)} · {reviews[0] ? `round ${reviews[0].round}` : ''} · priority {Math.round(s.effective)} (base {Math.round(s.s_base)})</p></div>
      <span className={`ld-sev s${a.severity}`}>{SEVERITY[a.severity]}</span>
      <span className="ld-tag-conflict">{info.conflicting ? 'Conflicting' : info.classification}</span>
    </section>
    {!info.can_adjudicate && <p className="ld-success">This alert is no longer Conflicting ({info.classification}). Nothing to adjudicate.</p>}
    <div className="ld-two">
      {reviews.slice(0, 2).map((r, i) => <ReviewCard key={r.id} record={r} label={i === 0 ? 'Original' : 'Independent review'} />)}
    </div>
    <div className="ld-two">
      <section className="wf-card">
        <h2>Context</h2>
        <p className="wf-sub">Similar alerts · same signature ID, source zone, protocol · previous {similar.data?.criteria.window_days ?? 7} days</p>
        {counts ? <HBars labelWidth={170} rows={[
          { label: 'Confirmed Threat', value: counts['Confirmed Threat'] },
          { label: 'False Positive', value: counts['False Positive'], tone: 'muted' },
          { label: 'Needs Investigation', value: counts['Needs Investigation'], tone: 'amber' },
          { label: 'Conflicting', value: counts.Conflicting, tone: 'red' }]} /> : <p className="wf-muted">Loading similar alerts…</p>}
        <p>Why this priority? {Math.round(s.s_base)} base {s.a_learned != null ? `${s.a_learned >= 0 ? '+' : '−'} ${Math.abs(s.a_learned)} learned` : '(no model)'} = {Math.round(s.s_final)}
          {s.leaf_support != null ? ` · leaf n = ${s.leaf_support}, p = ${s.p_threat}` : ''} · {s.override ? `override ${s.override.value}` : 'no override'}</p>
        {roundAgreement && <p>Agreement in round {roundAgreement.round}: {roundAgreement.agreement}%</p>}
        <p className="ld-warn">Until you decide, this alert is left out of learning.</p>
      </section>
      <form className="wf-card ld-form" onSubmit={save}>
        <h2>Your adjudication</h2>
        <fieldset><legend>Deciding classification</legend>
          {Object.keys(REASONS).map((c) => <label key={c}><input type="radio" name="decide" checked={form.classification === c} disabled={!info.can_adjudicate}
            onChange={() => setForm({ ...form, classification: c, reason_code: REASONS[c][0] })} /> {c}</label>)}
        </fieldset>
        <label htmlFor="adj-reason">Reason code</label>
        <select id="adj-reason" value={form.reason_code} disabled={!info.can_adjudicate} onChange={(e) => setForm({ ...form, reason_code: e.target.value })}>
          {REASONS[form.classification].map((r) => <option key={r}>{r}</option>)}
        </select>
        <label htmlFor="adj-note">Note (required)</label>
        <textarea id="adj-note" rows={3} value={form.notes} disabled={!info.can_adjudicate} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        <p className="wf-muted">Saved as an Adjudication by you. Both earlier decisions are kept, and this decision becomes the learning label.</p>
        <Message value={message} />
        <div className="wf-actions"><button type="button" className="wf-button" onClick={() => navigate(back)}>Cancel</button>
          <button type="submit" className="wf-button primary" disabled={saving || !info.can_adjudicate}>Save adjudication</button></div>
      </form>
    </div>
  </main>
}

// ---------------------------------------------------------------- Needs Investigation (wireframe 41)

export function NeedsInvestigation() {
  const { data, error, reload } = useApi('/review/needs-investigation')
  const [open, setOpen] = useState(null)
  const [message, setMessage] = useState(null)
  async function assign(alertId, analyst) {
    setOpen(null)
    try {
      await api(`/review/needs-investigation/${alertId}/assign`, { method: 'POST', body: { analyst } })
      setMessage({ tone: 'success', text: `#${alertId} assigned to ${analyst}. It is in their Assigned to me list and recorded in the Audit Log.` })
      reload()
    } catch (failure) {
      setMessage({ tone: 'error', text: failure.message })
    }
  }
  return <main className="wf-page">
    <h1>Review Management – Assign Needs Investigation</h1>
    <ReviewTabs current="ni" />
    <p className="wf-info">ⓘ Only active Security Analysts can be assigned. Assigned alerts appear in their Assigned to me list.</p>
    <Message value={message} />
    {error ? <StateBox title="Could not load Needs Investigation alerts" onRetry={reload} tall>{error.message}</StateBox>
      : !data ? <StateBox title="Loading…" />
      : <>
        <div className="wf-table-wrap"><table className="wf-table">
          <thead><tr><th>Alert</th><th>Signature</th><th>Classified by</th><th>Note</th><th>Age</th><th>Assigned to</th><th /></tr></thead>
          <tbody>{data.items.length ? data.items.map((r) => <tr key={r.alert_id}>
            <td><Link to={`/alerts/${r.alert_id}`}>#{r.alert_id}</Link></td><td>{r.signature}</td><td>{r.classified_by}</td>
            <td>{r.note || r.reason_code}</td><td>{r.age_days} d</td><td>{r.assigned_to ?? 'Unassigned'}</td>
            <td className="ld-menu-cell">
              <button type="button" className="wf-button" aria-expanded={open === r.alert_id} onClick={() => setOpen(open === r.alert_id ? null : r.alert_id)}>{r.assigned_to ? 'Reassign ▾' : 'Assign ▾'}</button>
              {open === r.alert_id && <ul className="ld-menu" role="menu">
                {data.analysts.map((a) => <li key={a.username}><button type="button" role="menuitem" disabled={a.username === r.assigned_to}
                  onClick={() => assign(r.alert_id, a.username)}><b>{a.username}</b><small>{a.assigned} assigned</small></button></li>)}
                {!data.analysts.length && <li className="wf-muted">No active Security Analyst.</li>}
              </ul>}
            </td>
          </tr>) : <tr className="muted"><td colSpan={7}>No open Needs Investigation alerts.</td></tr>}</tbody>
        </table></div>
        <div className="ld-two">
          <section className="wf-card"><h2>Open Needs Investigation by age</h2>
            <HBars labelWidth={110} rows={data.by_age.map((b) => ({ label: b.label, value: b.count, tone: b.label === 'over 5 days' ? 'red' : 'amber' }))} />
            <p className="wf-muted">Oldest first</p></section>
          <section className="wf-card"><h2>Workload · assigned and open</h2>
            <HBars labelWidth={110} rows={data.workload.map((w) => ({ label: w.label, value: w.count, tone: w.label === 'Unassigned' ? 'grey' : '' }))} /></section>
        </div>
      </>}
  </main>
}

// ---------------------------------------------------------------- Candidate Recurring Groups (wireframe 42)

export function CandidateGroups() {
  const { data, error, reload } = useApi('/review/groups')
  const [chosen, setChosen] = useState(null)
  const [decision, setDecision] = useState('')
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState(null)
  const group = data?.items.find((g) => g.pattern === chosen) ?? data?.items[0]
  async function save(event) {
    event.preventDefault()
    if (!decision) return setMessage({ tone: 'error', text: 'Choose Approve grouping or Reject.' })
    if (!reason.trim()) return setMessage({ tone: 'error', text: 'A reason is required.' })
    try {
      await api('/review/groups', { method: 'POST', body: { pattern: group.pattern, decision, reason } })
      setMessage({ tone: 'success', text: `${decision === 'Approved' ? 'Approved' : 'Rejected'}: ${group.pattern}. Recorded in the Audit Log.` })
      setDecision(''); setReason(''); reload()
    } catch (failure) {
      setMessage({ tone: 'error', text: failure.message })
    }
  }
  const rules = data?.rules
  return <main className="wf-page">
    <h1>Review Management – Candidate Recurring Groups</h1>
    <ReviewTabs current="groups" />
    <p className="wf-info">ⓘ Candidates: same signature ID, source zone and protocol · at least {rules?.min_alerts ?? 20} alerts · at least {rules?.min_fp_labels ?? 10} eligible labels across {rules?.min_checkpoints ?? 2} or more checkpoints · no Confirmed Threat · never high severity.</p>
    <Message value={message} />
    {error ? <StateBox title="Could not load candidate groups" onRetry={reload} tall>{error.message}</StateBox>
      : !data ? <StateBox title="Loading…" />
      : !data.items.length ? <StateBox title="No candidate groups">No recurring pattern meets the rules yet. Candidates need labels in at least two checkpoints.</StateBox>
      : <>
        <div className="wf-table-wrap"><table className="wf-table">
          <thead><tr><th>Pattern</th><th>Alerts</th><th>FP labels</th><th>Needs Investigation</th><th>Checkpoints</th><th>Status</th><th /></tr></thead>
          <tbody>{data.items.map((g) => <tr key={g.pattern} className={g.pattern === group.pattern ? 'ld-selected' : undefined}>
            <td>{g.pattern}</td><td>{g.alerts}</td><td>{g.fp_labels}</td><td>{g.needs_investigation}</td><td>{g.checkpoints}</td>
            <td><span className={`ld-status ${g.status.toLowerCase()}`}>{g.status}</span></td>
            <td><button type="button" className="wf-button" onClick={() => { setChosen(g.pattern); setMessage(null) }}>{g.status === 'Candidate' ? 'Review ▸' : 'View ▸'}</button></td>
          </tr>)}</tbody>
        </table></div>
        <div className="ld-two">
          <section className="wf-card"><h2>{group.pattern}</h2>
            <p className="wf-sub">False Positive labels and Needs Investigation decisions by checkpoint (cumulative)</p>
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={group.series.map((s) => ({ ...s, name: `${s.model ?? '—'} · ${s.checkpoint}` }))} margin={{ top: 20, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#eef0f2" /><XAxis dataKey="name" tickLine={false} fontSize={12} /><YAxis allowDecimals={false} tickLine={false} />
                <Tooltip /><Legend iconType="square" />
                <Bar dataKey="fp_labels" name="False Positive" fill="#3b6ea8" isAnimationActive={false}><LabelList dataKey="fp_labels" position="top" fontSize={11} /></Bar>
                <Bar dataKey="needs_investigation" name="Needs Investigation" fill="#e0a23a" isAnimationActive={false}><LabelList dataKey="needs_investigation" position="top" fontSize={11} /></Bar>
              </BarChart>
            </ResponsiveContainer>
          </section>
          {group.status === 'Candidate' ? <form className="wf-card ld-form" onSubmit={save}>
            <h2>Your decision</h2>
            <p className="wf-muted">Approving marks these {group.alerts} alerts as one recurring group. Every alert stays in the queue and can still be opened and reviewed.</p>
            <fieldset className="ld-inline"><label><input type="radio" name="g" checked={decision === 'Approved'} onChange={() => setDecision('Approved')} /> Approve grouping</label>
              <label><input type="radio" name="g" checked={decision === 'Rejected'} onChange={() => setDecision('Rejected')} /> Reject (not recommended again until a new eligible label is added)</label></fieldset>
            <label htmlFor="g-reason">Reason (required)</label>
            <textarea id="g-reason" rows={4} value={reason} onChange={(e) => setReason(e.target.value)} />
            <p className="wf-muted">Your decision, reason and time are recorded in the Audit Log.</p>
            <div className="wf-actions"><button type="button" className="wf-button" onClick={() => { setDecision(''); setReason('') }}>Cancel</button>
              <button type="submit" className="wf-button primary">Save decision</button></div>
          </form> : <section className="wf-card"><h2>Decision</h2>
            <p><b>{group.decision?.decision}</b> by {group.decision?.by}, {utc(group.decision?.time)}</p><p>{group.decision?.reason}</p></section>}
        </div>
      </>}
    {data?.recent?.length > 0 && <p className="wf-info">Recent decisions: {data.recent.map((d) => `${utc(d.time)} · ${d.by} ${d.decision.toLowerCase()} “${d.pattern}” · reason: ${d.reason}`).join(' — ')}</p>}
  </main>
}

// ---------------------------------------------------------------- Flagged Feedback (wireframe 39)

function FlagDetail({ id, onSaved }) {
  const { data, error } = useApi(`/review/flags/${id}`)
  const [decision, setDecision] = useState('')
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState(null)
  if (error) return <StateBox title="Could not load this flag">{error.message}</StateBox>
  if (!data) return <StateBox title="Loading…" />
  async function save(event) {
    event.preventDefault()
    if (!decision) return setMessage({ tone: 'error', text: 'Choose Clear the flag or Keep them excluded.' })
    if (!reason.trim()) return setMessage({ tone: 'error', text: 'A reason is required.' })
    try {
      await api(`/review/flags/${id}`, { method: 'POST', body: { decision, reason } })
      onSaved(`${data.code}: ${decision === 'Cleared' ? 'flag cleared, the records count for learning again' : 'records kept out of learning'}.`)
    } catch (failure) {
      setMessage({ tone: 'error', text: failure.message })
    }
  }
  const others = Object.entries(data.stats.same_round_others)
  return <div className="ld-two">
    <form className="wf-card ld-form" onSubmit={save}>
      <h2>{data.code} · {data.reviewer} · {data.rule_text.split(' ').slice(0, 6).join(' ')}</h2>
      <p className="wf-sub">Decisions per 10 minutes · dark = flagged records</p>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data.chart} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
          <XAxis dataKey="time" tickLine={false} fontSize={11} /><YAxis allowDecimals={false} tickLine={false} fontSize={11} /><Tooltip />
          <Bar dataKey="flagged" stackId="a" name="Flagged" fill="#c0392b" isAnimationActive={false} />
          <Bar dataKey="other" stackId="a" name="Other decisions" fill="#c9d0d8" isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
      <p>Flagged records: {data.alert_refs.join(' · ')}<br />{data.signatures.length ? `Signatures: ${data.signatures.join(', ')}` : ''}{data.rounds.length ? ` · reviewed in round ${data.rounds.join(', ')}` : ''}.</p>
      <p className="wf-muted">These {data.records} records are left out of {data.left_out_of.length ? `checkpoint ${data.left_out_of.join(', ')} and later checkpoints` : 'checkpoints'} until the flag is cleared, and stay visible in Feedback History.</p>
      {data.status === 'Open' ? <>
        <h3>Your decision</h3>
        <label className="ld-radio"><input type="radio" name="f" checked={decision === 'Cleared'} onChange={() => setDecision('Cleared')} /> Clear the flag: include these records in learning again</label>
        <label className="ld-radio"><input type="radio" name="f" checked={decision === 'Excluded'} onChange={() => setDecision('Excluded')} /> Keep them excluded from learning</label>
        <label htmlFor="f-reason">Reason (required)</label>
        <textarea id="f-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        <Message value={message} />
        <div className="wf-actions"><button type="button" className="wf-button" onClick={() => { setDecision(''); setReason('') }}>Cancel</button>
          <button type="submit" className="wf-button primary">Save decision</button></div>
      </> : <p><b>{data.status}</b> by {data.decision.by}, {utc(data.decision.time)}: {data.decision.reason}</p>}
    </form>
    <section className="wf-card ld-why">
      <h2>Why it was flagged</h2>
      <p>Rule: {data.rule_text}.</p>
      <p>{data.reviewer}, last 30 days:<br />· decisions saved: {data.stats.decisions_30d}<br />· high-severity alerts marked False Positive: {data.stats.high_severity_fp_30d}<br />
        · {data.pattern}{others.length ? <><br />· the other reviewers in the same round: {others.map(([u, n]) => `${u} ${n}`).join(', ')}</> : null}</p>
      <p className="wf-info">Your decision and reason are recorded in the Audit Log.</p>
    </section>
  </div>
}

export function FlaggedFeedback() {
  const { data, error, reload } = useApi('/review/flags')
  const [chosen, setChosen] = useState(null)
  const [message, setMessage] = useState(null)
  const selected = chosen ?? data?.items.find((f) => f.status === 'Open')?.id ?? data?.items[0]?.id
  return <main className="wf-page">
    <h1>Flagged Feedback</h1>
    <p className="wf-info">ⓘ Flagged feedback is left out of learning until you clear it.</p>
    <Message value={message} />
    {error ? <StateBox title="Could not load flagged feedback" onRetry={reload} tall>{error.message}</StateBox>
      : !data ? <StateBox title="Loading…" />
      : !data.items.length ? <StateBox title="No flagged feedback">Rules checked: {Object.values(data.rule_text).join(' · ')}.</StateBox>
      : <>
        <div className="wf-table-wrap"><table className="wf-table">
          <thead><tr><th>Flag</th><th>Reviewer</th><th>Unusual pattern</th><th>Records</th><th>Raised (UTC)</th><th>Status</th><th /></tr></thead>
          <tbody>{data.items.map((f) => <tr key={f.id} className={f.id === selected ? 'ld-selected' : undefined}>
            <td>{f.code}</td><td>{f.reviewer}</td><td>{f.pattern}</td><td>{f.records}</td><td>{utc(f.raised_at)}</td>
            <td><span className={`ld-status ${f.status === 'Open' ? 'candidate' : f.status === 'Cleared' ? 'approved' : 'rejected'}`}>{f.status}</span></td>
            <td><button type="button" className="wf-button" onClick={() => { setChosen(f.id); setMessage(null) }}>{f.status === 'Open' ? 'Review ▸' : 'View ▸'}</button></td>
          </tr>)}</tbody>
        </table></div>
        {selected && <FlagDetail key={selected} id={selected} onSaved={(text) => { setMessage({ tone: 'success', text }); reload() }} />}
      </>}
  </main>
}
