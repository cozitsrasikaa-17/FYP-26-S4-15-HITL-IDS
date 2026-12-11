import { Link, useLocation } from 'react-router-dom'
import { signInPath } from './alertApi.js'
import { Button, EmptyState, Notice } from './WorkspaceUI.jsx'

export default function LiveRequestState({ request, children }) {
  const { pathname, search } = useLocation()
  if (request.pending) return <Notice>Loading from the alert database…</Notice>
  if (request.error?.status === 401) {
    return <EmptyState title="Sign in required" action={<Link className="workspace-link-button" to={signInPath(pathname + search)}>Sign in</Link>}>Sign in again to continue.</EmptyState>
  }
  if (request.error?.status === 403) return <EmptyState title="Access denied" error>{request.error.message}</EmptyState>
  if (request.error) return <EmptyState title="Could not load live data" error action={<Button onClick={request.retry}>Retry</Button>}>{request.error.message}</EmptyState>
  return children
}
