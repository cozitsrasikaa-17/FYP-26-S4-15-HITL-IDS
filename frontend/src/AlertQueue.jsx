import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  RefreshCw,
  Info,
  ArrowUp,
  ArrowDown,
  X,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import './AlertQueue.css';
import { liveQueuePath } from './alertApi.js';

export const initialAlerts = [
  {
    id: 'A-10472',
    assignedTo: 'analyst_a',
    priority: 90,
    baseScore: 68,
    severity: '1 – High',
    signature: 'ET SCAN Potential SSH Scan',
    source: '172.16.0.1',
    destination: '192.168.10.50:22',
    time: '09:47:12',
    date: '04 Jul 2017',
    status: 'In Review',
    change: 'Overridden',
    version2: 82
  },
  {
    id: 'A-10477',
    assignedTo: 'analyst_b',
    priority: 86,
    baseScore: 72,
    severity: '1 – High',
    signature: 'ET SCAN Potential FTP Brute-Force',
    source: '172.16.0.1',
    destination: '192.168.10.50:21',
    time: '09:12:44',
    date: '04 Jul 2017',
    status: 'Unreviewed',
    change: 'Rose +14',
    version2: 86
  },
  {
    id: 'A-10481',
    assignedTo: 'analyst_a',
    priority: 81,
    baseScore: 81,
    severity: '1 – High',
    signature: 'ET DOS Possible LOIC HTTP flood',
    source: '172.16.0.1',
    destination: '192.168.10.50:80',
    time: '15:31:40',
    date: '07 Jul 2017',
    status: 'Unreviewed',
    change: '',
    version2: 81
  },
  {
    id: 'A-10522',
    assignedTo: 'analyst_b',
    priority: 74,
    baseScore: 65,
    severity: '2 – Medium',
    signature: 'ET SCAN Nmap Scripting Engine',
    source: '172.16.0.1',
    destination: '192.168.10.51:445',
    time: '13:20:05',
    date: '07 Jul 2017',
    status: 'Unreviewed',
    change: 'Rose +9',
    version2: 74
  },
  {
    id: 'A-10530',
    assignedTo: 'analyst_a',
    priority: 66,
    baseScore: 66,
    severity: '2 – Medium',
    signature: 'ET POLICY SSH session in progress',
    source: '192.168.10.8',
    destination: '192.168.10.50:22',
    time: '08:58:31',
    date: '04 Jul 2017',
    status: 'Unreviewed',
    change: '',
    version2: 61
  },
  {
    id: 'A-10583',
    assignedTo: 'analyst_b',
    priority: 58,
    baseScore: 58,
    severity: '2 – Medium',
    signature: 'ET SCAN Suspicious inbound to MSSQL',
    source: '172.16.0.1',
    destination: '192.168.10.51:1433',
    time: '13:41:19',
    date: '07 Jul 2017',
    status: 'Reviewed',
    change: '',
    version2: 58
  },
  {
    id: 'A-10511',
    assignedTo: 'analyst_a',
    priority: 17,
    baseScore: 30,
    severity: '3 – Low',
    signature: 'ET POLICY Outbound DNS query to Google',
    source: '192.168.10.12',
    destination: '8.8.8.8:53',
    time: '08:30:02',
    date: '03 Jul 2017',
    status: 'Unreviewed',
    change: 'Fell -13',
    version2: 17
  },
  {
    id: 'A-10544',
    assignedTo: 'analyst_b',
    priority: 16,
    baseScore: 24,
    severity: '3 – Low',
    signature: 'ET INFO HTTP Request to a *.top domain',
    source: '192.168.10.14',
    destination: '104.18.6.21:80',
    time: '08:22:47',
    date: '03 Jul 2017',
    status: 'Reviewed',
    change: 'Fell -8',
    version2: 16
  }
];

const changedAlerts = [
  { id: 'A-10477', signature: 'ET SCAN Potential FTP Brute-Force', severity: '1 – High', old: 72, next: 86, change: 'Rose +14', position: '2 →' },
  { id: 'A-10472', signature: 'ET SCAN Potential SSH Scan · overridden 90', severity: '1 – High', old: 68, next: 82, change: 'Rose +14', position: '3 →' },
  { id: 'A-10522', signature: 'ET SCAN Nmap Scripting Engine', severity: '2 – Medium', old: 65, next: 74, change: 'Rose +9', position: '5 →' },
  { id: 'A-10530', signature: 'ET SCAN Possible Nmap User-Agent', severity: '2 – Medium', old: 55, next: 61, change: 'Rose +6', position: '22 → 15' },
  { id: 'A-10583', signature: 'ET SCAN Potential VNC Scan', severity: '2 – Medium', old: 57, next: 63, change: 'Rose +6', position: '19 → 12' },
  { id: 'A-10544', signature: 'ET POLICY Windows Update UA', severity: '3 – Low', old: 33, next: 26, change: 'Fell -7', position: '28 → 52' },
  { id: 'A-10511', signature: 'ET INFO HTTP Request to a *.top domain', severity: '3 – Low', old: 24, next: 16, change: 'Fell -8', position: '8 →' },
  { id: 'A-10498', signature: 'ET POLICY Outbound DNS query to Google', severity: '3 – Low', old: 30, next: 17, change: 'Fell -13', position: '7 →' }
];

function SeverityBadge({ severity }) {
  const type = severity.startsWith('1')
    ? 'high'
    : severity.startsWith('2')
      ? 'medium'
      : 'low';

  return <span className={`severity-badge ${type}`}>{severity}</span>;
}

function StatusBadge({ status }) {
  return (
    <span className={`status-badge ${status.toLowerCase().replace(' ', '-')}`}>
      {status}
    </span>
  );
}

export default function AlertQueue() {
  
const [alerts, setAlerts] = useState(() => {
  let savedReviews = {};

  try {
    savedReviews = JSON.parse(
      localStorage.getItem('alertReviews') || '{}'
    );
  } catch {
    savedReviews = {};
  }

  return initialAlerts.map(alert => {
    if (savedReviews[alert.id]) {
      return {
        ...alert,
        status: 'Reviewed'
      };
    }

    return alert;
  });
});

  const [isRefreshed, setIsRefreshed] = useState(false);
  const [isModelFallback, setIsModelFallback] = useState(false);
  const [showChanges, setShowChanges] = useState(false);
  const [showWhy, setShowWhy] = useState(false);
  const [whyAlert, setWhyAlert] = useState(null);
  const [changeFilter, setChangeFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [severity, setSeverity] = useState('All');
  const [reviewStatus, setReviewStatus] = useState('All');
  const [assignment, setAssignment] = useState('Anyone');
  const [sortBy, setSortBy] = useState('Adaptive priority');
  const [selectedAlert, setSelectedAlert] = useState('A-10472');
  const [page, setPage] = useState(1);
  const [changePage, setChangePage] = useState(1);

const filteredAlerts = useMemo(() => {
    let result = [...alerts];
  
    if (search.trim()) {
      const term = search.toLowerCase();
      result = result.filter(alert =>
        `${alert.id} ${alert.signature} ${alert.source} ${alert.destination}`
          .toLowerCase()
          .includes(term)
      );
    }
  
    if (severity !== 'All') {
      result = result.filter(alert => alert.severity === severity);
    }
  
    if (reviewStatus !== 'All') {
      result = result.filter(alert => alert.status === reviewStatus);
    }

    if (assignment === 'Assigned to me') {
      result = result.filter(
        alert => alert.assignedTo === 'analyst_a'
      );
    }
  
    if (isModelFallback) {
      result.sort((a, b) => {
        const scoreA =
          a.change === 'Overridden' ? a.priority : a.baseScore;
    
        const scoreB =
          b.change === 'Overridden' ? b.priority : b.baseScore;
    
        return scoreB - scoreA;
      });
    } else if (sortBy === 'Baseline score') {
      result.sort((a, b) => b.baseScore - a.baseScore);
    } else if (sortBy === 'Original severity') {
      result.sort((a, b) => {
        const severityA = Number(a.severity[0]);
        const severityB = Number(b.severity[0]);
        return severityA - severityB || b.baseScore - a.baseScore;
      });
    } else if (!isRefreshed) {
      // Before Refresh: preserve the original queue order.
      // Do not reorder when model v2 priorities are updated.
      result.sort((a, b) =>
        initialAlerts.findIndex(item => item.id === a.id) -
        initialAlerts.findIndex(item => item.id === b.id)
      );
    } else {
      // After Refresh: reorder by model v2 adaptive priority.
      result.sort((a, b) => b.priority - a.priority);
    }
  
    return result;
  }, [
    alerts,
    search,
    severity,
    reviewStatus,
    assignment,
    sortBy,
    isRefreshed
  ]); 

  const visibleChanges = changedAlerts.filter(alert => {
    if (changeFilter === 'Rose') return alert.change.startsWith('Rose');
    if (changeFilter === 'Fell') return alert.change.startsWith('Fell');
    return true;
  });

  const changesPerPage = 5;

const totalChangePages = Math.ceil(
  visibleChanges.length / changesPerPage
);

const paginatedChanges = visibleChanges.slice(
  (changePage - 1) * changesPerPage,
  changePage * changesPerPage
);

  function handleRefresh() {
    setIsRefreshed(true);
    setSortBy('Adaptive priority');
    setShowChanges(false);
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
        <Link className="workspace-link" to={liveQueuePath()}>Open live queue</Link>
      </div>
      
      {isModelFallback && (
  <div className="model-error-banner">
    <Info size={17} />
    <div>
      <strong>Model unavailable – Baseline fallback active</strong>
      <span>
        The model could not be reached. Alerts are now sorted using
        baseline scores. Manual priority overrides are preserved.
      </span>
    </div>
  </div>
)}
      <section className={`priority-banner ${isRefreshed ? 'success' : ''}`}>
        <Info size={17} />
        <div className="priority-banner-text">
          <strong>
            {isRefreshed
              ? 'Queue reordered with model v2 at 09:52'
              : 'Priorities updated to model v2 (checkpoint after B2)'}
          </strong>
          <span>
            {isRefreshed
              ? `Your filters and selected alert ${selectedAlert} were kept. Badges stay until the next activation.`
              : '312 alerts changed by 5 points or more. The queue order changes only when you refresh.'}
          </span>
        </div>
        {isRefreshed ? (
          <span className="refresh-complete">Refresh complete</span>
        ) : (
          <button className="primary-button refresh-button" onClick={handleRefresh}>
            <RefreshCw size={14} /> Refresh
          </button>
        )}
      </section>

      <section className="alert-filters">
        <label className="filter-field search-field">
          <span>Search</span>
          <div className="search-input-wrap">
            <Search size={14} />
            <input
              value={search}
              onChange={event => { setSearch(event.target.value); setPage(1); }}
              placeholder="Signature, ID, IP..."
            />
          </div>
        </label>

        <label className="filter-field">
          <span>Orig. severity</span>
          <select value={severity} onChange={event => { setSeverity(event.target.value); setPage(1); }}>
            <option>All</option>
            <option>1 – High</option>
            <option>2 – Medium</option>
            <option>3 – Low</option>
          </select>
        </label>

        <label className="filter-field">
          <span>Review status</span>
          <select value={reviewStatus} onChange={event => { setReviewStatus(event.target.value); setPage(1); }}>
            <option>All</option>
            <option>Unreviewed</option>
            <option>In Review</option>
            <option>Reviewed</option>
          </select>
        </label>

        <label className="filter-field">
          <span>Classification</span>
          <select defaultValue="All">
            <option>All</option>
            <option>True Positive</option>
            <option>False Positive</option>
            <option>Benign</option>
          </select>
        </label>

        <label className="filter-field">
          <span>Category</span>
          <select defaultValue="All">
            <option>All</option>
            <option>Network</option>
            <option>Malware</option>
            <option>Policy</option>
          </select>
        </label>

        <label className="filter-field date-field">
          <span>Event date (UTC)</span>
          <select defaultValue="3–7 Jul 2017">
            <option>3–7 Jul 2017</option>
            <option>Last 24 hours</option>
            <option>Last 7 days</option>
          </select>
        </label>

        <label className="filter-field">
          <span>Assignment</span>
          <select value={assignment} onChange={event => setAssignment(event.target.value)}>
            <option>Anyone</option>
            <option>Assigned to me</option>
          </select>
        </label>

        <button className="primary-button apply-button" onClick={() => setPage(1)}>
          Apply
        </button>
      </section>

      {assignment === 'Assigned to me' && (
        <div className="active-filter-chip">
          Assigned to me <button onClick={() => setAssignment('Anyone')}><X size={12} /></button>
          <button className="clear-all-button" onClick={clearFilters}>Clear all</button>
        </div>
      )}

      <section className="alerts-panel">
        <div className="alerts-panel-header">
          <div>
            <strong>Alerts</strong>
            <span className="order-description">
            {sortBy === 'Adaptive priority'
              ? isRefreshed
                ? 'Order as of 09:52 (v2)'
                : 'Order as of 08:50 (v1)'
              : `Sorted by ${sortBy.toLowerCase()}`}
            </span>
            <span className="blind-note">
              Blind round B3: classification filter shows your own decisions only
            </span>
          </div>

          <div className="sort-control">
            <span>Order by</span>
            {['Adaptive priority', 'Baseline score', 'Original severity'].map(option => (
              <button
                key={option}
                className={sortBy === option ? 'selected' : ''}
                onClick={() => { setSortBy(option); setPage(1); }}
              >
                {option}
              </button>
            ))}
          </div>
          <button
  className="secondary-button"
  onClick={() => setIsModelFallback(prev => !prev)}
>
  {isModelFallback ? 'Restore model' : 'Simulate model failure'}
</button>
        </div>

        {filteredAlerts.length === 0 ? (
  <div className="no-matching-alerts">
    <div className="empty-icon">
      <Info size={24} />
    </div>

    {alerts.length === 0 ? (
      <>
        <h3>No alerts</h3>
        <p>
          No alerts have been imported yet.
          An Admin can import an EVE JSON file to get started.
        </p>
      </>
    ) : assignment === 'Assigned to me' ? (
      <>
        <h3>No alerts in this view</h3>
        <p>
          Nothing is assigned to you.
          Try changing the assignment filter to Anyone.
        </p>
        <button
          className="secondary-button"
          onClick={() => {
            setAssignment('Anyone');
            setPage(1);
          }}
        >
          View all alerts
        </button>
      </>
    ) : (
      <>
        <h3>No matching alerts</h3>
        <p>
          No alert matches the current filters.
          Clear filters or widen the time range.
        </p>
        <button
          className="secondary-button"
          onClick={clearFilters}
        >
          Clear filters
        </button>
      </>
    )}
  </div>
) : (
          <>
            <div className="alerts-table-wrap">
              <table className="alerts-table">
                <thead>
                  <tr>
                    <th>Priority score ↕</th>
                    <th>Orig. severity ↕</th>
                    <th>Base score</th>
                    <th>Signature</th>
                    <th>Source → Destination</th>
                    <th>Time (UTC) ↕</th>
                    <th>Review status ↕</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAlerts.map(alert => (
                    <tr
                      key={alert.id}
                      className={selectedAlert === alert.id ? 'selected-alert-row' : ''}
                      onClick={() => {
                        setSelectedAlert(alert.id);
                        window.location.href = '/details';
                      }}
                    >
                      <td>
                      <strong className="priority-score">
                      {isModelFallback
                      ? alert.change === 'Overridden'
                      ? alert.priority
                      : alert.baseScore
                      : alert.priority}
                      </strong>
                        {alert.change && (
                          <span className="change-pill">
                            {alert.change === 'Overridden' ? 'Overridden' : alert.change}
                          </span>
                        )}
                        {alert.change === 'Overridden' && (
                          <small className="calculated-score">Calculated {alert.version2} · v2</small>
                        )}
                      </td>
                      <td><SeverityBadge severity={alert.severity} /></td>
                      <td>{alert.baseScore}</td>
                      <td className="signature-cell">{alert.signature}</td>
                      <td>
                        <div>{alert.source} → {alert.destination}</div>
                        <small className="direction-note">external → internal-lan</small>
                      </td>
                      <td>
                        <div>{alert.time}</div>
                        <small className="direction-note">{alert.date}</small>
                      </td>
                      <td><StatusBadge status={alert.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="table-footer">
              <span>Showing {filteredAlerts.length} alerts · sample data</span>
              <div className="pagination">
                <button disabled={page === 1} onClick={() => setPage(page - 1)}>
                  <ChevronLeft size={14} />
                </button>
                <button className="current-page">{page}</button>
                <button onClick={() => setPage(page + 1)}>2</button>
                <button onClick={() => setPage(page + 1)}>3</button>
                <span>...</span>
                <button onClick={() => setPage(52)}>52</button>
                <button onClick={() => setPage(page + 1)}>
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      <div className="what-changed-link-row">
        <button className="what-changed-link" onClick={() => setShowChanges(true)}>
          What changed
        </button>
      </div>

      {showChanges && (
        <div className="modal-backdrop" onClick={() => setShowChanges(false)}>
          <section className="changes-modal" onClick={event => event.stopPropagation()}>
            <div className="modal-heading">
              <div>
                <h2>What changed · model v2 (checkpoint after B2)</h2>
                <p>Alerts whose calculated priority moved by 5 points or more. The queue keeps its current order until you select Refresh.</p>
              </div>
              <button className="icon-button" onClick={() => setShowChanges(false)}><X size={20} /></button>
            </div>

            <div className="change-summary">
              <span>312 changed</span>
              <span>↑ Rose 168</span>
              <span>↓ Fell 144</span>
              <span className="never-fall">Severity-1 never fall</span>
            </div>

            <div className="change-tabs">
              {['All', 'Rose', 'Fell'].map(option => (
                <button
                  key={option}
                  className={changeFilter === option ? 'active' : ''}
                  onClick={() => {
                    setChangeFilter(option);
                    setChangePage(1);
                  }}
                >
                  {option}
                </button>
              ))}
            </div>

            <div className="changes-table-wrap">
              <table className="changes-table">
                <thead>
                  <tr>
                    <th>Alert</th>
                    <th>Orig. severity</th>
                    <th>v1 → v2</th>
                    <th>Change</th>
                    <th>Position → after Refresh</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                {paginatedChanges.map(alert => (
                    <tr key={alert.id}>
                      <td><strong>{alert.id}</strong><small>{alert.signature}</small></td>
                      <td><SeverityBadge severity={alert.severity} /></td>
                      <td>{alert.old} → {alert.next}</td>
                      <td><span className="change-pill">{alert.change}</span></td>
                      <td>{alert.position}</td>
                      <td><button className="why-button"onClick={() => {setWhyAlert(alert);setShowWhy(true);}}>Why?</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            
            <div className="changes-pagination">
              <button
                className="secondary-button"
                disabled={changePage === 1}
                onClick={() => setChangePage(prev => prev - 1)}
              >
                Previous
              </button>

              <span>
                Page {changePage} of {Math.max(totalChangePages, 1)}
              </span>

              <button
                className="secondary-button"
                disabled={changePage >= totalChangePages}
                onClick={() => setChangePage(prev => prev + 1)}
              >
                Next
              </button>
            </div>
            <div className="modal-info">
              <Info size={16} />
              <div>
                <strong>Badges and scores already show model v2; only the row order waits for Refresh.</strong>
                <p>Your filters and selected alert are kept when you refresh.</p>
              </div>
            </div>

            <div className="modal-actions">
              <button className="secondary-button" onClick={() => setShowChanges(false)}>Close</button>
              <button className="primary-button" onClick={handleRefresh}>
                <RefreshCw size={14} /> Refresh queue
              </button>
            </div>
          </section>
        </div>
      )}
            {showWhy && whyAlert && (
        <div
          className="modal-backdrop"
          onClick={() => setShowWhy(false)}
        >
          <section
            className="changes-modal why-modal"
            onClick={event => event.stopPropagation()}
          >
            <div className="modal-heading">
              <div>
                <h2>Why did this priority change?</h2>
                <p>
                  Model v1 vs model v2 · Checkpoint after B2
                </p>
              </div>

              <button
                className="icon-button"
                onClick={() => setShowWhy(false)}
              >
                <X size={20} />
              </button>
            </div>

            <div className="why-alert-info">
              <strong>{whyAlert.id}</strong>
              <p>{whyAlert.signature}</p>
              <span>
                Original severity: {whyAlert.severity}
              </span>
            </div>

            <div className="why-score-grid">
              <div>
                <span>Model v1</span>
                <strong>{whyAlert.old}</strong>
              </div>

              <div>
                <span>Model v2</span>
                <strong>{whyAlert.next}</strong>
              </div>

              <div>
                <span>Change</span>
                <strong>{whyAlert.change}</strong>
              </div>
            </div>

            <div className="modal-info">
              <Info size={16} />
              <div>
                <strong>Model priority update</strong>
                <p>
                  The calculated priority changed between model
                  versions. This view shows the score comparison;
                  detailed feature-level reasons are not available
                  in the current sample data.
                </p>
              </div>
            </div>

            <div className="modal-actions">
              <button
                className="secondary-button"
                onClick={() => setShowWhy(false)}
              >
                Close
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

