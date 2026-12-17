import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Badge, Button, DataTable, Facts, Field, Modal, Notice, Panel, WorkspacePage } from './WorkspaceUI.jsx'
import { displayDate } from './workspaceDemo.js'
import { overlaps, subnet, zoneFor } from './networkData.js'

const emptyZone = { id: '', cidr: '', description: '' }

export function NetworkZones({ data, commit, actor }) {
  const [editing, setEditing] = useState(null)
  const [draft, setDraft] = useState(emptyZone)
  const [remove, setRemove] = useState(null)
  const [ip, setIp] = useState('')
  const [test, setTest] = useState(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const log = data.audit.filter(({ target }) => target === 'Zones')

  function edit(row) {
    setDraft(row ?? emptyZone)
    setEditing({ id: row?.id })
    setError('')
  }

  function save(event) {
    event.preventDefault()
    const id = draft.id.trim().toLowerCase()
    const cidr = draft.cidr.trim()
    const range = subnet(cidr)
    if (!/^[a-z][a-z0-9-]{1,31}$/.test(id) || ['external', 'unknown'].includes(id)) return setError('Enter a valid zone label. External and unknown are built in.')
    if (data.zones.some((row) => row.id === id && row.id !== editing.id)) return setError('That zone label already exists.')
    if (!range) return setError('Enter a valid IPv4 or IPv6 CIDR, such as 192.168.30.0/24.')
    const overlap = data.zones.find((row) => row.id !== editing.id && overlaps(range, subnet(row.cidr)))
    if (overlap) return setError(`Overlaps ${overlap.id} ${overlap.cidr}. Ranges cannot overlap.`)
    const old = data.zones.find((item) => item.id === editing.id)
    const row = { id, cidr, description: draft.description.trim(), count: old?.cidr === cidr ? old.count : 0 }
    commit((current) => ({ ...current, zones: editing.id ? current.zones.map((item) => item.id === editing.id ? row : item) : [...current.zones, row] }),
      { user: actor.username, event: 'Configuration', target: 'Zones', detail: `${editing.id ? 'Updated' : 'Added'} ${id} ${cidr}` })
    setEditing(null)
    setTest(null)
    setMessage(`Saved ${id} for future imports.`)
  }

  function removeZone() {
    commit((current) => ({ ...current, zones: current.zones.filter(({ id }) => id !== remove.id) }),
      { user: actor.username, event: 'Configuration', target: 'Zones', detail: `Removed ${remove.id} ${remove.cidr}` })
    setMessage(`Removed ${remove.id}.`)
    setTest(null)
    setRemove(null)
  }

  return <WorkspacePage title="Network Zones" description="Define source and destination zones for future imports."
    actions={<Button kind="primary" onClick={() => edit()}><Plus size={16} /> Add mapping</Button>}>
    {message && <Notice tone="success">{message}</Notice>}
    <div className="workspace-review-grid">
      <Panel title="Subnet mappings"><DataTable caption="Network zone mappings" rows={data.zones} columns={[
        { key: 'id', label: 'Zone label' }, { key: 'cidr', label: 'Subnet (CIDR)' }, { key: 'description', label: 'Description' },
        { key: 'count', label: 'Matched (src + dst)' }, { key: 'actions', label: 'Actions', render: (row) => <div className="workspace-actions">
          <Button kind="quiet" onClick={() => edit(row)}>Edit</Button><Button kind="quiet" onClick={() => setRemove(row)}>Remove</Button>
        </div> },
      ]} /></Panel>
      <div className="workspace-stack">
        <Panel title="Built-in rules"><Facts items={[
          ['external', 'A valid IP address with no matching subnet.'], ['unknown', 'An invalid or missing IP address.'],
        ]} /></Panel>
        <Panel title="Test an address"><form className="workspace-form" onSubmit={(event) => { event.preventDefault(); setTest(zoneFor(ip, data.zones)) }}>
          <Field label="IP address"><input value={ip} onChange={(event) => { setIp(event.target.value); setTest(null) }} placeholder="205.174.165.73" required /></Field>
          <div className="workspace-actions"><Button type="submit">Check</Button>{test && <span role="status">Result <Badge tone={test === 'unknown' ? 'warning' : 'success'}>{test}</Badge></span>}</div>
        </form></Panel>
      </div>
    </div>
    <Panel title="Change log"><DataTable caption="Network zone change log" rows={log} columns={[
      { key: 'time', label: 'Time', render: (row) => displayDate(row.time, data.preferences.timezone) }, { key: 'user', label: 'User' }, { key: 'detail', label: 'Change' },
    ]} /></Panel>
    {editing && <Modal title={editing.id ? 'Edit mapping' : 'Add mapping'} onClose={() => setEditing(null)} description="Mappings apply to alerts imported after saving.">
      <form className="workspace-form" onSubmit={save}>
        <Field label="Zone label"><input value={draft.id} onChange={(event) => setDraft({ ...draft, id: event.target.value })} required /></Field>
        <Field label="Subnet (CIDR)"><input value={draft.cidr} onChange={(event) => setDraft({ ...draft, cidr: event.target.value })} required /></Field>
        <Field label="Description"><textarea value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></Field>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="workspace-actions"><Button type="submit" kind="primary">Save mapping</Button><Button onClick={() => setEditing(null)}>Cancel</Button></div>
      </form>
    </Modal>}
    {remove && <Modal title={`Remove ${remove.id} mapping`} onClose={() => setRemove(null)} description="New imports will classify addresses without another matching subnet as external.">
      <div className="workspace-actions"><Button kind="danger" onClick={removeZone}>Remove mapping</Button><Button onClick={() => setRemove(null)}>Cancel</Button></div>
    </Modal>}
  </WorkspacePage>
}

