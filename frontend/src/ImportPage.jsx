// Data Import (System Admin): wireframe 07 "Upload EVE File" and wireframe 08 "Data Import – Result"
// (A-IN-01 to A-IN-06). /admin/imports shows the latest result; /admin/imports/upload opens the upload step.
import { useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Bar, BarChart, Cell, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api, formatTime, useApi } from './api.js'
import { Pager, StateBox, ThresholdKey } from './WireframeUI.jsx'
import { Modal } from './WorkspaceUI.jsx'

const DEFAULT_MAX = 100 * 1024 * 1024
const EXTENSIONS = ['.json', '.jsonl', '.ndjson', '.eve']
const mb = (bytes) => `${Math.round(bytes / (1024 * 1024))} MB`
const size = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${(bytes / 1024).toFixed(1)} KB`)
const count = (value) => (value ?? 0).toLocaleString('en-US')
const hhmm = (iso) => iso.slice(11, 16)
const BATCHES = [['', 'Choose batch'], ['B0', 'B0 · pilot'], ['B1', 'B1'], ['B2', 'B2'], ['B3', 'B3'], ['B4', 'B4'],
  ['B5', 'B5 · final evaluation holdout']]

function UploadStep({ maxBytes, onDone, onCancel }) {
  const input = useRef(null)
  const [file, setFile] = useState(null)
  const [batch, setBatch] = useState('')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const wrongType = file && !EXTENSIONS.some((ext) => file.name.toLowerCase().endsWith(ext))
  const tooLarge = file && file.size > maxBytes
  const status = !file ? '' : working ? 'Importing…' : wrongType ? 'Not an EVE JSON file' : tooLarge ? `Larger than ${mb(maxBytes)}` : 'Ready to import'

  function choose(next) {
    if (working || !next) return
    setFile(next)
    setError('')
  }

  async function start() {
    if (!file || working || wrongType || tooLarge) return
    setWorking(true)
    setError('')
    const form = new FormData()
    form.append('file', file)
    form.append('batch', batch)
    try {
      const startTime = performance.now()
      const receipt = await api('/imports', { method: 'POST', form })
      onDone(receipt, (performance.now() - startTime) / 1000)
    } catch (failure) {
      setError(failure.status && failure.status < 500 ? failure.message :
        'Import outcome unknown. Check Data Import history for this file before retrying.')
    } finally {
      setWorking(false)
    }
  }

  return <main className="wf-page">
    <h1>Data Import – Upload EVE File</h1>
    <ApprovedSource maxSize={mb(maxBytes)} />
    <div className={`di-drop${dragging ? ' dragging' : ''}`}
      onDragOver={(event) => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)}
      onDrop={(event) => { event.preventDefault(); setDragging(false); choose(event.dataTransfer.files[0]) }}>
      <p>Drag and drop an EVE JSON file (eve.json) here<br />or</p>
      <button type="button" className="wf-button primary" disabled={working} onClick={() => input.current?.click()}>Browse files</button>
      <input ref={input} type="file" accept={EXTENSIONS.join(',')} hidden aria-label="EVE JSON file" onChange={(event) => choose(event.target.files[0])} />
      <small>Accepted: EVE JSON only ({EXTENSIONS.join(', ')}, one JSON event per line)</small>
    </div>
    <h2 className="wf-section-title">Selected file</h2>
    <table className="wf-table">
      <thead><tr><th>File name</th><th>Size</th><th>Format</th><th>Batch</th><th>Status</th></tr></thead>
      <tbody>{file ? <tr>
        <td>{file.name}</td><td>{size(file.size)}</td><td>{wrongType ? 'Unknown' : 'EVE JSON'}</td>
        <td><select aria-label="Batch" value={batch} disabled={working} onChange={(event) => setBatch(event.target.value)}>
          {BATCHES.map(([value, label]) => <option key={value} value={value} disabled={!value}>{label}</option>)}</select></td>
        <td className={wrongType || tooLarge ? 'di-bad' : undefined}>{status}</td>
      </tr> : <tr className="muted"><td colSpan={5}>No file selected yet.</td></tr>}</tbody>
    </table>
    <p className="di-rules">Every file belongs to one batch of the manifest (B0 pilot · B1–B4 review rounds · B5 holdout). Lines without a signature ID or valid timestamp are rejected · severity must be 1–3 · duplicates are counted · non-alert events are skipped.
      {batch === 'B5' && ' B5 alerts are kept for the final evaluation and are never reviewed.'}</p>
    {error && <p className="di-error" role="alert">Import refused: {error}</p>}
    <div className="wf-actions">
      <button type="button" className="wf-button" disabled={working} onClick={onCancel}>Cancel</button>
      <button type="button" className="wf-button primary" disabled={!file || !batch || working || wrongType || tooLarge} onClick={start}>{working ? 'Importing…' : 'Start import'}</button>
    </div>
  </main>
}

function Outcome({ result }) {
  const total = result.imported + result.rejected + result.duplicates
  const parts = [['Imported', result.imported, '#4a8c5c'], ['Rejected', result.rejected, '#c0392b'], ['Duplicate', result.duplicates, '#d89b2b']]
  return <section className="wf-card">
    <h2>Outcome of {count(total)} alert records in this file</h2>
    <div className="di-donut">
      <div className="di-donut-chart">
        <ResponsiveContainer>
          <PieChart>
            <Pie data={parts.map(([name, value, fill]) => ({ name, value, fill }))} dataKey="value" innerRadius="70%" outerRadius="100%"
              startAngle={90} endAngle={-270} stroke="#fff" isAnimationActive={false}>
              {parts.map(([name, , fill]) => <Cell key={name} fill={fill} />)}
            </Pie>
            <Tooltip formatter={(value, name) => [count(value), name]} />
          </PieChart>
        </ResponsiveContainer>
        <div className="di-donut-label"><strong>{total ? `${(result.imported / total * 100).toFixed(1)}%` : '—'}</strong><span>imported</span></div>
      </div>
      <ul className="di-donut-legend">{parts.map(([name, value, fill]) => <li key={name}><i style={{ background: fill }} />{name} · {count(value)}</li>)}</ul>
    </div>
  </section>
}

function PerMinute({ activity }) {
  if (!activity) return <section className="wf-card"><h2>Alert records per minute in the file</h2><StateBox title="No alerts were imported from this file" /></section>
  const rows = activity.minutes.map((point) => ({ ...point, label: hhmm(point.time), burst: point.count > activity.threshold }))
  const burst = activity.bursts[0]
  const first = rows[0]?.label, last = rows.at(-1)?.label
  return <section className="wf-card">
    <h2>Alert records per minute in the file · {first}–{last} UTC shown</h2>
    <p className="wf-sub">{burst ? `Spike at ${hhmm(burst.start)}–${hhmm(burst.end)} · busiest minute ${hhmm(activity.peak.time)} with ${activity.peak.count}`
      : `No burst · busiest minute ${hhmm(activity.peak.time)} with ${activity.peak.count}`}
      {activity.span_minutes > 20 ? ` · file covers ${count(activity.span_minutes)} minutes` : ''}</p>
    <ThresholdKey>Burst threshold: {activity.threshold} records/minute (median + 3×MAD) · red bars are above it</ThresholdKey>
    <div style={{ height: 230 }}>
      <ResponsiveContainer>
        <BarChart data={rows} margin={{ top: 22, right: 10, bottom: 0, left: -16 }} barCategoryGap={1}>
          <XAxis dataKey="label" interval={2} tickLine={false} fontSize={11} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={11}
            domain={[0, (max) => Math.ceil(Math.max(max, activity.threshold) * 1.3)]} />
          <Tooltip formatter={(value) => [value, 'Alert records']} labelFormatter={(label) => `${label} UTC`} />
          <ReferenceLine y={activity.threshold} stroke="#c0392b" strokeDasharray="5 4" />
          {burst && <ReferenceLine x={hhmm(burst.start)} stroke="#c0392b" strokeDasharray="4 3" />}
          <Bar dataKey="count" isAnimationActive={false}>{rows.map((row) => <Cell key={row.time} fill={row.burst ? '#c0392b' : '#3b6ea8'} />)}</Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  </section>
}

function Result({ result, imports, onSelect, onAnother, timing }) {
  const navigate = useNavigate()
  const [page, setPage] = useState(1)
  const per = 10
  const rejected = result.issues ?? []
  const shown = rejected.slice((page - 1) * per, page * per)
  const unknown = result.unknown_zone_values ?? []
  return <main className="wf-page">
    <div className="wf-head">
      <h1>Data Import – Result</h1>
      <span className="wf-spacer" />
      {imports.length > 1 && <select className="di-select" aria-label="Show import" value={result.id} onChange={(event) => onSelect(Number(event.target.value))}>
        {imports.map((item) => <option key={item.id} value={item.id}>Import #{item.id} · {item.file_name}</option>)}</select>}
    </div>
    <div className="wf-stat-row">
      <div className="wf-stat green"><span>Imported</span><strong>{count(result.imported)}</strong></div>
      <div className="wf-stat red"><span>Rejected</span><strong>{count(result.rejected)}</strong></div>
      <div className="wf-stat orange"><span>Duplicates</span><strong>{count(result.duplicates)}</strong></div>
      <div className="wf-stat grey"><span>Non-alert events (skipped)</span><strong>{count(result.non_alert)}</strong></div>
    </div>
    <div className="di-charts"><Outcome result={result} /><PerMinute activity={result.activity} /></div>
    <h2 className="wf-section-title">Rejected records ({count(result.rejected)})</h2>
    {rejected.length ? <>
      <table className="wf-table">
        <thead><tr><th>Line</th><th>Reason</th><th>Field</th><th>Excerpt</th></tr></thead>
        <tbody>{shown.map((row, index) => <tr key={`${row.line}-${index}`}>
          <td>{count(row.line)}</td><td>{row.reason}</td><td>{row.field}</td>
          <td><code className="di-excerpt" title={row.content}>{row.excerpt}</code></td>
        </tr>)}</tbody>
      </table>
      <div className="di-pager-row">
        <span className="wf-muted">Showing {shown.length} of {count(result.rejected)} rejected records{result.rejected > rejected.length ? ` (the first ${count(rejected.length)} are kept with their content)` : ''}</span>
        <Pager page={page} pages={Math.ceil(rejected.length / per)} onChange={setPage} label="Rejected record pages" />
      </div>
    </> : <StateBox title="No rejected records">Every alert record in this file could be read.</StateBox>}
    <div className="di-boxes">
      <div className="wf-box-text">
        <b>Import provenance</b> · import #{result.id} · {formatTime(result.imported_at)} · by {result.imported_by}<br />
        Source: {result.source}{result.source_version ? ` (${result.source_version})` : ''}<br />
        Security Onion {result.security_onion_version ?? 'not recorded'} · Suricata {result.suricata_version ?? 'not recorded'} · ruleset {result.ruleset ?? 'not recorded'}<br />
        Replay procedure: {result.replay_procedure ?? 'not recorded'}<br />
        File {result.file_name} · {size(result.size_bytes)} · SHA-256 <code title={result.sha256}>{result.sha256.slice(0, 4)}…{result.sha256.slice(-4)}</code><br />
        {timing?.id === result.id && <>This file only · {count(result.imported)} new alerts · {timing.seconds.toFixed(3)} s from upload to receipt, excluding detection and dashboard rendering<br /></>}
        Batch {result.batch ?? 'not set (imported before batches were required)'} · subnet map {result.zone_map_version} · weights {result.weights_version} · all imports so far: {count(result.all_alerts)} alerts (Overview total)
      </div>
      <div className="wf-box-text">
        <b>Unknown-zone values ({unknown.length})</b> · still imported, zone = Unknown<br />
        {unknown.length ? unknown.slice(0, 6).map((item, index) => <span key={index}>line {count(item.line)} · {item.field} "{item.value}"<br /></span>)
          : 'None: every address could be parsed.'}
        {unknown.length > 6 && <>… and {unknown.length - 6} more</>}
      </div>
    </div>
    <div className="wf-actions">
      <button type="button" className="wf-button" onClick={onAnother}>Import another file</button>
      <button type="button" className="wf-button primary" onClick={() => navigate('/')}>Open Overview</button>
    </div>
  </main>
}

export function DataImport({ uploadByDefault = false }) {
  const { state } = useLocation()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const list = useApi('/imports')
  const [fresh, setFresh] = useState(null)
  const chosen = Number(params.get('import')) || null
  const activeId = fresh?.id ?? chosen ?? list.data?.items[0]?.id
  const detail = useApi(activeId && !fresh ? `/imports/${activeId}` : null, { keep: false })
  const maxBytes = list.data?.limits?.max_bytes ?? DEFAULT_MAX

  if (list.error) return <main className="wf-page"><h1>Data Import</h1><StateBox title="Could not load imports" onRetry={list.reload} tall /></main>
  if (!list.data) return <main className="wf-page"><h1>Data Import</h1><StateBox title="Loading imports…" /></main>
  if (uploadByDefault || !list.data.items.length) {
    return <UploadStep maxBytes={maxBytes} onCancel={() => navigate(list.data.items.length ? '/admin/imports' : '/')}
      onDone={(result, seconds) => { list.reload(); navigate(`/admin/imports?import=${result.id}`, { state: { timing: { id: result.id, seconds } } }) }} />
  }
  const result = fresh ?? detail.data
  if (detail.error) return <main className="wf-page"><h1>Data Import – Result</h1><StateBox title="Could not load this import" onRetry={detail.reload} tall /></main>
  if (!result) return <main className="wf-page"><h1>Data Import – Result</h1><StateBox title="Loading the import result…" /></main>
  return <Result key={result.id} result={result} imports={list.data.items} timing={state?.timing}
    onSelect={(id) => { setFresh(null); setParams({ import: String(id) }) }}
    onAnother={() => { setFresh(null); navigate('/admin/imports/upload') }} />
}


const SOURCE_FIELDS = [
  ['source', 'Source name', 255], ['security_onion_version', 'Security Onion version', 64], ['suricata_version', 'Suricata version', 64],
  ['ruleset', 'Ruleset', 200], ['replay_procedure', 'Replay procedure', 500],
]

/** A01-FR07 / A01-FR08 / NFR-INT-06: the approved alert source and its versions. Only the System Admin can read or change it (the Data Import page is an admin page). */
function ApprovedSource({ maxSize }) {
  const { data, error, reload } = useApi('/import-source')
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({})
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  if (error) return <p className="wf-muted">The approved source could not be loaded: {error.message ?? String(error)}</p>
  if (!data) return null
  const current = data.current
  const start = () => { setForm(Object.fromEntries(SOURCE_FIELDS.map(([key]) => [key, current[key] ?? '']))); setMessage(''); setEditing(true) }
  const save = async (event) => {
    event.preventDefault()
    setSaving(true); setMessage('')
    try {
      await api('/import-source', { method: 'POST', body: { version: current.version, ...form } })
      setEditing(false); reload()
    } catch (failure) {
      setMessage(`Nothing was saved. ${failure.message}`)
    } finally { setSaving(false) }
  }
  const missing = SOURCE_FIELDS.slice(1).filter(([key]) => !current[key]).map(([, label]) => label)
  const facts = [current.source, current.security_onion_version && `Security Onion ${current.security_onion_version}`,
    current.suricata_version && `Suricata ${current.suricata_version}`, current.ruleset && `ruleset ${current.ruleset}`].filter(Boolean).join(' · ')
  return <>
    <p className="wf-info di-source"><span aria-hidden="true">ⓘ</span>
      <span><b>Approved alert source{current.version ? ` (${current.version})` : ''}:</b> {facts}. Other sources are not accepted. File type: EVE JSON · maximum size {maxSize}. Each import records the source version in force.</span>
      <button type="button" className="wf-link-button" onClick={start}>Edit</button></p>
    {missing.length > 0 && <p className="di-source-warn" role="status"><span aria-hidden="true">⚠</span>
      <span><b>Not recorded yet:</b> {missing.join(', ')}. Record them before importing so every alert can be traced to the environment that produced it.</span>
      <button type="button" className="wf-button" onClick={start}>Record source details</button></p>}
    {editing && <Modal title="Approved alert source" description={`Current: ${current.version ?? 'default, no version saved'} · only the System Admin can change it`} onClose={() => setEditing(false)}>
      <form className="di-source-form" onSubmit={save}>
        {SOURCE_FIELDS.map(([key, label, limit]) => <label key={key} className="workspace-field">{label}
          {key === 'replay_procedure'
            ? <textarea rows={3} value={form[key]} maxLength={limit} placeholder="e.g. PCAP file, tcpreplay command and speed, Security Onion Import Node" onChange={(event) => setForm({ ...form, [key]: event.target.value })} />
            : <input value={form[key]} maxLength={limit} required={key === 'source'} onChange={(event) => setForm({ ...form, [key]: event.target.value })} />}
        </label>)}
        {message && <p role="alert" className="di-bad">{message}</p>}
        <p className="wf-muted">Saving adds a new version ({data.versions.length ? `s${data.versions.length + 1}` : 's1'}). It applies to imports from now on; earlier imports keep the version they ran with.</p>
        {data.versions.length > 0 && <details><summary>Version history ({data.versions.length})</summary>
          <table className="wf-table"><thead><tr><th>Version</th><th>Security Onion</th><th>Suricata</th><th>Ruleset</th><th>Saved by</th><th>Imports</th></tr></thead>
            <tbody>{data.versions.map((row) => <tr key={row.version}><td>{row.version}{row.current ? ' (current)' : ''}</td>
              <td>{row.security_onion_version ?? '—'}</td><td>{row.suricata_version ?? '—'}</td><td>{row.ruleset ?? '—'}</td>
              <td>{row.created_by} · {formatTime(row.created_at)}</td><td>{row.imports}</td></tr>)}</tbody></table>
        </details>}
        <div className="wf-actions">
          <button type="button" className="wf-button" disabled={saving} onClick={() => setEditing(false)}>Cancel</button>
          <button type="submit" className="wf-button primary" disabled={saving}>{saving ? 'Saving…' : 'Save new version'}</button>
        </div>
      </form>
    </Modal>}
  </>
}
