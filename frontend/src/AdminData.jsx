import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, Plus, Upload } from 'lucide-react'
import { liveImportPath } from './alertApi.js'
import { Badge, Button, DataTable, Facts, Field, Modal, Notice, Panel, SelectField, Stats, WorkspacePage } from './WorkspaceUI.jsx'
import { downloadCsv } from './fileDownload.js'
import { displayDate, isInDateRange, statusHistory, timestamp } from './workspaceDemo.js'
import { fileHash, MAX_EVE_BYTES, overlaps, parseEve, subnet, zoneFor } from './networkData.js'
import DailyBreakdown from './DailyBreakdown.jsx'
import { groupByDay } from './dailyBreakdown.js'

const emptyZone = { id: '', cidr: '', description: '' }
const any = (label) => ({ value: '', label })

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

const captureDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Other sample capture']

function UploadDialog({ data, actor, commit, close }) {
  const [file, setFile] = useState(null)
  const [capture, setCapture] = useState('')
  const [batch, setBatch] = useState('')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')

  function select(next) {
    if (working) return
    setFile(next ?? null)
    setError(next?.size > MAX_EVE_BYTES ? 'The file exceeds the 100 MB limit.' : '')
  }

  async function upload(event) {
    event.preventDefault()
    if (!file || !capture || !batch || working) return
    if (file.size > MAX_EVE_BYTES || !/\.(json|jsonl|ndjson)$/i.test(file.name)) {
      setError('Select an EVE JSON file no larger than 100 MB.')
      return
    }
    setWorking(true)
    setError('')
    try {
      const buffer = await file.arrayBuffer()
      const hash = await fileHash(buffer)
      const key = hash
      const { zoneMatches, ...summary } = parseEve(new TextDecoder().decode(buffer), data.importKeys.includes(key), data.zones)
      if (!summary.alerts && !summary.skipped) {
        setError('No readable EVE events were found. Choose a line-delimited Suricata EVE file.')
        return
      }
      const id = Math.max(...data.imports.map((row) => row.id), 0) + 1
      const row = {
        id, name: file.name, time: new Date().toISOString(), ...summary,
        provenance: `${capture} · Batch ${batch} · Security Onion 3.x · SHA-256 ${hash.slice(0, 8)}…${hash.slice(-4)}`,
        result: summary.rejected ? 'Completed with rejections' : 'Completed',
      }
      commit((current) => ({
        ...current,
        imports: [row, ...current.imports],
        importKeys: [...new Set([...current.importKeys, key])],
        zones: current.zones.map((zone) => ({ ...zone, count: zone.count + (zoneMatches[zone.id] ?? 0) })),
      }),
        { user: actor.username, event: 'Import', target: `Import #${id}`, detail: `${row.imported} imported · ${row.duplicates} duplicates · ${row.rejected} rejected` })
      close(id)
    } catch {
      setError('Could not read the selected file. Choose it again and retry.')
    } finally {
      setWorking(false)
    }
  }

  return <Modal title="Upload Suricata EVE JSON" onClose={() => { if (!working) close() }} description="Preview import from an approved Security Onion capture. The browser reads the file locally.">
    <form className="workspace-form" onSubmit={upload}>
      <div className="workspace-dropzone" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); select(event.dataTransfer.files[0]) }}>
        <Field label="Drag an EVE JSON file here, or browse" hint="Line-delimited EVE JSON · Up to 100 MB"><input type="file" accept=".json,.jsonl,.ndjson" disabled={working}
          onChange={(event) => select(event.target.files[0])} /></Field>
        {file && <p className="workspace-muted">{file.name} · {(file.size / (1024 * 1024)).toFixed(2)} MB</p>}
      </div>
      <SelectField label="Capture day" value={capture} onChange={setCapture} options={[any('Choose capture day'), ...captureDays]} disabled={working} required />
      <SelectField label="Batch" value={batch} onChange={setBatch} options={[any('Choose batch'), ...data.rounds.map(({ id }) => id)]} disabled={working} required />
      <Facts items={[[ 'Source environment', 'Security Onion 3.x · Suricata 8.0.x' ], ['Duplicate checks', 'Event identity within the file and repeated file checks']]} />
      {error && <Notice tone="error">{error}</Notice>}
      <div className="workspace-actions"><Button type="submit" kind="primary" disabled={working || !file || !capture || !batch}>{working ? 'Reading file…' : 'Upload'}</Button>
        <Button disabled={working} onClick={() => close()}>Cancel</Button></div>
    </form>
  </Modal>
}

const importMetrics = [
  ['read', 'Records read'], ['alerts', 'Alert events'], ['skipped', 'Other events skipped'], ['imported', 'Imported'],
  ['duplicates', 'Duplicates skipped'], ['rejected', 'Rejected'], ['unknown', 'Unknown zone values'],
]

export function DataImport({ data, actor, commit, uploadByDefault = false }) {
  const [upload, setUpload] = useState(uploadByDefault)
  const [selected, setSelected] = useState(undefined)
  const active = data.imports.find(({ id }) => id === selected) ?? data.imports[0]
  return <WorkspacePage title="Data Import" description="Inspect import provenance, rejected events and duplicates."
    actions={<><Link className="workspace-link-button" to={liveImportPath}>Import into live database</Link><Button kind="primary" onClick={() => setUpload(true)}><Upload size={16} /> Upload Suricata EVE JSON</Button></>}>
    <Panel title="Approved alert source" description="Security Onion import node · EVE files from offline PCAP analysis" />
    {active && <Panel title={active.id === data.imports[0].id ? 'Last import summary' : 'Import summary'}
      description={`Import #${active.id} · ${displayDate(active.time, data.preferences.timezone)} · ${active.result}`}>
      <div className="workspace-stack">
        <Stats items={importMetrics.map(([key, label]) => ({ label, value: active[key] ?? '—', tone: key === 'rejected' && active.rejected ? 'danger' : undefined }))} />
        {active.provenance && <Facts items={[[ 'Provenance', active.provenance ]]} />}
      </div>
    </Panel>}
    <div className="workspace-split">
      <Panel title="Rejected and flagged records"><DataTable caption="Import issues" rows={active?.issues ?? []} empty="No recorded issues for this import." columns={[
        { key: 'line', label: 'Line', render: (row) => row.line ?? row.id }, { key: 'issue', label: 'Issue' }, { key: 'detail', label: 'Detail' },
      ]} /></Panel>
      <Panel title="Import history"><DataTable caption="Import history" rows={data.imports} columns={[
        { key: 'id', label: 'Import', render: (row) => <Button kind="quiet" onClick={() => setSelected(row.id)}>#{row.id}</Button> },
        { key: 'time', label: 'Time', render: (row) => displayDate(row.time, data.preferences.timezone) },
        { key: 'name', label: 'File' }, { key: 'imported', label: 'Imported' }, { key: 'result', label: 'Result' },
      ]} /></Panel>
    </div>
    {upload && <UploadDialog data={data} actor={actor} commit={commit} close={(importId) => { setUpload(false); if (importId) setSelected(importId) }} />}
    {uploadByDefault && !upload && <Link to="/admin/imports" className="workspace-link">Back to Data Import</Link>}
  </WorkspacePage>
}

const emptyAudit = { event: '', user: '', alert: '', from: '', to: '' }

export function AuditLog({ actor, data }) {
  const [draft, setDraft] = useState(emptyAudit)
  const [filters, setFilters] = useState(emptyAudit)
  const isLead = actor.role === 'lead'
  const openRounds = new Set(data.rounds.filter(({ status }) => status === 'Open').map(({ id }) => id))
  const blindAlerts = new Set(data.feedback.filter(({ round }) => openRounds.has(round)).map(({ alert }) => alert))
  const tableEvents = isLead ? [
    ...data.audit.filter(({ event, target }) => event !== 'Review status' && /^A-\d+$/i.test(target) && !blindAlerts.has(target)),
    ...statusHistory.filter(({ alert }) => !blindAlerts.has(alert)).map(({ id, time, status, previous, analyst, alert }) => ({
      id, time, user: data.users.find(({ name }) => name === analyst)?.id ?? analyst, target: alert,
      event: 'Review status', transition: `${previous} → ${status}`,
    })),
  ].sort((a, b) => timestamp(b.time) - timestamp(a.time)) : data.audit
  const dated = tableEvents.filter((row) => isInDateRange(row.time, filters))
  const rows = dated.filter(({ event, user, target }) => (!filters.event || event === filters.event) &&
    (!filters.user || user === filters.user) && target.toLowerCase().includes(filters.alert.trim().toLowerCase()))
  const eventTypes = [...new Set(dated.map(({ event }) => event))].sort()
  const update = (key, value) => setDraft((old) => ({ ...old, [key]: value }))
  return <WorkspacePage title="Audit Log" description="Read-only events ordered by time, with the actor and affected record."
    actions={<Button disabled={!rows.length} onClick={() => downloadCsv('sample-audit-log.csv', isLead ? [
      ['Time', 'User', 'Event', 'Alert', 'Before → After', 'Details'],
      ...rows.map(({ time, user, event, target, transition, detail }) => [time, user, event, target, transition, detail]),
    ] : [
      ['Time', 'User', 'Event', 'Target', 'Details'],
      ...rows.map(({ time, user, event, target, detail }) => [time, user, event, target, detail]),
    ])}><Download size={15} /> Export CSV</Button>}>
    {dated.length > 0 && <Panel title="Events per day" description="Counts visible audit events by type for the selected dates.">
      <DailyBreakdown data={groupByDay(dated, 'event', eventTypes)} series={eventTypes.map((label) => ({ label }))} />
    </Panel>}
    <form className="workspace-filters" onSubmit={(event) => { event.preventDefault(); setFilters(draft) }}>
      <SelectField label="Event" value={draft.event} onChange={(value) => update('event', value)} options={[any('All events'), ...new Set(tableEvents.map(({ event }) => event))]} />
      <SelectField label="User" value={draft.user} onChange={(value) => update('user', value)} options={[any('All users'), ...new Set(tableEvents.map(({ user }) => user))]} />
      <Field label={isLead ? 'Alert' : 'Target'}><input value={draft.alert} onChange={(event) => update('alert', event.target.value)} /></Field>
      <Field label="From"><input type="date" value={draft.from} max={draft.to || undefined} onChange={(event) => update('from', event.target.value)} /></Field>
      <Field label="To"><input type="date" value={draft.to} min={draft.from || undefined} onChange={(event) => update('to', event.target.value)} /></Field>
      <Button type="submit" kind="primary">Apply</Button>
      <Button onClick={() => { setDraft(emptyAudit); setFilters(emptyAudit) }}>Clear filters</Button>
    </form>
    <Panel><DataTable caption="Audit events" rows={rows} columns={[
      { key: 'time', label: 'Time', render: (row) => displayDate(row.time, data.preferences.timezone) }, { key: 'user', label: 'User' },
      { key: 'event', label: 'Event' }, { key: 'target', label: isLead ? 'Alert' : 'Target' },
      ...(isLead ? [{ key: 'transition', label: 'Before → After', render: ({ transition }) => transition ?? '—' }] : []),
      { key: 'detail', label: 'Details', render: ({ detail }) => detail ?? '—' },
    ]} /></Panel>
  </WorkspacePage>
}
