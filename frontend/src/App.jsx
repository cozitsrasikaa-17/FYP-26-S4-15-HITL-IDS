import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { SystemStates, WorkspaceAccessDenied } from './AccountWorkspace.jsx'
import { roles, useWorkspaceDemo } from './workspaceDemo.js'
import { canOpen } from './auth.js'
import { api, formatClock, MODEL_CHANGED, onSessionLost, setCsrfToken, setDisplayPreferences, useApi } from './api.js'
import { ForcedPasswordChange } from './PasswordChange.jsx'
import { isSamplePath, SHOW_SAMPLES } from './samples.js'
import './App.css'
import './Overview.css'
import './Workspace.css'

const lazyPage = (load, name) => lazy(() => load().then((module) => ({ default: module[name] })))
const Overview = lazy(() => import('./Overview.jsx'))
const Login = lazy(() => import('./Login.jsx'))
const AlertQueue = lazy(() => import('./AlertQueue.jsx'))
const AlertDetails = lazy(() => import('./AlertDetails.jsx'))
const OverrideRefusals = lazy(() => import('./OverrideRefusals.jsx'))
const MyProfile = lazyPage(() => import('./ProfilePage.jsx'), 'MyProfile')
const PreferencesPage = lazyPage(() => import('./ProfilePage.jsx'), 'Preferences')
const AnalyticsOverview = lazyPage(() => import('./AnalyticsPage.jsx'), 'AnalyticsOverview')
const FeedbackHistory = lazyPage(() => import('./FeedbackHistoryPage.jsx'), 'FeedbackHistory')
const UsersRoles = lazyPage(() => import('./UsersPage.jsx'), 'UsersRoles')
const DataImport = lazyPage(() => import('./ImportPage.jsx'), 'DataImport')
const AuditLog = lazyPage(() => import('./AuditLogPage.jsx'), 'LeadAuditLog')
const AdminAuditLog = lazyPage(() => import('./AuditLogPage.jsx'), 'AdminAuditLog')
const ReviewRounds = lazyPage(() => import('./RoundsPage.jsx'), 'ReviewRounds')

const reportPages = () => import('./ReportsPage.jsx')
const StatusHistory = lazyPage(reportPages, 'StatusHistory')
const reviewPages = () => import('./ReviewPages.jsx')
const Conflicts = lazyPage(reviewPages, 'ConflictsPage')
const Adjudicate = lazyPage(reviewPages, 'Adjudicate')
const NeedsInvestigation = lazyPage(reviewPages, 'NeedsInvestigation')
const CandidateGroups = lazyPage(reviewPages, 'CandidateGroups')
const FlaggedFeedback = lazyPage(reviewPages, 'FlaggedFeedback')
const leadAnalytics = () => import('./AnalyticsLead.jsx')
const AnalystView = lazyPage(leadAnalytics, 'AnalystView')
const Heatmap = lazyPage(leadAnalytics, 'Heatmap')
const evaluationPages = () => import('./EvaluationPage.jsx')
const Evaluation = lazyPage(evaluationPages, 'Evaluation')
const EvaluationRun = lazyPage(evaluationPages, 'EvaluationRun')
const EvaluationRanking = lazyPage(evaluationPages, 'EvaluationRanking')
const AnalyticsBeforeAfter = lazyPage(leadAnalytics, 'BeforeAfter')
const RoundQualityReport = lazyPage(leadAnalytics, 'RoundQuality')
const MlInsights = lazyPage(evaluationPages, 'MlInsights')
const ScoringWeights = lazyPage(() => import('./WeightsPage.jsx'), 'ScoringWeights')
const ModelVersions = lazyPage(() => import('./ModelsPage.jsx'), 'ModelVersions')
const ModelCandidate = lazyPage(() => import('./ModelsPage.jsx'), 'ModelCandidate')
const AddUser = lazyPage(() => import('./UsersPage.jsx'), 'AddUser')
const NetworkZones = lazyPage(() => import('./ZonesPage.jsx'), 'NetworkZones')

// One menu per role, in the order of wireframes 01, 07 and 24. A nested array is a collapsible group.
// Pages without a menu item (Alert Details, Round Quality Report via the Analytics tabs, Status History,
// System States) stay reachable by link or URL.
const roleMenus = {
  analyst: [['/', 'Overview'], ['/queue', 'Alert Queue'], ['/feedback-history', 'Feedback History'],
    ['/analytics', 'Analytics'], ['/profile', 'My Profile'], ['/preferences', 'Preferences']],
  lead: [['/', 'Overview'], ['/queue', 'Alert Queue'], ['/feedback-history', 'Feedback History'],
    ['/analytics', 'Analytics'], ['/evaluation', 'Evaluation'], ['/ml-insights', 'ML Insights'],
    ['Review Management', [['/conflicts', 'Conflicts'], ['/review/needs-investigation', 'Needs Investigation'],
      ['/review/groups', 'Candidate Groups'], ['/review/flagged', 'Flagged Feedback']]],
    ['/audit-log', 'Audit Log'], ['/profile', 'My Profile'], ['/preferences', 'Preferences']],
  admin: [['/', 'Overview'], ['/admin/imports', 'Data Import'], ['/admin/network-zones', 'Network Zones'],
    ['/admin/weights', 'Scoring Weights'], ['/admin/models', 'Model Versions'], ['/admin/rounds', 'Review Rounds'],
    ['/admin/users', 'Users and Roles'], ['/admin/audit-log', 'Audit Log'], ['/profile', 'My Profile'], ['/preferences', 'Preferences']],
}
const otherTitles = [['/reports/round-quality', 'Round Quality Report'], ['/status-history', 'Status History'],
  ['/analytics/before-after', 'Before / After'], ['/override-refusals', 'Override Refusals'], ['/system-states', 'System States']]
const flatten = (items) => items.flatMap(([to, label]) => (Array.isArray(label) ? label : [[to, label]]))
const navGroups = [['Workspace', [...new Map(Object.values(roleMenus).flatMap(flatten).concat(otherTitles)).entries()]]]
const allNav = navGroups.flatMap(([, items]) => items)
const pageTitles = [['/alerts', 'Alert Details'], ...allNav]
const signOutMessages = { session_expired: 'session_expired', account_deactivated: 'account_deactivated', not_signed_in: 'session_expired' }
const matchesRoute = (path, target) => path === target || (target !== '/' && path.startsWith(target + '/'))
const leadPermission = ['lead']
const reportPermission = ['lead', 'admin']
const adminPermission = ['admin']

function NavigationLinks({ items }) {
  return items.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'} className="overview-nav-item">
    {label}
  </NavLink>)
}

function DashboardNavigation({ path, role }) {
  const navigate = useNavigate()
  // Each role sees only its own menu (wireframe 01). Pages still on sample data are left out of production builds.
  const show = ([to]) => canOpen(role, to) && (SHOW_SAMPLES || !isSamplePath(to))
  const menu = (roleMenus[role] ?? []).map(([to, label]) => (Array.isArray(label) ? [to, label.filter(show)] : [to, label]))
    .filter(([to, label]) => (Array.isArray(label) ? label.length > 0 : show([to])))
  const visibleNav = flatten(menu)
  const selected = visibleNav.find(([to]) => matchesRoute(path, to))?.[0] ?? '/'
  return <>
    <nav className="overview-page-links workspace-desktop-nav" aria-label="Main navigation">
      {menu.map(([to, label]) => Array.isArray(label)
        ? <details className="workspace-nav-group" key={to} open>
          <summary className="overview-nav-item">{to}<ChevronDown size={14} aria-hidden="true" /></summary>
          <NavigationLinks items={label} />
        </details>
        : <NavigationLinks key={to} items={[[to, label]]} />)}
    </nav>
    <nav className="workspace-mobile-nav" aria-label="Page navigation">
      <select aria-label="Go to page" value={selected} onChange={(event) => navigate(event.target.value)}>
        {visibleNav.map(([to, name]) => <option value={to} key={to}>{name}</option>)}
      </select>
    </nav>
  </>
}

// Top bar: the active model, or baseline fallback with its reason (wireframes 05 and 16). It reloads on page change, every 30 seconds and when the queue applies new scores,
// so an activation done elsewhere shows up without a page change.
function ModelStatus({ path }) {
  const { data, reload } = useApi(`/model/status?for=${encodeURIComponent(path)}`)
  useEffect(() => {
    const timer = setInterval(reload, 30000)
    window.addEventListener(MODEL_CHANGED, reload)
    return () => { clearInterval(timer); window.removeEventListener(MODEL_CHANGED, reload) }
  }, [reload])
  if (!data) return <span className="overview-model-status" />
  if (data.active) {
    return <span className="overview-model-status">Model {data.version} · activated {formatClock(data.activated_at)}</span>
  }
  return <span className="overview-model-status" data-fallback="true" title={data.fallback}>Baseline fallback · no model</span>
}

function SampleDataNotice() {
  return <p className="workspace-sample-notice" role="note">Sample data · this page is not connected to the backend yet.</p>
}

function LiveOverview({ role }) {
  const navigate = useNavigate()
  const { data, error, reload } = useApi('/overview?range=all')
  if (error) return <main className="workspace-page"><WorkspaceAccessDenied title="Could not load the Overview" description={error.message} onRetry={reload} /></main>
  if (!data) return <p className="workspace-page" role="status">Loading overview…</p>
  const statusName = { unreviewed: 'Unreviewed', 'in-review': 'In Review', reviewed: 'Reviewed' }
  const canQueue = role !== 'admin'
  const openQueue = canQueue ? (filter) => {
    const params = new URLSearchParams()
    if (filter.severity) params.set('severity', filter.severity)
    if (filter.category) params.set('category', filter.category)
    if (filter.signature) params.set('q', filter.signature)
    if (filter.reviewStatus) params.set('status', statusName[filter.reviewStatus] ?? filter.reviewStatus)
    params.set('from', 'overview')
    navigate(`/queue?${params}`)
  } : undefined
  const openInterval = canQueue ? (time) => {
    const start = new Date(time)
    navigate(`/queue?day=${start.toISOString().slice(0, 10)}&hour=${start.getUTCHours()}&from=overview`)
  } : undefined
  const charts = {
    trends: data.trends, alertVolume: data.alert_volume, volumeTicks: data.volume_ticks,
    topSignatures: data.top_signatures.map(({ id, label, count }) => ({ id, label: label.replace(/^ET (SCAN|POLICY|INFO|DOS|DNS) /, ''), count })),
  }
  return <Overview data={data} range="all" role={role} onOpenQueue={openQueue} onOpenInterval={openInterval} demoCharts={data.total_alerts ? charts : undefined} />
}

// A Security Analyst gets only the Overview tab (C-AN-01); the other views are Senior Analyst work.
function AnalyticsRoute({ page, actor }) {
  const { search, pathname } = useLocation()
  const view = new URLSearchParams(search).get('view') ?? 'overview'
  const denied = view !== 'overview' && actor.role !== 'lead'
  useEffect(() => {
    if (denied) api('/audit-log/access-denied', { method: 'POST', body: { path: `${pathname}?view=${view}` } }).catch(() => {})
  }, [denied, pathname, view])
  if (view === 'overview') return <AnalyticsOverview actor={actor} />
  if (denied) return <WorkspaceAccessDenied description={`This Analytics view is for the Senior Analyst / SOC Lead. Your role: ${actor.label}. The attempt is recorded in the Audit Log.`} />
  if (view === 'analyst') return page(AnalystView)
  if (view === 'heatmap') return page(Heatmap)
  return <Navigate to="/analytics?view=overview" replace />
}

export default function App() {
  const [session, setSession] = useState(undefined) // undefined: still asking the server
  const [loginReason, setLoginReason] = useState(null)
  const navigate = useNavigate()
  const { data, commit } = useWorkspaceDemo()
  const { pathname } = useLocation()
  const path = pathname.replace(/\/$/, '') || '/'
  const role = session?.role
  const actor = { ...roles[role], name: session?.display_name, username: session?.username, role }
  const denied = Boolean(role) && !canOpen(role, path)
  const isLogin = path === '/login'
  const title = isLogin ? 'Login' : pageTitles.find(([to]) => matchesRoute(path, to))?.[1] ?? 'Overview'
  const isSample = isSamplePath(path)
  const props = { data, commit, actor }
  const lastActivity = useRef(0)
  const reportedDenial = useRef('')

  function acceptSession(user) {
    setCsrfToken(user.csrf_token)
    setDisplayPreferences(user.preferences)
    setSession(user)
  }

  // Ask the server who is signed in (the session cookie is HttpOnly, so the browser cannot tell).
  useEffect(() => {
    api('/auth/session').then(({ user, reason }) => {
      if (user) return acceptSession(user)
      setSession(null)
      if (reason) setLoginReason(signOutMessages[reason] ?? 'session_expired')
    }).catch(() => setSession(null))
  }, [])

  // The server ended the session (idle timeout, deactivation, sign-out elsewhere).
  useEffect(() => onSessionLost((error) => {
    if (error.code === 'password_change_required') {
      api('/auth/session').then(({ user }) => (user ? acceptSession(user) : setSession(null))).catch(() => setSession(null))
      return
    }
    setCsrfToken('')
    setSession(null)
    setLoginReason(signOutMessages[error.code] ?? 'session_expired')
  }), [])

  // Idle timeout in the browser too (P-23): after 30 minutes without input, sign out.
  useEffect(() => {
    if (!session || session.must_change_password) return undefined
    const limit = (session.security?.idle_timeout_minutes ?? 30) * 60 * 1000
    const touch = () => { lastActivity.current = Date.now() }
    touch()
    const events = ['mousedown', 'keydown', 'scroll', 'touchstart', 'pointermove']
    events.forEach((name) => window.addEventListener(name, touch, { passive: true }))
    const timer = window.setInterval(() => {
      if (Date.now() - lastActivity.current < limit) return
      api('/auth/logout', { method: 'POST', headers: { 'X-Signout-Reason': 'idle timeout' } }).catch(() => {})
      setCsrfToken('')
      setSession(null)
      setLoginReason('session_expired')
    }, 15000)
    return () => {
      events.forEach((name) => window.removeEventListener(name, touch))
      window.clearInterval(timer)
    }
  }, [session])

  // A page opened by URL that the role cannot use is recorded in the Audit Log (wireframe 01).
  useEffect(() => {
    if (!denied || reportedDenial.current === path) return
    reportedDenial.current = path
    api('/audit-log/access-denied', { method: 'POST', body: { path } }).catch(() => {})
  }, [denied, path])

  useEffect(() => {
    document.title = `${title} | TriageKite`
  }, [title])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [path])

  function page(Component, allowed, { key, ...extra } = {}) {
    if (allowed && !allowed.includes(actor.role)) return <WorkspaceAccessDenied description={`Your role (${actor.label}) cannot open this page.`} />
    return <Component key={key} {...props} {...extra} />
  }

  function handleLogin(user) {
    acceptSession(user)
    setLoginReason(null)
    navigate('/', { replace: true })
  }

  async function handleSignOut() {
    await api('/auth/logout', { method: 'POST' }).catch(() => {})
    setCsrfToken('')
    setSession(null)
    setLoginReason('signed_out')
    navigate('/login', { replace: true })
  }

  if (session === undefined) return <p className="workspace-page" role="status">Loading…</p>
  if (!session && !isLogin) return <Navigate to="/login" replace />
  if (session && isLogin) return <Navigate to="/" replace />
  if (session?.must_change_password) {
    return <ForcedPasswordChange user={session} onSignOut={handleSignOut} onChanged={(user) => { acceptSession(user); navigate('/', { replace: true }) }} />
  }

  if (isLogin) {
    return <Suspense fallback={<p className="workspace-page" role="status">Loading page…</p>}><Login onLogin={handleLogin} reason={loginReason} /></Suspense>
  }

  return (
    <div className="overview-preview">
      <header className="overview-topbar">
        <NavLink className="overview-brand" to="/" end>
          <span className="triagekite-mark" aria-hidden="true" />
          <strong>TriageKite</strong>
        </NavLink>
        {/* Search opens the Alert Queue, an analyst function: hidden for the System Admin (A05-FR01, A-AC-01). */}
        {canOpen(role, '/queue') ? <form className="topbar-search" role="search" onSubmit={(event) => {
          event.preventDefault()
          const q = new FormData(event.currentTarget).get('q').trim()
          navigate(q ? `/queue?${new URLSearchParams({ q })}` : '/queue')
        }}>
          <Search size={15} aria-hidden="true" />
          <input name="q" type="search" maxLength={200} placeholder="Search alerts, IPs, signatures" aria-label="Search alerts, IPs, signatures" title="Alert ID (#308), IP or signature" />
        </form> : <span className="topbar-search-space" aria-hidden="true" />}
        <ModelStatus path={path} />
        <div className="workspace-role-control">
          <span className="overview-identity">{actor.label} · {actor.username}</span>
          <button type="button" className="workspace-signout" onClick={handleSignOut}>Logout</button>
        </div>
      </header>
      <aside className="overview-sidebar" aria-label="Dashboard navigation">
        <DashboardNavigation path={path} role={role} />
      </aside>
      <div className="overview-workspace">
        {isSample && !denied && SHOW_SAMPLES && <SampleDataNotice />}
        <Suspense fallback={<p className="workspace-page" role="status">Loading page…</p>}>
          {!SHOW_SAMPLES && isSample ? <Navigate to="/" replace /> : denied ? <WorkspaceAccessDenied description={`Your role (${actor.label}) cannot open this page. Use the menu to open a page your role can use.`} /> : <Routes>
            <Route path="/" element={<LiveOverview role={role} />} />
            <Route path="/queue" element={<AlertQueue role={actor.role} />} />
            <Route path="/alerts/:alertId" element={<AlertDetails key={pathname} role={role} />} />
            <Route path="/details" element={<Navigate to="/queue" replace />} />
            <Route path="/override-refusals" element={<OverrideRefusals />} />
            <Route path="/evaluation" element={page(Evaluation, leadPermission)} />
            <Route path="/evaluation/runs/:runId" element={page(EvaluationRun, leadPermission)} />
            <Route path="/evaluation/ranking" element={page(EvaluationRanking, leadPermission)} />
            <Route path="/feedback-history" element={page(FeedbackHistory)} />
            <Route path="/status-history" element={page(StatusHistory)} />
            <Route path="/conflicts" element={page(Conflicts, leadPermission)} />
            <Route path="/conflicts/:alertId" element={page(Adjudicate, leadPermission)} />
            <Route path="/review/needs-investigation" element={page(NeedsInvestigation, leadPermission)} />
            <Route path="/review/groups" element={page(CandidateGroups, leadPermission)} />
            <Route path="/review/flagged" element={page(FlaggedFeedback, leadPermission)} />
            <Route path="/analytics" element={<AnalyticsRoute page={page} actor={actor} />} />
            <Route path="/analytics/before-after" element={page(AnalyticsBeforeAfter, leadPermission)} />
            <Route path="/reports/round-quality" element={page(RoundQualityReport, reportPermission)} />
            <Route path="/ml-insights" element={page(MlInsights, leadPermission)} />
            <Route path="/audit-log" element={page(AuditLog, leadPermission)} />
            <Route path="/admin/users" element={page(UsersRoles, adminPermission)} />
            <Route path="/admin/users/new" element={page(AddUser, adminPermission)} />
            <Route path="/admin/weights" element={page(ScoringWeights, adminPermission)} />
            <Route path="/admin/models" element={page(ModelVersions, adminPermission)} />
            <Route path="/admin/models/candidate" element={page(ModelCandidate, adminPermission)} />
            <Route path="/admin/network-zones" element={page(NetworkZones, adminPermission)} />
            <Route path="/admin/imports" element={<DataImport key="import" />} />
            <Route path="/admin/imports/upload" element={<DataImport key="upload" uploadByDefault />} />
            <Route path="/admin/audit-log" element={page(AdminAuditLog, adminPermission)} />
            <Route path="/admin/rounds" element={page(ReviewRounds, adminPermission)} />
            <Route path="/preferences" element={<PreferencesPage user={session} onSaved={acceptSession} />} />
            <Route path="/profile" element={<MyProfile user={session} roleLabel={actor.label} />} />
            <Route path="/system-states" element={page(SystemStates)} />
            <Route path="*" element={<WorkspaceAccessDenied title="Page not found" description="There is no page at this address." />} />
          </Routes>}
        </Suspense>
      </div>
    </div>
  )
}
