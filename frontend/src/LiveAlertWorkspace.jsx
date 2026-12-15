import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { alertDetailPath, liveImportPath, liveOverviewPath, liveQueuePath, liveOnly, maxAlertSearchLength, queueFilters, requestAlertApi } from './alertApi.js'
import Overview from './Overview.jsx'
import { Badge, Button, DataTable, Facts, Field, Notice, Panel, Stats, WorkspacePage } from './WorkspaceUI.jsx'
import { useAlertRequest } from './useAlertRequest.js'
import LiveRequestState from './LiveRequestState.jsx'
import { LiveAlertReview } from './LiveReviewWorkspace.jsx'

const maxUploadMiB = import.meta.env.VITE_HOSTED === 'true' ? 4 : 5
const maxUploadBytes = maxUploadMiB * 1024 * 1024
const importUpdates = 'triagekite-alert-imports'
const severityLabels = { 1: '1 – High', 2: '2 – Medium', 3: '3 – Low' }
const resultMetrics = [
  ['imported', 'Imported'], ['duplicates', 'Duplicates skipped'], ['skipped_non_alerts', 'Other events skipped'], ['rejected', 'Rejected'],
]

export function LiveAlertQueue({ account }) {
  const [params] = useSearchParams()
  const q = (params.get('q') ?? '').trim().slice(0, maxAlertSearchLength)
  const filters = queueFilters(params)
  const { before, ...scope } = filters
  const request = useAlertRequest(`/alerts?${new URLSearchParams({ ...filters, q })}`)
  const navigate = useNavigate()

  function search(event) {
    event.preventDefault()
    const next = new FormData(event.currentTarget).get('q').trim()
    if (next === q) request.retry()
    else navigate(liveQueuePath(next, scope))
  }

  return <WorkspacePage title="Alert Queue" description="Live Suricata alerts imported into PostgreSQL."
    actions={<>{account.role === 'admin' && <Link to={liveImportPath} className="workspace-link-button">Import EVE JSON</Link>}{!liveOnly && <Link to="/queue" className="workspace-link">Sample queue</Link>}</>}>
    <form className="workspace-filters" onSubmit={search} key={q}>
      <Field label="Search live alerts"><input name="q" type="search" defaultValue={q} maxLength={maxAlertSearchLength} placeholder="Alert ID, IP or signature" /></Field>
      <Button kind="primary" type="submit">Search</Button>
      {q && <Link className="workspace-link" to={liveQueuePath('', scope)}>Clear search</Link>}
    </form>
    {Object.keys(scope).length > 0 && <div className="workspace-actions">
      {Object.entries(scope).map(([key, value]) => <Badge key={key}>
        {key === 'reviewStatus' ? 'Review status' : key} · {key === 'hour' && Number.isFinite(new Date(Number(value) * 1000).getTime())
          ? new Date(Number(value) * 1000).toISOString().slice(0, 13).replace('T', ' ') + ':00 UTC' : value}
      </Badge>)}
      <Link className="workspace-link" to={liveQueuePath(q)}>Clear filters</Link>
    </div>}
    <LiveRequestState request={request}>
      <Panel title={q ? 'Search results' : 'Latest imported alerts'} description="Up to 100 matches are shown, newest import first."
        action={<Button onClick={request.retry}>Refresh</Button>}>
        <DataTable rows={request.data?.alerts ?? []} caption="Live alerts" empty={q ? 'No alerts match this search.' : 'No alerts have been imported.'} columns={[
          { key: 'id', label: 'Alert ID', render: ({ id }) => <Link className="workspace-link" to={alertDetailPath(id, q, filters)}>#{id}</Link> },
          { key: 'signature', label: 'Signature', render: (row) => <Link className="workspace-link" to={alertDetailPath(row.id, q, filters)}>{row.signature}</Link> },
          { key: 'event_timestamp', label: 'Event time', render: ({ event_timestamp }) => event_timestamp || '—' },
          { key: 'src_ip', label: 'Source IP', render: ({ src_ip }) => src_ip || '—' },
          { key: 'dest_ip', label: 'Destination IP', render: ({ dest_ip }) => dest_ip || '—' },
          { key: 'original_severity', label: 'Original severity', render: ({ original_severity }) => severityLabels[original_severity] ?? original_severity ?? '—' },
          { key: 'reviewed', label: 'Review status', render: ({ reviewed }) => <Badge tone={reviewed ? 'success' : 'neutral'}>{reviewed ? 'Reviewed' : 'Unreviewed'}</Badge> },
        ]} />
        <div className="workspace-actions live-import-links">
          {before && <Link className="workspace-link" to={liveQueuePath(q, scope)}>Newest matches</Link>}
          {request.data?.next_before && <Link className="workspace-link-button" to={liveQueuePath(q, { ...scope, before: request.data.next_before })}>Older matches</Link>}
        </div>
      </Panel>
    </LiveRequestState>
  </WorkspacePage>
}

export function LiveAlertDetails() {
  const { alertId } = useParams()
  const [params] = useSearchParams()
  const request = useAlertRequest(`/alerts/${encodeURIComponent(alertId)}`)
  const alert = request.data

  return <WorkspacePage title={`Alert Details · #${alertId}`} description="Original fields from the imported Suricata event."
    actions={<Link className="workspace-link-button" to={liveQueuePath(params.get('q') ?? '', queueFilters(params))}>Back to live queue</Link>}>
    <LiveRequestState request={request}>
      {alert && <>
        <Panel title={alert.signature}>
          <Facts items={[
            ['Signature ID', alert.signature_id], ['Original severity', severityLabels[alert.original_severity] ?? alert.original_severity ?? '—'],
            ['Event time', alert.event_timestamp || '—'], ['Source IP', alert.src_ip || '—'], ['Destination IP', alert.dest_ip || '—'],
          ]} />
        </Panel>
        <LiveAlertReview key={alert.id} alert={alert} />
        <Panel title="Raw EVE event"><pre className="live-eve-json">{alert.raw_eve}</pre></Panel>
      </>}
    </LiveRequestState>
  </WorkspacePage>
}

export function LiveImport() {
  const [file, setFile] = useState(null)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  async function upload(event) {
    event.preventDefault()
    if (pending || !file) return
    setError('')
    setResult(null)
    if (file.size > maxUploadBytes) {
      setError(`Choose a UTF-8 EVE JSON file no larger than ${maxUploadMiB} MiB.`)
      return
    }

    const body = new FormData()
    body.set('file', file)
    setPending(true)
    try {
      const imported = await requestAlertApi('/imports', { method: 'POST', body })
      setResult(imported)
      if (imported.imported > 0 && typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel(importUpdates)
        channel.postMessage('imported')
        channel.close()
      }
    } catch (error) {
      setError(error.message)
    } finally {
      setPending(false)
    }
  }

  return <WorkspacePage title="Data Import" description="Upload a UTF-8, line-delimited Suricata EVE file to the live database."
    actions={!liveOnly && <Link to="/admin/imports" className="workspace-link">Sample imports</Link>}>
    <Panel title="Import Suricata EVE JSON">
      <form className="workspace-form" onSubmit={upload}>
        <Field label="EVE JSON file" hint={`Up to ${maxUploadMiB} MiB · JSON, JSONL or NDJSON`}>
          <input type="file" accept=".json,.jsonl,.ndjson" required disabled={pending}
            onChange={(event) => { setFile(event.target.files[0] ?? null); setError(''); setResult(null) }} />
        </Field>
        <div className="workspace-actions"><Button kind="primary" type="submit" disabled={pending || !file}>{pending ? 'Importing…' : 'Import alerts'}</Button></div>
      </form>
      {error && <Notice tone="error">{error}</Notice>}
    </Panel>
    {result && <Panel title="Import result" description={file?.name}>
      <Stats items={resultMetrics.map(([key, label]) => ({ label, value: result[key] }))} />
      <div className="workspace-actions live-import-links">
        {result.alert_ids?.length > 0 && <Link className="workspace-link-button" to={alertDetailPath(result.alert_ids[0])}>Open first imported alert</Link>}
        <Link className="workspace-link" to={liveQueuePath()}>Open live queue</Link>
        <Link className="workspace-link" to={liveOverviewPath}>View live Overview</Link>
      </div>
    </Panel>}
  </WorkspacePage>
}

export function LiveOverview({ previewControl }) {
  const navigate = useNavigate()
  const request = useAlertRequest('/stats/overview')
  const { retry } = request

  useEffect(() => {
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(importUpdates)
    const onImport = (event) => {
      if (event.data === 'imported') retry()
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') retry()
    }
    channel?.addEventListener('message', onImport)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      channel?.close()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [retry])

  if (request.data) return <Overview data={request.data} range="all" previewControl={liveOnly ? <Badge tone="success">Live database</Badge> : previewControl}
    onOpenQueue={(filters) => navigate(liveQueuePath('', filters))} live />
  return <WorkspacePage title="Overview" actions={previewControl}><LiveRequestState request={request} /></WorkspacePage>
}
