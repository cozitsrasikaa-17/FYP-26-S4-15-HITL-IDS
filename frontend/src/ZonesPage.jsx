// Network Zones (System Admin, wireframe 09, A-IN-06, PUM 4.3.3). Edits are staged on the page and stored
// as a new map version with Save changes; a new version applies only to later imports.
import { useState } from 'react'
import { Bar, BarChart, Cell, LabelList, ResponsiveContainer, XAxis, YAxis } from 'recharts'
import { api, formatTime, useApi } from './api.js'
import { StateBox } from './WireframeUI.jsx'

const CIDR = /^[0-9a-fA-F:.]+\/\d{1,3}$/
const ZONE_COLORS = ['#5b7fa8', '#3b6ea8', '#7a9cc4', '#2f5d8c', '#8fb0d4']
const count = (value) => (value ?? 0).toLocaleString('en-US')

export function NetworkZones() {
  const { data, error, reload } = useApi('/zones')
  const [staged, setRanges] = useState(null) // null = no unsaved edits
  const [draft, setDraft] = useState({ cidr: '', zone: '' })
  const [editing, setEditing] = useState(null)
  const [message, setMessage] = useState(null)
  const [saving, setSaving] = useState(false)

  if (error) return <main className="wf-page"><h1>Network Zones</h1><StateBox title="Could not load network zones" onRetry={reload} tall /></main>
  if (!data) return <main className="wf-page"><h1>Network Zones</h1><StateBox title="Loading network zones…" /></main>

  const savedRanges = data.ranges.map(({ cidr, zone }) => ({ cidr, zone }))
  const ranges = staged ?? savedRanges
  const saved = JSON.stringify(savedRanges)
  const changed = JSON.stringify(ranges) !== saved
  const alertsFor = (zone) => data.per_zone.find((p) => p.zone === zone)?.alerts ?? 0
  const chart = [...data.per_zone].sort((a, b) => (['External', 'Unknown'].includes(a.zone) - ['External', 'Unknown'].includes(b.zone)) || b.alerts - a.alerts)

  function add(event) {
    event.preventDefault()
    const cidr = draft.cidr.trim(), zone = draft.zone.trim()
    if (!CIDR.test(cidr)) return setMessage({ tone: 'error', text: 'Enter a subnet in CIDR form, for example 192.168.10.32/28.' })
    if (!zone) return setMessage({ tone: 'error', text: 'Enter a zone label.' })
    if (['external', 'unknown'].includes(zone.toLowerCase())) return setMessage({ tone: 'error', text: 'External and Unknown are assigned automatically.' })
    if (ranges.some((r, index) => r.cidr === cidr && index !== editing)) return setMessage({ tone: 'error', text: `${cidr} is already listed.` })
    setRanges(editing == null ? [...ranges, { cidr, zone }] : ranges.map((r, index) => (index === editing ? { cidr, zone } : r)))
    setDraft({ cidr: '', zone: '' })
    setEditing(null)
    setMessage({ tone: 'info', text: 'Not saved yet: select Save changes to store a new map version.' })
  }

  async function save() {
    setSaving(true)
    try {
      const result = await api('/zones', { method: 'POST', body: { version: data.version, ranges } })
      setMessage({ tone: 'success', text: `Saved as zone map ${result.version}. It applies to later imports; imported alerts keep their zones.` })
      setRanges(null)
      reload()
    } catch (failure) {
      setMessage({ tone: 'error', text: failure.message })
    } finally {
      setSaving(false)
    }
  }

  return <main className="wf-page">
    <h1>Network Zones</h1>
    <p className="wf-info"><span aria-hidden="true">ⓘ</span><span>Alerts are tagged with source and destination zones from these ranges. Any other valid address is External; an address that cannot be parsed is Unknown and is listed in the import summary. A change applies only to later imports. The most specific range wins when ranges overlap.</span></p>
    <div className="nz-layout">
      <div className="nz-left">
        <table className="wf-table">
          <thead><tr><th>Subnet (CIDR)</th><th>Zone label</th><th>Alerts</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {ranges.map((range, index) => <tr key={range.cidr} className={editing === index ? 'shaded' : undefined}>
              <td>{range.cidr}</td><td>{range.zone}</td><td>{count(alertsFor(range.zone))}</td>
              <td className="nz-row-actions">
                <button type="button" className="wf-small-button" onClick={() => { setEditing(index); setDraft(range); setMessage(null) }}>Edit</button>
                <button type="button" className="wf-small-button danger" onClick={() => { setRanges(ranges.filter((_, i) => i !== index)); setEditing(null); setMessage({ tone: 'info', text: `${range.cidr} removed from the list. Select Save changes to store it.` }) }}>Delete</button>
              </td>
            </tr>)}
            <tr className="muted"><td>Any other valid IP</td><td>External</td><td>{count(data.external)}</td><td className="wf-muted">Automatic</td></tr>
            <tr className="muted"><td>Cannot be parsed</td><td>Unknown</td><td>{count(data.unknown)}</td><td className="wf-muted">Automatic</td></tr>
          </tbody>
        </table>
        <p className="wf-muted">Alerts = imported alerts by destination zone. Current map {data.version}.</p>

        <form className="nz-add" onSubmit={add}>
          <h2 className="wf-section-title">{editing == null ? 'Add a range' : `Edit ${ranges[editing]?.cidr}`}</h2>
          <div className="nz-fields">
            <label>Subnet (CIDR)<input value={draft.cidr} maxLength={64} placeholder="e.g. 192.168.10.32/28" onChange={(event) => setDraft({ ...draft, cidr: event.target.value })} /></label>
            <label>Zone label<input value={draft.zone} maxLength={40} placeholder="zone label" onChange={(event) => setDraft({ ...draft, zone: event.target.value })} /></label>
          </div>
          <div className="wf-actions">
            {editing != null && <button type="button" className="wf-button" onClick={() => { setEditing(null); setDraft({ cidr: '', zone: '' }) }}>Cancel edit</button>}
            <button type="submit" className="wf-button">{editing == null ? 'Add range' : 'Update range'}</button>
          </div>
        </form>

        <h2 className="wf-section-title">Change history</h2>
        <table className="wf-table nz-history">
          <thead><tr><th>Time (UTC)</th><th>By</th><th>Change</th><th>Applies to</th></tr></thead>
          <tbody>{data.history.map((row, index) => <tr key={index}>
            <td>{formatTime(row.time)}</td><td>{row.by}</td><td>{row.change} <small>map {row.version}</small></td><td>{row.applies_to}</td>
          </tr>)}</tbody>
        </table>
        <p className="wf-muted">Changes are recorded in the Audit Log.</p>
      </div>

      <div className="nz-right">
        <section className="wf-card nz-chart">
          <h2>Alerts per zone</h2>
          <p className="wf-sub">All imports · alerts by destination zone</p>
          <p className="nz-total">Total {count(data.total)} alerts</p>
          {chart.length ? <div style={{ height: Math.max(160, chart.length * 64) }}>
            <ResponsiveContainer>
              <BarChart data={chart} layout="vertical" margin={{ top: 4, right: 48, bottom: 4, left: 8 }} barCategoryGap="18%">
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="zone" width={110} tickLine={false} axisLine={false} fontSize={13} />
                <Bar dataKey="alerts" isAnimationActive={false}>
                  {chart.map((row, index) => <Cell key={row.zone} fill={row.zone === 'External' ? '#9ca3ab' : row.zone === 'Unknown' ? '#c8d3df' : ZONE_COLORS[index % ZONE_COLORS.length]} />)}
                  <LabelList dataKey="alerts" position="right" fontSize={13} fontWeight={700} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div> : <StateBox title="No alerts yet">Counts appear after the first import.</StateBox>}
        </section>
        {message && <p className={`nz-message ${message.tone}`} role={message.tone === 'error' ? 'alert' : 'status'}>{message.text}</p>}
        <div className="wf-actions">
          {changed && <button type="button" className="wf-button" disabled={saving} onClick={() => { setRanges(null); setEditing(null); setMessage(null) }}>Discard</button>}
          <button type="button" className="wf-button primary" disabled={!changed || saving} onClick={save}>{saving ? 'Saving…' : 'Save changes'}</button>
        </div>
      </div>
    </div>
  </main>
}
