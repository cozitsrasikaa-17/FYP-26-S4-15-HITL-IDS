import { lazy, Suspense, useEffect, useState } from 'react'
import { Activity, BarChart3, Bell, ChevronDown, ClipboardCheck, Clock, FileText, GitCompare, History, Layers, LayoutDashboard, List, LockKeyhole, Network, Search, Settings, Shield, ShieldCheck, SlidersHorizontal, Target, Upload, User, Users } from 'lucide-react'
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import Evaluation from './Evaluation.jsx'
import { MyProfile, Preferences, SystemStates, WorkspaceAccessDenied } from './AccountWorkspace.jsx'
import { downloadEvaluationDemo, evaluationDemoBatches } from './evaluationDemo.js'
import { emptyOverview, overviewSamples } from './overviewDemo.js'
import { roles, useWorkspaceDemo } from './workspaceDemo.js'
import './App.css'
import './Overview.css'
import './Workspace.css'

const lazyPage = (load, name) => lazy(() => load().then((module) => ({ default: module[name] })))
const feedbackPages = () => import('./FeedbackWorkspace.jsx')
const analyticsPages = () => import('./AnalyticsWorkspace.jsx')
const adminConfigPages = () => import('./AdminConfiguration.jsx')
const adminDataPages = () => import('./AdminData.jsx')
const Overview = lazy(() => import('./Overview.jsx'))
const DatabaseOverview = lazyPage(() => import('./Overview.jsx'), 'DatabaseOverview')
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

const primaryNav = [
  ['/', 'Overview', LayoutDashboard], ['/queue', 'Alert Queue', List],
  ['/details', 'Alert Details', FileText], ['/feedback-history', 'Feedback History', Clock],
]
const reviewNav = [
  ['/override-refusals', 'Override Refusals', FileText],
  ['/conflicts', 'Conflicts', GitCompare], ['/analytics', 'Analytics', BarChart3], ['/reports/round-quality', 'Round Quality Report', FileText],
  ['/evaluation', 'Evaluation', Target], ['/status-history', 'Status History', History], ['/ml-insights', 'ML Insights', Network],
  ['/audit-log', 'Audit Log', Shield],
]
const adminNav = [
  ['/admin/imports', 'Data Import', Upload], ['/admin/network-zones', 'Network Zones', Network], ['/admin/rounds', 'Review Rounds', ClipboardCheck],
  ['/admin/weights', 'Scoring Weights', SlidersHorizontal], ['/admin/models', 'Model Versions', Layers],
  ['/admin/users', 'Users & Roles', Users], ['/admin/audit-log', 'Audit Log', Shield],
]
const accountNav = [
  ['/preferences', 'Preferences', Settings], ['/profile', 'My Profile', User], ['/system-states', 'System States', Activity],
]
const allNav = [...primaryNav, ...reviewNav, ...adminNav, ...accountNav]
const matchesRoute = (path, target) => path === target || (target !== '/' && path.startsWith(target + '/'))
const leadPermission = ['lead']
const reportPermission = ['lead', 'admin']
const adminPermission = ['admin']

function NavigationLinks({ items }) {
  return items.map(([to, label, Icon]) => <NavLink key={to} to={to} end={to === '/'} className="overview-nav-item">
    <Icon size={17} aria-hidden="true" />{label}
  </NavLink>)
}

function DashboardNavigation({ path }) {
  const navigate = useNavigate()
  const selected = allNav.find(([to]) => matchesRoute(path, to))?.[0] ?? '/'
  return <>
    <nav className="overview-page-links workspace-desktop-nav" aria-label="Main navigation">
      <NavigationLinks items={primaryNav} />
      <p className="workspace-nav-label">Review management</p>
      <NavigationLinks items={reviewNav} />
      <details className="workspace-nav-group" open={path.startsWith('/admin/') || undefined}>
        <summary className="overview-nav-item"><Shield size={17} aria-hidden="true" />Admin<ChevronDown size={15} aria-hidden="true" /></summary>
        <NavigationLinks items={adminNav} />
      </details>
      <details className="workspace-nav-group" open={accountNav.some(([to]) => matchesRoute(path, to)) || undefined}>
        <summary className="overview-nav-item"><Settings size={17} aria-hidden="true" />Account &amp; system<ChevronDown size={15} aria-hidden="true" /></summary>
        <NavigationLinks items={accountNav} />
      </details>
    </nav>
    <nav className="workspace-mobile-nav" aria-label="Page navigation">
      <select aria-label="Go to page" value={selected} onChange={(event) => navigate(event.target.value)}>
        {[['Workspace', primaryNav], ['Review management', reviewNav], ['Admin', adminNav], ['Account & system', accountNav]].map(([label, group]) => (
          <optgroup label={label} key={label}>{group.map(([to, name]) => <option value={to} key={to}>{name}</option>)}</optgroup>
        ))}
      </select>
    </nav>
  </>
}

function DashboardStatus({ round, model, isSample }) {
  return <div className="overview-sidebar-footer">
    <div className="overview-round">
      <strong><LockKeyhole size={15} aria-hidden="true" /> {isSample && round ? `Round ${round.id} · blind` : 'No round open'}</strong>
      {isSample && round ? <>
        <div><span>Batch progress</span><b>{round.reviewed} / {round.alerts}</b></div>
        <progress value={round.reviewed} max={round.alerts} aria-label="Round batch progress" />
        <small>Other reviewers’ decisions are hidden</small>
      </> : <small>Open review rounds appear here</small>}
    </div>
    <p className="overview-model-status"><i data-active={isSample && Boolean(model)} />{isSample && model ? `Model ${model} active` : 'Baseline · no active model'}</p>
  </div>
}

export default function App() {
  const [range, setRange] = useState('all')
  const [scenario, setScenario] = useState('database')
  const [previewRole, setPreviewRole] = useState('')
  const { data, commit } = useWorkspaceDemo()
  const { pathname } = useLocation()
  const path = pathname.replace(/\/$/, '') || '/'
  const isSample = scenario === 'sample'
  const isOverview = path === '/'
  const automaticRole = path.startsWith('/admin/') ? 'admin' :
    ['/feedback-history', '/status-history', '/profile', '/preferences', '/system-states', '/queue', '/details', '/override-refusals', '/'].includes(path) ? 'analyst' : 'lead'
  const role = previewRole || automaticRole
  const actor = { ...roles[role], role }
  const isLogin = path === '/login'
  const title = isLogin ? 'Login' : allNav.find(([to]) => matchesRoute(path, to))?.[1] ?? 'HITL IDS'
  const props = { data, commit, actor }
  const openRound = data.rounds.find(({ status }) => status === 'Open')

  useEffect(() => {
    document.title = `${title} | HITL IDS`
  }, [title])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [path])

  function page(Component, allowed, { key, ...extra } = {}) {
    if (allowed && !allowed.includes(actor.role)) return <WorkspaceAccessDenied description={`Switch to ${allowed.map((key) => roles[key].label).join(' or ')} using Preview role.`} />
    return <Component key={key} {...props} {...extra} />
  }

  if (isLogin) {
    return <Suspense fallback={<p className="workspace-page" role="status">Loading page…</p>}><Login /></Suspense>
  }

  return (
    <div className="overview-preview">
      <aside className="overview-sidebar" aria-label="Dashboard navigation">
        <div className="overview-brand">
          <ShieldCheck size={24} aria-hidden="true" />
          <div><strong>HITL IDS</strong><span>Security Operations</span></div>
        </div>
        <DashboardNavigation path={path} />
        {path !== '/evaluation' && (!isOverview || scenario !== 'database') && <DashboardStatus round={openRound} model={data.activeModel} isSample={!isOverview || isSample} />}
      </aside>
      <div className="overview-workspace">
        <header className="overview-topbar">
          {isOverview ? <label className="overview-preview-control">
            <span>Overview data</span><select value={scenario} onChange={(event) => setScenario(event.target.value)}>
              <option value="database">Database alerts</option>
              <option value="sample">Sample alerts</option>
              <option value="empty">Empty sample</option>
            </select>
          </label> : <span className="evaluation-preview-badge">Sample data</span>}
          <div className="topbar-search">
            <Search size={18} aria-hidden="true" />
            <input type="text" placeholder="Search alerts..." aria-label="Search alerts" />
          </div>
          <button type="button" className="topbar-notification" aria-label="Notifications">
            <Bell size={20} aria-hidden="true" />
            <span className="notification-dot" />
          </button>
          <div className="workspace-role-control">
            <div className="overview-identity"><span className="overview-avatar" aria-hidden="true">{actor.initials}</span>
              <div><strong>{actor.name}</strong><small>{actor.label}</small></div>
            </div>
            <select aria-label="Preview role" value={previewRole} onChange={(event) => setPreviewRole(event.target.value)}>
              <option value="">Auto role</option>{Object.entries(roles).map(([role, person]) => <option value={role} key={role}>{person.label}</option>)}
            </select>
          </div>
        </header>
        <Suspense fallback={<p className="workspace-page" role="status">Loading page…</p>}>
          <Routes>
            <Route path="/" element={scenario === 'database' ? <DatabaseOverview />
              : <Overview data={isSample ? overviewSamples[range] : emptyOverview} range={range} onRangeChange={setRange} />} />
            <Route path="/queue" element={<AlertQueue />} />
            <Route path="/details" element={<AlertDetails />} />
            <Route path="/override-refusals" element={<OverrideRefusals />} />
            <Route path="/evaluation" element={page(Evaluation, leadPermission, { batches: evaluationDemoBatches, onExport: downloadEvaluationDemo })} />
            <Route path="/feedback-history" element={page(FeedbackHistory)} />
            <Route path="/status-history" element={page(StatusHistory)} />
            <Route path="/conflicts" element={page(Conflicts, leadPermission)} />
            <Route path="/conflicts/:alertId" element={page(Adjudication, leadPermission)} />
            <Route path="/analytics" element={page(Analytics)} />
            <Route path="/analytics/before-after" element={page(AnalyticsBeforeAfter, leadPermission)} />
            <Route path="/reports/round-quality" element={page(RoundQualityReport, reportPermission)} />
            <Route path="/ml-insights" element={page(MlInsights, leadPermission)} />
            <Route path="/audit-log" element={page(AuditLog, leadPermission)} />
            <Route path="/admin/users" element={page(UsersRoles, adminPermission)} />
            <Route path="/admin/weights" element={page(ScoringWeights, adminPermission)} />
            <Route path="/admin/models" element={page(ModelVersions, adminPermission)} />
            <Route path="/admin/models/candidate" element={page(CandidateActivation, adminPermission)} />
            <Route path="/admin/network-zones" element={page(NetworkZones, adminPermission)} />
            <Route path="/admin/imports" element={page(DataImport, adminPermission, { key: 'import' })} />
            <Route path="/admin/imports/upload" element={page(DataImport, adminPermission, { uploadByDefault: true, key: 'upload' })} />
            <Route path="/admin/audit-log" element={page(AuditLog, adminPermission)} />
            <Route path="/admin/rounds" element={page(ReviewRounds, adminPermission)} />
            <Route path="/preferences" element={page(Preferences)} />
            <Route path="/profile" element={page(MyProfile)} />
            <Route path="/system-states" element={page(SystemStates)} />
            <Route path="*" element={<Overview data={isSample ? overviewSamples[range] : emptyOverview} range={range} onRangeChange={setRange} />} />
          </Routes>
        </Suspense>
      </div>
    </div>
  )
}
