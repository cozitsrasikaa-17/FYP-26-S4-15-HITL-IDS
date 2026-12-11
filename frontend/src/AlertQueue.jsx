
import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { Info } from 'lucide-react';
import './AlertQueue.css';

import {
  alerts as sharedAlerts,
  hourlyData,
  highByHour,
  OUTLIER_LIMIT,
  hourRange,
  getChangedAlerts,
  readSavedReviews,
  readOverrides,
  withSavedState
} from './alertsData.js';
import {
  groupedAlertGroups,
  groupedAlertMembers
} from './groupedAlertsData.js';

// The alert data now lives in ONE shared file (alertsData.js) that the Alert Details page also reads.
// Array order there = the order the queue had BEFORE Refresh (wireframe 10).
export const initialAlerts = sharedAlerts;


// Tiny line shapes for the "Signature count last hour" column.
const sparkShapes = {
  up: [8, 9, 8, 10, 9, 11, 12, 14, 17, 22, 30, 40],
  rise: [20, 19, 22, 21, 24, 23, 27, 30, 31, 34, 37, 42],
  zig: [20, 36, 18, 34, 16, 32, 20, 38, 18, 34, 22, 30],
  zig2: [30, 18, 34, 22, 36, 20, 32, 16, 30, 22, 34, 26],
  down: [34, 28, 36, 22, 30, 18, 26, 16, 22, 14, 18, 10],
  wave: [26, 24, 30, 22, 28, 20, 26, 22, 28, 18, 24, 20]
};

// "What changed" drawer (wireframe 13): built from the shared alerts (moved 5+ points between v2 and v3).
const changedAlerts = getChangedAlerts();

function SeverityBadge({ severity }) {
  const type = severity.startsWith('1')
    ? 'high'
    : severity.startsWith('2')
      ? 'medium'
      : 'low';

  // the pill shows only the word (High / Medium / Low), like the wireframe
  return <span className={`severity-badge ${type}`}>{severity.split('– ')[1]}</span>;
}

function StatusBadge({ status }) {
  return (
    <span className={`status-badge ${status.toLowerCase().replace(' ', '-')}`}>
      {status}
    </span>
  );
}

function Sparkline({ shape, hot }) {
  const values = sparkShapes[shape] || sparkShapes.wave;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const points = values.map((value, index) => [
    3 + (index / (values.length - 1)) * 64,
    21 - ((value - min) / (max - min || 1)) * 17
  ]);
  const last = points[points.length - 1];
  const color = hot ? '#b83a3a' : '#3b6fb0';

  return (
    <svg className="spark" viewBox="0 0 72 24" width="72" height="24" aria-hidden="true">
      <polyline points={points.map((point) => point.join(',')).join(' ')} fill="none" stroke={color} strokeWidth="1.5" />
      <circle cx={last[0]} cy={last[1]} r="2.4" fill={color} />
    </svg>
  );
}

function OutlierDot({ cx, cy, payload }) {
  if (!payload || !payload.outlier || cx == null || cy == null) return <g key={`dot-${payload?.hour}`} />;
  return (
    <g key={`dot-${payload.hour}`}>
      <circle cx={cx} cy={cy} r="8" fill="#fff" fillOpacity="0.6" stroke="#b83a3a" strokeWidth="1.6" />
      <circle cx={cx} cy={cy} r="2.4" fill="#b83a3a" />
    </g>
  );
}

function HourTooltip({ active, payload }) {
  if (!active || !payload || !payload.length) return null;
  const { hour, count } = payload[0].payload;
  return (
    <div className="chart-tooltip">
      <strong>{hourRange(hour)} UTC</strong>
      <span>{count} alerts{count > OUTLIER_LIMIT ? ' · above median + 3×MAD' : ''}</span>
      <em>Click to filter the list</em>
    </div>
  );
}

export default function AlertQueue() {

  const [alerts, setAlerts] = useState(() => {
    // saved reviews and manual overrides from the Details page (localStorage) are applied here
    const savedReviews = readSavedReviews();
    const overrides = readOverrides();
    return sharedAlerts.map(alert => withSavedState(alert, savedReviews, overrides));
  });

  const [isRefreshed, setIsRefreshed] = useState(false);
  const [isModelFallback, setIsModelFallback] = useState(false);
  const [isBlindRound, setIsBlindRound] = useState(false);
  const [isNothingImported, setIsNothingImported] = useState(false);
  const [showChanges, setShowChanges] = useState(false);
  const [showToast, setShowToast] = useState(false);
  const [search, setSearch] = useState('');
  const [severity, setSeverity] = useState('All');
  const [category, setCategory] = useState('All');
  const [classification, setClassification] = useState('All');
  const [reviewStatus, setReviewStatus] = useState('All');
  const [assignment, setAssignment] = useState('Anyone');
  const [selectedHour, setSelectedHour] = useState(null);
  const [sortBy, setSortBy] = useState('Adaptive priority');
  const [selectedAlert, setSelectedAlert] = useState(null);
  const [page, setPage] = useState(1);
  // WF21 – tracks which recurring alert groups are expanded
  const [expandedGroups, setExpandedGroups] = useState([]);

  // The toast hides itself after a few seconds.
  useEffect(() => {
    if (!showToast) return undefined;
    const timer = setTimeout(() => setShowToast(false), 4000);
    return () => clearTimeout(timer);
  }, [showToast]);

  const filteredAlerts = useMemo(() => {
    // Picking an hour on the chart swaps in that hour's alerts (wireframe 11).
    let result = isNothingImported
      ? []
      : selectedHour !== null
        ? alerts.filter(alert => alert.hour === selectedHour && alert.date === '07 Jul')
        : alerts.filter(alert => !alert.intervalOnly);

    // Wireframe 10 and 11 sample display adjustments.
    // Wireframe 14: apply model v3 priorities only after Refresh.
    const refreshUpdates = {
      '#1021': { priority: 78, change: 'Rose +7' },
      'A-10472': { priority: 74, change: 'Rose +8' },
      'A-10481': { priority: 71, change: 'Fell -6' },
      'A-10477': { priority: 64, change: '' },
      'A-10530': { priority: 52, change: 'Fell -8' },
      'A-10544': { priority: 44, change: '' },
      'A-10583': { priority: 33, change: '' },
      'A-10511': { priority: 21, change: 'Fell -19' }
    };

    result = result.map(alert => {
      // Keep the Wireframe 11 hourly sample behaviour unchanged.
      if (alert.id === '#1021' && selectedHour !== null) {
        return { ...alert, priority: 78, change: 'Rose +6' };
      }

      // Wireframe 15: show the NMAP manual override as 95.
if (
  selectedHour === null &&
  assignment === 'Assigned to me' &&
  alert.id === '#1021'
) {
  return {
    ...alert,
    priority: 95,
    change: 'Overridden',
    calculated: alert.calculated ?? 78
  };
}

      // Preserve a manually saved NMAP override.
      // This must be checked BEFORE applying the model v3 refresh score.
      if (
        selectedHour === null &&
        alert.id === '#1021' &&
        alert.change === 'Overridden'
      ) {
        return alert;
      }

      // Wireframe 15:
      // When "Assigned to me" is selected, show the updated target scores
      // even before the general Refresh button has been pressed.
      //
      // Wireframe 14:
      // In the normal queue, model v3 scores are still applied only after Refresh.
      if (
        selectedHour === null &&
        (isRefreshed || assignment === 'Assigned to me') &&
        refreshUpdates[alert.id]
      ) {
        return { ...alert, ...refreshUpdates[alert.id] };
      }

      // Before Refresh, keep the original Wireframe 10 NMAP score.
      if (
        selectedHour === null &&
        alert.id === '#1021' &&
        !isRefreshed &&
        assignment !== 'Assigned to me'
      ) {
        return { ...alert, priority: 71, change: '' };
      }

      return alert;
    });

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

    if (category !== 'All') {
      result = result.filter(alert => alert.category === category);
    }

    if (classification !== 'All') {
      result = result.filter(alert => alert.classification === classification);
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
    } else if (sortBy === 'Review status') {
      const statusOrder = {
        'Unreviewed': 1,
        'In Review': 2,
        'Reviewed': 3
      };
    
      result.sort((a, b) =>
        statusOrder[a.status] - statusOrder[b.status]
      );
    } else if (sortBy === 'Newest first') {
      // newest event first (date is "dd Mon", so compare the day number, then the time)
      const stamp = alert => Number(alert.date.slice(0, 2)) * 10000 + Number(alert.time.replace(':', ''));
      result.sort((a, b) => stamp(b) - stamp(a));
    } else if (sortBy === 'Original severity') {
      result.sort((a, b) => {
        const severityA = Number(a.severity[0]);
        const severityB = Number(b.severity[0]);
        return severityA - severityB || b.baseScore - a.baseScore;
      });
    } else if (!isRefreshed) {
      // Before Refresh: preserve the original queue order.
      // This keeps Wireframe 10 unchanged.
      result.sort((a, b) =>
        sharedAlerts.findIndex(item => item.id === a.id) -
        sharedAlerts.findIndex(item => item.id === b.id)
      );
    } else if (assignment === 'Assigned to me') {
      // Keep the original queue order for the Assigned to Me view.
      result.sort((a, b) =>
        sharedAlerts.findIndex(item => item.id === a.id) -
        sharedAlerts.findIndex(item => item.id === b.id)
      );
    } else {
      // After Refresh: reorder by model v3 adaptive priority.
      result.sort((a, b) => b.priority - a.priority);
    }

    return result;
  }, [
    alerts,
    search,
    severity,
    category,
    classification,
    reviewStatus,
    assignment,
    selectedHour,
    isNothingImported,
    isModelFallback,
    sortBy,
    isRefreshed
  ]);

  
  // WF21 – Build grouped rows separately.
  // Keep filteredAlerts and WF10–WF16 logic unchanged.
  const revokedGroups = JSON.parse(
    localStorage.getItem('revokedAlertGroups') || '{}'
  );

  const savedReviews = readSavedReviews();
  const overrides = readOverrides();

  const displayAlerts = filteredAlerts.flatMap(alert => {
    const group = groupedAlertGroups.find(
      item => item.signature === alert.signature
    );

    if (!group) {
      return [{ type: 'alert', alert }];
    }

    const members = groupedAlertMembers
      .filter(member => member.groupId === group.id)
      .map(member => withSavedState(member, savedReviews, overrides));

    // If revoked, show all alerts independently.
    if (revokedGroups[group.id]) {
      return [
        { type: 'alert', alert },
        ...members.map(member => ({
          type: 'alert',
          alert: member,
          isGroupMember: true
        }))
      ];
    }

    // Otherwise, show the expandable group.
    return [
      {
        type: 'group',
        group,
        memberCount: members.length + 1
      },
      { type: 'alert', alert },
      ...(expandedGroups.includes(group.id)
        ? members.map(member => ({
            type: 'alert',
            alert: member,
            isGroupMember: true
          }))
        : [])
    ];
  });

  function handleRefresh() {
    setIsRefreshed(true);
    setSortBy('Adaptive priority');
    setShowChanges(false);
    setShowToast(true);
  }

  function clearFilters() {
    setSearch('');
    setSeverity('All');
    setCategory('All');
    setClassification('All');
    setReviewStatus('All');
    setAssignment('Anyone');
    setSelectedHour(null);
    setPage(1);
  }

  function handleChartClick(state) {
    const clickedHour = Number(state?.activeLabel);

    if (
      Number.isInteger(clickedHour) &&
      hourlyData.some(item => item.hour === clickedHour)
    ) {
      setSelectedHour(current =>
        current === clickedHour ? null : clickedHour
      );
      setPage(1);
    }
  }

  const filtersActive =
    search.trim() !== '' || severity !== 'All' || category !== 'All' ||
    classification !== 'All' || reviewStatus !== 'All' || assignment !== 'Anyone';

  // numbers in the "In this view" card
  const toReview = selectedHour !== null
    ? hourlyData[selectedHour].count
    : filtersActive
      ? filteredAlerts.filter(alert => alert.status !== 'Reviewed').length
      : 842;

  const highSeverity = selectedHour !== null
    ? (highByHour[selectedHour] || 0)
    : filtersActive
      ? filteredAlerts.filter(alert => alert.severity.startsWith('1')).length
      : 180;

  let orderNote = '1,248 alerts · filters are kept when the order changes';

  if (selectedHour !== null) {
    orderNote = `${hourlyData[selectedHour].count} alerts in this interval · sorted by ${sortBy.toLowerCase()}`;
  } else if (isModelFallback) {
    orderNote = '1,248 alerts · model badges are hidden during fallback · no alert is hidden';
  } else if (filtersActive) {
    orderNote = `${filteredAlerts.length} matching alerts · filters are kept when the order changes`;
  }

  // Pagination: calculate pages from the actual displayed rows.
const rowsPerPage = 25;
const totalPages = Math.max(
  1,
  Math.ceil(displayAlerts.length / rowsPerPage)
);

const currentPage = Math.min(page, totalPages);

const paginatedAlerts = displayAlerts.slice(
  (currentPage - 1) * rowsPerPage,
  currentPage * rowsPerPage
);
  const maxChange = Math.max(...changedAlerts.map(item => Math.abs(item.change)));

  return (
    <main className="alert-queue-page">
      <div className="alert-page-heading">
        <h1>Alert Queue</h1>
        <span className="queue-sample-badge">Sample data</span>
        <p>Suricata alerts for review · original IDS severity is kept separate from priority</p>
      </div>

      {isModelFallback && (
        <div className="model-error-banner">
          <Info size={17} />
          <div>
            <strong>Baseline fallback</strong>
            <span>
              Model v3 failed its integrity check at 09:52 and no earlier validated
              model is usable. Priority uses the baseline score until a model is restored.
            </span>
          </div>
        </div>
      )}

      {!isModelFallback && isBlindRound && (
        <section className="priority-banner">
          <Info size={17} />
          <div className="priority-banner-text">
            <strong>Blind round open: the classification filter shows your own decisions only.</strong>
          </div>
        </section>
      )}

      {!isModelFallback && !isBlindRound && !isRefreshed && !isNothingImported && (
        <section className="priority-banner">
          <Info size={17} />
          <div className="priority-banner-text">
            <strong>Priorities were updated to model v3. The order changes only when you press Refresh.</strong>
          </div>
          <button className="primary-button refresh-button" onClick={handleRefresh}>
            Refresh
          </button>
          <button className="secondary-button" onClick={() => setShowChanges(true)}>
            What changed
          </button>
        </section>
      )}

      {!isNothingImported && (
        <div className="queue-dashboard">
          <section className="queue-card queue-chart-card">
            <h2>Alerts per hour · Fri 07 Jul 2017 (UTC)</h2>
            <div className="queue-chart-area">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={hourlyData} margin={{ top: 8, right: 10, left: -22, bottom: 0 }} onClick={handleChartClick}>
                  <CartesianGrid vertical={false} stroke="#dfe5ec" strokeDasharray="3 3" />
                  <XAxis
                    dataKey="hour"
                    type="number"
                    domain={[0, 23]}
                    ticks={[0, 4, 8, 12, 16, 20, 23]}
                    tickFormatter={hour => `${String(hour).padStart(2, '0')}:00`}
                    tick={{ fontSize: 9, fill: '#7b8798' }}
                    tickLine={false}
                    axisLine={{ stroke: '#c7d0db' }}
                  />
                  <YAxis domain={[0, 100]} ticks={[0, 50, 100]} tick={{ fontSize: 9, fill: '#7b8798' }} tickLine={false} axisLine={false} />
                  <Tooltip content={<HourTooltip />} cursor={{ stroke: '#9fb4cf', strokeDasharray: '3 3' }} />
                  <ReferenceLine
                    y={OUTLIER_LIMIT}
                    stroke="#c0504d"
                    strokeDasharray="4 3"
                    label={{ value: 'median + 3×MAD (39)', position: 'insideTopLeft', fill: '#c0504d', fontSize: 9 }}
                  />
                  {selectedHour !== null && (
                    <ReferenceArea
                      x1={selectedHour}
                      x2={selectedHour + 1}
                      fill="#3b6fb0"
                      fillOpacity={0.22}
                      ifOverflow="visible"
                      label={{ value: hourRange(selectedHour), position: 'left', fill: '#3b6fb0', fontSize: 9, fontWeight: 700 }}
                    />
                  )}
                  <Area
                    type="linear"
                    dataKey="count"
                    stroke="#3b6fb0"
                    strokeWidth={2}
                    fill="#dce6f2"
                    dot={<OutlierDot />}
                    activeDot={false}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="queue-card queue-stat-card">
            <small>In this view</small>
            <div className="queue-stat-numbers">
              <div>
                <strong>{toReview.toLocaleString()}</strong>
                <span>{selectedHour !== null ? 'in this interval' : 'to review'}</span>
              </div>
              <div className="queue-stat-high">
                <strong>{highSeverity.toLocaleString()}</strong>
                <span>high severity</span>
              </div>
            </div>
          </section>
        </div>
      )}

      <section className="alert-filters">
        <input
          className="queue-search"
          value={search}
          onChange={event => { setSearch(event.target.value); setPage(1); }}
          placeholder="Search signature, IP"
          aria-label="Search signature or IP"
        />

        <select value={severity} onChange={event => { setSeverity(event.target.value); setPage(1); }} aria-label="Severity">
          <option value="All">All severities</option>
          <option>1 – High</option>
          <option>2 – Medium</option>
          <option>3 – Low</option>
        </select>

        <select value={category} onChange={event => { setCategory(event.target.value); setPage(1); }} aria-label="Category">
          <option value="All">All categories</option>
          <option>Attempted Info Leak</option>
          <option>Policy Violation</option>
          <option>Denial of Service</option>
          <option>Misc Activity</option>
        </select>

        <select value={classification} onChange={event => { setClassification(event.target.value); setPage(1); }} aria-label="Classification">
          <option value="All">{isBlindRound ? 'My decisions only' : 'Any classification'}</option>
          <option>Confirmed Threat</option>
          <option>False Positive</option>
          <option>Needs Investigation</option>
        </select>

        <select value={reviewStatus} onChange={event => { setReviewStatus(event.target.value); setPage(1); }} aria-label="Review status">
          <option value="All">Any status</option>
          <option>Unreviewed</option>
          <option>In Review</option>
          <option>Reviewed</option>
        </select>

        <label className="queue-checkbox">
          <input
            type="checkbox"
            checked={assignment === 'Assigned to me'}
            onChange={event => { setAssignment(event.target.checked ? 'Assigned to me' : 'Anyone'); setPage(1); }}
          />
          Assigned to me
        </label>
      </section>

      <div className="queue-order-row">
        <span className="queue-order-label">Order by</span>
        <div className="sort-control">
        {['Adaptive priority', 'Newest first', 'Original severity', 'Review status'].map(option => (
            <button
              key={option}
              className={sortBy === option ? 'selected' : ''}
              onClick={() => { setSortBy(option); setPage(1); }}
            >
              {option}
            </button>
          ))}
        </div>
        {filteredAlerts.length === 0 && (
          <button className="secondary-button" onClick={handleRefresh}>Refresh</button>
        )}
        {!isNothingImported && <span className="queue-order-note">{orderNote}</span>}
      </div>

      {(selectedHour !== null || assignment === 'Assigned to me') && (
        <div className="active-filter-chip">
          <span className="queue-order-label">Active filters</span>
          {selectedHour !== null && (
            <span className="queue-chip">
              Time: Fri 07 Jul 2017 · {hourRange(selectedHour)} UTC
              <button onClick={() => setSelectedHour(null)} aria-label="Remove time filter">✕</button>
            </span>
          )}
          {assignment === 'Assigned to me' && (
            <span className="queue-chip">
              Assigned to me
              <button onClick={() => setAssignment('Anyone')} aria-label="Remove assigned to me filter">✕</button>
            </span>
          )}
          <button className="clear-all-button" onClick={clearFilters}>Clear all</button>
          {selectedHour !== null && <a className="queue-back-link" href="/">← Back to Overview</a>}
        </div>
      )}

      <section className="alerts-panel">
        {filteredAlerts.length === 0 ? (
          <div className="no-matching-alerts">
            <div className="empty-icon">
              <Info size={24} />
            </div>

            {isNothingImported || alerts.length === 0 ? (
              <>
                <h3>No alerts</h3>
                <p>
                  Alerts appear here after the System Admin imports an EVE file.
                </p>
              </>
            ) : (
              <>
                <h3>No matching alerts</h3>
                <p>
                  Try a different search or clear the filters.
                </p>
                <button
                  className="primary-button"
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
                    <th>Priority</th>
                    <th>Severity</th>
                    <th>Base</th>
                    <th>Signature</th>
                    <th>Source → Destination</th>
                    <th className="spark-heading">Signature count<br />last hour</th>
                    <th>Time</th>
                    <th>Status</th>
                  </tr>
                </thead>
                
<tbody>
{paginatedAlerts.map((item, index) => {
    // WF21 – Group header row
    if (item.type === 'group') {
      const isExpanded = expandedGroups.includes(item.group.id);

      return (
        <tr key={item.group.id} className="group-header-row">
          <td colSpan={8}>
            <div className="group-header-content">
              <button
                type="button"
                className="group-toggle-button"
                onClick={() => {
                  setExpandedGroups(current =>
                    current.includes(item.group.id)
                      ? current.filter(id => id !== item.group.id)
                      : [...current, item.group.id]
                  );
                }}
              >
                {isExpanded ? '▼' : '▶'}
              </button>

              <strong>{item.group.label}</strong>
              <span className="grouped-badge">Grouped</span>
              <span className="group-member-count">
                {item.memberCount} alerts
              </span>
            </div>
          </td>
        </tr>
      );
    }

    const alert = item.alert;
    const isGroupMember = item.isGroupMember || false;

    const score = isModelFallback
      ? alert.change === 'Overridden'
        ? alert.priority
        : alert.baseScore
      : alert.priority;

    const severityClass = alert.severity.startsWith('1')
      ? 'sev-high'
      : alert.severity.startsWith('2')
        ? 'sev-medium'
        : 'sev-low';

    const highlighted = selectedAlert === alert.id ||
      (!selectedAlert && index === 0);

    const showChange = alert.change &&
      (alert.change === 'Overridden' || !isModelFallback);

    return (
      <tr
        key={alert.id}
        className={`${severityClass} ${highlighted ? 'selected-alert-row' : ''} ${isGroupMember ? 'group-member-row' : ''}`}
        onClick={() => {
          setSelectedAlert(alert.id);
          window.location.href = `/details?id=${encodeURIComponent(alert.id)}`;
        }}
      >
        <td>
          <div className="score-line">
            <strong className="priority-score">{score}</strong>
            {showChange && (
              <span className={`change-pill ${alert.change.split(' ')[0].toLowerCase()}`}>
                {alert.change.startsWith('Rose') ? '▲ ' : alert.change.startsWith('Fell') ? '▼ ' : ''}
                {alert.change.replace('-', '−')}
              </span>
            )}
          </div>
          <span className="priority-bar">
            <span
              className={alert.change === 'Overridden' ? 'overridden' : isModelFallback ? 'muted' : score >= 70 ? 'hot' : ''}
              style={{ width: `${Math.min(score, 100)}%` }}
            />
          </span>
          {alert.change === 'Overridden' && (
            <small className="calculated-score">Calculated {alert.calculated ?? alert.version2} · v3</small>
          )}
        </td>
        <td><SeverityBadge severity={alert.severity} /></td>
        <td>{alert.baseScore}</td>
        <td className="signature-cell">
          <strong>{alert.signature}</strong>
          {alert.tag && !isModelFallback && (
            <span className={`signature-tag ${alert.tag.kind}`}>{alert.tag.text}</span>
          )}
        </td>
        <td>
          <div>{alert.source}</div>
          <small className="direction-note">→ {alert.destination}</small>
        </td>
        <td><Sparkline shape={alert.spark} hot={alert.hot} /></td>
        <td>
          <small className="direction-note date-note">{alert.date}</small>
          <div>{alert.time}</div>
        </td>
        <td><StatusBadge status={alert.status} /></td>
      </tr>
    );
  })}
</tbody>
              </table>
            </div>

            <div className="table-footer">
            <div className="pagination">
  <span>Page {currentPage} of {totalPages}</span>

  <button
    disabled={currentPage === 1}
    onClick={() => setPage(currentPage - 1)}
  >
    ‹ Prev
  </button>

  {Array.from({ length: totalPages }, (_, index) => index + 1)
    .filter(number =>
      number === 1 ||
      number === totalPages ||
      Math.abs(number - currentPage) <= 1
    )
    .map((number, index, pages) => (
      <span key={number} className="pagination-page">
        {index > 0 && number - pages[index - 1] > 1 && <span>…</span>}
        <button
          className={currentPage === number ? 'current-page' : ''}
          onClick={() => setPage(number)}
        >
          {number}
        </button>
      </span>
    ))}

  <button
    disabled={currentPage === totalPages}
    onClick={() => setPage(currentPage + 1)}
  >
    Next ›
  </button>

  <span>Rows per page: {rowsPerPage}</span>
</div>
            </div>
          </>
        )}
      </section>

      {/* Demo buttons (like your "Simulate model failure") for showing the wireframe variants */}
      <section className="queue-demo">
        <strong>Demo states</strong>
        <button className={isModelFallback ? 'on' : ''} onClick={() => setIsModelFallback(prev => !prev)}>
          {isModelFallback ? 'Restore model' : 'Simulate model failure'}
        </button>
        <button className={isBlindRound ? 'on' : ''} onClick={() => setIsBlindRound(prev => !prev)}>
          Simulate blind round
        </button>
        <button className={isNothingImported ? 'on' : ''} onClick={() => setIsNothingImported(prev => !prev)}>
          Simulate no alerts
        </button>
      </section>

      {/* What changed: side drawer (wireframe 13) */}
      {showChanges && (
        <div className="drawer-backdrop" onClick={() => setShowChanges(false)}>
          <aside className="changes-drawer" onClick={event => event.stopPropagation()}>
            <div className="drawer-header">
              <strong>What changed</strong>
              <button className="icon-button" onClick={() => setShowChanges(false)}>✕</button>
            </div>

            <div className="drawer-body">
              <p className="drawer-summary">
                Showing {changedAlerts.length} of 401 alerts that moved by 5 points or more (214 rose · 187 fell)
              </p>

              <div className="diverging-chart">
                {changedAlerts.map(item => {
                  const width = (Math.abs(item.change) / maxChange) * 46;
                  const rose = item.change > 0;

                  return (
                    <div className="diverging-row" key={item.id}>
                      <span className="diverging-label">{item.id} {item.label}</span>
                      <div className="diverging-track">
                        <span className="diverging-axis" />
                        <span
                          className={`diverging-bar ${rose ? 'rose' : 'fell'}`}
                          style={rose ? { left: '52%', width: `${width}%` } : { right: '48%', width: `${width}%` }}
                        />
                        <span
                          className="diverging-value"
                          style={rose ? { left: `calc(52% + ${width}% + 5px)` } : { right: `calc(48% + ${width}% + 5px)` }}
                        >
                          {rose ? `+${item.change}` : `−${Math.abs(item.change)}`}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <p className="diverging-axis-title">Priority score change (points)</p>
              <p className="diverging-legend">
                <i className="key fell" /> moved down <i className="key rose" /> moved up · Showing {changedAlerts.length} of 401
              </p>
              <p className="drawer-largest">
                Largest moves: +38 and −36 (<a href="/">Analytics › Before / After</a>)
              </p>
            </div>

            <div className="drawer-footer">
              <button className="secondary-button" onClick={() => setShowChanges(false)}>Close</button>
              <button className="primary-button" onClick={handleRefresh}>Refresh and apply new order</button>
            </div>
          </aside>
        </div>
      )}

      {showToast && (
        <div className="queue-toast" role="status">✓ Order updated to model v3</div>
      )}
    </main>
  );
}
