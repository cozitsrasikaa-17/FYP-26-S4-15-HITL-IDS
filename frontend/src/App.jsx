import { useEffect, useState } from 'react'
import {
  Activity,
  Database,
  FileText,
  LayoutDashboard,
  List,
  LogOut,
  Network,
  Target,
} from 'lucide-react'
import Evaluation from './Evaluation.jsx'
import Overview from './Overview.jsx'
import Login from './Login.jsx'
import AlertQueue from './AlertQueue.jsx'
import AlertDetails from './AlertDetails.jsx'
import OverrideRefusals from './OverrideRefusals.jsx'
import DataImport from './DataImport.jsx'
import NetworkZones from './NetworkZones.jsx'
import { downloadEvaluationDemo, evaluationDemoBatches } from './evaluationDemo.js'
import { emptyOverview, overviewSamples } from './overviewDemo.js'
import './App.css'

const navItems = [
  { label: 'Overview', href: '/', icon: LayoutDashboard, route: 'overview' },
  { label: 'Alert Queue', href: '/queue', icon: List, route: 'queue' },
  { label: 'Evaluation', href: '/evaluation', icon: Target, route: 'evaluation' },
  { label: 'Data Import', href: '/data-import', icon: Database, route: 'dataImport' },
  { label: 'Network Zones', href: '/network-zones', icon: Network, route: 'networkZones' },
  { label: 'Override Refusals', href: '/override-refusals', icon: FileText, route: 'overrideRefusals' },
]

export default function App() {
  const [range, setRange] = useState('all')
  const [scenario, setScenario] = useState('sample')
  const isSample = scenario === 'sample'

  const path = window.location.pathname
  const route = {
    login: /^\/login\/?$/.test(path),
    evaluation: /^\/evaluation\/?$/.test(path),
    queue: /^\/queue\/?$/.test(path),
    details: /^\/details\/?$/.test(path),
    overrideRefusals: /^\/override-refusals\/?$/.test(path),
    dataImport: /^\/data-import\/?$/.test(path),
    networkZones: /^\/network-zones\/?$/.test(path),
  }
  const activeRoute = Object.keys(route).find((key) => route[key]) || 'overview'
  const pageTitle = route.login ? 'Login'
    : route.evaluation ? 'Evaluation'
      : route.queue ? 'Alert Queue'
        : route.details ? 'Alert Details'
          : route.overrideRefusals ? 'Override Refusals'
            : route.dataImport ? 'Data Import'
              : route.networkZones ? 'Network Zones'
                : 'Overview'

  useEffect(() => {
    document.title = `${pageTitle} | HITL IDS`
  }, [pageTitle])

  if (route.login) return <Login />

  return (
    <div className="dashboard-shell">
      <header className="dashboard-header">
        
      <a className="dashboard-brand" href="/" aria-label="TriageKite home">
  <svg
    className="dashboard-brand-logo"
    viewBox="0 0 40 40"
    aria-hidden="true"
  >
    <path
      d="M8 7 L24 2 L30 17 L12 28 Z"
      fill="currentColor"
    />
    <path
      d="M12 28 C10 32 6 34 2 36"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  </svg>
  <strong>TriageKite</strong>
</a>

        <label className="dashboard-search">
          <span className="sr-only">Search alerts, IPs, signatures</span>
          <input type="search" placeholder="⌕  Search alerts, IPs, signatures" />
        </label>
        <div className="dashboard-model"><Activity size={12} /> Model v3 <span>· updated 09:50</span></div>
        <div className="dashboard-user">Security Analyst · analyst01</div>
        <a className="dashboard-logout" href="/login"><LogOut size={12} /> Logout</a>
      </header>

      <div className="dashboard-body">
        <aside className="dashboard-sidebar" aria-label="Dashboard navigation">
          <nav className="dashboard-nav">
            {navItems.map(({ label, href, icon: Icon, route: itemRoute }) => {
              const active = itemRoute === activeRoute || (itemRoute === 'queue' && route.details)
              return (
                <a key={href} className="dashboard-nav-item" href={href} aria-current={active ? 'page' : undefined}>
                  <Icon size={14} strokeWidth={1.9} />
                  <span>{label}</span>
                </a>
              )
            })}
          </nav>
          <div className="dashboard-sidebar-bottom">Menu for Security Analyst</div>
        </aside>

        <main className="dashboard-main">
          <div className="dashboard-page-toolbar">
            <span className="dashboard-page-context">{pageTitle}</span>
            {route.evaluation ? (
              <span className="dashboard-sample-badge">Sample data</span>
            ) : route.queue || route.details || route.overrideRefusals || route.dataImport || route.networkZones ? null : (
              <label className="dashboard-scenario">
                <span className="sr-only">Preview data</span>
                <select value={scenario} onChange={(event) => setScenario(event.target.value)}>
                  <option value="sample">Sample data</option>
                  <option value="empty">No alerts yet</option>
                </select>
              </label>
            )}
          </div>
          {route.evaluation ? (
            <Evaluation batches={evaluationDemoBatches} onExport={downloadEvaluationDemo} />
          ) : route.queue ? (
            <AlertQueue />
          ) : route.details ? (
            <AlertDetails />
          ) : route.overrideRefusals ? (
            <OverrideRefusals />
          ) : route.dataImport ? (
            <DataImport />
          ) : route.networkZones ? (
            <NetworkZones />
          ) : (
            <Overview data={isSample ? overviewSamples[range] : emptyOverview} range={range} onRangeChange={setRange} />
          )}
        </main>
      </div>
    </div>
  )
}

