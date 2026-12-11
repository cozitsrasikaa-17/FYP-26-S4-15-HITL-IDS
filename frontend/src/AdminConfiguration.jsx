import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Download, Plus } from 'lucide-react'
import { Badge, Button, Check, DataTable, Facts, Field, Modal, Notice, Panel, SelectField, Stats, WorkspacePage } from './WorkspaceUI.jsx'
import { downloadFile } from './fileDownload.js'
import { candidateModel, displayDate, number, roles } from './workspaceDemo.js'

const any = (label) => ({ value: '', label })
const roleOptions = Object.entries(roles).map(([value, { label }]) => ({ value, label }))
const accountStatuses = ['Active', 'Locked', 'Deactivated']
const toneByStatus = { Active: 'success', Locked: 'danger', Deactivated: 'neutral' }

function AccountDialog({ mode, item, data, close, commit, actor }) {
  const [username, setUsername] = useState(item?.id ?? '')
  const [name, setName] = useState(item?.name ?? '')
  const [role, setRole] = useState(item?.role ?? 'analyst')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const creating = mode === 'create'
  const title = { create: 'Create User', role: 'Assign Role', deactivate: 'Deactivate User', export: 'Export user data' }[mode]

  function submit(event) {
    event.preventDefault()
    const id = username.trim().toLowerCase()
    if (mode === 'export') {
      const account = data.users.find((row) => row.id === id)
      if (!account) return setError('Choose a user.')
      const open = new Set(data.rounds.filter(({ status }) => status === 'Open').map(({ id }) => id))
      const decisions = data.feedback.filter((row) => row.analyst === account.name && !open.has(row.round))
      downloadFile(`sample-user-${id}.json`, JSON.stringify({ sample: true, account, decisions }, null, 2), 'application/json')
      commit((current) => ({ ...current }), { user: actor.username, event: 'User data export', target: id, detail: 'Exported sample account and closed-round decisions' })
      return close('Sample user data exported.')
    }
    if (creating && (!/^[a-z][a-z0-9_.-]{2,31}$/.test(id) || !name.trim() || password.length < 12)) {
      return setError('Enter a valid username, display name and a temporary password of at least 12 characters.')
    }
    if (creating && data.users.some((row) => row.id === id)) return setError('That username is already in use.')
    if ((creating || mode === 'role') && !Object.hasOwn(roles, role)) return setError('This role is not supported.')
    if (item?.id === actor.username && (mode === 'deactivate' || role !== 'admin')) return setError('The current demo admin must keep admin access.')
    if (item?.role === 'admin' && (mode === 'deactivate' || role !== 'admin') && !data.users.some((row) => row.id !== item.id && row.role === 'admin' && row.status === 'Active')) {
      return setError('Keep at least one active System Admin.')
    }
    commit((current) => ({
      ...current,
      users: creating
        ? [...current.users, { id, name: name.trim(), role, status: 'Active', lastSignIn: '—', records: 0 }]
        : current.users.map((row) => row.id === id ? { ...row, ...(mode === 'role' ? { role } : { status: 'Deactivated' }) } : row),
    }), { user: actor.username, event: 'User account', target: id, detail: creating ? `Created as ${roles[role].label}` : mode === 'role' ? `Assigned ${roles[role].label}` : 'Deactivated' })
    setPassword('')
    close(creating ? `Created ${id}.` : `Updated ${id}.`)
  }

  return <Modal title={title} onClose={() => close()} description={creating ? 'Demo accounts accept a temporary password of at least 12 characters.' : item?.name}>
    <form className="workspace-form" onSubmit={submit} noValidate>
      {creating && <>
        <Field label="Username"><input autoComplete="off" value={username} onChange={(event) => setUsername(event.target.value)} required /></Field>
        <Field label="Display name"><input value={name} onChange={(event) => setName(event.target.value)} required /></Field>
      </>}
      {(creating || mode === 'role') && <SelectField label="Role" value={role} onChange={setRole} options={roleOptions} />}
      {creating && <Field label="Temporary password"><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" minLength={12} required /></Field>}
      {mode === 'deactivate' && <Notice tone="warning">The demo account will be deactivated. Its feedback stays attributed to the account.</Notice>}
      {mode === 'export' && <SelectField label="User" value={username} onChange={setUsername} options={[any('Choose user'), ...data.users.map(({ id, name }) => ({ value: id, label: name }))]} />}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="workspace-actions"><Button kind={mode === 'deactivate' ? 'danger' : 'primary'} type="submit">{creating ? 'Create' : mode === 'role' ? 'Save role' : title}</Button><Button onClick={() => close()}>Cancel</Button></div>
    </form>
  </Modal>
}

export function UsersRoles({ data, commit, actor }) {
  const [query, setQuery] = useState('')
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const [dialog, setDialog] = useState(null)
  const [message, setMessage] = useState('')
  const rows = data.users.filter((row) => `${row.id} ${row.name}`.toLowerCase().includes(query.trim().toLowerCase()) && (!role || row.role === role) && (!status || row.status === status))

  function activate(user) {
    commit((current) => ({ ...current, users: current.users.map((row) => row.id === user.id ? { ...row, status: 'Active' } : row) }),
      { user: actor.username, event: 'User account', target: user.id, detail: user.status === 'Locked' ? 'Unlocked' : 'Reactivated' })
    setMessage(`${user.name} is active.`)
  }

  return <WorkspacePage title="Users & Roles" description="Manage accounts and roles. Deactivation preserves past feedback."
    actions={<><Button onClick={() => setDialog({ mode: 'export' })}><Download size={15} /> Export user data</Button>
      <Button kind="primary" onClick={() => setDialog({ mode: 'create' })}><Plus size={16} /> Create User</Button></>}>
    <div className="workspace-filters">
      <Field label="Search users"><input type="search" placeholder="Name or username" value={query} onChange={(event) => setQuery(event.target.value)} /></Field>
      <SelectField label="Role" value={role} onChange={setRole} options={[any('All roles'), ...roleOptions]} />
      <SelectField label="Status" value={status} onChange={setStatus} options={[any('All statuses'), ...accountStatuses]} />
    </div>
    {message && <Notice tone="success">{message}</Notice>}
    <Panel><DataTable caption="Users and roles" rows={rows} columns={[
      { key: 'name', label: 'User', render: (row) => <>{row.name}<small>{row.id}</small></> },
      { key: 'role', label: 'Role', render: (row) => <Badge tone={row.role === 'lead' ? 'violet' : 'blue'}>{roles[row.role].label}</Badge> },
      { key: 'status', label: 'Status', render: (row) => <Badge tone={toneByStatus[row.status]}>{row.status}</Badge> },
      { key: 'lastSignIn', label: 'Last sign-in' }, { key: 'records', label: 'Feedback records' },
      { key: 'actions', label: 'Actions', render: (row) => <div className="workspace-actions">
        {row.status !== 'Active' && <Button kind="quiet" onClick={() => activate(row)}>{row.status === 'Locked' ? 'Unlock' : 'Reactivate User'}</Button>}
        {row.status !== 'Deactivated' && <Button kind="quiet" onClick={() => setDialog({ mode: 'role', item: row })}>Assign Role</Button>}
        {row.status === 'Active' && row.id !== actor.username && <Button kind="quiet" onClick={() => setDialog({ mode: 'deactivate', item: row })}>Deactivate User</Button>}
      </div> },
    ]} /></Panel>
    {dialog && <AccountDialog {...dialog} data={data} commit={commit} actor={actor} close={(result) => { setDialog(null); if (result) setMessage(result) }} />}
  </WorkspacePage>
}

const weightNames = ['Severity weight', 'Category weight', 'Recurrence weight']
const severityScores = [{ id: '1 · High', score: 100 }, { id: '2 · Medium', score: 60 }, { id: '3 · Low', score: 20 }]
const categoryScores = [
  { id: 'Attempted Denial of Service', score: 60 }, { id: 'Attempted Admin Privilege Gain', score: 60 },
  { id: 'Attempted Information Leak', score: 20 }, { id: 'Other categories', score: 20 },
]

export function ScoringWeights({ data, commit, actor }) {
  const latest = data.weightVersions[0]
  const [values, setValues] = useState(() => latest.values.map((value) => value.toFixed(2)))
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const nextVersion = `w${Number(latest.id.slice(1)) + 1}`
  const total = values.reduce((sum, value) => sum + Number(value), 0)

  function save(event) {
    event.preventDefault()
    setMessage('')
    if (data.formalLock) return setError('Scoring weights are locked for a formal evaluation.')
    if (values.some((value) => value === '' || Number(value) < 0 || Number(value) > 1) || Math.abs(total - 1) > 0.000001 || !reason.trim()) {
      return setError('Enter weights between 0 and 1 that add to 1.00, and add a reason for the change.')
    }
    const version = { id: nextVersion, values: values.map(Number), reason: reason.trim(), time: new Date().toLocaleDateString('en-GB') }
    commit((current) => ({ ...current, weightVersions: [version, ...current.weightVersions] }),
      { user: actor.username, event: 'Configuration', target: nextVersion, detail: `Saved scoring weights · ${version.reason}` })
    setReason('')
    setError('')
    setMessage(`${nextVersion} will apply to newly imported alerts.`)
  }

  return <WorkspacePage title="Scoring Weights" description="Versioned baseline settings for newly imported alerts.">
    <Notice tone={data.formalLock ? 'warning' : 'info'}>{data.formalLock ? 'Configuration is locked for a formal evaluation.' : `Previously calculated scores keep their own weight version. Current version: ${latest.id}.`}</Notice>
    {message && <Notice tone="success">{message}</Notice>}
    <div className="workspace-review-grid">
      <Panel title="Baseline weights" description="Save changes as a new version.">
        <form className="workspace-form" onSubmit={save} noValidate>
          <div className="workspace-filters">{weightNames.map((label, index) => <Field label={label} key={label}>
            <input type="number" min="0" max="1" step=".01" value={values[index]} disabled={data.formalLock}
              onChange={(event) => setValues((current) => current.map((value, i) => i === index ? event.target.value : value))} required />
          </Field>)}</div>
          <p className="workspace-muted">Total {total.toFixed(2)} · Required total 1.00</p>
          <div className="workspace-split">
            <DataTable caption="Severity mapping" rows={severityScores} columns={[{ key: 'id', label: 'Suricata severity' }, { key: 'score', label: 'Score' }]} />
            <DataTable caption="Category scores" rows={categoryScores} columns={[{ key: 'id', label: 'Category' }, { key: 'score', label: 'Score' }]} />
          </div>
          <Field label="Reason for change"><textarea value={reason} onChange={(event) => setReason(event.target.value)} disabled={data.formalLock} required /></Field>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="workspace-actions"><Button type="submit" kind="primary" disabled={data.formalLock}>Save as {nextVersion}</Button>
            <Button onClick={() => { setValues(latest.values.map((value) => value.toFixed(2))); setReason(''); setError('') }}>Discard</Button></div>
        </form>
      </Panel>
      <Panel title="Version history" description="Each score keeps the version used to calculate it.">
        <div className="workspace-stack">{data.weightVersions.map((entry, index) => <div className="workspace-divider" key={entry.id}>
          <div className="workspace-actions"><strong>{entry.id}</strong>{index === 0 && <Badge tone="success">Active</Badge>}<span className="workspace-muted">{entry.time}</span></div>
          <p>Severity {entry.values[0].toFixed(2)} · Category {entry.values[1].toFixed(2)} · Recurrence {entry.values[2].toFixed(2)}</p>
          <p className="workspace-muted">{entry.reason}</p>
        </div>)}</div>
      </Panel>
    </div>
  </WorkspacePage>
}

const base = { id: 'Baseline', batches: '—', labels: 0, status: 'Base score only' }

function modelRefusal(model, formalLock, badHash = false) {
  if (formalLock) return 'Configuration is frozen for a formal evaluation.'
  if (badHash || !model.integrity) return 'The model hash does not match its registry record.'
  if (model.status !== 'Validated' || model.labels < 60 || model.accuracy < 0.60 || model.ct < 5 || model.fp < 5) return 'This model has not passed the activation gate.'
  return ''
}

export function ModelVersions({ data, commit, actor }) {
  const [restore, setRestore] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const closed = data.rounds.find(({ id }) => id === 'B3')?.status === 'Closed'
  const currentModel = data.models.find(({ id }) => id === data.activeModel)
  const candidate = data.models.find(({ id }) => id === 'v3')
  const logs = data.audit.filter(({ event }) => event === 'Model')

  function checkpoint() {
    if (candidate) { navigate('/admin/models/candidate'); return }
    if (!closed || data.formalLock) {
      const reason = closed ? 'Configuration is frozen.' : 'Round B3 is still open.'
      commit((current) => ({ ...current }), { user: actor.username, event: 'Model', target: 'v3', detail: `Checkpoint refused · ${reason}` })
      setError(reason)
      return
    }
    commit((current) => ({ ...current, models: [candidateModel, ...current.models] }),
      { user: actor.username, event: 'Model', target: 'v3', detail: 'Sample checkpoint trained and validated · waiting for activation' })
    navigate('/admin/models/candidate')
  }

  function restoreModel() {
    const refusal = modelRefusal(restore, data.formalLock)
    if (refusal) {
      setError(refusal)
      commit((current) => ({ ...current }), { user: actor.username, event: 'Model', target: restore.id, detail: `Restore refused · ${refusal}` })
    } else {
      commit((current) => ({ ...current, activeModel: restore.id }), { user: actor.username, event: 'Model', target: restore.id, detail: 'Restored after validation and hash checks' })
      setMessage(`${restore.id} is active.`)
    }
    setRestore(null)
  }

  return <WorkspacePage title="Model Versions" description="Review checkpoint validation, integrity and activation history."
    actions={<Button kind="primary" onClick={checkpoint}>{candidate ? 'View candidate v3' : 'Run checkpoint'}</Button>}>
    <Notice tone={currentModel ? 'success' : 'warning'}>{currentModel ? `Model ${currentModel.id} is active · ${number.format(currentModel.labels)} eligible labels · cutoff ${currentModel.cutoff}` : 'Baseline scores are active.'}</Notice>
    {error && <Notice tone="error">{error}</Notice>}{message && <Notice tone="success">{message}</Notice>}
    <Panel title="Activation gate"><Facts items={[
      ['Training evidence', 'At least 60 eligible resolved labels'], ['Balanced accuracy', 'At least 0.60 on validation'],
      ['Class coverage', 'Both classes predicted with at least 5 labels per class'], ['Integrity', 'The model file hash must match the registry'],
    ]} /></Panel>
    <Panel title="Versions" description="Checkpoint v3 uses B1–B3 after B3 closes.">
      <DataTable caption="Model versions" rows={[...data.models, base]} columns={[
        { key: 'id', label: 'Version', render: (row) => <>{row.id} {row.id === data.activeModel && <Badge tone="success">Active</Badge>}</> },
        { key: 'batches', label: 'Trained on' }, { key: 'labels', label: 'Snapshot', render: (row) => row.labels ? `${row.labels} labels · ${row.cutoff}` : '—' },
        { key: 'accuracy', label: 'Balanced accuracy', render: (row) => row.accuracy?.toFixed(2) ?? '—' },
        { key: 'integrity', label: 'Integrity', render: (row) => row.integrity ? 'Verified' : '—' },
        { key: 'status', label: 'Status', render: (row) => <Badge tone={row.status === 'Validated' ? 'success' : 'neutral'}>{row.status}</Badge> },
        { key: 'action', label: 'Action', render: (row) => row.id === data.activeModel || !row.integrity ? '—' : row.id === 'v3'
          ? <Link className="workspace-link" to="/admin/models/candidate">Review activation</Link> : <Button kind="quiet" onClick={() => setRestore(row)}>Restore</Button> },
      ]} />
    </Panel>
    <Panel title="Registry log"><DataTable caption="Model registry log" rows={logs} columns={[
      { key: 'time', label: 'Time', render: (row) => displayDate(row.time, data.preferences.timezone) }, { key: 'target', label: 'Model' }, { key: 'detail', label: 'Entry' },
    ]} /></Panel>
    {restore && <Modal title={`Restore ${restore.id}`} onClose={() => setRestore(null)} description="Restoration checks validation, integrity and the configuration lock.">
      <div className="workspace-actions"><Button kind="primary" onClick={restoreModel}>Restore model</Button><Button onClick={() => setRestore(null)}>Cancel</Button></div>
    </Modal>}
  </WorkspacePage>
}

export function CandidateActivation({ data, commit, actor }) {
  const [badHash, setBadHash] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const model = data.models.find(({ id }) => id === 'v3')
  const active = data.activeModel === 'v3'

  function activate() {
    const refusal = modelRefusal(model, data.formalLock, badHash)
    if (refusal) {
      commit((current) => ({ ...current }), { user: actor.username, event: 'Model', target: 'v3', detail: `Activation refused · ${refusal}` })
      setMessage('')
      setError(`${refusal} The active model is ${data.activeModel}.`)
      return
    }
    commit((current) => ({ ...current, activeModel: 'v3' }), { user: actor.username, event: 'Model', target: 'v3', detail: 'Activated after passing validation and integrity checks' })
    setError('')
    setMessage('Model v3 is active in the preview.')
  }

  return <WorkspacePage title="Model Candidate Activation" description="Review snapshot, validation and integrity before activating v3."
    actions={<Link className="workspace-link" to="/admin/models">Back to Model Versions</Link>}>
    <Stats items={[
      { label: 'Snapshot', value: model ? 's3' : 'Pending', detail: model ? '340 labels · closed B1–B3' : 'Run the checkpoint after B3 closes' },
      { label: 'Train', value: model ? 'v3' : 'Pending' }, { label: 'Validate', value: model ? '0.68' : 'Pending', detail: 'Balanced accuracy' },
      { label: 'Activate', value: active ? 'Active' : 'Pending', detail: `Current model ${data.activeModel}` },
    ]} />
    {model ? <>
      <div className="workspace-split">
        <Panel title="Validation of v3" description="Latest 20% of snapshot s3 by event time.">
          <Facts items={[
            ['Validation labels', '68 · CT 41 · FP 27'], ['Balanced accuracy', '0.68 · Gate ≥ 0.60'],
            ['Recall · Confirmed Threat', '0.76'], ['Recall · False Positive', '0.59'],
            ['Predicted classes', '57% CT · 43% FP'], ['Status', <Badge key="status" tone="success">Validated</Badge>],
          ]} />
        </Panel>
        <Panel title="Training recipe"><Facts items={[
          ['Snapshot', 's3 · CT 205 / FP 135'], ['Features', 'Severity, category, signature, protocol, zones, port group and recurrence'],
          ['Split', 'Chronological 80 / 20'], ['Encoders', 'Fitted on training data'], ['Tree', 'Depth 4 · Minimum leaf size 5'],
          ['Artefact', 'JSON decision tree'], ['Sample SHA-256', '3f9a 71c0 … 88d2 c21e'],
        ]} /></Panel>
      </div>
      <Panel title="Activate v3" description="Activation checks the sample registry hash again and records the outcome.">
        <div className="workspace-stack">
          <Facts items={[
            ['Hash matches registry', <Badge key="hash" tone={badHash ? 'danger' : 'success'}>{badHash ? 'Mismatch' : 'Verified'}</Badge>],
            ['Configuration', data.formalLock ? 'Frozen' : 'Open for activation'],
          ]} />
          {!active && <Check checked={badHash} onChange={setBadHash}>Simulate a hash mismatch</Check>}
          {error && <Notice tone="error">{error}</Notice>}{message && <Notice tone="success">{message}</Notice>}
          <div className="workspace-actions"><Button kind="primary" disabled={active} onClick={activate}>Activate v3</Button>
            <Link className="workspace-link-button" to="/admin/models">{active ? 'Back to Model Versions' : `Keep ${data.activeModel} active`}</Link></div>
        </div>
      </Panel>
    </> : <Panel><Notice tone="warning">No validated candidate is available. Close B3 and run its checkpoint in Model Versions.</Notice></Panel>}
  </WorkspacePage>
}
