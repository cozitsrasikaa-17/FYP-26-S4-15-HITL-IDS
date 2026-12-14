import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { alertDetailPath, alertJson, liveFeedbackPath, liveQueuePath, liveReportPath, requestAlertApi, signInPath } from './alertApi.js'
import { downloadCsv } from './fileDownload.js'
import { classifications, classificationTone, reasonsByClassification } from './workspaceDemo.js'
import { Badge, Button, DataTable, Facts, Field, Notice, Panel, SelectField, Stats, WorkspacePage } from './WorkspaceUI.jsx'
import LiveRequestState from './LiveRequestState.jsx'
import { useAlertRequest } from './useAlertRequest.js'

const choose = (label) => ({ value: '', label })

export function LiveAlertReview({ alert }) {
  const initial = alert.my_review
  const [classification, setClassification] = useState(initial?.classification ?? '')
  const [reason, setReason] = useState(initial?.reason ?? '')
  const [confidence, setConfidence] = useState(initial?.confidence ?? 'Medium')
  const [note, setNote] = useState(initial?.note ?? '')
  const [saved, setSaved] = useState(initial)
  const [pending, setPending] = useState(false)
  const [status, setStatus] = useState(null)

  async function save(event) {
    event.preventDefault()
    if (pending) return
    setStatus(null)
    setPending(true)
    try {
      const review = await requestAlertApi(`/alerts/${alert.id}/reviews`, alertJson('POST', {
        classification, reason, confidence, note, previous_id: saved?.id ?? null,
      }))
      setSaved(review)
      setStatus({ message: review.id === saved?.id ? 'This decision is already saved.' : `${review.kind} decision saved.` })
    } catch (error) {
      setStatus({ message: error.message, error: true, signIn: error.status === 401 })
    } finally {
      setPending(false)
    }
  }

  return <Panel title="Analyst review" action={<Badge tone={saved || alert.reviewed ? 'success' : 'neutral'}>{saved || alert.reviewed ? 'Reviewed' : 'Unreviewed'}</Badge>}>
    <form className="workspace-form" onSubmit={save}>
      <SelectField label="Classification" value={classification} onChange={(value) => { setClassification(value); setReason('') }}
        options={[choose('Choose a classification'), ...classifications]} required disabled={pending} />
      <SelectField label="Reason code" value={reason} onChange={setReason}
        options={[choose('Choose a reason'), ...(reasonsByClassification[classification] ?? [])]} required disabled={pending || !classification} />
      <SelectField label="Analyst confidence" options={['Low', 'Medium', 'High']} value={confidence} onChange={setConfidence} disabled={pending} />
      <Field label={reason === 'Other' ? 'Note (required)' : 'Note'}><textarea value={note} onChange={(event) => setNote(event.target.value)}
        maxLength={2000} required={reason === 'Other'} disabled={pending} /></Field>
      <div className="workspace-actions">
        <Button kind="primary" type="submit" disabled={pending || !classification || !reason || (reason === 'Other' && !note.trim())}>
          {pending ? 'Saving…' : saved ? 'Save revision' : 'Save review'}
        </Button>
        <Link className="workspace-link" to={liveFeedbackPath(alert.id)}>View this alert in Feedback History</Link>
      </div>
      {status && <Notice tone={status.error ? 'error' : 'success'}>{status.message} {status.signIn &&
        <Link className="workspace-link" to={signInPath(alertDetailPath(alert.id))}>Sign in again</Link>}
      </Notice>}
    </form>
  </Panel>
}

export function LiveFeedbackHistory({ account }) {
  const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: account.timezone })
  const [params] = useSearchParams()
  const alertId = params.get('alert_id')
  const before = params.get('before')
  const query = new URLSearchParams()
  if (alertId) query.set('alert_id', alertId)
  if (before) query.set('before', before)
  const request = useAlertRequest(query.size ? `/feedback?${query}` : '/feedback')
  const nextPage = request.data?.next_before ? `${liveFeedbackPath(alertId)}&before=${request.data.next_before}` : null

  return <WorkspacePage title="Feedback History" description={alertId ? `Saved reviews for alert #${alertId}.` : 'Saved reviews and revisions from the live database.'}
    actions={<>
      <Link className="workspace-link" to={liveQueuePath()}>Live queue</Link>
      {alertId && <Link className="workspace-link" to={liveFeedbackPath()}>All feedback</Link>}
      {account.role !== 'analyst' && <Link className="workspace-link-button" to={liveReportPath}>Review report</Link>}
    </>}>
    <LiveRequestState request={request}>
      <Panel title="Saved decisions" action={<Button onClick={request.retry}>Refresh</Button>}>
        <DataTable rows={request.data?.reviews ?? []} caption="Live feedback records" empty="No reviews have been saved." columns={[
          { key: 'recorded_at', label: `Time (${account.timezone})`, render: (row) => date.format(new Date(row.recorded_at)) },
          { key: 'alert_id', label: 'Alert', render: (row) => <><Link className="workspace-link" to={alertDetailPath(row.alert_id)}>#{row.alert_id}</Link><small>{row.signature}</small></> },
          { key: 'analyst', label: 'Analyst' },
          { key: 'classification', label: 'Classification', render: (row) => <Badge tone={classificationTone[row.classification]}>{row.classification}</Badge> },
          { key: 'reason', label: 'Reason code' },
          { key: 'confidence', label: 'Confidence' },
          { key: 'kind', label: 'Type' },
          { key: 'note', label: 'Note', render: ({ note }) => note || '—' },
        ]} />
        {(before || nextPage) && <div className="workspace-actions live-import-links">
          {before && <Link className="workspace-link" to={liveFeedbackPath(alertId)}>Newest decisions</Link>}
          {nextPage && <Link className="workspace-link-button" to={nextPage}>Older decisions</Link>}
        </div>}
      </Panel>
    </LiveRequestState>
  </WorkspacePage>
}

export function LiveReviewReport() {
  const request = useAlertRequest('/reports/review-summary')
  const report = request.data
  const coverage = report?.total_alerts ? (report.reviewed_alerts / report.total_alerts) * 100 : 0
  const totals = report ? [
    { label: 'Imported alerts', value: report.total_alerts },
    { label: 'Reviewed alerts', value: report.reviewed_alerts },
    { label: 'Saved decisions', value: report.saved_decisions },
    { label: 'Revisions', value: report.revisions },
  ] : []

  return <WorkspacePage title="Live Review Report" description="Review coverage and the latest saved classification for each imported alert."
    actions={<>
      <Link className="workspace-link" to={liveFeedbackPath()}>Feedback History</Link>
      <Button onClick={request.retry}>Refresh</Button>
      <Button kind="primary" disabled={!report} onClick={() => downloadCsv('triagekite-live-review-report.csv', [
        ['Metric', 'Value'], ...totals.map(({ label, value }) => [label, value]), ['Review coverage', `${coverage.toFixed(1)}%`],
        [], ['Latest classification', 'Alerts'], ...report.classifications.map(({ label, count }) => [label, count]),
      ])}>Export CSV</Button>
    </>}>
    <LiveRequestState request={request}>
      {report && <>
        <Stats items={totals} />
        <Panel title="Review coverage"><Facts items={[[ 'Imported alerts reviewed', `${coverage.toFixed(1)}%` ]]} /></Panel>
        <Panel title="Latest decision by classification">
          <DataTable caption="Review report classifications" rows={report.classifications.map((row) => ({ ...row, id: row.label }))} columns={[
            { key: 'label', label: 'Classification' }, { key: 'count', label: 'Alerts' },
          ]} />
        </Panel>
      </>}
    </LiveRequestState>
  </WorkspacePage>
}
