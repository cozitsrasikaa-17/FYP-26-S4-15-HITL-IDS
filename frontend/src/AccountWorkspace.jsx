import { Link, useSearchParams } from 'react-router-dom'
import { Button, EmptyState, Panel, SelectField, WorkspacePage } from './WorkspaceUI.jsx'


const stateOptions = [
  { value: 'session', label: 'Session ended' }, { value: 'forbidden', label: 'Access denied (403)' },
  { value: 'missing', label: 'Alert not available' }, { value: 'empty', label: 'Analytics · No feedback' },
]

export function WorkspaceAccessDenied({ title, description = 'This page is restricted to the selected role.', onRetry }) {
  return <WorkspacePage title={title ?? 'Access denied (403)'}><Panel>
    <EmptyState title={title ?? 'You don’t have access to this page'} error
      action={onRetry ? <Button onClick={onRetry}>Retry</Button> : <Link to="/" className="workspace-link-button">Back to Overview</Link>}>{description}</EmptyState>
  </Panel></WorkspacePage>
}

export function SystemStates() {
  const [params, setParams] = useSearchParams()
  const state = stateOptions.find(({ value }) => value === params.get('state'))?.value ?? 'session'
  const cases = {
    session: ['Your session has ended', 'You were idle for 30 minutes. Unsaved review text was not submitted.', 'Return to Overview', '/'],
    forbidden: ['You don’t have access to this page', 'Audit Log is restricted to the System Admin role.', 'Back to Overview', '/'],
    missing: ['Alert A-10999 is not available', 'The alert is missing from the current corpus version.', 'Back to Overview', '/'],
    empty: ['No feedback in this period', 'The selected date range has no feedback records.', 'Open Analytics', '/analytics'],
  }
  const [title, description, label, path] = cases[state]
  return <WorkspacePage title="System States" description="Preview session, permission, missing-alert and empty-result states."
    actions={<SelectField label="State" value={state} options={stateOptions} onChange={(value) => setParams({ state: value })} />}>
    <Panel><EmptyState title={title} error={state === 'forbidden'} action={<Link to={path} className="workspace-link-button">{label}</Link>}>{description}</EmptyState></Panel>
  </WorkspacePage>
}
