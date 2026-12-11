import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { alertDetailPath, liveImportPath, liveOverviewPath, liveQueuePath, maxAlertSearchLength, requestAlertApi } from './alertApi.js'
import Overview from './Overview.jsx'
import { Button, DataTable, EmptyState, Facts, Field, Notice, Panel, Stats, WorkspacePage } from './WorkspaceUI.jsx'

const maxUploadBytes = 5 * 1024 * 1024
const severityLabels = { 1: '1 – High', 2: '2 – Medium', 3: '3 – Low' }
const resultMetrics = [
  ['imported', 'Imported'], ['duplicates', 'Duplicates skipped'], ['skipped_non_alerts', 'Other events skipped'], ['rejected', 'Rejected'],
]

function useAlertRequest(path) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    requestAlertApi(path, { signal: controller.signal }).then(
      (data) => { if (!controller.signal.aborted) setResult({ attempt, path, data }) },
      (error) => { if (!controller.signal.aborted) setResult({ attempt, path, error: error.message }) },
    )
    return () => controller.abort()
  }, [attempt, path])

  const current = result?.path === path && result.attempt === attempt ? result : null
  return { ...current, pending: !current, retry: () => setAttempt((value) => value + 1) }
}

function AlertRequestState({ request, children }) {
  if (request.pending) return <Notice>Loading from the alert database…</Notice>
  if (request.error) return <EmptyState title="Could not load live data" error action={<Button onClick={request.retry}>Retry</Button>}>{request.error}</EmptyState>
  return children
}

export function LiveAlertQueue() {
  const [params] = useSearchParams()
  const q = (params.get('q') ?? '').trim().slice(0, maxAlertSearchLength)
  const request = useAlertRequest(q ? `/alerts?${new URLSearchParams({ q })}` : '/alerts')
  const navigate = useNavigate()

  function search(event) {
    event.preventDefault()
    const next = new FormData(event.currentTarget).get('q').trim()
    if (next === q) request.retry()
    else navigate(liveQueuePath(next))
  }

  return <WorkspacePage title="Alert Queue" description="Live Suricata alerts imported into PostgreSQL."
    actions={<><Link to={liveImportPath} className="workspace-link-button">Import EVE JSON</Link><Link to="/queue" className="workspace-link">Sample queue</Link></>}>
    <form className="workspace-filters" onSubmit={search} key={q}>
      <Field label="Search live alerts"><input name="q" type="search" defaultValue={q} maxLength={maxAlertSearchLength} placeholder="Alert ID, IP or signature" /></Field>
      <Button kind="primary" type="submit">Search</Button>
      {q && <Link className="workspace-link" to={liveQueuePath()}>Clear search</Link>}
    </form>
    <AlertRequestState request={request}>
      <Panel title={q ? 'Search results' : 'Latest imported alerts'} description="Up to 100 matches are shown, newest import first."
        action={<Button onClick={request.retry}>Refresh</Button>}>
        <DataTable rows={request.data?.alerts ?? []} caption="Live alerts" empty={q ? 'No alerts match this search.' : 'No alerts have been imported.'} columns={[
          { key: 'id', label: 'Alert ID', render: ({ id }) => <Link className="workspace-link" to={alertDetailPath(id, q)}>#{id}</Link> },
          { key: 'signature', label: 'Signature', render: (row) => <Link className="workspace-link" to={alertDetailPath(row.id, q)}>{row.signature}</Link> },
          { key: 'event_timestamp', label: 'Event time', render: ({ event_timestamp }) => event_timestamp || '—' },
          { key: 'src_ip', label: 'Source IP', render: ({ src_ip }) => src_ip || '—' },
          { key: 'dest_ip', label: 'Destination IP', render: ({ dest_ip }) => dest_ip || '—' },
          { key: 'original_severity', label: 'Original severity', render: ({ original_severity }) => severityLabels[original_severity] ?? original_severity ?? '—' },
        ]} />
      </Panel>
    </AlertRequestState>
  </WorkspacePage>
}

export function LiveAlertDetails() {
  const { alertId } = useParams()
  const [params] = useSearchParams()
  const request = useAlertRequest(`/alerts/${encodeURIComponent(alertId)}`)
  const alert = request.data

  return <WorkspacePage title={`Alert Details · #${alertId}`} description="Original fields from the imported Suricata event."
    actions={<Link className="workspace-link-button" to={liveQueuePath(params.get('q') ?? '')}>Back to live queue</Link>}>
    <AlertRequestState request={request}>
      {alert && <>
        <Panel title={alert.signature}>
          <Facts items={[
            ['Signature ID', alert.signature_id], ['Original severity', severityLabels[alert.original_severity] ?? alert.original_severity ?? '—'],
            ['Event time', alert.event_timestamp || '—'], ['Source IP', alert.src_ip || '—'], ['Destination IP', alert.dest_ip || '—'],
          ]} />
        </Panel>
        <Panel title="Raw EVE event"><pre className="live-eve-json">{alert.raw_eve}</pre></Panel>
      </>}
    </AlertRequestState>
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
      setError('Choose a UTF-8 EVE JSON file no larger than 5 MiB.')
      return
    }

    const body = new FormData()
    body.set('file', file)
    setPending(true)
    try {
      setResult(await requestAlertApi('/imports', { method: 'POST', body }))
    } catch (error) {
      setError(error.message)
    } finally {
      setPending(false)
    }
  }

  return <WorkspacePage title="Data Import" description="Upload a UTF-8, line-delimited Suricata EVE file to the live database."
    actions={<Link to="/admin/imports" className="workspace-link">Sample imports</Link>}>
    <Panel title="Import Suricata EVE JSON">
      <form className="workspace-form" onSubmit={upload}>
        <Field label="EVE JSON file" hint="Up to 5 MiB · JSON, JSONL or NDJSON">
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
  const request = useAlertRequest('/stats/overview')
  if (request.data) return <Overview data={request.data} range="all" previewControl={previewControl} live />
  return <WorkspacePage title="Overview" actions={previewControl}><AlertRequestState request={request} /></WorkspacePage>
}
