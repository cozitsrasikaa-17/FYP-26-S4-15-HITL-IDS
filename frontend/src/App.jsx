import { useState } from 'react'
import { LayoutDashboard, LockKeyhole, ShieldCheck } from 'lucide-react'
import Overview from './Overview.jsx'
import { emptyOverview, overviewSamples } from './overviewDemo.js'

export default function App() {
  const [range, setRange] = useState('all')
  const [scenario, setScenario] = useState('sample')
  const isSample = scenario === 'sample'

  return (
    <div className="overview-preview">
      <aside className="overview-sidebar" aria-label="Dashboard navigation">
        <div className="overview-brand">
          <ShieldCheck size={24} aria-hidden="true" />
          <div>
            <strong>HITL IDS</strong>
            <span>Security Operations</span>
          </div>
        </div>
        <a className="overview-nav-item" href="#overview" aria-current="page">
          <LayoutDashboard size={18} aria-hidden="true" />
          Overview
        </a>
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
      </aside>

      <div className="overview-workspace">
        <header className="overview-topbar">
          <label className="overview-preview-control">
            <span>Preview data</span>
            <select value={scenario} onChange={(event) => setScenario(event.target.value)}>
              <option value="sample">Sample alerts</option>
              <option value="empty">No alerts yet</option>
            </select>
          </label>
          <div className="overview-identity">
            <span className="overview-avatar" aria-hidden="true">AA</span>
            <div><strong>Analyst A</strong><small>Security Analyst</small></div>
          </div>
        </header>
        <Overview
          data={isSample ? overviewSamples[range] : emptyOverview}
          range={range}
          onRangeChange={setRange}
        />
      </div>
    </div>
  )
}
