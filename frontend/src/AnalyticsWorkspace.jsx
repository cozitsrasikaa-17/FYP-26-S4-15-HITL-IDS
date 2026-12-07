import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Badge, Button, DataTable, EmptyState, Facts, Modal, Notice, Panel, SelectField, Stats, WorkspacePage } from './WorkspaceUI.jsx'
import { downloadCsv } from './fileDownload.js'
import { classificationTone, number } from './workspaceDemo.js'

const periodOptions = [
  { value: 'sample', label: '21–28 Nov 2026' },
  { value: 'empty', label: '1–2 Nov 2026' },
]
const sources = ['All', 'Simulated', 'Real']
const reviewDays = [20, 29, 41, 54, 62, 83, 134].map((count, index) => ({ day: String(21 + index), count }))
const analystVolumes = [['Analyst A', 112], ['Analyst B', 108], ['Analyst C', 104], ['Analyst D', 85], ['Lead S', 14]]

function AnalyticsFilters({ period, setPeriod, source, setSource, children }) {
  return <><SelectField label="Date range" options={periodOptions} value={period} onChange={setPeriod} />
    <SelectField label="Source" options={sources} value={source} onChange={setSource} />{children}</>
}

function ReviewBars({ items }) {
  const max = Math.max(1, ...items.map(([, value]) => value))
  return <div className="workspace-simple-bars">{items.map(([label, value]) => (
    <div key={label}><span>{label}</span><span className="bar-track" aria-hidden="true"><i style={{ width: `${value / max * 100}%` }} /></span><strong>{value}</strong></div>
  ))}</div>
}

export function Analytics({ actor, data }) {
  const [period, setPeriod] = useState('sample')
  const [source, setSource] = useState('All')
  const [search, setSearch] = useSearchParams()
  const personal = actor.role === 'analyst' || search.get('view') === 'analyst'
  const personalActor = personal && actor.role !== 'analyst' ? 'Analyst A' : actor.name
  const hasData = period === 'sample' && source !== 'Real'
  const open = data.rounds.find(({ status }) => status === 'Open')
  const counts = [
    { label: 'Confirmed Threat', value: 176, tone: 'danger' },
    { label: 'False Positive', value: 124, tone: 'success' },
    { label: 'Needs Investigation', value: 30, tone: 'warning' },
    { label: 'Unclassified', value: 954 },
  ]
  const total = hasData ? counts.reduce((sum, { value }) => sum + value, 0) : 0
  const cards = (personal ? counts : [{ label: 'All alerts', value: total, detail: hasData ? '330 classified · 954 unclassified' : undefined, tone: 'blue' }, ...counts.slice(0, 3)])
    .map((card) => ({ ...card, value: number.format(hasData ? card.value : 0), detail: card.detail ?? (total ? `${(card.value / total * 100).toFixed(1)}% of all alerts` : undefined) }))
  const daily = hasData ? reviewDays : reviewDays.map((day) => ({ ...day, count: 0 }))
  const analysts = hasData ? analystVolumes : analystVolumes.map(([name]) => [name, 0])
  const views = actor.role !== 'analyst' && <Button onClick={() => setSearch(personal ? {} : { view: 'analyst' })}>{personal ? 'Lead view' : 'Analyst view'}</Button>

  return (
    <WorkspacePage title={personal ? 'Analytics · Analyst view' : 'Analytics'}
      description={personal ? 'Review activity and your progress in the current round.' : 'Alert classifications and analyst activity from closed rounds.'}
      actions={<><AnalyticsFilters {...{ period, setPeriod, source, setSource }} />{views}</>}>
      <Stats items={cards} />
      {!hasData && <Panel><EmptyState title="No feedback in this period" action={<Button onClick={() => { setPeriod('sample'); setSource('All') }}>Clear date range</Button>}>Widen the date range or change Source to see more.</EmptyState></Panel>}
      <div className="workspace-split">
        <Panel title="Reviews per day" description="Saved feedback, including revisions.">
          <ResponsiveContainer width="100%" height={225}><BarChart data={daily} margin={{ right: 12, left: 0, top: 5 }}>
            <CartesianGrid vertical={false} stroke="#e3ebf5" /><XAxis dataKey="day" tickLine={false} /><YAxis width={38} allowDecimals={false} tickLine={false} />
            <Tooltip /><Bar dataKey="count" name="Reviews" fill="#276fe0" radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart></ResponsiveContainer>
        </Panel>
        <Panel title="Reviews per analyst" description="Includes revisions."><ReviewBars items={analysts} /></Panel>
      </div>
      {personal ? <div className="workspace-split">
        <Panel title="What this view shows"><Facts items={[
          ['Alert counts', 'Each alert is counted once.'], ['Review activity', 'Reviews are counted by save time and may include revisions.'],
          ['Blind rounds', 'Other reviewers’ decisions stay hidden while a round is open.'],
        ]} /></Panel>
        <Panel title={open ? `My round ${open.id}` : 'My review round'} description={`Own decisions only · ${personalActor}`}>
          {hasData && open?.id === 'B3' ? <><Facts items={[[ 'My alerts reviewed', 45 ], ['Batch progress', `${open.reviewed} / ${open.alerts}`], ['My decisions', '21 Confirmed Threat · 16 False Positive · 8 Needs Investigation']]} />
            <progress className="workspace-progress" aria-label="Overall batch review progress" value={open.reviewed} max={open.alerts} /></>
            : <p className="workspace-muted">No personal review activity is available for this selection.</p>}
        </Panel>
      </div> : <div className="workspace-split">
        <Panel title="Feedback by source" description="Feedback records, including revisions."><Facts items={[
          ['Simulated', hasData ? 423 : 0], ['Real SOC analysts', 0],
          ['Analyst confidence', hasData ? 'Low 70 · Medium 215 · High 138' : 'No records'],
        ]} /></Panel>
        <Panel title="Priority and ranking views" description="Inspect priority changes or compare rankings against ground truth.">
          <div className="workspace-actions"><Link className="workspace-link-button" to={`/analytics/before-after?source=${source}&period=${period}`}>Open Before / after</Link>
            <Link className="workspace-link-button" to="/evaluation">Open Evaluation</Link></div>
        </Panel>
      </div>}
    </WorkspacePage>
  )
}

const priorities = [
  ['Potential SSH Scan', 1, 90, 93, 2], ['Possible UDP flood', 1, 86, 92, 4],
  ['Potential SSH Brute-Force', 1, 91, 91, 1], ['Possible HTTP GET flood', 1, 89, 88, 3],
  ['Suspicious inbound MSSQL', 2, 82, 83, 7], ['Nmap service probe', 2, 83, 83, 5],
  ['FTP Brute-Force', 2, 72, 81, 11], ['Nmap connect scan', 2, 83, 77, 6],
  ['Nmap User-Agent', 2, 76, 76, 8], ['Nmap OS Detection', 2, 73, 75, 10],
  ['Nmap window scan', 2, 62, 73, 16], ['Potential VNC Scan', 2, 76, 72, 9],
  ['Inbound SYN flood', 2, 57, 69, 18], ['Oracle SQL port 1521', 2, 64, 67, 14],
  ['Suspicious service', 2, 72, 64, 12], ['SSH session in progress', 2, 56, 64, 19],
  ['PostgreSQL port 5432', 2, 68, 63, 13], ['MySQL port 3306', 2, 48, 62, 20],
  ['Possible Telnet Scan', 2, 63, 61, 15], ['curl UA outbound', 3, 59, 59, 17],
].map(([signature, severity, before, after, previousRank], index) => ({ id: index + 1, signature, severity, before, after, previousRank }))

const heatmap = [
  ['SSH Scan', [25, 3], [31, 15, 4, 1], [6, 1]],
  ['Nmap Scripting', [18, 1], [7, 2], [3, 1]],
  ['HTTP *.top', [22, 2], [12, 8], [4, 2]],
  ['MSSQL inbound', [16, 3], [14, 10], [2, 0]],
  ['Outbound DNS', [40, 14], [11, 7], [5, 1]],
]
const zones = ['external', 'internal-lan', 'unknown']

function HeatmapDetails({ cell, checkpoint, close }) {
  const { signature, zone, counts: [eligible, fp, unresolved = 0, conflicting = 0] } = cell
  const supported = eligible >= 10
  const n = eligible + unresolved + conflicting
  const rows = [
    { id: 'A-10116', classification: 'Confirmed Threat', count: eligible - fp, round: 'B2' },
    { id: 'A-10091', classification: 'False Positive', count: fp, round: 'B1' },
    { id: 'A-10087', classification: 'Needs Investigation', count: unresolved, round: 'B1' },
  ].filter(({ count }) => count).map((row) => ({ ...row, signature }))
  return <Modal title={`${signature} × ${zone}`} description={`Snapshot ${checkpoint === 'v2' ? 's2' : 's1'} · Each alert counted once`} onClose={close} wide>
    <div className="workspace-stack">
      <Stats items={[
        { label: 'False-positive rate', value: supported ? `${Math.round(fp / eligible * 100)}%` : 'Low label count', detail: supported ? `${fp} FP ÷ ${eligible} eligible labels` : `n = ${eligible} of 10 required` },
        { label: 'Resolved · eligible', value: eligible, detail: `CT ${eligible - fp} · FP ${fp}` },
        { label: 'Unresolved', value: unresolved }, { label: 'Conflicting', value: conflicting },
      ]} />
      <DataTable caption="Example alerts in this heatmap cell" rows={rows} columns={[
        { key: 'id', label: 'Alert', render: (row) => <>{row.id}<small>{row.signature}</small></> },
        { key: 'classification', label: 'Latest decision', render: (row) => <Badge tone={classificationTone[row.classification]}>{row.classification}</Badge> },
        { key: 'round', label: 'Round' },
      ]} />
      <p className="workspace-muted">Showing {rows.length} example alerts of {n} represented in this cell.</p>
    </div>
  </Modal>
}

export function AnalyticsBeforeAfter({ data }) {
  const [params] = useSearchParams()
  const [period, setPeriod] = useState(params.get('period') === 'empty' ? 'empty' : 'sample')
  const [source, setSource] = useState(sources.includes(params.get('source')) ? params.get('source') : 'All')
  const [checkpoint, setCheckpoint] = useState('v2')
  const [cell, setCell] = useState(null)
  const hasData = period === 'sample' && source !== 'Real'
  const earlier = checkpoint === 'v2' ? 'v1' : 'Base'
  const rows = hasData ? priorities.map((row) => {
    const earlierScores = [88, 84, 91, 89, 80, 82, 70, 84, 75, 74, 60, 80, 59, 64, 70, 58, 69, 50, 62, 58]
    const before = checkpoint === 'v2' ? row.before : earlierScores[row.id - 1]
    const after = checkpoint === 'v2' ? row.after : row.before
    return { ...row, before, after, change: after - before }
  }) : []
  const sorted = [...rows].sort((a, b) => b.after - a.after || a.id - b.id)
  const earlierRank = new Map([...rows].sort((a, b) => b.before - a.before || a.previousRank - b.previousRank).map((row, i) => [row.id, i + 1]))
  const moved = { rose: rows.filter(({ change }) => change >= 5).length, fell: rows.filter(({ change }) => change <= -5).length }
  const open = data.rounds.find(({ status }) => status === 'Open')
  const heatmapRows = heatmap.map(([signature, ...zoneCounts]) => ({ id: signature, zoneCounts: checkpoint === 'v2' ? zoneCounts : zoneCounts.map(([n, fp]) => [Math.max(1, Math.round(n * 0.6)), Math.round(fp * 0.6)]) }))
  const signals = [
    { id: 'v1', rose: 41, fell: 37, fp: 12, support: 96 },
    { id: 'v2', rose: 168, fell: 144, fp: 58, support: 31 },
  ].filter(({ id }) => checkpoint === 'v2' || id === 'v1')

  return (
    <WorkspacePage title="Analytics · Before / after" description="Compare priority changes before and after a checkpoint."
      actions={<><AnalyticsFilters {...{ period, setPeriod, source, setSource }}><SelectField label="Checkpoint" options={['v2', 'v1']} value={checkpoint} onChange={(value) => { setCheckpoint(value); setCell(null) }} /></AnalyticsFilters>
        <Link className="workspace-link" to="/analytics">Back to Analytics</Link></>}>
      {hasData ? <div className="workspace-review-grid">
        <Panel title="Top 20 alerts: before vs after" description={`${earlier} → ${checkpoint} · changes of at least five points count as Rose or Fell`}>
          <DataTable caption="Priority before and after checkpoint" rows={sorted} columns={[
            { key: 'signature', label: 'Signature' }, { key: 'severity', label: 'Severity' }, { key: 'before', label: earlier },
            { key: 'after', label: checkpoint }, { key: 'rank', label: 'Rank', render: (row) => `${earlierRank.get(row.id)} → ${sorted.indexOf(row) + 1}` },
            { key: 'change', label: 'Change', render: ({ change }) => change >= 5 ? <Badge tone="blue">Rose +{change}</Badge> : change <= -5 ? <Badge tone="danger">Fell {change}</Badge> : <Badge>Unchanged</Badge> },
          ]} />
          {open && <div className="workspace-divider"><Notice>Decisions from open round {open.id} are excluded.</Notice></div>}
        </Panel>
        <div className="workspace-stack">
          <Panel title="Priority movement"><Stats items={[
            { label: 'Rose', value: moved.rose, tone: 'blue' }, { label: 'Fell', value: moved.fell, tone: 'danger' }, { label: 'Unchanged', value: rows.length - moved.rose - moved.fell },
          ]} /></Panel>
          <Panel title="Signal vs noise per checkpoint" description="Badge counts after activation.">
            <DataTable caption="Signal and noise by checkpoint" rows={signals} columns={[
              { key: 'id', label: 'Checkpoint' }, { key: 'rose', label: 'Rose' }, { key: 'fell', label: 'Fell' }, { key: 'fp', label: 'Suggests FP' }, { key: 'support', label: 'Low support' },
            ]} />
          </Panel>
          <div className="workspace-heatmap"><Panel title="False-positive rate · signature × zone" description="Select a cell to inspect eligible feedback and example alerts.">
            <DataTable caption="False-positive rate by signature and zone" rows={heatmapRows} columns={[
              { key: 'id', label: 'Signature' },
              ...zones.map((zone, index) => ({ key: zone, label: zone, render: ({ id, zoneCounts }) => {
                const [n, fp] = zoneCounts[index]
                const rate = Math.round(fp / n * 100)
                const summary = n < 10 ? `Low label count · n=${n}` : `${rate}% · n=${n}`
                return <Button aria-label={`${id} × ${zone}, ${summary}`} data-band={n < 10 ? 'limited' : rate >= 40 ? 'high' : 'low'}
                  onClick={() => setCell({ signature: id, zone, counts: zoneCounts[index] })}>{summary}</Button>
              } })),
            ]} />
          </Panel></div>
        </div>
      </div> : <Panel><EmptyState title="No feedback in this period" action={<Button onClick={() => { setPeriod('sample'); setSource('All') }}>Clear date range</Button>}>Widen the date range or change Source to see more.</EmptyState></Panel>}
      {cell && <HeatmapDetails cell={cell} checkpoint={checkpoint} close={() => setCell(null)} />}
    </WorkspacePage>
  )
}

const reportSamples = {
  B0: { classes: [19, 24, 11], matrix: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], flagged: 0 },
  B1: { classes: [77, 59, 16], matrix: [[13, 2, 1], [1, 9, 1], [0, 1, 2]], flagged: 0 },
  B2: { classes: [67, 47, 10], matrix: [[10, 3, 0], [0, 8, 1], [0, 0, 3]], flagged: 3 },
  B3: { classes: [35, 27, 12], matrix: [[7, 2, 0], [0, 4, 1], [0, 0, 1]], flagged: 3 },
  B4: { classes: [0, 0, 0], matrix: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], flagged: 0 },
}
const classNames = ['Confirmed Threat', 'False Positive', 'Needs Investigation']
const shortClassNames = ['CT', 'FP', 'NI']

export function RoundQualityReport({ data }) {
  const [params] = useSearchParams()
  const [roundId, setRoundId] = useState(params.get('round') ?? 'B2')
  const [generated, setGenerated] = useState(roundId === 'B2' ? { id: 'B2', time: '28 Nov 2026, 10:12' } : null)
  const round = data.rounds.find(({ id }) => id === roundId)
  const sample = generated?.id === roundId && round?.status === 'Closed' ? reportSamples[roundId] : null
  const conflicts = data.conflicts.filter(({ round: id, resolution }) => id === roundId && !resolution && round?.status === 'Closed')
  const unresolved = (sample?.classes[2] ?? 0) + data.conflicts.filter(({ round: id, resolution }) => id === roundId && resolution?.classification === 'Needs Investigation').length
  const flagged = sample?.flagged && data.flags.some(({ round: id, outcome }) => id === roundId && outcome !== 'Cleared') ? sample.flagged : 0
  const reviewed = sample?.classes.reduce((sum, count) => sum + count, 0) ?? 0
  const eligible = roundId === 'B0' ? 0 : Math.max(0, reviewed - unresolved - conflicts.length - flagged)
  const agreements = sample?.matrix.reduce((sum, row, index) => sum + row[index], 0) ?? 0
  const pairs = sample?.matrix.flat().reduce((sum, value) => sum + value, 0) ?? 0
  const agreement = pairs ? agreements / pairs : 0
  const expected = pairs && shortClassNames.reduce((sum, _, i) => {
    const votes = sample.matrix[i].reduce((a, b) => a + b, 0) + sample.matrix.reduce((a, row) => a + row[i], 0)
    return sum + (votes / (pairs * 2)) ** 2
  }, 0)
  const kappa = expected && expected < 1 ? ((agreement - expected) / (1 - expected)).toFixed(2) : 'N/A'

  function exportReport() {
    downloadCsv(`sample-round-quality-${roundId}.csv`, [
      ['round', 'alerts', 'paired', 'agreements', 'fleiss_kappa', 'unresolved', 'conflicts', 'flagged', 'eligible'],
      [roundId, round.alerts, pairs, agreements, kappa, unresolved, conflicts.length, flagged, eligible],
      [], ['Reviewer 1 / Reviewer 2', ...shortClassNames], ...sample.matrix.map((row, i) => [shortClassNames[i], ...row]),
    ])
  }

  return <WorkspacePage title="Review Round Quality Report" description="Agreement, class balance and training eligibility for a closed review round."
    actions={<><SelectField label="Round" value={roundId} onChange={setRoundId} options={data.rounds.filter(({ id }) => id !== 'B5').map(({ id, status }) => ({ value: id, label: `${id} · ${status}` }))} />
      <Button kind="primary" disabled={round?.status !== 'Closed' || !reportSamples[roundId]} onClick={() => setGenerated({ id: roundId, time: new Date().toLocaleString('en-GB') })}>Generate report</Button>
      <Button disabled={!sample} onClick={exportReport}>Export CSV</Button></>}>
    {sample ? <>
      <Notice>Generated {generated.time} · Sample data</Notice>
      <Stats items={[
        { label: 'Alerts in round', value: round.alerts }, { label: 'Double-reviewed', value: pairs },
        { label: 'Percentage agreement', value: pairs ? `${(agreement * 100).toFixed(1)}%` : 'N/A', detail: pairs ? `${agreements} of ${pairs} pairs agree` : 'No paired reviews' },
        { label: 'Fleiss’ kappa', value: kappa, detail: 'All three classes' },
      ]} />
      <div className="workspace-split">
        <Panel title="Class balance" description="Latest sample decision per alert."><ReviewBars items={sample.classes.map((value, i) => [classNames[i], value])} /></Panel>
        <Panel title="Agreement matrix" description="Reviewer 1 × Reviewer 2.">
          <DataTable caption="Agreement matrix" rows={sample.matrix.map((row, index) => ({ id: shortClassNames[index], row }))} columns={[
            { key: 'id', label: 'Reviewer 1 / 2' }, ...shortClassNames.map((label, i) => ({ key: label, label, render: ({ row, id }) => <Badge tone={id === label ? 'success' : row[i] ? 'danger' : 'neutral'}>{row[i]}</Badge> })),
          ]} />
        </Panel>
      </div>
      <Panel title="Training eligibility"><Facts items={[
        ['Alerts in round', round.alerts], ['Not reviewed', round.alerts - reviewed], ['Unresolved', unresolved],
        ['Unadjudicated conflicts', conflicts.length], ['Flagged feedback', flagged],
        ['Eligible labels now', roundId === 'B0' ? '0 · Calibration only' : eligible],
      ]} /></Panel>
      <Panel title="Conflicts flagged in this round"><DataTable caption="Round conflicts" rows={conflicts} columns={[
        { key: 'id', label: 'Alert' }, { key: 'signature', label: 'Signature' },
        ...[0, 1].map((i) => ({ key: `reviewer-${i}`, label: `Reviewer ${i + 1}`, render: ({ reviews }) => `${reviews[i].analyst} · ${reviews[i].classification}` })),
        { key: 'action', label: 'Action', render: ({ id }) => <Link className="workspace-link" to={`/conflicts/${id}`}>Adjudicate</Link> },
      ]} /></Panel>
    </> : <Panel><EmptyState title="No report available">{round?.status !== 'Closed' ? 'Reports are available after the round closes.' : reportSamples[roundId] ? 'Select Generate report to view the results.' : 'There is no sample report data for this round.'}</EmptyState></Panel>}
  </WorkspacePage>
}

const leaves = [
  { id: 'Leaf 7', path: 'Port group = remote access → source zone = external → recurrence ≥ 10', support: 34, probability: 0.85, sampleAlerts: ['A-10472', 'A-10116'] },
  { id: 'Leaf 3', path: 'Port group = web → destination zone = external', support: 41, probability: 0.30, sampleAlerts: ['A-10297'] },
  { id: 'Leaf 9', path: 'Port group = DNS → destination zone = external', support: 24, probability: 0.17, sampleAlerts: ['A-10388'] },
  { id: 'Leaf 11', path: 'Port group = file sharing → source zone = external', support: 17, probability: 0.72, sampleAlerts: ['A-10301'] },
  { id: 'Leaf 4', path: 'Port group = remote access → source zone = internal-lan', support: 6, probability: 0.70, sampleAlerts: ['A-10255'] },
].map((leaf) => ({ ...leaf, adjustment: leaf.support < 10 ? 0 : Math.round(20 * (2 * leaf.probability - 1)) }))

export function MlInsights({ data }) {
  const [leaf, setLeaf] = useState(null)
  const model = data.models.find(({ id }) => id === data.activeModel)
  const hasSamples = model?.id === 'v2'
  return <WorkspacePage title="ML Insights" description="Decision-tree paths and the evidence behind priority adjustments."
    actions={model && <Badge tone="success">Active model {model.id}</Badge>}>
    <Stats items={[
      { label: 'Snapshot labels', value: model?.labels ?? '—' }, { label: 'Balanced accuracy', value: model?.accuracy.toFixed(2) ?? '—' }, { label: 'Leaves', value: hasSamples ? 12 : '—' },
    ]} />
    <Panel title="Evidence rules"><Facts items={[
      ['Adjustment', '20 × (2p − 1), bounded ±20'], ['Minimum support', '10 training examples. Lower support gives an adjustment of 0.'],
      ['Severity 1', 'Never receives a negative adjustment.'], ['Final priority', 'Clipped to 0–100.'],
    ]} /></Panel>
    <Panel title="Leaves of the decision tree" description="Select a leaf to view its path and affected sample alerts.">
      <DataTable caption="Decision tree leaves" rows={hasSamples ? leaves : []} empty="No sample leaves for the active model." columns={[
        { key: 'id', label: 'Leaf', render: (row) => <button type="button" className="workspace-text-button" onClick={() => setLeaf(row)}>{row.id}</button> },
        { key: 'path', label: 'Path' }, { key: 'support', label: 'Support n' }, { key: 'probability', label: 'p(threat)', render: (row) => row.probability.toFixed(2) },
        { key: 'adjustment', label: 'Adjustment', render: (row) => row.adjustment > 0 ? `+${row.adjustment}` : row.adjustment },
        { key: 'status', label: 'Status', render: (row) => <Badge tone={row.support < 10 ? 'warning' : 'success'}>{row.support < 10 ? 'Low support' : 'Applies'}</Badge> },
      ]} />
    </Panel>
    {leaf && <Modal title={leaf.id} onClose={() => setLeaf(null)}><Facts items={[
      ['Decision path', leaf.path], ['Support', leaf.support], ['Probability', leaf.probability.toFixed(2)], ['Adjustment before alert safeguards', leaf.adjustment],
      ['Affected sample alerts', leaf.sampleAlerts.join(', ')],
    ]} /></Modal>}
  </WorkspacePage>
}
