import { Link } from 'react-router-dom'
import { Button, EmptyState, Panel, WorkspacePage } from './WorkspaceUI.jsx'

export function WorkspaceAccessDenied({ title, description = 'Your role cannot open this page.', onRetry }) {
  return <WorkspacePage title={title ?? 'Access denied (403)'}><Panel>
    <EmptyState title={title ?? 'You don’t have access to this page'} error
      action={onRetry ? <Button onClick={onRetry}>Retry</Button> : <Link to="/" className="workspace-link-button">Back to Overview</Link>}>{description}</EmptyState>
  </Panel></WorkspacePage>
}

