import { useEffect, useState } from 'react'
import './App.css'
import { LayoutDashboard, LockKeyhole, ShieldCheck, Target, List, FileText, Search, Bell } from 'lucide-react'
import Evaluation from './Evaluation.jsx'
import Overview from './Overview.jsx'
import Login from './Login.jsx'
import AlertQueue from './AlertQueue.jsx'
import AlertDetails from './AlertDetails.jsx' // Import teammate's new details page
import OverrideRefusals from './OverrideRefusals.jsx'
import { downloadEvaluationDemo, evaluationDemoBatches } from './evaluationDemo.js'
import { emptyOverview, overviewSamples } from './overviewDemo.js'

export default function App() {
  const [range, setRange] = useState('all')
  const [scenario, setScenario] = useState('sample')
  const isSample = scenario === 'sample'
  
  // Route checks
  const isEvaluation = /^\/evaluation\/?$/.test(window.location.pathname)
  const isLogin = /^\/login\/?$/.test(window.location.pathname)
  const isQueue = /^\/queue\/?$/.test(window.location.pathname)
  const isDetails = /^\/details\/?$/.test(window.location.pathname) // Details page route
  const isOverrideRefusals = /^\/override-refusals\/?$/.test(window.location.pathname)

  // Dynamic page title
  useEffect(() => {
    let pageTitle = 'Overview'
    if (isEvaluation) pageTitle = 'Evaluation'
    if (isLogin) pageTitle = 'Login'
    if (isQueue) pageTitle = 'Alert Queue'
    if (isDetails) pageTitle = 'Alert Details'
    if (isOverrideRefusals) pageTitle = 'Priority Override Refusals'
    
    document.title = `${pageTitle} | HITL IDS`
  }, [isEvaluation, isLogin, isQueue, isDetails])

  // If on the Login page, return full screen without sidebar
  if (isLogin) {
    return <Login />
  }

  return (
    <div className="overview-preview">
      {/* Sidebar */}
      <aside className="overview-sidebar" aria-label="Dashboard navigation">
        <div className="overview-brand">
          <ShieldCheck size={24} aria-hidden="true" />
          <div>
            <strong>HITL IDS</strong>
            <span>Security Operations</span>
          </div>
        </div>
        
        {/* Navigation links */}
        <nav className="overview-page-links">

  {/* Overview */}
  <a
    className="overview-nav-item"
    href="/"
    aria-current={!isEvaluation && !isQueue && !isDetails && !isOverrideRefusals ? 'page' : undefined}
  >
    <LayoutDashboard size={18} aria-hidden="true" />
    Overview
  </a>

  {/* Alert Queue */}
  <div className="overview-nav-group">
    <a
      className="overview-nav-item"
      href="/queue"
      aria-current={isQueue ? 'page' : undefined}
    >
      <List size={18} aria-hidden="true" />
      <span>Alert Queue</span>
      <span className="sidebar-count">1,284</span>
    </a>

    <div className="overview-subnav">
      <a href="/queue">
        <span>Unreviewed</span>
        <span>858</span>
      </a>

      <a href="/queue">
        <span>Severity 1 – High</span>
        <span>186</span>
      </a>

      <a href="/queue">
        <span>Assigned to me</span>
        <span>3</span>
      </a>
    </div>
  </div>

  {/* Evaluation */}
  <a
    className="overview-nav-item"
    href="/evaluation"
    aria-current={isEvaluation ? 'page' : undefined}
  >
    <Target size={18} aria-hidden="true" />
    Evaluation
  </a>

  {/* Feedback History */}
  <a className="overview-nav-item" href="/evaluation">
    <FileText size={18} aria-hidden="true" />
    Feedback History
  </a>

  {/* Analytics */}
  <a className="overview-nav-item" href="/evaluation">
    <Target size={18} aria-hidden="true" />
    Analytics
  </a>

  {/* Alert Details */}
  <a
    className="overview-nav-item"
    href="/details"
    aria-current={isDetails ? 'page' : undefined}
  >
    <FileText size={18} aria-hidden="true" />
    Alert Details
  </a>

  {/* Override Refusals */}
  <a
    className="overview-nav-item"
    href="/override-refusals"
    aria-current={isOverrideRefusals ? 'page' : undefined}
  >
    <FileText size={18} aria-hidden="true" />
    Override Refusals
  </a>

</nav>

        {/* Sidebar Footer (hidden on certain pages) */}
        {!isEvaluation && !isQueue && !isOverrideRefusals && (
          <div className="overview-sidebar-footer">
            <div className="overview-round">
              <strong><LockKeyhole size={15} aria-hidden="true" /> {isSample ? 'Round B3 · blind' : 'No round open'}</strong>
              <div><span>Batch progress</span><b>{isSample ? '74 / 120' : '—'}</b></div>
              <progress value={isSample ? 74 : 0} max={120} aria-label="Round batch progress" />
              <div><span>Your reviews</span><b>{isSample ? '46' : '—'}</b></div>
              <small>{isSample ? 'Other reviewers’ decisions are hidden' : 'Rounds start after the first import'}</small>
            </div>
            <p className="overview-model-status"><i data-active={isSample} />{isSample ? 'Model v2 active' : 'Baseline · no active model'}</p>
            <p className="overview-last-import">{isSample ? 'Last import 27 Nov 2026, 14:02 UTC' : 'No imports yet'}</p>
          </div>
        )}
      </aside>

      {/* Main Workspace */}
      <div className="overview-workspace">
        <header className="overview-topbar">
          {isEvaluation ? (
            <span className="evaluation-preview-badge">Sample data</span>
          ) : isQueue ? (
            <span className="evaluation-preview-badge">Live Queue</span>
          ) : isDetails ? (
            <span className="evaluation-preview-badge">Alert Detail</span>
          ) : (
            <label className="overview-preview-control">
              <span>Preview data</span>
              <select value={scenario} onChange={(event) => setScenario(event.target.value)}>
                <option value="sample">Sample alerts</option>
                <option value="empty">No alerts yet</option>
              </select>
            </label>
          )}
          <div className="topbar-search">
  <Search size={18} aria-hidden="true" />
  <input
    type="text"
    placeholder="Search alerts..."
    aria-label="Search alerts"
  />
</div>
<button
  type="button"
  className="topbar-notification"
  aria-label="Notifications"
>
  <Bell size={20} />
  <span className="notification-dot"></span>
</button>
          <div className="overview-identity">
            <span className="overview-avatar" aria-hidden="true">{isEvaluation ? 'SL' : 'AA'}</span>
            <div>
              <strong>{isEvaluation ? 'Lead S' : 'Analyst A'}</strong>
              <small>{isEvaluation ? 'Senior Analyst / SOC Lead' : 'Security Analyst'}</small>
            </div>
          </div>
        </header>

        {/* Page Content Render Area */}
        {isEvaluation ? (
          <Evaluation batches={evaluationDemoBatches} onExport={downloadEvaluationDemo} />
        ) : isQueue ? (
          <AlertQueue />
          ) : isDetails ? (
            <AlertDetails />
          ) : isOverrideRefusals ? (
            <OverrideRefusals />
          ) : (
          <Overview
            data={isSample ? overviewSamples[range] : emptyOverview}
            range={range}
            onRangeChange={setRange}
          />
        )}
      </div>
    </div>
  )
}
