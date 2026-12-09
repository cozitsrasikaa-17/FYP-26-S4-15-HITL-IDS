import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Badge, Button, Check, DataTable, EmptyState, Facts, Field, Modal, Notice, Panel, SelectField, Stats, WorkspacePage } from './WorkspaceUI.jsx'
import { classificationTone, displayDate } from './workspaceDemo.js'

const supportedTimezones = Intl.supportedValuesOf?.('timeZone') ?? ['Asia/Kuala_Lumpur', 'Asia/Shanghai', 'America/New_York']
const rules = [
  ['Idle session timeout', '30 minutes'], ['Failed sign-ins before lock', '5 · Locked for 15 minutes'],
  ['Minimum password length', '12 characters'], ['Priority range', '0–100'],
  ['Low model support', 'Fewer than 10 training examples'], ['Analyst confidence', 'Self-reported judgement'],
  ['Similar alerts window', 'Previous 7 days of event time'],
]

export function Preferences({ data, commit, actor }) {
  const [timezone, setTimezone] = useState(data.preferences.timezone)
  const [rows, setRows] = useState(String(data.preferences.rows))
  const [message, setMessage] = useState('')
  const [locked, setLocked] = useState(Boolean(data.formalLock))
  const zones = [...new Set(['UTC', data.preferences.timezone, ...supportedTimezones])]
    .map((value) => ({ value, label: value.replaceAll('_', ' ') }))

  function save(event) {
    event.preventDefault()
    const preferences = { timezone, rows: Number(rows) }
    commit((current) => ({ ...current, preferences, ...(actor.role === 'admin' ? { formalLock: locked } : {}) }))
    setMessage('Preferences saved for this browser session.')
  }

  return <WorkspacePage title="Preferences" description="Set how this workspace displays dates and feedback records.">
    <div className="workspace-split">
      <Panel title="Display preferences"><form className="workspace-form" onSubmit={save}>
        <SelectField label="Time zone" options={zones} value={timezone} onChange={setTimezone} />
        <SelectField label="Rows per page" options={['5', '10', '25', '50']} value={rows} onChange={setRows} />
        {actor.role === 'admin' && <Check checked={locked} onChange={setLocked}>Simulate a formal evaluation lock for scoring and model activation</Check>}
        <div className="workspace-actions"><Button kind="primary" type="submit">Save</Button></div>
        {message && <Notice tone="success">{message}</Notice>}
      </form></Panel>
      <Panel title="Fixed by the system"><Facts items={rules} /></Panel>
    </div>
  </WorkspacePage>
}

function PasswordPreview({ close }) {
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState('')
  return <Modal title="Change password" description="Practice the password form with example text." onClose={() => close()}>
    <form className="workspace-form" noValidate onSubmit={(event) => {
      event.preventDefault()
      if (next.length < 12) return setError('Use at least 12 characters.')
      if (next !== repeat) return setError('The passwords do not match.')
      close('The sample password passed validation.')
    }}>
      <Field label="New sample password"><input type="password" autoComplete="new-password" value={next} onChange={(event) => setNext(event.target.value)} required /></Field>
      <Field label="Confirm sample password"><input type="password" autoComplete="new-password" value={repeat} onChange={(event) => setRepeat(event.target.value)} required /></Field>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="workspace-actions"><Button kind="primary" type="submit">Check password</Button><Button onClick={() => close()}>Cancel</Button></div>
    </form>
  </Modal>
}

export function MyProfile({ data, actor }) {
  const [password, setPassword] = useState(false)
  const [message, setMessage] = useState('')
  const user = data.users.find(({ id }) => id === actor.username)
  const decisions = data.feedback.filter(({ analyst }) => analyst === actor.name)
  const open = data.rounds.find(({ status }) => status === 'Open')
  const revisions = decisions.filter(({ type }) => type.startsWith('Revision')).length
  const total = user?.records ?? decisions.length
  const showAnalystSample = actor.role === 'analyst'
  return <WorkspacePage title="My Profile" description="Account details and your recent review activity.">
    {message && <Notice tone="success">{message}</Notice>}
    <div className="workspace-split">
      <Panel title={actor.name} description="Account"
        action={<Button onClick={() => setPassword(true)}>Change password</Button>}>
        <Facts items={[
          ['Username', actor.username], ['Role', actor.label], ['Status', <Badge key="status" tone="success">{user?.status ?? 'Active'}</Badge>],
          ['Last sign-in', user?.lastSignIn ?? '—'], ['Time zone', data.preferences.timezone],
        ]} />
      </Panel>
      <Panel title="Password rules"><Facts items={rules.slice(0, 3)} /></Panel>
    </div>
    <Panel title="My review activity" description="Your own decisions and revisions.">
      <Stats items={[
        { label: 'Decisions made', value: total }, { label: 'Revisions', value: showAnalystSample ? 8 : revisions },
        { label: 'Reviewed alerts', value: showAnalystSample ? 150 : new Set(decisions.map(({ alert }) => alert)).size },
        { label: open ? `This round (${open.id})` : 'Open round', value: showAnalystSample && open?.id === 'B3' ? 46 : decisions.filter(({ round }) => round === open?.id).length },
      ]} />
      <DataTable caption="My recent decisions" rows={decisions.slice(0, 4)} columns={[
        { key: 'time', label: 'Time', render: (row) => displayDate(row.time, data.preferences.timezone) }, { key: 'alert', label: 'Alert' },
        { key: 'classification', label: 'Classification', render: (row) => <Badge tone={classificationTone[row.classification]}>{row.classification}</Badge> },
        { key: 'reason', label: 'Reason' }, { key: 'type', label: 'Type' },
      ]} />
      <div className="workspace-actions"><Link className="workspace-link" to={`/feedback-history?analyst=${encodeURIComponent(actor.name)}`}>Open your Feedback History</Link></div>
    </Panel>
    {password && <PasswordPreview close={(result) => { setPassword(false); if (result) setMessage(result) }} />}
  </WorkspacePage>
}

const stateOptions = [
  { value: 'session', label: 'Session ended' }, { value: 'forbidden', label: 'Access denied (403)' },
  { value: 'missing', label: 'Alert not available' }, { value: 'empty', label: 'Analytics · No feedback' },
]

export function WorkspaceAccessDenied({ description = 'This page is restricted to the selected role.' }) {
  return <WorkspacePage title="Access denied (403)"><Panel>
    <EmptyState title="You don’t have access to this page" error action={<Link to="/" className="workspace-link-button">Back to Overview</Link>}>{description}</EmptyState>
  </Panel></WorkspacePage>
}

export function SystemStates() {
  const [params, setParams] = useSearchParams()
  const state = stateOptions.find(({ value }) => value === params.get('state'))?.value ?? 'session'
  const cases = {
    session: ['Your session has ended', 'You were idle for 30 minutes. Unsaved review text was not submitted.', 'Return to Overview', '/'],
    forbidden: ['You don’t have access to this page', 'Audit Log is restricted to the System Admin role.', 'Back to Overview', '/'],
    missing: ['Alert A-10999 is not available', 'The alert is missing from the current corpus version.', 'Back to Overview', '/'],
    empty: ['No feedback in this period', 'The selected date range has no feedback records.', 'Open Analytics', '/analytics'],
  }
  const [title, description, label, path] = cases[state]
  return <WorkspacePage title="System States" description="Preview session, permission, missing-alert and empty-result states."
    actions={<SelectField label="State" value={state} options={stateOptions} onChange={(value) => setParams({ state: value })} />}>
    <Panel><EmptyState title={title} error={state === 'forbidden'} action={<Link to={path} className="workspace-link-button">{label}</Link>}>{description}</EmptyState></Panel>
  </WorkspacePage>
}
