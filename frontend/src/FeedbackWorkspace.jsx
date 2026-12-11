import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Badge, Button, Check, DataTable, EmptyState, Facts, Field, Modal, Notice, Pagination, Panel, SelectField, WorkspacePage } from './WorkspaceUI.jsx'
import { classifications, classificationTone, displayDate, isInDateRange, nowIso, reasonsByClassification, simulatedFeedback, statusHistory, timestamp } from './workspaceDemo.js'
import DailyBreakdown from './DailyBreakdown.jsx'
import { classificationSeries, groupByDay } from './dailyBreakdown.js'

const all = (label) => ({ value: '', label })
const emptyFilter = { classification: '', analyst: '', round: '', from: '', to: '', revisions: true }
const historyPreviews = {
  'Saved history': { alert: 'A-10102' },
  'No previous decisions': { alert: 'A-10255' },
  'Load failed': { alert: 'A-10102', mode: 'error' },
  'Simulated record': { alert: simulatedFeedback.alert, records: [simulatedFeedback] },
}
const activeAnalysts = (users) => users.filter(({ status, role }) => status === 'Active' && role === 'analyst').map(({ name }) => name)

function DateFields({ values, onChange }) {
  return <>
    <Field label="From"><input type="date" value={values.from} max={values.to || undefined} onChange={(event) => onChange('from', event.target.value)} /></Field>
    <Field label="To"><input type="date" value={values.to} min={values.from || undefined} onChange={(event) => onChange('to', event.target.value)} /></Field>
  </>
}

function StatusBadge({ value }) {
  const tone = value === 'Reviewed' ? 'success' : value === 'In Review' ? 'blue' : 'neutral'
  return value === '—' ? value : <Badge tone={tone}>{value}</Badge>
}

function ReviewBadge({ value }) {
  return <Badge tone={classificationTone[value]}>{value}</Badge>
}

function AlertCell({ alert, signature, onClick }) {
  return <>{onClick ? <button type="button" className="workspace-text-button" onClick={onClick}>{alert}</button> : alert}{signature && <small>{signature}</small>}</>
}

function FeedbackDialog({ alert, records, initialMode, close, timezone }) {
  const [mode, setMode] = useState(initialMode)
  return (
    <Modal title={`Feedback history · ${alert}`} onClose={close}>
      {mode === 'error' ? (
        <EmptyState title="Could not load feedback history" error action={<Button onClick={() => setMode('ready')}>Try again</Button>}>Try again to load the full history.</EmptyState>
      ) : records.length ? (
        <div className="workspace-stack">{records.map((row) => <Panel key={row.id} title={row.analyst} description={displayDate(row.time, timezone)}
          action={<Badge tone="violet">Simulated · {row.round}</Badge>}>
          <Facts items={[
            ['Classification', <ReviewBadge key="classification" value={row.classification} />], ['Reason code', row.reason],
            ['Analyst confidence', row.confidence], ['Type', row.type], ['Notes', row.note],
          ]} />
        </Panel>)}</div>
      ) : <EmptyState title="No previous decisions">This alert has no saved feedback yet.</EmptyState>}
    </Modal>
  )
}

export function FeedbackHistory({ data, actor }) {
  const [params] = useSearchParams()
  const [draft, setDraft] = useState({ ...emptyFilter, analyst: params.get('analyst') ?? '' })
  const [filters, setFilters] = useState(draft)
  const [conflicting, setConflicting] = useState(false)
  const [page, setPage] = useState(1)
  const [detail, setDetail] = useState(null)
  const [preview, setPreview] = useState('Saved history')
  const blind = new Set(data.rounds.filter(({ status }) => status === 'Open').map(({ id }) => id))
  const visible = data.feedback.filter((row) => !blind.has(row.round) || row.analyst === actor.name)
    .sort((left, right) => timestamp(right.time) - timestamp(left.time))
  const filterRounds = new Set([
    ...data.rounds.filter(({ id }) => id !== 'B5').map(({ id }) => id),
    ...visible.map(({ round }) => round).filter((round) => round !== 'B5'),
  ])
  const conflicts = new Set(data.conflicts.filter((row) => !blind.has(row.round) && !row.resolution).map(({ id }) => id))
  const matches = visible.filter((row) =>
    (!filters.classification || row.classification === filters.classification) &&
    (!filters.analyst || row.analyst === filters.analyst) &&
    (!filters.round || row.round === filters.round) &&
    (filters.revisions || !row.type.startsWith('Revision')) &&
    (!conflicting || conflicts.has(row.alert)) &&
    isInDateRange(row.time, filters),
  )
  const update = (key, value) => setDraft((current) => ({ ...current, [key]: value }))
  const size = data.preferences.rows
  const currentPage = Math.min(page, Math.max(1, Math.ceil(matches.length / size)))

  function reset() {
    setDraft(emptyFilter)
    setFilters(emptyFilter)
    setConflicting(false)
    setPage(1)
  }

  return (
    <WorkspacePage title="Feedback History" description="Every decision and revision with its analyst and save time."
      actions={<><SelectField label="History preview" value={preview} onChange={setPreview} options={Object.keys(historyPreviews)} /><Button onClick={() => setDetail(historyPreviews[preview])}>Open history</Button></>}>
      {matches.length > 0 && <Panel title="Decisions per day" description="Counts visible decisions and revisions that match the filters.">
        <DailyBreakdown data={groupByDay(matches, 'classification', classifications)} series={classificationSeries} />
      </Panel>}
      <form className="workspace-filters" onSubmit={(event) => { event.preventDefault(); setFilters(draft); setPage(1) }}>
        <SelectField label="Classification" options={[all('All classifications'), ...classifications]} value={draft.classification} onChange={(value) => update('classification', value)} />
        <SelectField label="Analyst" options={[all('All analysts'), ...new Set(visible.map(({ analyst }) => analyst))]} value={draft.analyst} onChange={(value) => update('analyst', value)} />
        <SelectField label="Round" options={[all('All rounds'), ...filterRounds]} value={draft.round} onChange={(value) => update('round', value)} />
        <DateFields values={draft} onChange={update} />
        <Check checked={draft.revisions} onChange={(value) => update('revisions', value)}>Show revisions</Check>
        <Button type="submit" kind="primary">Apply</Button>
      </form>
      <Panel title="Analyst decisions & revision history" action={<Check checked={conflicting} onChange={(value) => { setConflicting(value); setPage(1) }}>Conflicting only</Check>}>
        {matches.length ? <DataTable caption="Visible feedback records" rows={matches.slice((currentPage - 1) * size, currentPage * size)} columns={[
          { key: 'time', label: 'Time', render: (row) => displayDate(row.time, data.preferences.timezone) },
          { key: 'alert', label: 'Alert', render: (row) => <><AlertCell alert={row.alert} signature={row.signature} onClick={() => setDetail({ alert: row.alert })} />{conflicts.has(row.alert) && <Badge tone="danger">Conflicting</Badge>}</> },
          { key: 'analyst', label: 'Analyst & round', render: (row) => <>{row.analyst}<small>{row.round} · simulated</small></> },
          { key: 'classification', label: 'Classification', render: (row) => <ReviewBadge value={row.classification} /> },
          { key: 'reason', label: 'Reason code' }, { key: 'confidence', label: 'Analyst confidence' },
          { key: 'type', label: 'Type', render: (row) => <Badge tone={row.type.startsWith('Revision') ? 'blue' : 'neutral'}>{row.type}</Badge> },
          { key: 'note', label: 'Notes' },
        ]} /> : <EmptyState title="No feedback found" action={<Button onClick={reset}>Clear filters</Button>}>No visible records match the current filters.</EmptyState>}
        <Pagination page={currentPage} total={matches.length} size={size} onChange={setPage} />
        {blind.size > 0 && <p className="workspace-muted">Other reviewers’ {Array.from(blind).join(', ')} decisions stay hidden until their rounds close.</p>}
      </Panel>
      {detail && <FeedbackDialog alert={detail.alert} records={detail.records ?? visible.filter(({ alert }) => alert === detail.alert)} initialMode={detail.mode} timezone={data.preferences.timezone} close={() => setDetail(null)} />}
    </WorkspacePage>
  )
}

export function StatusHistory({ data }) {
  const [draft, setDraft] = useState(emptyFilter)
  const [filters, setFilters] = useState(emptyFilter)
  const rows = statusHistory.filter((row) => (!filters.analyst || row.analyst === filters.analyst) && isInDateRange(row.time, filters))
  const update = (key, value) => setDraft((current) => ({ ...current, [key]: value }))
  return (
    <WorkspacePage title="Status History" description="Read-only history of changes to alert review status.">
      <form className="workspace-filters" onSubmit={(event) => { event.preventDefault(); setFilters(draft) }}>
        <SelectField label="Changed by" options={[all('All analysts'), ...new Set(statusHistory.map(({ analyst }) => analyst))]} value={draft.analyst} onChange={(value) => update('analyst', value)} />
        <DateFields values={draft} onChange={update} />
        <Button kind="primary" type="submit">Apply</Button>
      </form>
      <Panel title="Review status changes">
        {data.rounds.some(({ status }) => status === 'Open') && <Notice>Blind-round history shows status changes only.</Notice>}
        {rows.length ? <DataTable caption="Status changes" rows={rows} columns={[
          { key: 'time', label: 'Time', render: (row) => displayDate(row.time, data.preferences.timezone) },
          { key: 'alert', label: 'Alert', render: (row) => <AlertCell {...row} /> },
          { key: 'analyst', label: 'Changed by' },
          { key: 'previous', label: 'Previous status', render: (row) => <StatusBadge value={row.previous} /> },
          { key: 'status', label: 'New status', render: (row) => <StatusBadge value={row.status} /> },
        ]} /> : <EmptyState title="No status changes found" action={<Button onClick={() => { setDraft(emptyFilter); setFilters(emptyFilter) }}>Clear filters</Button>}>Clear the filters or widen the date range.</EmptyState>}
      </Panel>
    </WorkspacePage>
  )
}

function InvestigationAssignment({ item, analysts, onAssign }) {
  const [assignee, setAssignee] = useState('')
  return <div className="workspace-actions">
    <select className="workspace-inline-select" aria-label={`Analyst for ${item.id}`} value={assignee} onChange={(event) => setAssignee(event.target.value)}>
      <option value="">Choose analyst</option>{analysts.filter((name) => name !== item.assignee).map((name) => <option key={name}>{name}</option>)}
    </select>
    <Button disabled={!assignee} onClick={() => { onAssign(item, assignee); setAssignee('') }}>{item.assignee ? 'Reassign' : 'Assign'}</Button>
  </div>
}

function FlagCard({ flag, onDecide }) {
  const [note, setNote] = useState('')
  const [outcome, setOutcome] = useState('')
  const [error, setError] = useState('')
  return <Panel title={`${flag.id} · Needs your decision`} description={`Raised ${flag.time} · Round ${flag.round} · Excluded from learning`}>
    <div className="workspace-stack">
      <Facts items={[
        ['Analyst', flag.analyst], ['Pattern', `${flag.alerts.length} severity-1 labels changed to False Positive in ${flag.duration} minutes`],
        ['Reason given', flag.reason], ['Effect', 'Excluded from the current and later snapshots until cleared'],
      ]} />
      <DataTable caption="Flagged alerts" rows={flag.alerts.map((id) => ({ id }))} columns={[
        { key: 'id', label: 'Alert' }, { key: 'severity', label: 'Severity', render: () => '1 · High' },
        { key: 'revision', label: 'Revision', render: () => 'Confirmed Threat → False Positive' },
      ]} />
      <form className="workspace-form" onSubmit={(event) => {
        event.preventDefault()
        if (!note.trim() || !outcome) { setError('Enter a decision note and choose an outcome.'); return }
        onDecide(flag, outcome, note.trim())
      }}>
        <Field label="Your decision"><textarea required value={note} onChange={(event) => setNote(event.target.value)} /></Field>
        <SelectField label="Outcome" required value={outcome} onChange={setOutcome} options={[
          all('Choose an outcome'), { value: 'Cleared', label: 'Clear flag · eligible for the next snapshot' }, 'Kept excluded',
        ]} />
        {error && <Notice tone="error">{error}</Notice>}
        <div className="workspace-actions">
          <Button kind="primary" type="submit">Record decision</Button>
          <Button onClick={() => { setNote(''); setOutcome(''); setError('') }}>Cancel</Button>
        </div>
      </form>
    </div>
  </Panel>
}

export function Conflicts({ data, commit, actor }) {
  const [tab, setTab] = useState('open')
  const [message, setMessage] = useState('')
  const blind = new Set(data.rounds.filter(({ status }) => status === 'Open').map(({ id }) => id))
  const visible = data.conflicts.filter(({ round }) => !blind.has(round))
  const open = visible.filter(({ resolution }) => !resolution)
  const resolved = visible.filter(({ resolution }) => resolution)
  const flags = data.flags.filter(({ round, outcome }) => !outcome && !blind.has(round))
  const held = data.flags.filter(({ round, outcome }) => !outcome && blind.has(round)).length
  const resolvedFlags = data.flags.filter(({ outcome }) => outcome)

  function assign(item, assignee) {
    commit((current) => ({ ...current, investigations: current.investigations.map((row) => row.id === item.id ? { ...row, assignee } : row) }),
      { user: actor.username, event: 'Assignment', target: item.id, detail: `Assigned to ${assignee}` })
    setMessage(`${item.id} assigned to ${assignee}.`)
  }

  function decideFlag(flag, outcome, note) {
    commit((current) => ({ ...current, flags: current.flags.map((row) => row.id === flag.id ? { ...row, outcome, note, decidedBy: actor.name } : row) }),
      { user: actor.username, event: 'Flag decision', target: flag.id, detail: `${outcome} · ${note}` })
    setMessage(`Decision recorded for ${flag.id}.`)
  }

  return (
    <WorkspacePage title="Conflicts & Assignment" description="Resolve conflicting reviews and assign investigations from closed rounds.">
      {blind.size > 0 && <Notice>Conflict details are released when the blind round closes.</Notice>}
      {message && <Notice tone="success">{message}</Notice>}
      <div className="workspace-tab-list" role="group" aria-label="Conflict status">
        <Button aria-pressed={tab === 'open'} onClick={() => setTab('open')}>Open conflicts ({open.length})</Button>
        <Button aria-pressed={tab === 'resolved'} onClick={() => setTab('resolved')}>Resolved ({resolved.length})</Button>
        <Button aria-pressed={tab === 'flagged'} onClick={() => setTab('flagged')}>Flagged feedback ({flags.length})</Button>
      </div>
      {tab === 'flagged' ? <>
        {held > 0 && <Notice tone="warning">{held} flag{held === 1 ? '' : 's'} held until the blind round closes. Reviewer and alert details are hidden.</Notice>}
        {flags.map((flag) => <FlagCard key={flag.id} flag={flag} onDecide={decideFlag} />)}
        {!flags.length && <Panel><EmptyState title="No flags awaiting a decision" /></Panel>}
        <Panel title="Decided flags"><DataTable rows={resolvedFlags} caption="Decided flags" columns={[
          { key: 'id', label: 'Flag' }, { key: 'round', label: 'Round' }, { key: 'analyst', label: 'Analyst' },
          { key: 'outcome', label: 'Outcome', render: (row) => <Badge tone={row.outcome === 'Cleared' ? 'success' : 'warning'}>{row.outcome}</Badge> },
          { key: 'decidedBy', label: 'Decided by', render: (row) => row.decidedBy || 'Lead S' }, { key: 'note', label: 'Note' },
        ]} /></Panel>
      </> : (
        <Panel title={tab === 'open' ? 'Conflicting decisions' : 'Resolved conflicts'}
          description={tab === 'open' ? 'Conflicting labels are excluded from training until adjudicated.' : 'Independent reviews and their resolution are kept.'}>
          <DataTable caption="Conflicting reviews" rows={tab === 'open' ? open : resolved} columns={[
            { key: 'id', label: 'Alert', render: (row) => <AlertCell alert={row.id} signature={row.signature} /> },
            { key: 'round', label: 'Round' },
            ...[0, 1].map((i) => ({ key: `review-${i}`, label: `Reviewer ${i + 1}`, render: (row) => <>{row.reviews[i].analyst}<small>{row.reviews[i].classification} · {row.reviews[i].reason}</small></> })),
            { key: 'time', label: 'Detected', render: (row) => displayDate(row.time, data.preferences.timezone) },
            { key: 'action', label: tab === 'open' ? 'Action' : 'Outcome', render: (row) => (
              <Link className="workspace-link" to={`/conflicts/${encodeURIComponent(row.id)}`}>{row.resolution?.classification ?? 'Adjudicate'}</Link>
            ) },
          ]} />
        </Panel>
      )}
      {tab === 'open' && <Panel title="Needs Investigation · assignments" description="Assignments are recorded in the audit trail.">
        <DataTable caption="Alerts awaiting investigation" rows={data.investigations.filter(({ round }) => !blind.has(round))} columns={[
          { key: 'id', label: 'Alert', render: (row) => <AlertCell alert={row.id} signature={row.signature} /> },
          { key: 'analyst', label: 'Classified by' },
          { key: 'note', label: 'Note' },
          { key: 'ageDays', label: 'Age', render: ({ ageDays }) => ageDays == null ? '—' : `${ageDays} d` },
          { key: 'assignee', label: 'Assigned to', render: ({ assignee }) => assignee ? <Badge tone="success">{assignee}</Badge> : 'Unassigned' },
          { key: 'assign', label: 'Assignment', render: (row) => <InvestigationAssignment item={row} analysts={activeAnalysts(data.users)} onAssign={assign} /> },
        ]} />
      </Panel>}
    </WorkspacePage>
  )
}

export function Adjudication({ data, commit, actor }) {
  const { alertId } = useParams()
  const navigate = useNavigate()
  const conflict = data.conflicts.find(({ id }) => id === alertId)
  const [classification, setClassification] = useState(conflict?.exampleDecision?.classification ?? '')
  const [reason, setReason] = useState(conflict?.exampleDecision?.reason ?? '')
  const [note, setNote] = useState('')
  const [assign, setAssign] = useState(false)
  const [assignee, setAssignee] = useState('')
  const [error, setError] = useState('')

  if (!conflict || data.rounds.some(({ id, status }) => id === conflict.round && status === 'Open')) {
    return <WorkspacePage title="Adjudicate conflict"><Panel><EmptyState title="Conflict unavailable"
      action={<Link className="workspace-link-button" to="/conflicts">Back to Conflicts</Link>}>Conflicts become available after the round closes.</EmptyState></Panel></WorkspacePage>
  }

  function record(event) {
    event.preventDefault()
    const finalClassification = assign ? 'Needs Investigation' : classification
    const finalReason = assign ? 'Insufficient evidence' : reason
    if (!finalClassification || !finalReason || !note.trim() || (assign && !assignee)) {
      setError('Choose a classification and reason, enter a note, and select an analyst if assigning.')
      return
    }
    const recordId = crypto.randomUUID()
    const time = nowIso()
    const resolution = { classification: finalClassification, reason: finalReason, note: note.trim(), analyst: actor.name, time }
    commit((current) => {
      if (current.conflicts.some((row) => row.id === alertId && row.resolution)) return current
      return {
        ...current,
        conflicts: current.conflicts.map((row) => row.id === alertId ? { ...row, resolution } : row),
        feedback: [{ ...resolution, id: recordId, alert: alertId, signature: conflict.signature, round: conflict.round, type: 'Adjudication', confidence: '—' }, ...current.feedback],
        investigations: finalClassification === 'Needs Investigation'
          ? [{ id: alertId, signature: conflict.signature, severity: String(conflict.severity), round: conflict.round, analyst: actor.name, note: note.trim(), assignee: assignee || undefined }, ...current.investigations]
          : current.investigations,
      }
    }, { user: actor.username, event: 'Adjudication', target: alertId, detail: `${finalClassification} · ${finalReason}${assignee ? ` · Assigned to ${assignee}` : ''}` })
  }

  return (
    <WorkspacePage title="Adjudicate conflict" description={`${alertId} · ${conflict.signature} · Severity ${conflict.severity} · Round ${conflict.round}`}
      actions={<Link className="workspace-link" to="/conflicts">Back to Conflicts</Link>}>
      <div className="workspace-review-grid">
        <div className="workspace-stack">
          <div className="workspace-split">{conflict.reviews.map((review) => <Panel key={review.analyst} title={review.analyst} description={`${review.type ?? 'Independent review'} · ${review.time}`}
            action={<ReviewBadge value={review.classification} />}>
            <Facts items={[[ 'Reason code', review.reason ], [ 'Analyst confidence', review.confidence ], [ 'Notes', review.note ]]} />
          </Panel>)}</div>
          <Panel title="Context">
            <Facts items={[
              ['Signature', conflict.signature], ['Original severity', conflict.severity], ['Round', conflict.round], ['Evaluation label', 'Hidden from reviewers and adjudicators'],
            ]} />
            <div className="workspace-divider workspace-stack">
              <h3>Timeline</h3>
              {conflict.reviews.map((review) => <p className="workspace-muted" key={review.analyst}>{review.time} · {review.analyst} saved {review.classification}</p>)}
              <p className="workspace-muted">{displayDate(conflict.time, data.preferences.timezone)} · Conflict detected after round closure</p>
            </div>
          </Panel>
        </div>
        <Panel title={conflict.resolution ? 'Recorded adjudication' : 'Your adjudication'} description="Both independent reviews remain in history.">
          {conflict.resolution ? <Facts items={[
            ['Final classification', <ReviewBadge key="classification" value={conflict.resolution.classification} />],
            ['Reason code', conflict.resolution.reason], ['Adjudication note', conflict.resolution.note], ['Recorded by', conflict.resolution.analyst],
          ]} /> : <form className="workspace-form" onSubmit={record}>
            <fieldset disabled={assign}><legend>Final classification</legend>
              {classifications.map((value) => <label key={value} className="workspace-check"><input type="radio" name="classification" checked={classification === value}
                onChange={() => { setClassification(value); setReason('') }} />{value}</label>)}
            </fieldset>
            <SelectField label="Reason code" options={[all('Choose a reason'), ...(reasonsByClassification[classification] ?? [])]} value={reason} onChange={setReason} disabled={assign} />
            <Field label="Adjudication note"><textarea value={note} onChange={(event) => setNote(event.target.value)} required /></Field>
            <Check checked={assign} onChange={(value) => { setAssign(value); if (!value) setAssignee('') }}>Assign to an analyst instead</Check>
            {assign && <SelectField label="Assign to" value={assignee} onChange={setAssignee} options={[all('Choose analyst'), ...activeAnalysts(data.users)]} required />}
            {error && <Notice tone="error">{error}</Notice>}
            <div className="workspace-actions"><Button type="submit" kind="primary">Record decision</Button><Button onClick={() => navigate('/conflicts')}>Cancel</Button></div>
          </form>}
        </Panel>
      </div>
    </WorkspacePage>
  )
}
