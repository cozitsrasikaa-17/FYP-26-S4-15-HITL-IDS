import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge, Button, Check, DataTable, Facts, Field, Modal, Notice, Panel, SelectField, WorkspacePage } from './WorkspaceUI.jsx'
import { displayDate, nowIso, number } from './workspaceDemo.js'

const roundTones = { Open: 'violet', Planned: 'blue', Locked: 'warning' }

function sampledAlertIds(batch, alertCount, sampleSize, seed) {
  const ids = Array.from({ length: alertCount }, (_, index) => `${batch}-${String(index + 1).padStart(3, '0')}`)
  let state = seed >>> 0
  for (let index = ids.length - 1; index > 0; index -= 1) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    const other = Math.floor(state / 0x100000000 * (index + 1))
    const selected = ids[other]
    ids[other] = ids[index]
    ids[index] = selected
  }
  return ids.slice(0, sampleSize)
}

export function ReviewRounds({ data, commit, actor }) {
  const [reviewers, setReviewers] = useState(['Analyst A', 'Analyst B', 'Analyst C'])
  const [seed, setSeed] = useState('5531')
  const [closing, setClosing] = useState(null)
  const [sampling, setSampling] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const next = data.rounds.find(({ id }) => id === 'B4')
  const open = data.rounds.find(({ status }) => status === 'Open')
  const options = data.users.filter(({ role }) => role !== 'admin').map(({ id, name, status }) => ({ id, name, disabled: status !== 'Active' }))
  const selectedReviewers = reviewers.filter((name) => options.some((option) => option.name === name && !option.disabled))
  const sampleSize = Math.round(next.alerts * 0.20)

  function closeRound() {
    if (!closing || closing.status !== 'Open') return
    const time = displayDate(nowIso(), data.preferences.timezone)
    commit((current) => ({ ...current, rounds: current.rounds.map((row) => row.id === closing.id && row.status === 'Open' ? { ...row, status: 'Closed', time: `${row.time} ${time}` } : row) }),
      { user: actor.username, event: 'Review round', target: closing.id, detail: `Closed · ${closing.reviewed ?? 0} of ${closing.alerts} reviewed` })
    setMessage(`Round ${closing.id} is closed. Eligible conflict and flag details are now visible to the Lead.`)
    setClosing(null)
  }

  function start(event) {
    event.preventDefault()
    if (open || next.status !== 'Planned') return setError('Close the current round before opening B4.')
    const value = Number(seed)
    if (selectedReviewers.length < 2 || !seed || !Number.isInteger(value) || value < 0 || value > 4294967295) {
      return setError('Choose at least two active reviewers and enter a whole-number seed from 0 to 4294967295.')
    }
    const sample = sampledAlertIds(next.id, next.alerts, sampleSize, value)
    const time = displayDate(nowIso(), data.preferences.timezone)
    const opened = { ...next, status: 'Open', time: `${time} →`, reviewers: selectedReviewers, reviewed: 0, doubleReviewed: 0, double: sample.length, seed: value, sample }
    commit((current) => ({ ...current, rounds: current.rounds.map((row) => row.id === next.id ? opened : row) }),
      { user: actor.username, event: 'Review round', target: next.id, detail: `Opened blind · ${sample.length} double-reviewed alerts · seed ${value}` })
    setError('')
    setMessage('Round B4 is open for blind review.')
  }

  return <WorkspacePage title="Review Rounds" description="One batch per simulation round, with reproducible double review."
    actions={<Link className="workspace-link" to="/reports/round-quality">Round quality reports</Link>}>
    {message && <Notice tone="success">{message}</Notice>}
    <Panel title="Rounds" description="B5 is reserved for final evaluation and stays out of review and training.">
      <DataTable caption="Review rounds" rows={data.rounds} columns={[
        { key: 'id', label: 'Round', render: (row) => row.id === 'B5' ? '—' : row.id }, { key: 'batch', label: 'Batch' }, { key: 'alerts', label: 'Alerts' },
        { key: 'reviewers', label: 'Reviewers', render: (row) => row.reviewers.join(', ') || '—' },
        { key: 'double', label: 'Double review', render: (row) => row.sample
          ? <button className="workspace-text-button" type="button" onClick={() => setSampling(row)}>{row.double} alerts · seed {row.seed}</button>
          : row.double ? `${row.double} alerts · seed ${row.seed}` : '—' },
        { key: 'status', label: 'Status', render: (row) => <Badge tone={roundTones[row.status]}>{row.status}{row.status === 'Open' ? ' · Blind' : row.detail ? ` · ${row.detail}` : ''}</Badge> },
        { key: 'time', label: 'Opened → closed' },
        { key: 'action', label: 'Action', render: (row) => {
          if (row.status === 'Closed') return <Link className="workspace-link" to={`/reports/round-quality?round=${row.id}`}>Report</Link>
          if (row.status === 'Open') return <Button kind="quiet" onClick={() => setClosing(row)}>Close round…</Button>
          return row.status === 'Planned' ? <a className="workspace-link" href="#round-setup">Set up</a> : '—'
        } },
      ]} />
    </Panel>
    <div className="workspace-review-grid">
      {next.status === 'Planned' && <div id="round-setup"><Panel title="Set up round B4" description="Open after B3 closes. Reviewers see only the assigned batch.">
        <form className="workspace-form" onSubmit={start}>
          <SelectField label="Batch" options={[{ value: 'B4', label: 'B4 · 134 alerts (event-time order)' }]} value="B4" onChange={() => {}} disabled />
          <fieldset><legend>Reviewers</legend><div className="workspace-checkbox-grid">
            {options.map(({ id, name, disabled }) => <Check key={id} checked={selectedReviewers.includes(name)} disabled={disabled}
              onChange={(checked) => setReviewers((current) => checked ? [...new Set([...current, name])] : current.filter((item) => item !== name))}>{name}{disabled ? ' · Unavailable' : ''}</Check>)}
          </div></fieldset>
          <Facts items={[[ 'Double review', `20% · ${sampleSize} alerts × 2 reviewers` ]]} />
          <div className="workspace-filters">
            <Field label="Random seed"><input type="number" min="0" max="4294967295" step="1" value={seed} onChange={(event) => setSeed(event.target.value)} required /></Field>
            <Button onClick={() => setSeed(String(crypto.getRandomValues(new Uint32Array(1))[0]))}>New seed</Button>
          </div>
          <Notice>Other reviewers’ decisions and conflict flags stay hidden until this round closes.</Notice>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="workspace-actions"><Button kind="primary" type="submit" disabled={Boolean(open)}>Create round B4</Button>{open && <span className="workspace-muted">Available after {open.id} closes</span>}</div>
        </form>
      </Panel></div>}
      {open && <Panel title={`Close round ${open.id}`} description="Closing ends review for every reviewer.">
        <div className="workspace-stack">
          <Facts items={[
            ['Reviewed', `${number.format(open.reviewed)} / ${number.format(open.alerts)}`],
            ['Double-reviewed', `${open.doubleReviewed} / ${open.double}`],
          ]} />
          <progress className="workspace-progress" aria-label="Reviewed alerts" value={open.reviewed} max={open.alerts} />
          {open.reviewed < open.alerts && <Notice tone="warning">{open.alerts - open.reviewed} alerts still need review.</Notice>}
          <div className="workspace-actions"><Button onClick={() => setClosing(open)}>Close round {open.id}…</Button></div>
        </div>
      </Panel>}
    </div>
    {closing && <Modal title={`Close round ${closing.id}?`} onClose={() => setClosing(null)}
      description="Reviews stop immediately in this preview. Closed-round conflicts and flags become visible.">
      <div className="workspace-actions"><Button kind="danger" onClick={closeRound}>Close round</Button><Button onClick={() => setClosing(null)}>Cancel</Button></div>
    </Modal>}
    {sampling && <Modal title={`${sampling.id} double-review sample`} onClose={() => setSampling(null)} description={`Seed ${sampling.seed} · ${sampling.sample.length} selected alert IDs`}>
      <p>{sampling.sample.join(' · ')}</p>
    </Modal>}
  </WorkspacePage>
}
