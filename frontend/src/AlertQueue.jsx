import { useMemo, useState } from 'react';
import { Search, RefreshCw, Info, X, ChevronLeft, ChevronRight } from 'lucide-react';
import './AlertQueue.css';

export const initialAlerts = [
  { id: 'A-10472', assignedTo: 'analyst_a', priority: 90, baseScore: 68, severity: '1 – High', signature: 'ET SCAN Potential SSH Scan', source: '172.16.0.1', destination: '192.168.10.50:22', time: '09:47:12', date: '04 Jul 2017', status: 'In Review', change: 'Overridden', version2: 82 },
  { id: 'A-10477', assignedTo: 'analyst_b', priority: 86, baseScore: 72, severity: '1 – High', signature: 'ET SCAN Potential FTP Brute-Force', source: '172.16.0.1', destination: '192.168.10.50:21', time: '09:12:44', date: '04 Jul 2017', status: 'Unreviewed', change: 'Rose +14', version2: 86 },
  { id: 'A-10481', assignedTo: 'analyst_a', priority: 81, baseScore: 81, severity: '1 – High', signature: 'ET DOS Possible LOIC HTTP flood', source: '172.16.0.1', destination: '192.168.10.50:80', time: '15:31:40', date: '07 Jul 2017', status: 'Unreviewed', change: '', version2: 81 },
  { id: 'A-10522', assignedTo: 'analyst_b', priority: 74, baseScore: 65, severity: '2 – Medium', signature: 'ET SCAN Nmap Scripting Engine', source: '172.16.0.1', destination: '192.168.10.51:445', time: '13:20:05', date: '07 Jul 2017', status: 'Unreviewed', change: 'Rose +9', version2: 74 },
  { id: 'A-10530', assignedTo: 'analyst_a', priority: 66, baseScore: 66, severity: '2 – Medium', signature: 'ET POLICY SSH session in progress', source: '192.168.10.8', destination: '192.168.10.50:22', time: '08:58:31', date: '04 Jul 2017', status: 'Unreviewed', change: '', version2: 61 },
  { id: 'A-10583', assignedTo: 'analyst_b', priority: 58, baseScore: 58, severity: '2 – Medium', signature: 'ET SCAN Suspicious inbound to MSSQL', source: '172.16.0.1', destination: '192.168.10.51:1433', time: '13:41:19', date: '07 Jul 2017', status: 'Reviewed', change: '', version2: 58 },
  { id: 'A-10511', assignedTo: 'analyst_a', priority: 17, baseScore: 30, severity: '3 – Low', signature: 'ET POLICY Outbound DNS query to Google', source: '192.168.10.12', destination: '8.8.8.8:53', time: '08:30:02', date: '03 Jul 2017', status: 'Unreviewed', change: 'Fell -13', version2: 17 },
  { id: 'A-10544', assignedTo: 'analyst_b', priority: 16, baseScore: 24, severity: '3 – Low', signature: 'ET INFO HTTP Request to a *.top domain', source: '192.168.10.14', destination: '104.18.6.21:80', time: '08:22:47', date: '03 Jul 2017', status: 'Reviewed', change: 'Fell -8', version2: 16 }
];

const changedAlerts = [
  { id: 'A-10477', signature: 'ET SCAN Potential FTP Brute-Force', severity: '1 – High', old: 72, next: 86, change: 'Rose +14', position: '2 →' },
  { id: 'A-10472', signature: 'ET SCAN Potential SSH Scan · overridden 90', severity: '1 – High', old: 68, next: 82, change: 'Rose +14', position: '3 →' },
  { id: 'A-10522', signature: 'ET SCAN Nmap Scripting Engine', severity: '2 – Medium', old: 65, next: 74, change: 'Rose +9', position: '5 → 4' },
  { id: 'A-10530', signature: 'ET SCAN Possible Nmap User-Agent', severity: '2 – Medium', old: 55, next: 61, change: 'Rose +6', position: '22 → 15' },
  { id: 'A-10583', signature: 'ET SCAN Potential VNC Scan', severity: '2 – Medium', old: 57, next: 63, change: 'Rose +6', position: '19 → 12' },
  { id: 'A-10544', signature: 'ET POLICY Windows Update UA', severity: '3 – Low', old: 33, next: 26, change: 'Fell -7', position: '28 → 52' },
  { id: 'A-10511', signature: 'ET INFO HTTP Request to a *.top domain', severity: '3 – Low', old: 24, next: 16, change: 'Fell -8', position: '8 → 8' },
  { id: 'A-10498', signature: 'ET POLICY Outbound DNS query to Google', severity: '3 – Low', old: 30, next: 17, change: 'Fell -13', position: '7 → 7' }
];

function SeverityBadge({ severity }) {
  const type = severity.startsWith('1') ? 'high' : severity.startsWith('2') ? 'medium' : 'low';
  return <span className={`severity-badge ${type}`}>{severity}</span>;
}

function StatusBadge({ status }) {
  return <span className={`status-badge ${status.toLowerCase().replace(' ', '-')}`}>{status}</span>;
}

export default function AlertQueue() {
  const [alerts] = useState(initialAlerts);
  const [isRefreshed, setIsRefreshed] = useState(false);
  const [isModelFallback, setIsModelFallback] = useState(false);
  const [showChanges, setShowChanges] = useState(false);
  const [showToast, setShowToast] = useState(false);
  const [changeFilter, setChangeFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [severity, setSeverity] = useState('All');
  const [reviewStatus, setReviewStatus] = useState('All');
  const [assignment, setAssignment] = useState('Anyone');
  const [sortBy, setSortBy] = useState('Adaptive priority');
  const [selectedAlert, setSelectedAlert] = useState('A-10472');
  const [page, setPage] = useState(1);

  const filteredAlerts = useMemo(() => {
    let result = [...alerts];
    if (search.trim()) {
      const term = search.toLowerCase();
      result = result.filter(alert => `${alert.id} ${alert.signature} ${alert.source} ${alert.destination}`.toLowerCase().includes(term));
    }
    if (severity !== 'All') result = result.filter(alert => alert.severity === severity);
    if (reviewStatus !== 'All') result = result.filter(alert => alert.status === reviewStatus);
    if (assignment === 'Assigned to me') result = result.filter(alert => alert.assignedTo === 'analyst_a');

    if (isModelFallback) {
      result.sort((a, b) => (b.change === 'Overridden' ? b.priority : b.baseScore) - (a.change === 'Overridden' ? a.priority : a.baseScore));
    } else if (sortBy === 'Baseline score') {
      result.sort((a, b) => b.baseScore - a.baseScore);
    } else if (sortBy === 'Original severity') {
      result.sort((a, b) => Number(a.severity[0]) - Number(b.severity[0]) || b.baseScore - a.baseScore);
    } else if (!isRefreshed) {
      result.sort((a, b) => initialAlerts.findIndex(item => item.id === a.id) - initialAlerts.findIndex(item => item.id === b.id));
    } else {
      result.sort((a, b) => b.priority - a.priority);
    }
    return result;
  }, [alerts, search, severity, reviewStatus, assignment, sortBy, isRefreshed, isModelFallback]);

  const visibleChanges = changedAlerts.filter(alert => {
    if (changeFilter === 'Rose') return alert.change.startsWith('Rose');
    if (changeFilter === 'Fell') return alert.change.startsWith('Fell');
    return true;
  });

  function handleRefresh() {
    setIsRefreshed(true);
    setSortBy('Adaptive priority');
    setShowChanges(false);
    setShowToast(true);
    setTimeout(() => setShowToast(false), 3000);
  }

  function clearFilters() {
    setSearch('');
    setSeverity('All');
    setReviewStatus('All');
    setAssignment('Anyone');
    setPage(1);
  }

  return (
    <main className="alert-queue-page">
      <div className="alert-page-heading">
        <h1>Alert Queue</h1>
        <p>Suricata alerts for review · original IDS severity is kept separate from priority</p>
      </div>
      
      <section className={`priority-banner ${isModelFallback ? 'error' : isRefreshed ? 'success' : ''}`}>
        <Info size={17} />
        <div className="priority-banner-text">
          <strong>
            {isModelFallback ? 'Baseline fallback active — Model error' : isRefreshed ? 'Queue reordered with model v3 at 09:52' : 'Priorities updated to model v3 (checkpoint after B2)'}
          </strong>
          <span>
            {isModelFallback ? 'Since 28 Nov 10:05 · manual overrides still apply · model badges return when a validated model is active.' : isRefreshed ? `Your filters and selected alert ${selectedAlert} were kept. Badges stay until the next activation.` : '312 alerts changed by 5 points or more. The queue order changes only when you refresh.'}
          </span>
        </div>
        {isModelFallback || isRefreshed ? null : (
          <button className="primary-button refresh-button" onClick={handleRefresh}><RefreshCw size={14} /> Refresh</button>
        )}
        {showChanges && (
          <div className="drawer-overlay" onClick={() => setShowChanges(false)}>
            <div className="drawer-content" onClick={e => e.stopPropagation()}>
              <div className="drawer-header">
                <div>
                  <h2>What changed</h2>
                  <p>Showing 7 of 14 alerts that moved by 5 points or more (before → after)</p>
                </div>
                <button className="icon-button" onClick={() => setShowChanges(false)}><X size={20} /></button>
              </div>
              <div className="drawer-list">
                {visibleChanges.map(alert => (
                  <div key={alert.id} className="drawer-item">
                    <div><strong>#{alert.id} {alert.signature}</strong></div>
                    <div className="change-bar-container">
                      <span className="change-val">{alert.change}</span>
                      <div className="change-bar" style={{ width: '60%' }}></div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="drawer-footer">
                <span style={{ fontSize: '12px', color: '#64748b' }}>Largest move: #985 Exec download -19</span>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button className="secondary-button" onClick={() => setShowChanges(false)}>Close</button>
                  <button className="primary-button" onClick={handleRefresh}>Refresh and apply new order</button>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Queue Top Charts */}
      <div className="queue-top-charts">
        <div className="chart-box">
          <strong>Alerts per hour · last 24 h</strong>
          <div style={{ height: '100px', background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', marginTop: '10px', borderRadius: '6px', fontSize: '12px' }}>
            [ Chart Placeholder ]
          </div>
        </div>
        <div className="stats-box">
          <div className="stat-card"><span>In this view</span><strong className="text-blue">842</strong><small>To review</small></div>
          <div className="stat-card"><span>High severity</span><strong className="text-red">180</strong><small>High severity</small></div>
        </div>
      </div>

      <section className="alert-filters">
        <label className="filter-field search-field">
          <span>Search</span>
          <div className="search-input-wrap"><Search size={14} /><input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} placeholder="Signature, ID, IP..." /></div>
        </label>
        <label className="filter-field">
          <span>Orig. severity</span>
          <select value={severity} onChange={e => { setSeverity(e.target.value); setPage(1); }}><option>All</option><option>1 – High</option><option>2 – Medium</option><option>3 – Low</option></select>
        </label>
        <label className="filter-field">
          <span>Review status</span>
          <select value={reviewStatus} onChange={e => { setReviewStatus(e.target.value); setPage(1); }}><option>All</option><option>Unreviewed</option><option>In Review</option><option>Reviewed</option></select>
        </label>
        <label className="filter-field"><span>Classification</span><select><option>All</option></select></label>
        <label className="filter-field"><span>Category</span><select><option>All</option></select></label>
        <label className="filter-field"><span>Event date (UTC)</span><select><option>3–7 Jul 2017</option></select></label>
        <label className="filter-field">
          <span>Assignment</span>
          <select value={assignment} onChange={e => setAssignment(e.target.value)}><option>Anyone</option><option>Assigned to me</option></select>
        </label>
        <button className="primary-button apply-button" onClick={() => setPage(1)}>Apply</button>
      </section>

      {assignment === 'Assigned to me' && (
        <div className="active-filter-chip">
          <span>Assigned to me <X size={12} /></span>
          <button className="clear-all-button" onClick={clearFilters}>Clear all</button>
        </div>
      )}

      <section className="alerts-panel">
        <div className="alerts-panel-header">
          <div>
            <strong>Alerts</strong>
            <span className="order-description">{sortBy === 'Adaptive priority' ? (isRefreshed ? 'Order as of 09:52 (v3)' : 'Order as of 08:50 (v1)') : `Sorted by ${sortBy.toLowerCase()}`}</span>
            <span className="blind-note">Blind round B3: classification filter shows your own decisions only</span>
          </div>
          <div className="sort-control">
            <span>Order by</span>
            {['Adaptive priority', 'Baseline score', 'Original severity'].map(option => (
              <button key={option} className={sortBy === option ? 'selected' : ''} onClick={() => { setSortBy(option); setPage(1); }}>{option}</button>
            ))}
          </div>
          <div style={{display: 'flex', gap: '8px'}}>
             <button className="secondary-button" onClick={() => setShowChanges(true)}>What changed</button>
             <button className="secondary-button" onClick={() => setIsModelFallback(prev => !prev)}>{isModelFallback ? 'Restore model' : 'Simulate model failure'}</button>
          </div>
        </div>

        {filteredAlerts.length === 0 ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '20px', padding: '20px', background: '#f8fafc' }}>
            <div className="no-matching-alerts" style={{ border: '1px dashed #cbd5e1', borderRadius: '8px', background: 'white', padding: '30px 20px' }}>
              <div className="empty-icon"><Info size={24} /></div>
              <h3>No alerts</h3>
              <p>Nothing has been imported yet. An Admin can upload an EVE JSON file.</p>
              <div style={{ background: '#f1f5f9', padding: '8px', width: '100%', fontSize: '11px', color: '#64748b', borderRadius: '4px', marginTop: 'auto' }}>No filters applied</div>
            </div>
            <div className="no-matching-alerts" style={{ border: '1px dashed #cbd5e1', borderRadius: '8px', background: 'white', padding: '30px 20px' }}>
              <div className="empty-icon"><Info size={24} /></div>
              <h3>No matching alerts</h3>
              <p>No alert matches the current filters. Clear filters or widen the time range.</p>
              <div style={{ background: '#f1f5f9', padding: '8px', width: '100%', fontSize: '11px', color: '#64748b', borderRadius: '4px', marginBottom: '12px' }}>Review status: Reviewed · Event date: 3–7 Jul 2017</div>
              <button className="secondary-button" style={{ marginTop: 'auto' }} onClick={clearFilters}>Clear filters</button>
            </div>
            <div className="no-matching-alerts" style={{ border: '1px dashed #cbd5e1', borderRadius: '8px', background: 'white', padding: '30px 20px' }}>
              <div className="empty-icon"><Info size={24} /></div>
              <h3>No alerts</h3>
              <p>No alerts in this view, for example Assigned to me when nothing is assigned.</p>
              <div style={{ background: '#f1f5f9', padding: '8px', width: '100%', fontSize: '11px', color: '#64748b', borderRadius: '4px', marginTop: 'auto' }}>Assignment: Me</div>
            </div>
          </div>
        ) : (
          <>
            <div className="alerts-table-wrap">
              <table className="alerts-table">
                <thead>
                  <tr><th>Priority score ↕</th><th>Orig. severity ↕</th><th>Base score</th><th>Signature</th><th>Source → Destination</th><th>Time (UTC) ↕</th><th>Review status ↕</th></tr>
                </thead>
                <tbody>
                  {filteredAlerts.map(alert => (
                    <tr key={alert.id} className={selectedAlert === alert.id ? 'selected-alert-row' : ''} onClick={() => setSelectedAlert(alert.id)}>
                      <td>
                        <strong className="priority-score">{isModelFallback ? (alert.change === 'Overridden' ? alert.priority : alert.baseScore) : alert.priority}</strong>
                        {alert.change && <span className="change-pill">{alert.change === 'Overridden' ? 'Overridden' : alert.change}</span>}
                        {alert.change === 'Overridden' && <small className="calculated-score">{isModelFallback ? `Base score ${alert.baseScore}` : `Calculated ${alert.version2} · v2`}</small>}
                      </td>
                      <td><SeverityBadge severity={alert.severity} /></td>
                      <td>{alert.baseScore}</td>
                      <td className="signature-cell">{alert.signature}</td>
                      <td><div>{alert.source} → {alert.destination}</div><small className="direction-note">external → internal-lan</small></td>
                      <td><div>{alert.time}</div><small className="direction-note">{alert.date}</small></td>
                      <td><StatusBadge status={alert.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="table-footer">
              <span>Showing 1-{filteredAlerts.length} of 1,284 · 25 per page</span>
              <div className="pagination">
                <button disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft size={14} /></button>
                <button className="current-page">{page}</button><button>2</button><button>3</button><span>...</span><button>52</button>
                <button onClick={() => setPage(page + 1)}><ChevronRight size={14} /></button>
              </div>
            </div>
          </>
        )}
      </section>

      {showToast && (
        <div style={{ position: 'fixed', bottom: '20px', right: '20px', background: '#1e293b', color: 'white', padding: '12px 20px', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '8px', zIndex: 9999, boxShadow: '0 4px 12px rgba(0,0,0,0.15)' }}>
          <span style={{ color: '#22c55e' }}>✓</span>
          <span style={{ fontSize: '13px' }}>Order updated to model v3</span>
        </div>
      )}
    </main>
  );
}