import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { alertJson, requestAlertApi, alertDetailPath, liveFeedbackPath, liveQueuePath } from './alertApi.js'
import LiveRequestState from './LiveRequestState.jsx'
import { useAlertRequest } from './useAlertRequest.js'
import { Button, DataTable, EmptyState, Facts, Notice, Panel, SelectField, Stats, WorkspacePage } from './WorkspaceUI.jsx'

const utc = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })
const timestamp = { key: 'recorded_at', label: 'Time (UTC)', render: (row) => utc.format(new Date(row.recorded_at)) }
const alertLink = { key: 'alert_id', label: 'Alert', render: (row) => row.alert_id
  ? <Link className="workspace-link" to={alertDetailPath(row.alert_id)}>#{row.alert_id}</Link> : '—' }
const reviewer = { key: 'analyst', label: 'Reviewer' }
const periods = ['7', '30', '90', 'all'].map((value) => ({ value, label: value === 'all' ? 'All time' : `Last ${value} days` }))

function DecisionsChart({ rows }) {
  return <ResponsiveContainer width="100%" height={245} minWidth={0}>
    <BarChart data={rows} aria-label="Decisions saved by day">
      <CartesianGrid vertical={false} stroke="var(--ov-border)" strokeDasharray="3 3" />
      <XAxis dataKey="day" fontSize={11} tickFormatter={(day) => day.slice(5)} />
      <YAxis allowDecimals={false} domain={[0, 'dataMax']} width={36} fontSize={11} />
      <Tooltip cursor={{ fill: 'var(--ov-bg)' }} />
      <Legend wrapperStyle={{ fontSize: 12 }} />
      <Bar dataKey="threats" name="Confirmed Threat" stackId="saves" fill="var(--ov-red)" maxBarSize={54} isAnimationActive={false} />
      <Bar dataKey="false_positives" name="False Positive" stackId="saves" fill="var(--ov-blue)" maxBarSize={54} isAnimationActive={false} />
      <Bar dataKey="investigations" name="Needs Investigation" stackId="saves" fill="var(--ov-amber)" maxBarSize={54} isAnimationActive={false} />
    </BarChart>
  </ResponsiveContainer>
}

export function LiveAnalytics({ account }) {
  const [days, setDays] = useState('30')
  const request = useAlertRequest('/stats/analytics?days=' + days)
  const data = request.data
  const totals = data?.totals
  const personal = account.role === 'analyst'
  return <WorkspacePage title="Analytics" description={personal ? 'Your saved reviews by decision date (UTC).' : 'Team reviews by decision date (UTC).'}
    actions={<><SelectField label="Review period" options={periods} value={days} onChange={setDays} />
      <Button onClick={request.retry}>Refresh</Button></>}>
    <LiveRequestState request={request}>
      {totals?.saves ? <>
        <Stats items={[
          { label: 'Distinct alerts', value: totals.alerts },
          { label: 'Decisions saved', value: totals.saves, detail: `${totals.revisions} revision${totals.revisions === 1 ? '' : 's'}` },
          { label: 'False positives', value: totals.latest_fp, detail: 'Latest decision per alert' },
          { label: 'Median time to review', value: totals.median_minutes == null ? '—' : totals.median_minutes.toFixed(1) + ' min',
            detail: 'Import to original review, when known' },
        ]} />
        <div className="workspace-review-grid live-analytics-grid">
          <Panel title="Daily classifications" description="Days with saved decisions, including revisions.">
            <DecisionsChart rows={data.daily} />
          </Panel>
          <Panel title={personal ? 'My decisions' : 'Reviews per analyst'} description="Each save counts once.">
            {personal ? <Facts items={[['Confirmed Threat', totals.threats], ['False Positive', totals.false_positives],
              ['Needs Investigation', totals.investigations]]} /> :
              <DataTable caption="Reviewers" rows={data.reviewers.map((row) => ({ ...row, id: row.analyst }))} columns={[
                reviewer, { key: 'saves', label: 'Saves' }, { key: 'revisions', label: 'Revisions' },
              ]} />}
          </Panel>
        </div>
        <Panel title="Top reviewed signatures" description="Latest decision for each alert in this period. Open a signature to see all matching imports.">
          <DataTable caption="Reviewed signatures" rows={data.signatures.map((row) => ({ ...row, id: row.signature }))} columns={[
            { key: 'signature', label: 'Signature', render: (row) =>
              <Link className="workspace-link" to={liveQueuePath('', { signature: row.signature })}>{row.signature}</Link> },
            { key: 'alerts', label: 'Alerts' }, { key: 'latest_fp', label: 'False positives' },
            { key: 'rate', label: 'False positive share', render: (row) => (100 * row.latest_fp / row.alerts).toFixed(1) + '%' },
          ]} />
        </Panel>
      </> : <Panel><EmptyState title="No reviews in this period" action={<Link className="workspace-link-button" to={liveQueuePath()}>Open alert queue</Link>}>
        Choose another period or save a decision on an imported alert.
      </EmptyState></Panel>}
    </LiveRequestState>
  </WorkspacePage>
}

function Ledger({ path, title, description, field, columns, empty }) {
  const request = useAlertRequest(path)
  return <WorkspacePage title={title} description={description} actions={<Button onClick={request.retry}>Refresh</Button>}>
    <LiveRequestState request={request}>
      <Panel><DataTable caption={title} rows={request.data?.[field] ?? []} columns={columns} empty={empty} /></Panel>
    </LiveRequestState>
  </WorkspacePage>
}

export function LiveStatusHistory() {
  return <Ledger path="/status-history" title="Status History" field="events" empty="No decisions saved yet."
    description="Latest 100 decisions and changes by each reviewer."
    columns={[timestamp, alertLink, reviewer, { key: 'kind', label: 'Action' },
      { key: 'previous', label: 'Previous decision', render: (row) => row.previous ?? '—' },
      { key: 'classification', label: 'Decision' }]} />
}

export function LiveConflicts() {
  return <Ledger path="/conflicts" title="Conflicts" field="conflicts" empty="No conflicting decisions."
    description="Up to 100 alerts where reviewers’ latest decisions disagree."
    columns={[{ key: 'id', label: 'Alert', render: (row) => <Link className="workspace-link" to={liveFeedbackPath(row.id)}>#{row.id}</Link> },
      { key: 'signature', label: 'Signature' }, { key: 'decisions', label: 'Current decisions' }]} />
}

export function LiveAuditLog() {
  return <Ledger path="/admin/audit-log" title="Audit Log" field="events" empty="No activity recorded."
    description="Latest 100 sign-in attempts and review saves."
    columns={[timestamp, { key: 'username', label: 'Account' }, { key: 'action', label: 'Action' }, alertLink]} />
}

export function LiveUsers() {
  return <Ledger path="/admin/users" title="Users & Roles" field="users" description="Accounts configured for this workspace."
    columns={[{ key: 'id', label: 'Username' }, { key: 'role', label: 'Role' },
      { key: 'locked', label: 'Sign-in', render: (row) => row.locked ? 'Locked' : 'Enabled' },
      { key: 'last_login', label: 'Last sign-in (UTC)', render: (row) => row.last_login ? utc.format(new Date(row.last_login)) : '—' }]} />
}

export function LivePreferences({ account }) {
  const [zone, setZone] = useState(account.timezone)
  const [size, setSize] = useState(String(account.feedback_rows))
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState(null)
  const zones = [...new Set(['UTC', account.timezone, Intl.DateTimeFormat().resolvedOptions().timeZone,
    ...(Intl.supportedValuesOf?.('timeZone') ?? [])])]
  async function save(event) {
    event.preventDefault()
    setPending(true)
    setResult(null)
    try {
      await requestAlertApi('/auth/preferences', alertJson('PUT', { timezone: zone, feedback_rows: Number(size) }))
      setResult({ text: 'Preferences saved for your account.' })
    } catch (error) {
      setResult({ text: error.message, error: true })
    } finally {
      setPending(false)
    }
  }
  return <WorkspacePage title="Preferences" description="Choose how Feedback History displays your records. Dashboard charts use UTC.">
    <Panel title="Display preferences">
      <form className="workspace-form" onSubmit={save}>
        <SelectField label="Time zone" options={zones} value={zone} disabled={pending} onChange={(value) => { setZone(value); setResult(null) }} />
        <SelectField label="Rows per page" options={['5', '10', '25', '50']} value={size} disabled={pending} onChange={(value) => { setSize(value); setResult(null) }} />
        <div><Button type="submit" kind="primary" disabled={pending}>{pending ? 'Saving…' : 'Save'}</Button></div>
        {result && <Notice tone={result.error ? 'error' : 'success'}>{result.text}</Notice>}
      </form>
    </Panel>
  </WorkspacePage>
}

export function LiveProfile({ account }) {
  return <WorkspacePage title="My Profile">
    <Panel title="Signed-in account">
      <Facts items={[['Username', account.username], ['Time zone', account.timezone], ['Role', { admin: 'System Admin', analyst: 'Security Analyst', lead: 'SOC Lead' }[account.role]]]} />
    </Panel>
  </WorkspacePage>
}
