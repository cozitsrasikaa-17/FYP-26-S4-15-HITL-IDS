import { lazy, Suspense, useEffect, useState } from 'react'
import { ChevronDown, LockKeyhole, Search } from 'lucide-react'
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import Evaluation from './Evaluation.jsx'
import { MyProfile, Preferences, SystemStates, WorkspaceAccessDenied } from './AccountWorkspace.jsx'
import { liveOnly, liveFeedbackPath, liveImportPath, liveOverviewPath, liveQueuePath, liveReportPath, maxAlertSearchLength, requestAlertApi, signInPath } from './alertApi.js'
import { downloadEvaluationDemo, evaluationDemoBatches } from './evaluationDemo.js'
import { emptyOverview, overviewAllDemo, overviewSamples } from './overviewDemo.js'
import overviewResponseExample from './overview-proposed.json'
import { roles, useWorkspaceDemo } from './workspaceDemo.js'
import { Notice, WorkspacePage } from './WorkspaceUI.jsx'
import LiveRequestState from './LiveRequestState.jsx'
import { useAlertRequest } from './useAlertRequest.js'
import './App.css'
import './Overview.css'
import './Workspace.css'

const lazyPage = (load, name) => lazy(() => load().then((module) => ({ default: module[name] })))
const feedbackPages = () => import('./FeedbackWorkspace.jsx')
const analyticsPages = () => import('./AnalyticsWorkspace.jsx')
const adminConfigPages = () => import('./AdminConfiguration.jsx')
const adminDataPages = () => import('./AdminData.jsx')
const liveAlertPages = () => import('./LiveAlertWorkspace.jsx')
const dashboardPages = () => import('./LiveDashboard.jsx')
const LiveAnalytics = lazyPage(dashboardPages, 'LiveAnalytics')
const LiveStatusHistory = lazyPage(dashboardPages, 'LiveStatusHistory')
const LiveConflicts = lazyPage(dashboardPages, 'LiveConflicts')
const LiveAuditLog = lazyPage(dashboardPages, 'LiveAuditLog')
const LivePreferences = lazyPage(dashboardPages, 'LivePreferences')
const LiveUsers = lazyPage(dashboardPages, 'LiveUsers')
const LiveProfile = lazyPage(dashboardPages, 'LiveProfile')
const liveReviewPages = () => import('./LiveReviewWorkspace.jsx')
const Overview = lazy(() => import('./Overview.jsx'))
const Login = lazy(() => import('./Login.jsx'))
const AlertQueue = lazy(() => import('./AlertQueue.jsx'))
const AlertDetails = lazy(() => import('./AlertDetails.jsx'))
const OverrideRefusals = lazy(() => import('./OverrideRefusals.jsx'))

const FeedbackHistory = lazyPage(feedbackPages, 'FeedbackHistory')
const StatusHistory = lazyPage(feedbackPages, 'StatusHistory')
const Conflicts = lazyPage(feedbackPages, 'Conflicts')
const Adjudication = lazyPage(feedbackPages, 'Adjudication')
const Analytics = lazyPage(analyticsPages, 'Analytics')
const AnalyticsBeforeAfter = lazyPage(analyticsPages, 'AnalyticsBeforeAfter')
const RoundQualityReport = lazyPage(analyticsPages, 'RoundQualityReport')
const MlInsights = lazyPage(analyticsPages, 'MlInsights')
const UsersRoles = lazyPage(adminConfigPages, 'UsersRoles')
const ScoringWeights = lazyPage(adminConfigPages, 'ScoringWeights')
const ModelVersions = lazyPage(adminConfigPages, 'ModelVersions')
const CandidateActivation = lazyPage(adminConfigPages, 'CandidateActivation')
const NetworkZones = lazyPage(adminDataPages, 'NetworkZones')
const DataImport = lazyPage(adminDataPages, 'DataImport')
const AuditLog = lazyPage(adminDataPages, 'AuditLog')
const ReviewRounds = lazyPage(() => import('./AdminRounds.jsx'), 'ReviewRounds')
const LiveAlertQueue = lazyPage(liveAlertPages, 'LiveAlertQueue')
const LiveAlertDetails = lazyPage(liveAlertPages, 'LiveAlertDetails')
const LiveImport = lazyPage(liveAlertPages, 'LiveImport')
const LiveOverview = lazyPage(liveAlertPages, 'LiveOverview')
const LiveFeedbackHistory = lazyPage(liveReviewPages, 'LiveFeedbackHistory')
const LiveReviewReport = lazyPage(liveReviewPages, 'LiveReviewReport')

const primaryNav = [
  ['/', 'Overview'], ['/queue', 'Alert Queue'], ['/feedback-history', 'Feedback History'],
  ['/analytics', 'Analytics'], ['/profile', 'My Profile'], ['/preferences', 'Preferences'],
]
const reviewNav = [
  ['/details', 'Alert Details'], ['/override-refusals', 'Override Refusals'],
  ['/conflicts', 'Conflicts'], ['/reports/round-quality', 'Round Quality Report'],
  ['/evaluation', 'Evaluation'], ['/status-history', 'Status History'], ['/ml-insights', 'ML Insights'],
  ['/audit-log', 'Audit Log'], ['/system-states', 'System States'],
]
const adminNav = [
  ['/admin/imports', 'Data Import'], ['/admin/network-zones', 'Network Zones'], ['/admin/rounds', 'Review Rounds'],
  ['/admin/weights', 'Scoring Weights'], ['/admin/models', 'Model Versions'],
  ['/admin/users', 'Users & Roles'], ['/admin/audit-log', 'Audit Log'],
]
const navGroups = [['Workspace', primaryNav], ['Review management', reviewNav], ['Admin', adminNav]]
const allNav = navGroups.flatMap(([, items]) => items)
const matchesRoute = (path, target) => path === target || (target !== '/' && path.startsWith(target + '/'))
const leadPermission = ['lead']
const reportPermission = ['lead', 'admin']
const adminPermission = ['admin']

const liveNav = {
  '/analytics': '/analytics?source=live', '/status-history': '/status-history?source=live',
  '/conflicts': '/conflicts?source=live', '/admin/audit-log': '/admin/audit-log?source=live',
  '/profile': '/profile?source=live', '/preferences': '/preferences?source=live', '/admin/users': '/admin/users?source=live',
  '/': liveOverviewPath, '/queue': liveQueuePath(), '/feedback-history': liveFeedbackPath(),
  '/reports/round-quality': liveReportPath, '/admin/imports': liveImportPath,
}

function NavigationLinks({ items, live }) {
  return items.map(([to, label]) => <NavLink key={to} to={live ? liveNav[to] ?? to : to} end={to === '/'} className="overview-nav-item">
    {live && to === '/reports/round-quality' ? 'Review report' : label}
  </NavLink>)
}

function DashboardNavigation({ path, account }) {
  const navigate = useNavigate()
  const groups = !account ? navGroups : navGroups.map(([label, items]) => [label, items.filter(([to]) => {
    if (to.startsWith('/admin/')) return Object.hasOwn(liveNav, to) && account.role === 'admin'
    if (to === '/reports/round-quality' || to === '/conflicts') return reportPermission.includes(account.role)
    return Object.hasOwn(liveNav, to)
  })]).filter(([, items]) => items.length)
  const selected = path.startsWith('/details/') ? '/queue' :
    groups.flatMap(([, items]) => items).find(([to]) => matchesRoute(path, to))?.[0] ?? '/'
  return <>
    <nav className="overview-page-links workspace-desktop-nav" aria-label="Main navigation">
      <NavigationLinks items={groups[0][1]} live={Boolean(account)} />
      {groups.slice(1).map(([label, items]) => (
        <details className="workspace-nav-group" key={label} open={items.some(([to]) => matchesRoute(path, to)) || undefined}>
          <summary className="overview-nav-item">{label}<ChevronDown size={14} aria-hidden="true" /></summary>
          <NavigationLinks items={items} live={Boolean(account)} />
        </details>
      ))}
    </nav>
    <nav className="workspace-mobile-nav" aria-label="Page navigation">
      <select aria-label="Go to page" value={selected} onChange={(event) => {
        const to = event.target.value
        navigate(account ? liveNav[to] ?? to : to)
      }}>
        {groups.map(([label, group]) => (
          <optgroup label={label} key={label}>{group.map(([to, name]) => <option value={to} key={to}>{account && to === '/reports/round-quality' ? 'Review report' : name}</option>)}</optgroup>
        ))}
      </select>
    </nav>
  </>
}

function DashboardStatus({ round, isSample }) {
  return <div className="overview-sidebar-footer">
    <div className="overview-round">
      <strong><LockKeyhole size={15} aria-hidden="true" /> {isSample && round ? `Round ${round.id} · blind` : 'No round open'}</strong>
      {isSample && round ? <>
        <div><span>Batch progress</span><b>{round.reviewed} / {round.alerts}</b></div>
        <progress value={round.reviewed} max={round.alerts} aria-label="Round batch progress" />
        <small>Other reviewers’ decisions are hidden</small>
      </> : <small>Open review rounds appear here</small>}
    </div>
  </div>
}

export default function App() {
  const [range, setRange] = useState('all')
  const [scenario, setScenario] = useState('sample')
  const [previewRole, setPreviewRole] = useState('')
  const { data, commit } = useWorkspaceDemo()
  const { pathname, search, key: locationKey } = useLocation()
  const navigate = useNavigate()
  const path = pathname.replace(/\/$/, '') || '/'
  const source = new URLSearchParams(search).get('source')
  const liveSource = (liveOnly || source === 'live') && (Object.hasOwn(liveNav, path) || path === '/admin/imports/upload')
  const isLive = liveSource || path.startsWith('/details/')
  const session = useAlertRequest('/auth/me', isLive ? locationKey : null)
  const account = isLive ? session.data : null
  const [signOutError, setSignOutError] = useState('')
  const [signingOut, setSigningOut] = useState(false)
  const isSample = !liveSource && scenario === 'sample'
  const isOverview = path === '/'
  const automaticRole = path.startsWith('/admin/') ? 'admin' :
    (path.startsWith('/details/') || ['/feedback-history', '/status-history', '/profile', '/preferences', '/system-states', '/queue', '/details', '/override-refusals', '/'].includes(path)) ? 'analyst' : 'lead'
  const role = previewRole || automaticRole
  const actor = { ...roles[role], role }
  const isLogin = path === '/login'
  const title = isLogin ? 'Login' : allNav.find(([to]) => matchesRoute(path, to))?.[1] ?? 'Overview'
  const isResponseExample = scenario === 'response'
  const previewControl = <select className="overview-preview-control" aria-label="Preview data" value={liveSource ? 'live' : scenario} onChange={(event) => {
    const next = event.target.value
    if (next === 'live') navigate(liveOverviewPath)
    else {
      setScenario(next)
      if (liveSource) navigate('/')
    }
  }}>
    <option value="sample">Sample data</option>
    <option value="live">Live database</option>
    <option value="response">API response example</option>
    <option value="empty">No alerts yet</option>
  </select>
  const overview = liveSource ? <LiveOverview previewControl={previewControl} /> : <Overview
    data={isSample ? overviewSamples[range] : isResponseExample ? overviewResponseExample : emptyOverview}
    range={isResponseExample ? overviewResponseExample.range : range}
    onRangeChange={isResponseExample ? undefined : setRange}
    demoCharts={isSample && range === 'all' ? overviewAllDemo : undefined}
    previewControl={previewControl}
  />
  const props = { data, commit, actor }
  const openRound = data.rounds.find(({ status }) => status === 'Open')

  useEffect(() => {
    document.title = `${title} | TriageKite`
  }, [title])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [path])

  function page(Component, allowed, { key, ...extra } = {}) {
    if (allowed && !allowed.includes(actor.role)) return <WorkspaceAccessDenied description={`Switch to ${allowed.map((key) => roles[key].label).join(' or ')} using Preview role.`} />
    return <Component key={key} {...props} {...extra} />
  }

  function livePage(Component, allowed) {
    if (allowed && account && !allowed.includes(account.role)) {
      return <WorkspaceAccessDenied description="Your signed-in role cannot access this live page." />
    }
    return <Component account={account} />
  }

  async function signOut() {
    setSignOutError('')
    setSigningOut(true)
    try {
      await requestAlertApi('/auth/logout', { method: 'POST' })
      navigate(signInPath(), { replace: true })
    } catch (error) {
      setSignOutError(error.message)
    } finally {
      setSigningOut(false)
    }
  }

  if (isLogin) {
    return <Suspense fallback={<p className="workspace-page" role="status">Loading page…</p>}><Login key={source === 'sample' ? 'sample' : 'live'} /></Suspense>
  }
  if ((liveOnly || source === 'live') && !isLive) return <Navigate to={liveOverviewPath} replace />
  if (isLive && !account) {
    if (session.error?.status === 401) return <Navigate to={signInPath(pathname + search)} replace />
    return <WorkspacePage title="Live workspace"><LiveRequestState request={session} /></WorkspacePage>
  }

  return (
    <div className="overview-preview">
      <header className="overview-topbar">
        <NavLink className="overview-brand" to={isLive ? liveOverviewPath : '/'} end>
          <span className="triagekite-mark" aria-hidden="true" />
          <strong>TriageKite</strong>
        </NavLink>
        <form className="topbar-search" role="search" aria-label="Search imported alerts" onSubmit={(event) => {
          event.preventDefault()
          const q = new FormData(event.currentTarget).get('q').trim()
          navigate(liveQueuePath(q))
        }}>
          <button type="submit" aria-label="Search imported alerts"><Search size={15} aria-hidden="true" /></button>
          <input name="q" type="search" maxLength={maxAlertSearchLength} placeholder="Search alerts, IPs, signatures" aria-label="Search alerts, IPs, signatures" />
        </form>
        {!isLive && (!isOverview || isSample) && data.activeModel && <span className="overview-model-status">Model {data.activeModel} active</span>}
        <div className="workspace-role-control">
          {account ? <>
            <span className="overview-identity">{roles[account.role].label} · {account.username}</span>
            <button type="button" className="live-session-action" disabled={signingOut} onClick={signOut}>Sign out</button>
          </> : <>
            <span className="overview-identity">{actor.label} · {actor.name}</span>
            <select aria-label="Preview role" value={previewRole} onChange={(event) => setPreviewRole(event.target.value)}>
              <option value="">Auto role</option>{Object.entries(roles).map(([role, person]) => <option value={role} key={role}>{person.label}</option>)}
            </select>
            <Link className="live-session-action" to={liveOverviewPath}>Live workspace</Link>
          </>}
        </div>
      </header>
      <aside className="overview-sidebar" aria-label="Dashboard navigation">
        <DashboardNavigation path={path} account={account} />
        {!isLive && path !== '/evaluation' && <DashboardStatus round={openRound} isSample={!isOverview || isSample} />}
      </aside>
      <div className="overview-workspace">
        {account && signOutError && <Notice tone="error">{signOutError}</Notice>}
        <Suspense fallback={<p className="workspace-page" role="status">Loading page…</p>}>
          <Routes>
            <Route path="/" element={overview} />
            <Route path="/queue" element={liveSource ? livePage(LiveAlertQueue) : <AlertQueue />} />
            <Route path="/details" element={<AlertDetails />} />
            <Route path="/details/:alertId" element={<LiveAlertDetails />} />
            <Route path="/override-refusals" element={<OverrideRefusals />} />
            <Route path="/evaluation" element={page(Evaluation, leadPermission, { batches: evaluationDemoBatches, onExport: downloadEvaluationDemo })} />
            <Route path="/feedback-history" element={liveSource ? livePage(LiveFeedbackHistory) : page(FeedbackHistory)} />
            <Route path="/status-history" element={liveSource ? livePage(LiveStatusHistory) : page(StatusHistory)} />
            <Route path="/conflicts" element={liveSource ? livePage(LiveConflicts, reportPermission) : page(Conflicts, leadPermission)} />
            <Route path="/conflicts/:alertId" element={page(Adjudication, leadPermission)} />
            <Route path="/analytics" element={liveSource ? livePage(LiveAnalytics) : page(Analytics)} />
            <Route path="/analytics/before-after" element={page(AnalyticsBeforeAfter, leadPermission)} />
            <Route path="/reports/round-quality" element={liveSource ? livePage(LiveReviewReport, reportPermission) : page(RoundQualityReport, reportPermission)} />
            <Route path="/ml-insights" element={page(MlInsights, leadPermission)} />
            <Route path="/audit-log" element={page(AuditLog, leadPermission)} />
            <Route path="/admin/users" element={liveSource ? livePage(LiveUsers, adminPermission) : page(UsersRoles, adminPermission)} />
            <Route path="/admin/weights" element={page(ScoringWeights, adminPermission)} />
            <Route path="/admin/models" element={page(ModelVersions, adminPermission)} />
            <Route path="/admin/models/candidate" element={page(CandidateActivation, adminPermission)} />
            <Route path="/admin/network-zones" element={page(NetworkZones, adminPermission)} />
            <Route path="/admin/imports" element={liveSource ? livePage(LiveImport, adminPermission) : page(DataImport, adminPermission, { key: 'import' })} />
            <Route path="/admin/imports/upload" element={liveSource ? livePage(LiveImport, adminPermission) : page(DataImport, adminPermission, { uploadByDefault: true, key: 'upload' })} />
            <Route path="/admin/audit-log" element={liveSource ? livePage(LiveAuditLog, adminPermission) : page(AuditLog, adminPermission)} />
            <Route path="/admin/rounds" element={page(ReviewRounds, adminPermission)} />
            <Route path="/preferences" element={liveSource ? livePage(LivePreferences) : page(Preferences)} />
            <Route path="/profile" element={liveSource ? livePage(LiveProfile) : page(MyProfile)} />
            <Route path="/system-states" element={page(SystemStates)} />
            <Route path="*" element={overview} />
          </Routes>
        </Suspense>
      </div>
    </div>
  )
}
