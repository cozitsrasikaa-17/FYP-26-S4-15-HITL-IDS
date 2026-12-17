// Status History list (read-only review-status changes, data from /api/status-history).
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { formatTime, useApi } from './api.js'
import { Badge, Button, DataTable, EmptyState, Notice, Panel, SelectField, WorkspacePage } from './WorkspaceUI.jsx'
import { DateRangePicker } from './DateRangePicker.jsx'

function Failure({ request, title }) {
  return <Panel><EmptyState title={title} error action={<Button onClick={request.reload}>Retry</Button>}>{request.error.message}</EmptyState></Panel>
}

const noFilter = { changed_by: '', from: '', to: '' }

export function StatusHistory() {
  const [filters, setFilters] = useState(noFilter)
  const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString()
  const request = useApi(`/status-history${query ? `?${query}` : ''}`)
  const update = (key, value) => setFilters((current) => ({ ...current, [key]: value }))
  const badge = (value) => value === '—' ? value : <Badge tone={value === 'Reviewed' ? 'success' : value === 'In Review' ? 'blue' : 'neutral'}>{value}</Badge>
  return <WorkspacePage title="Status History" description="Read-only history of changes to alert review status, newest first.">
    <div className="workspace-filters">
      <SelectField label="Changed by" value={filters.changed_by} onChange={(value) => update('changed_by', value)}
        options={[{ value: '', label: 'All analysts' }, ...(request.data?.people ?? [])]} />
      <div className="workspace-field dr-field"><span>Date</span>
        <DateRangePicker value={{ from: filters.from, to: filters.to }} onChange={(range) => setFilters((current) => ({ ...current, ...range }))} /></div>
    </div>
    {request.error ? <Failure request={request} title="Could not load status history" /> : <Panel title="Review status changes">
      {request.data?.open_round && <Notice>A blind round is open: this list shows status changes only, never classifications.</Notice>}
      {request.data && !request.data.items.length ? <EmptyState title="No status changes found"
        action={<Button onClick={() => setFilters(noFilter)}>Clear filters</Button>}>Clear the filters or widen the date range.</EmptyState>
        : <DataTable caption="Status changes" rows={request.data?.items ?? []} columns={[
          { key: 'time', label: 'Time (UTC)', render: (row) => formatTime(row.time, { timeZone: 'UTC', zone: false }) },
          { key: 'alert', label: 'Alert', render: (row) => <><Link className="workspace-link" to={`/alerts/${row.alert_id}`}>#{row.alert_id}</Link><small>{row.signature}</small></> },
          { key: 'changed_by', label: 'Changed by' },
          { key: 'previous', label: 'Previous status', render: (row) => badge(row.previous) },
          { key: 'status', label: 'New status', render: (row) => badge(row.status) },
        ]} />}
    </Panel>}
  </WorkspacePage>
}
