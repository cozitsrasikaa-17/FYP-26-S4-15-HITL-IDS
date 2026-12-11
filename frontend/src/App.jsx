
import { useEffect, useState } from 'react'
import {
  Activity,
  BarChart3,
  ClipboardCheck,
  Clock,
  Database,
  FileText,
  GitCompare,
  History,
  Layers,
  LayoutDashboard,
  List,
  LogOut,
  Network,
  Settings,
  Shield,
  SlidersHorizontal,
  Target,
  Upload,
  User,
  Users,
} from 'lucide-react'

import { useLocation } from 'react-router-dom'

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

import { roles, useWorkspaceDemo } from './workspaceDemo.js'

import {
  FeedbackHistory,
  StatusHistory,
  Conflicts,
  Adjudication,
} from './FeedbackWorkspace.jsx'

import {
  Analytics,
  AnalyticsBeforeAfter,
  RoundQualityReport,
  MlInsights,
} from './AnalyticsWorkspace.jsx'

import {
  UsersRoles,
  ScoringWeights,
  ModelVersions,
  CandidateActivation,
} from './AdminConfiguration.jsx'

import {
  AuditLog,
  DataImport as WorkspaceDataImport,
  NetworkZones as WorkspaceNetworkZones,
} from './AdminData.jsx'

import { ReviewRounds } from './AdminRounds.jsx'

import {
  Preferences,
  MyProfile,
  SystemStates,
  WorkspaceAccessDenied,
} from './AccountWorkspace.jsx'

import './Workspace.css'
import './App.css'

const navGroups = [
  {
    title: 'Main',
    items: [
      ['/', 'Overview', LayoutDashboard],
      ['/queue', 'Alert Queue', List],
      ['/details', 'Alert Details', FileText],
      ['/evaluation', 'Evaluation', Target],
    ],
  },
  {
    title: 'Review',
    items: [
      ['/override-refusals', 'Override Refusals', FileText],
      ['/feedback-history', 'Feedback History', Clock],
      ['/status-history', 'Status History', History],
      ['/conflicts', 'Conflicts', GitCompare],
      ['/analytics', 'Analytics', BarChart3],
      ['/analytics/before-after', 'Before / After', BarChart3],
      ['/reports/round-quality', 'Round Quality', ClipboardCheck],
      ['/ml-insights', 'ML Insights', Activity],
      ['/audit-log', 'Audit Log', Shield],
    ],
  },
  {
    title: 'Administration',
    items: [
      ['/admin/imports', 'Data Import', Upload],
      ['/admin/network-zones', 'Network Zones', Network],
      ['/admin/rounds', 'Review Rounds', ClipboardCheck],
      ['/admin/weights', 'Scoring Weights', SlidersHorizontal],
      ['/admin/models', 'Model Versions', Layers],
      ['/admin/models/candidate', 'Candidate Activation', Target],
      ['/admin/users', 'Users & Roles', Users],
      ['/admin/audit-log', 'Admin Audit Log', Shield],
    ],
  },
  {
    title: 'Account',
    items: [
      ['/preferences', 'Preferences', Settings],
      ['/profile', 'My Profile', User],
      ['/system-states', 'System States', Activity],
    ],
  },
  {
    title: 'Original pages',
    items: [
      ['/data-import', 'Original Data Import', Database],
      ['/network-zones', 'Original Network Zones', Network],
    ],
  },
]

const leadPermission = ['lead']
const reportPermission = ['lead', 'admin']
const adminPermission = ['admin']

export default function App() {
  const [range, setRange] = useState('all')
  const [scenario, setScenario] = useState('sample')

  const { data, commit } = useWorkspaceDemo()
  const { pathname } = useLocation()

  const path = pathname.replace(/\/$/, '') || '/'
  const isSample = scenario === 'sample'

  const route = {
    login: path === '/login',
    evaluation: path === '/evaluation',
    queue: path === '/queue',
    details: path === '/details',
    overrideRefusals: path === '/override-refusals',
    dataImport: path === '/data-import',
    networkZones: path === '/network-zones',
  }

  const automaticRole = path.startsWith('/admin/')
    ? 'admin'
    : [
        '/analytics/before-after',
        '/reports/round-quality',
        '/conflicts',
        '/analytics',
        '/ml-insights',
        '/audit-log',
      ].some((item) => path === item || path.startsWith(item + '/'))
        ? 'lead'
        : 'analyst'

  const actor = {
    ...roles[automaticRole],
    role: automaticRole,
  }

  const pageTitle =
    route.login ? 'Login'
      : route.evaluation ? 'Evaluation'
        : route.queue ? 'Alert Queue'
          : route.details ? 'Alert Details'
            : route.overrideRefusals ? 'Override Refusals'
              : route.dataImport ? 'Data Import'
                : route.networkZones ? 'Network Zones'
                  : navGroups.flatMap((group) => group.items)
                    .find(([href]) => href === path)?.[1] || 'Overview'

  const props = { data, commit, actor }

  useEffect(() => {
    document.title = `${pageTitle} | HITL IDS`
    window.scrollTo(0, 0)
  }, [pageTitle, path])

  function page(Component, allowed, extra = {}) {
    if (allowed && !allowed.includes(actor.role)) {
      return (
        <WorkspaceAccessDenied
          description={`This page requires ${allowed.join(' or ')} access.`}
        />
      )
    }

    return <Component {...props} {...extra} />
  }

  if (route.login) {
    return <Login />
  }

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
          <input
            type="search"
            placeholder="⌕  Search alerts, IPs, signatures"
          />
        </label>

        <div className="dashboard-model">
          <Activity size={12} /> Model v3 <span>· updated 09:50</span>
        </div>

        <div className="dashboard-user">
          {actor.label} · {actor.username}
        </div>

        <a className="dashboard-logout" href="/login">
          <LogOut size={12} /> Logout
        </a>
      </header>

      <div className="dashboard-body">
        <aside className="dashboard-sidebar" aria-label="Dashboard navigation">
          <nav className="dashboard-nav">
            {navGroups.map((group) => (
              <div key={group.title}>
                <div className="dashboard-nav-group-title">
                  {group.title}
                </div>

                {group.items.map(([href, label, Icon]) => {
                  const active =
                    path === href ||
                    (href !== '/' && path.startsWith(href + '/')) ||
                    (href === '/queue' && route.details)

                  return (
                    <a
                      key={href}
                      className="dashboard-nav-item"
                      href={href}
                      aria-current={active ? 'page' : undefined}
                    >
                      <Icon size={14} strokeWidth={1.9} />
                      <span>{label}</span>
                    </a>
                  )
                })}
              </div>
            ))}
          </nav>

          <div className="dashboard-sidebar-bottom">
            Menu for Security Analyst
          </div>
        </aside>

        <main className="dashboard-main">
          <div className="dashboard-page-toolbar">
            <span className="dashboard-page-context">{pageTitle}</span>

            {route.evaluation ? (
              <span className="dashboard-sample-badge">Sample data</span>
            ) : route.queue ||
              route.details ||
              route.overrideRefusals ||
              route.dataImport ||
              route.networkZones ? null : (
              <label className="dashboard-scenario">
                <span className="sr-only">Preview data</span>
                <select
                  value={scenario}
                  onChange={(event) => setScenario(event.target.value)}
                >
                  <option value="sample">Sample data</option>
                  <option value="empty">No alerts yet</option>
                </select>
              </label>
            )}
          </div>

          {route.evaluation ? (
            <Evaluation
              batches={evaluationDemoBatches}
              onExport={downloadEvaluationDemo}
            />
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
          ) : path === '/feedback-history' ? (
            page(FeedbackHistory)
          ) : path === '/status-history' ? (
            page(StatusHistory)
          ) : path === '/conflicts' ? (
            page(Conflicts, leadPermission)
          ) : path.startsWith('/conflicts/') ? (
            page(Adjudication, leadPermission)
          ) : path === '/analytics' ? (
            page(Analytics)
          ) : path === '/analytics/before-after' ? (
            page(AnalyticsBeforeAfter, leadPermission)
          ) : path === '/reports/round-quality' ? (
            page(RoundQualityReport, reportPermission)
          ) : path === '/ml-insights' ? (
            page(MlInsights, leadPermission)
          ) : path === '/audit-log' || path === '/admin/audit-log' ? (
            page(AuditLog, leadPermission)
          ) : path === '/admin/users' ? (
            page(UsersRoles, adminPermission)
          ) : path === '/admin/weights' ? (
            page(ScoringWeights, adminPermission)
          ) : path === '/admin/models' ? (
            page(ModelVersions, adminPermission)
          ) : path === '/admin/models/candidate' ? (
            page(CandidateActivation, adminPermission)
          ) : path === '/admin/network-zones' ? (
            page(WorkspaceNetworkZones, adminPermission)
          ) : path === '/admin/imports/upload' ? (
            page(WorkspaceDataImport, adminPermission, {
              uploadByDefault: true,
            })
          ) : path === '/admin/imports' ? (
            page(WorkspaceDataImport, adminPermission)
          ) : path === '/admin/rounds' ? (
            page(ReviewRounds, adminPermission)
          ) : path === '/preferences' ? (
            page(Preferences)
          ) : path === '/profile' ? (
            page(MyProfile)
          ) : path === '/system-states' ? (
            page(SystemStates)
          ) : (
            <Overview
              data={isSample ? overviewSamples[range] : emptyOverview}
              range={range}
              onRangeChange={setRange}
            />
          )}
        </main>
      </div>
    </div>
  )
}
