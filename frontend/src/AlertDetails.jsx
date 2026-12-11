import { useState, useEffect } from 'react';
import './AlertDetails.css';
import { getAlertById, getDetails, readOverrides, saveOverride } from './alertsData.js';
import {
  getGroupedAlertById,
  getGroupById
} from './groupedAlertsData.js';

export default function AlertDetails() {
  // Which alert? The queue opens this page as /details?id=<alert id>.
  const urlParams = new URLSearchParams(window.location.search);
  const alertId = urlParams.get('id') || '#1021';
  const alertRecord = getAlertById(alertId) || getGroupedAlertById(alertId);
  const record = alertRecord || getAlertById('#1021');
  const details = getDetails(record);
  const storedOverride = readOverrides()[alertId];

  const [activeTab, setActiveTab] = useState('details');
  const [classification, setClassification] = useState('');
  const [reasonCode, setReasonCode] = useState('');
  const [confidence, setConfidence] = useState('Medium');
  const [notes, setNotes] = useState('');
  const [saveMessage, setSaveMessage] = useState('');
  const [reviewStatus, setReviewStatus] = useState(
    record.status === 'Reviewed' ? 'Reviewed' : 'In Review'
  );
  const [savedReview, setSavedReview] = useState(null);
  const [statusHistory, setStatusHistory] = useState([]);

  const [showPriorityDrawer, setShowPriorityDrawer] = useState(false);
  const [showOverrideDialog, setShowOverrideDialog] = useState(false);
  const [showRemoveOverrideDialog, setShowRemoveOverrideDialog] = useState(false);

  const [overrideValue, setOverrideValue] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [currentQueuePriority, setCurrentQueuePriority] = useState(
    storedOverride ? storedOverride.value : record.priority
  );
  const [currentOverrideReason, setCurrentOverrideReason] = useState(
    storedOverride ? storedOverride.reason : ''
  );
  const [overrideSetAt, setOverrideSetAt] = useState(
    storedOverride ? storedOverride.setAt : ''
  );
  const [overrideRemovedAt, setOverrideRemovedAt] = useState('');
  const [overrideError, setOverrideError] = useState('');
  const [overrideErrorField, setOverrideErrorField] = useState('');
  const [overrideRefusalMessage, setOverrideRefusalMessage] = useState('');

  // Inline field errors, copy button, and demo states.
  const [fieldErrors, setFieldErrors] = useState({});
  const [copied, setCopied] = useState(false);
  const isBlindReview = urlParams.get('blind') === '1';

  const [similarState, setSimilarState] = useState(
    urlParams.get('similar') ||
    (details.similar.total === 0
      ? 'empty'
      : details.similar.resolved < 5
        ? 'low'
        : 'normal')
  );

  const calculatedPriority = record.priority;
  const delta = record.priority - record.version2;
  const deltaLabel =
    delta > 0
      ? `▲ Rose +${delta}`
      : delta < 0
        ? `▼ Fell ${delta}`
        : 'No change';

  const { similar } = details;
  const hasOverride = currentOverrideReason !== '';
  const originalEveEvent = details.eve;

  // Load previously saved review and status history.
  useEffect(() => {
    try {
      const savedReviews = JSON.parse(
        localStorage.getItem('alertReviews') || '{}'
      );

      const savedReview = savedReviews[alertId];

      const savedHistory = JSON.parse(
        localStorage.getItem('alertStatusHistory') || '{}'
      );

      setStatusHistory(savedHistory[alertId] || []);

      if (savedReview) {
        setSavedReview(savedReview);
        setClassification(savedReview.classification || '');
        setReasonCode(savedReview.reasonCode || '');
        setConfidence(savedReview.confidence || 'Medium');
        setNotes(savedReview.notes || '');
        setReviewStatus('Reviewed');
        setSaveMessage('Previously saved review loaded.');
      }
    } catch {
      setSaveMessage('Unable to load saved review.');
    }
  }, []);

  const reasonOptions = {
    confirmed: [
      'Confirmed malicious',
      'Policy violation',
      'Other'
    ],
    'false-positive': [
      'Authorised test',
      'Benign activity',
      'Other'
    ],
    'needs-investigation': [
      'Insufficient context',
      'Suspicious activity',
      'Other'
    ]
  };

  // Save review and record every submission/update in Status History.
  const handleSaveReview = () => {
    const errors = {};

    if (!classification) {
      errors.classification = 'Choose a classification to mark Reviewed.';
    }

    const validReasons = reasonOptions[classification] || [];

    if (!validReasons.includes(reasonCode)) {
      errors.reasonCode =
        'Choose a reason code that matches the classification.';
    }

    if (reasonCode === 'Other' && !notes.trim()) {
      errors.notes = 'Notes required when the reason code is Other.';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSaveMessage('');
      return;
    }

    setFieldErrors({});

    try {
      const savedReviews = JSON.parse(
        localStorage.getItem('alertReviews') || '{}'
      );

      const existingReview = savedReviews[alertId];

      const reviewData = {
        classification,
        reasonCode,
        confidence,
        notes,
        savedAt: new Date().toISOString()
      };

      savedReviews[alertId] = reviewData;

      localStorage.setItem(
        'alertReviews',
        JSON.stringify(savedReviews)
      );

      // Revoke the recurring alert group if classified as Confirmed Threat.
      if (String(classification).toLowerCase().includes('confirmed')) {
        const groupedMember = getGroupedAlertById(alertId);

        if (groupedMember) {
          const group = getGroupById(groupedMember.groupId);

          if (group) {
            const revokedGroups = JSON.parse(
              localStorage.getItem('revokedAlertGroups') || '{}'
            );

            revokedGroups[group.id] = {
              groupId: group.id,
              revokedByAlertId: alertId,
              revokedAt: new Date().toISOString()
            };

            localStorage.setItem(
              'revokedAlertGroups',
              JSON.stringify(revokedGroups)
            );
          }
        }
      }

      // Record every review submission or update.
      const historyEntry = {
        id: Date.now(),
        action: existingReview
          ? 'Review updated'
          : 'Review submitted',
        previousStatus: existingReview
          ? 'Reviewed'
          : 'In Review',
        newStatus: 'Reviewed',
        changedBy: 'analyst_a',
        changedAt: new Date().toISOString()
      };

      const allHistory = JSON.parse(
        localStorage.getItem('alertStatusHistory') || '{}'
      );

      const updatedHistory = [
        historyEntry,
        ...(allHistory[alertId] || [])
      ];

      allHistory[alertId] = updatedHistory;

      localStorage.setItem(
        'alertStatusHistory',
        JSON.stringify(allHistory)
      );

      setStatusHistory(updatedHistory);
      setSavedReview(reviewData);
      setReviewStatus('Reviewed');
      setSaveMessage('Review saved successfully.');
    } catch {
      setSaveMessage('Unable to save review. Please try again.');
    }
  };

  // Helpers for the layout.
  const formatUtc = (iso) =>
    new Date(iso).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

  const handleCopyRecord = () => {
    navigator.clipboard?.writeText(
      JSON.stringify(originalEveEvent, null, 2)
    );
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const burstValues = details.burst;

  const burstPoints = burstValues
    .map((v, i) => `${10 + i * (360 / 11)},${80 - (v / 48) * 70}`)
    .join(' ');

  const burstThresholdY = 80 - (10 / 48) * 70;
  const chartY = (v) => 130 - (v / 100) * 120;

  const priorityLine =
    `20,${chartY(details.previous)} 500,${chartY(details.previous)} 580,${chartY(calculatedPriority)}`;

  const overrideLine =
    `500,${chartY(calculatedPriority)} 540,${chartY(currentQueuePriority)} 580,${chartY(currentQueuePriority)}`;

  // Timeline is displayed oldest first.
  const timeline = [...statusHistory].reverse();

  if (!alertRecord) {
    return (
      <main className="alert-details-page">
        <div className="ad-page-title">
          <h1>Alert Details</h1>
        </div>
        <div className="details-card">
          <h2>Alert not found</h2>
          <p className="card-subtitle">
            There is no alert with the id "{alertId}".
          </p>
          <a className="btn-secondary ad-back-link" href="/queue">
            ‹ Back to queue
          </a>
        </div>
      </main>
    );
  }

  return (
    <main className="alert-details-page">
      {/* Header */}
      <div className="ad-page-title">
        <h1>Alert Details</h1>
        <span className="ad-sample-badge">Sample data</span>
      </div>

      <div className="page-header ad-header">
        <h2 className="ad-alert-title">
          Alert {alertId} · {record.signature}
        </h2>
        <div className="header-right">
          <span className={`badge ${reviewStatus === 'Reviewed' ? 'reviewed' : 'in-review'}`}>
            {reviewStatus}
          </span>
          <a className="btn-secondary ad-back-link" href="/queue">
            ‹ Back to queue
          </a>
        </div>
      </div>

      {/* Blind review banner */}
      {isBlindReview && (
        <div className="ad-info-banner">
          ⓘ Blind review: analyst02 is also reviewing {alertId}. Their decision
          and any conflict flag stay hidden until both reviews are saved
          (same rule as blind rounds, B04-FR09).
        </div>
      )}

      {/* Tabs */}
      <div className="tabs">
        <button
          className={activeTab === 'details' ? 'active' : ''}
          onClick={() => setActiveTab('details')}
        >
          Details
        </button>
        <button
          className={activeTab === 'original' ? 'active' : ''}
          onClick={() => setActiveTab('original')}
        >
          Raw EVE
        </button>
        <button
          className={activeTab === 'status' ? 'active' : ''}
          onClick={() => setActiveTab('status')}
        >
          Status History
        </button>
        <button
          className={activeTab === 'priority' ? 'active' : ''}
          onClick={() => setActiveTab('priority')}
        >
          Priority History
        </button>
      </div>

      {/* Status History */}
      {activeTab === 'status' && (
        <div className="details-card status-history-card">
          <h2>Review-status timeline</h2>
          <p className="card-subtitle">
            Times in UTC. Every change is kept. History cannot be edited.
          </p>

          {timeline.length === 0 ? (
            <div className="ad-empty-box">
              No review status changes yet.<br />
              Changes appear here after the alert is opened for review.
            </div>
          ) : (
            <div className="ad-timeline">
              <div className="ad-timeline-row">
                <i className="ad-dot grey" />
                <span className="ad-time">{details.importedAt}</span>
                <strong>Imported</strong>
                <span className="badge unreviewed">Unreviewed</span>
                <span className="ad-by">by system</span>
              </div>

              {timeline.map((item) => (
                <div className="ad-timeline-row" key={item.id}>
                  <i className={`ad-dot ${item.newStatus === 'Reviewed' ? 'green' : 'blue'}`} />
                  <span className="ad-time">{formatUtc(item.changedAt)}</span>
                  <strong>
                    {item.action ||
                      `${item.previousStatus} → ${item.newStatus}`}
                  </strong>
                  <span className={`badge ${item.newStatus === 'Reviewed' ? 'reviewed' : 'in-review'}`}>
                    {item.newStatus}
                  </span>
                  <span className="ad-by">by {item.changedBy}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Priority History */}
      {activeTab === 'priority' && (
        <div className="ad-priority-history">
          <div className="details-card">
            <div className="card-header-flex">
              <div>
                <h2>Priority over time (from import)</h2>
                <p className="card-subtitle">
                  Dashed line = baseline score · weights v4, effective 04 Dec 2026 08:00
                </p>
              </div>
              <div className="priority-chart-legend">
                <span><i className="legend-red"></i> Priority</span>
                <span><i className="legend-grey"></i> Baseline</span>
                {hasOverride && (
                  <span><i className="legend-purple"></i> Override</span>
                )}
              </div>
            </div>

            <svg className="ad-line-chart" viewBox="0 0 600 150" preserveAspectRatio="none">
              {[0, 25, 50, 75, 100].map((tick) => (
                <g key={tick}>
                  <line
                    x1="20"
                    x2="590"
                    y1={chartY(tick)}
                    y2={chartY(tick)}
                    className="ad-grid-line"
                  />
                  <text x="0" y={chartY(tick) + 3} className="ad-axis-text">
                    {tick}
                  </text>
                </g>
              ))}
              <line
                x1="20"
                x2="590"
                y1={chartY(details.base)}
                y2={chartY(details.base)}
                className="ad-baseline-line"
              />
              <polyline points={priorityLine} className="ad-priority-line" />
              {hasOverride && (
                <polyline points={overrideLine} className="ad-override-line" />
              )}
              <text x="22" y="14" className="ad-chart-note">
                imported · model v2
              </text>
              <text x="500" y="14" className="ad-chart-note">
                model v3 activated
              </text>
            </svg>

            <div className="ad-chart-xlabels">
              <span>05 Dec 11:05</span>
              <span>06 Dec 09:50</span>
            </div>
          </div>

          <div className="details-card priority-history-table-wrapper">
            <table className="priority-history-table">
              <thead>
                <tr>
                  <th>Time (UTC)</th>
                  <th>Event</th>
                  <th>Model</th>
                  <th>Weights</th>
                  <th>Baseline</th>
                  <th>Priority</th>
                  <th>Override</th>
                </tr>
              </thead>
              <tbody>
                {overrideRemovedAt && (
                  <tr onClick={() => setShowPriorityDrawer(true)}>
                    <td>{overrideRemovedAt}</td>
                    <td>Manual override removed</td>
                    <td>v3</td>
                    <td>v4</td>
                    <td>{details.base}</td>
                    <td>{calculatedPriority}</td>
                    <td>—</td>
                  </tr>
                )}

                {hasOverride && (
                  <tr onClick={() => setShowPriorityDrawer(true)}>
                    <td>{overrideSetAt}</td>
                    <td>Manual override set</td>
                    <td>v3</td>
                    <td>v4</td>
                    <td>{details.base}</td>
                    <td>{calculatedPriority}</td>
                    <td>{currentQueuePriority}</td>
                  </tr>
                )}

                <tr onClick={() => setShowPriorityDrawer(true)}>
                  <td>2026-12-06 09:50</td>
                  <td>Model v3 activated</td>
                  <td>v3</td>
                  <td>v4</td>
                  <td>{details.base}</td>
                  <td>{calculatedPriority}</td>
                  <td>—</td>
                </tr>

                <tr onClick={() => setShowPriorityDrawer(true)}>
                  <td>2026-12-05 11:05</td>
                  <td>Imported and scored</td>
                  <td>v2</td>
                  <td>v4</td>
                  <td>{details.base}</td>
                  <td>{details.previous}</td>
                  <td>—</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="ad-two-cards">
            <div className="details-card">
              <h2>Previous (model v2)</h2>
              <strong className="ad-big-number">{details.previous}</strong>
            </div>
            <div className="details-card">
              <h2>Latest (model v3)</h2>
              <strong className="ad-big-number red">{calculatedPriority}</strong>
              <span className="ad-delta">{deltaLabel}</span>
            </div>
          </div>

          <div className="ad-priority-footer">
            <p className="hint-text">
              Select a row to open its explanation (Why this priority?).
            </p>
            <div className="ad-priority-buttons">
              {hasOverride && (
                <button
                  className="btn-secondary"
                  onClick={() => setShowRemoveOverrideDialog(true)}
                >
                  Remove override
                </button>
              )}
              <button
                className="btn-secondary"
                onClick={() => setShowOverrideDialog(true)}
              >
                Set priority override
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Raw EVE */}
      {activeTab === 'original' && (
        <div className="original-event-card">
          <div className="ad-info-banner grey">
            🔒 Read-only. This record is exactly as imported and cannot be edited.
          </div>

          <pre className="raw-eve-json">
            {JSON.stringify(originalEveEvent, null, 2)}
          </pre>

          <div className="ad-copy-row">
            <button className="btn-secondary" onClick={handleCopyRecord}>
              {copied ? 'Copied' : 'Copy record'}
            </button>
          </div>
        </div>
      )}

      {/* Details tab */}
      {activeTab === 'details' && (
        <>
          {Object.keys(fieldErrors).length > 0 && (
            <div className="ad-warning-banner" role="alert">
              ⚠ Nothing was saved. Fix the messages next to the fields and save again.
            </div>
          )}

          <div className="content-split">
            {/* Left column */}
            <div className="left-panel">
              <div className="details-card">
                <h2>Original IDS fields (read-only)</h2>
                <div className="ad-kv">
                  <span>Signature ID</span>
                  <strong>{details.sigId} · {record.signature}</strong>

                  <span>Severity / category</span>
                  <strong>
                    {details.severityNumber} ({record.severity.split('– ')[1]}) · {details.categoryFull}
                  </strong>

                  <span>Source</span>
                  <strong>{record.source} ({details.srcZone})</strong>

                  <span>Destination</span>
                  <strong>{record.destination} ({details.dstZone})</strong>

                  <span>Protocol / time</span>
                  <strong>{details.protocol} · {details.eventTime}</strong>
                </div>
              </div>

              <div className="details-card">
                <h2>Alerts from {details.srcIp} · {details.dayLabel} (UTC)</h2>
                <svg className="ad-burst-chart" viewBox="0 0 380 100" preserveAspectRatio="none">
                  {[0, 16, 32, 48].map((tick) => (
                    <g key={tick}>
                      <line
                        x1="10"
                        x2="375"
                        y1={80 - (tick / 48) * 70}
                        y2={80 - (tick / 48) * 70}
                        className="ad-grid-line"
                      />
                      <text x="0" y={83 - (tick / 48) * 70} className="ad-axis-text">
                        {tick}
                      </text>
                    </g>
                  ))}

                  <line
                    x1="10"
                    x2="375"
                    y1={burstThresholdY}
                    y2={burstThresholdY}
                    className="ad-threshold-line"
                  />

                  <text x="14" y={burstThresholdY - 4} className="ad-threshold-text">
                    normal ≤ median + 3×MAD (10)
                  </text>

                  <polyline points={burstPoints} className="ad-burst-line" />

                  {record.hot && (
                    <>
                      <circle
                        cx={10 + 10 * (360 / 11)}
                        cy={80 - (burstValues[10] / 48) * 70}
                        r="5"
                        className="ad-outlier"
                      />
                      <circle
                        cx={10 + 11 * (360 / 11)}
                        cy={80 - (burstValues[11] / 48) * 70}
                        r="5"
                        className="ad-outlier"
                      />
                      <text x="250" y="40" className="ad-threshold-text">
                        burst: {burstValues[10]} in 1 h
                      </text>
                    </>
                  )}
                </svg>
              </div>

              {/* Similar Alerts */}
              <div className="details-card">
                <div className="card-header-flex">
                  <div>
                    <h2>Similar Alerts</h2>
                    <p className="card-subtitle">
                      {isBlindReview
                        ? `Previous 7 days of event time · the other review of ${alertId} is hidden`
                        : `Same signature ID, source zone, protocol · ${similar.resolved} of ${similar.total} resolved · rates shown from 5`}
                    </p>
                  </div>
                  <button className="btn-secondary mini">
                    Previous 7 days (fixed)
                  </button>
                </div>

                {similarState === 'empty' && (
                  <div className="ad-empty-box">
                    No similar alerts<br />
                    No earlier alert has the same signature ID, source zone and protocol in the previous 7 days.
                  </div>
                )}

                {similarState === 'error' && (
                  <>
                    <div className="ad-empty-box">
                      Could not load similar alerts<br />
                      <button
                        className="btn-text"
                        onClick={() => setSimilarState('normal')}
                      >
                        Retry
                      </button>
                    </div>
                    <p className="hint-text">
                      The alert itself stays usable. Only the affected panel shows a message.
                    </p>
                  </>
                )}

                {similarState === 'low' && (
                  <>
                    <strong className="ad-low-history">
                      Low similar-alert history ({similar.resolved < 5 ? similar.resolved : 3} of 5)
                    </strong>
                    <div className="ad-empty-box">
                      Only {similar.resolved < 5 ? similar.resolved : 3} similar alerts have a resolved decision, so no rates are shown.
                      {similar.ni} Needs Investigation is counted separately.
                    </div>
                  </>
                )}

                {similarState === 'normal' && (() => {
                  const top = Math.max(
                    similar.fp,
                    similar.ct,
                    similar.ni,
                    similar.conf,
                    1
                  );

                  const pct = (n) =>
                    `${Math.max(Math.round((n / top) * 100), n > 0 ? 4 : 0)}%`;

                  const fpIsMain = similar.fp >= similar.ct;
                  const lessCommon = fpIsMain ? similar.ct : similar.fp;
                  const lessCommonName = fpIsMain
                    ? 'Confirmed Threat'
                    : 'False Positive';

                  return (
                    <>
                      <div className="ad-bars">
                        <span>
                          False Positive{!fpIsMain ? ' (less common)' : ''}
                        </span>
                        <div><i className="grey" style={{ width: pct(similar.fp) }} /></div>
                        <b>{similar.fp}</b>

                        <span>
                          Confirmed Threat{fpIsMain ? ' (less common)' : ''}
                        </span>
                        <div><i className="blue" style={{ width: pct(similar.ct) }} /></div>
                        <b>{similar.ct}</b>

                        <span>Needs Investigation</span>
                        <div><i className="amber" style={{ width: pct(similar.ni) }} /></div>
                        <b>{similar.ni}</b>

                        <span>Conflicting</span>
                        <div><i className="red" style={{ width: pct(similar.conf) }} /></div>
                        <b>{similar.conf}</b>
                      </div>

                      {lessCommon > 0 && (
                        <a href="#view" className="link-left">
                          › View the {lessCommon} less common ({lessCommonName}) alerts
                        </a>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>

            {/* Right column */}
            <div className="ad-right-column">
              {/* Priority score */}
              <div className="details-card ad-priority-card">
                <span className="ad-kicker">Priority score</span>

                <div className="ad-priority-row">
                  <div>
                    <strong className={`ad-priority-number ${hasOverride ? 'overridden' : ''}`}>
                      {currentQueuePriority}
                    </strong>

                    {hasOverride
                      ? <span className="ad-delta overridden">Overridden</span>
                      : <span className="ad-delta">{deltaLabel}</span>}
                  </div>

                  <div className="ad-priority-bar-wrap">
                    <div className="ad-priority-bar">
                      <span style={{ width: `${currentQueuePriority}%` }} />
                      <i style={{ left: `${calculatedPriority}%` }} />
                    </div>

                    <small>
                      {hasOverride
                        ? `Effective priority ${currentQueuePriority} · Calculated priority ${calculatedPriority} · override by senior01`
                        : `baseline ${details.base} · model v3 · weights v4 · no override`}
                    </small>
                  </div>
                </div>

                <button
                  className="btn-secondary"
                  onClick={() => setShowPriorityDrawer(true)}
                >
                  Why this priority?
                </button>
              </div>

              {/* Review form */}
              <div className="right-panel">
                <div className="review-header">
                  <h2>Review</h2>
                </div>

                <div className="review-form">
                  <label>Status</label>
                  <select
                    className="form-select"
                    value={reviewStatus}
                    disabled
                    onChange={(e) => setReviewStatus(e.target.value)}
                  >
                    <option>In Review</option>
                    <option>Reviewed</option>
                  </select>

                  <label>Classification</label>
                  <div className="radio-card-group">
                    <div
                      className={`radio-card ${classification === 'confirmed' ? 'active' : ''}`}
                      onClick={() => {
                        setClassification('confirmed');
                        setReasonCode('');
                      }}
                    >
                      <div className="radio-content">
                        <input
                          type="radio"
                          checked={classification === 'confirmed'}
                          readOnly
                        />
                        <div><strong>Confirmed Threat</strong></div>
                      </div>
                    </div>

                    <div
                      className={`radio-card ${classification === 'false-positive' ? 'active' : ''}`}
                      onClick={() => {
                        setClassification('false-positive');
                        setReasonCode('');
                      }}
                    >
                      <div className="radio-content">
                        <input
                          type="radio"
                          checked={classification === 'false-positive'}
                          readOnly
                        />
                        <div><strong>False Positive</strong></div>
                      </div>
                    </div>

                    <div
                      className={`radio-card ${classification === 'needs-investigation' ? 'active' : ''}`}
                      onClick={() => {
                        setClassification('needs-investigation');
                        setReasonCode('');
                      }}
                    >
                      <div className="radio-content">
                        <input
                          type="radio"
                          checked={classification === 'needs-investigation'}
                          readOnly
                        />
                        <div><strong>Needs Investigation</strong></div>
                      </div>
                    </div>
                  </div>

                  {fieldErrors.classification && (
                    <p className="ad-field-error">
                      ⚠ {fieldErrors.classification}
                    </p>
                  )}

                  <label>Reason code</label>
                  <select
                    className={`form-select ${fieldErrors.reasonCode ? 'has-error' : ''}`}
                    value={reasonCode}
                    onChange={(e) => setReasonCode(e.target.value)}
                  >
                    <option value="">[Select reason code]</option>
                    {(reasonOptions[classification] || []).map((reason) => (
                      <option key={reason} value={reason}>
                        {reason}
                      </option>
                    ))}
                  </select>

                  {fieldErrors.reasonCode && (
                    <p className="ad-field-error">
                      ⚠ {fieldErrors.reasonCode}
                    </p>
                  )}

                  <label>
                    Notes <small className="ad-label-hint">
                      Required when the reason code is Other.
                    </small>
                  </label>

                  <textarea
                    className="form-textarea"
                    placeholder="Add investigation notes..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />

                  {fieldErrors.notes && (
                    <p className="ad-field-error">
                      ⚠ {fieldErrors.notes}
                    </p>
                  )}

                  <label>Analyst confidence</label>
                  <div className="confidence-toggle">
                    {['Low', 'Medium', 'High'].map((level) => (
                      <button
                        key={level}
                        type="button"
                        className={confidence === level ? 'active' : ''}
                        onClick={() => setConfidence(level)}
                      >
                        {level}
                      </button>
                    ))}
                  </div>

                  <div className="form-actions ad-form-actions">
                    {isBlindReview && (
                      <span className="ad-hidden-note">
                        Other reviewers' decisions are hidden.
                      </span>
                    )}

                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => {
                        setClassification('');
                        setReasonCode('');
                        setConfidence('Medium');
                        setNotes('');
                        setSaveMessage('');
                        setFieldErrors({});
                      }}
                    >
                      Cancel
                    </button>

                    <button
                      type="button"
                      className="btn-primary"
                      onClick={handleSaveReview}
                    >
                      Save review
                    </button>
                  </div>

                  {saveMessage && (
                    <p className="hint-text" role="status">
                      {saveMessage}
                    </p>
                  )}

                  {savedReview && (
                    <div className="details-card saved-review-card">
                      <div className="card-header-flex">
                        <h3>Review saved</h3>
                        <span className="badge reviewed">Reviewed</span>
                      </div>

                      <div className="saved-review-content">
                        <p>
                          <strong>Classification:</strong>{' '}
                          {savedReview.classification}
                        </p>
                        <p>
                          <strong>Reason code:</strong>{' '}
                          {savedReview.reasonCode}
                        </p>
                        <p>
                          <strong>Analyst confidence:</strong>{' '}
                          {savedReview.confidence}
                        </p>
                        <p>
                          <strong>Notes:</strong>{' '}
                          {savedReview.notes || 'No notes provided'}
                        </p>
                        <p>
                          <strong>Saved at:</strong>{' '}
                          {new Date(savedReview.savedAt).toLocaleString()}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Why this priority drawer */}
      {showPriorityDrawer && (
        <div
          className="priority-drawer-overlay"
          onClick={() => setShowPriorityDrawer(false)}
        >
          <div
            className="priority-drawer"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="priority-drawer-header">
              <div>
                <h2>Why this priority? Alert {alertId}</h2>
                <p>
                  Model v3 · training cutoff 30 Nov 2026 · weights v4
                  (effective 04 Dec 2026 08:00)
                </p>
              </div>

              <button
                className="drawer-close-btn"
                onClick={() => setShowPriorityDrawer(false)}
              >
                ×
              </button>
            </div>

            <h3>1 Baseline factors (S_base = {details.base})</h3>
            <div className="ad-bars wide">
              <span>
                Severity {details.severityNumber} {details.factors.severity.weight.toFixed(2)} × {details.factors.severity.input}
              </span>
              <div><i className="blue" style={{ width: `${details.factors.severity.points * 2.5}%` }} /></div>
              <b>{details.factors.severity.points}</b>

              <span>
                Category {details.factors.category.weight.toFixed(2)} × {details.factors.category.input}
              </span>
              <div><i className="blue mid" style={{ width: `${details.factors.category.points * 2.5}%` }} /></div>
              <b>{details.factors.category.points}</b>

              <span>
                Recurrence {details.factors.recurrence.weight.toFixed(2)} × {details.factors.recurrence.input}
              </span>
              <div><i className="blue light" style={{ width: `${details.factors.recurrence.points * 2.5}%` }} /></div>
              <b>{details.factors.recurrence.points}</b>
            </div>

            <h3>2 Decision path of the model</h3>
            <div className="model-path">
              <span>signature = {details.signatureKeyword}</span>
              →
              <span>source zone = {details.srcZone}</span>
              →
              <span>dest. port group = {details.portGroup}</span>
              →
              <strong>Leaf #{details.leaf.id} n = {details.leaf.n}</strong>
            </div>

            <div className="ad-bars wide single">
              <span>
                Model estimate: p(Confirmed Threat) in leaf #{details.leaf.id} · support n = {details.leaf.n}
              </span>
              <div><i className="blue" style={{ width: `${details.estimate * 100}%` }} /></div>
              <b>{details.estimate.toFixed(2)}</b>
            </div>

            <p className="hint-text">
              <em>
                A_learned = 20 × (2 × {details.estimate.toFixed(2)} − 1) = {details.learned > 0 ? '+' : ''}{details.learned} (P-06, bounded to ±20)
              </em>
            </p>

            <h3>3 Score step by step</h3>
            <div className="ad-bars wide">
              <span>S_base</span>
              <div><i className="grey" style={{ width: `${details.base}%` }} /></div>
              <b>{details.base}</b>

              <span>+ A_learned (model v3)</span>
              <div>
                <i
                  className="blue"
                  style={{
                    width: `${Math.abs(details.learned)}%`,
                    marginLeft: `${details.learned >= 0 ? details.base : details.base + details.learned}%`
                  }}
                />
              </div>
              <b>{details.learned > 0 ? '+' : ''}{details.learned}</b>

              <span>Raw → clipped to 0–100</span>
              <div><i className="red" style={{ width: `${calculatedPriority}%` }} /></div>
              <b>{calculatedPriority} → {calculatedPriority}</b>
            </div>

            <p className="ad-rose-line">
              Previous score {details.previous} (model v2) → {calculatedPriority} (model v3) {deltaLabel}
            </p>

            <h3>4 Checks</h3>
            <div className="priority-checks ad-checks">
              <p>
                Baseline fallback <strong>Not active · validated model v3 in use</strong>
              </p>
              <p>
                Low model support <strong>
                  {details.lowSupport
                    ? `Yes · leaf n = ${details.leaf.n} (adjustment needs ≥ 10)`
                    : `No · leaf n = ${details.leaf.n} (adjustment needs ≥ 10)`}
                </strong>
              </p>
              <p>
                Severity-1 protection <strong className="neutral">
                  {details.severityNumber === 1
                    ? 'Applies · original severity 1'
                    : `Not applicable · original severity ${details.severityNumber}`}
                </strong>
              </p>
              <p>
                Clipping <strong>
                  Not needed · raw score {calculatedPriority} is within 0–100
                </strong>
              </p>
              <p>
                Manual override <strong className="neutral">
                  {hasOverride
                    ? `Queue priority ${currentQueuePriority} · kept separate from calculated ${calculatedPriority}`
                    : `None · queue priority = calculated ${calculatedPriority}`}
                </strong>
              </p>
            </div>

            <p className="hint-text">
              Similar alerts (same signature ID, source zone, protocol · previous 7 days):
              {' '}{similar.fp} False Positive · {similar.ct} Confirmed Threat ·
              {' '}{similar.ni} Needs Investigation · {similar.conf} conflicting
            </p>

            <div className="ad-drawer-footer">
              <button
                className="btn-secondary"
                onClick={() => setShowPriorityDrawer(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Set priority override */}
      {showOverrideDialog && (
        <div
          className="priority-dialog-overlay"
          onClick={() => {
            setShowOverrideDialog(false);
            setOverrideError('');
          }}
        >
          <div
            className="override-dialog"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="override-dialog-header">
              <h2>Set priority override</h2>
              <button
                onClick={() => {
                  setShowOverrideDialog(false);
                  setOverrideError('');
                }}
              >
                ×
              </button>
            </div>

            <p className="card-subtitle">
              <em>
                Calculated priority: {calculatedPriority} (kept separately and not changed)
              </em>
            </p>

            <label htmlFor="overrideValue">Override value (0–100)</label>
            <input
              id="overrideValue"
              type="number"
              min="0"
              max="100"
              placeholder="0 to 100"
              value={overrideValue}
              onChange={(e) => setOverrideValue(e.target.value)}
            />

            <label htmlFor="overrideReason">Reason (required)</label>
            <textarea
              id="overrideReason"
              rows="4"
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="Why is the priority being changed?"
            />

            {overrideErrorField === 'value' && (
              <p className="override-error">⚠ {overrideError}</p>
            )}

            {overrideErrorField === 'reason' && (
              <p className="override-error">⚠ {overrideError}</p>
            )}

            {overrideRefusalMessage && (
              <div className="override-refusal-message" role="alert">
                {overrideRefusalMessage}
              </div>
            )}

            <p className="hint-text">
              The override is recorded with your name and time. The calculated score stays visible.
            </p>

            <div className="override-dialog-actions">
              <button
                className="btn-secondary"
                onClick={() => {
                  setShowOverrideDialog(false);
                  setOverrideError('');
                }}
              >
                Cancel
              </button>

              <button
                className="btn-primary"
                onClick={() => {
                  const value = Number(overrideValue);

                  if (
                    overrideValue.trim() === '' ||
                    !Number.isInteger(value) ||
                    value < 0 ||
                    value > 100
                  ) {
                    setOverrideErrorField('value');
                    setOverrideError('Enter a whole number from 0 to 100.');
                    setOverrideRefusalMessage(
                      'Save is refused. Nothing was saved. Values below 0 or above 100 are not accepted.'
                    );
                    return;
                  }

                  if (!overrideReason.trim()) {
                    setOverrideErrorField('reason');
                    setOverrideError('A reason is required to set an override.');
                    setOverrideRefusalMessage(
                      'Save is refused. The override is not applied.'
                    );
                    return;
                  }

                  try {
                    const setAt = new Date()
                      .toISOString()
                      .slice(0, 16)
                      .replace('T', ' ');

                    saveOverride(alertId, {
                      value,
                      reason: overrideReason.trim(),
                      setAt
                    });

                    setCurrentQueuePriority(value);
                    setCurrentOverrideReason(overrideReason.trim());
                    setOverrideSetAt(setAt);
                    setOverrideRemovedAt('');

                    setShowOverrideDialog(false);
                    setOverrideError('');
                    setOverrideErrorField('');
                    setOverrideRefusalMessage('');
                  } catch {
                    setOverrideError('');
                    setOverrideErrorField('');
                    setOverrideRefusalMessage(
                      'Save is refused. The override could not be saved.'
                    );
                  }
                }}
              >
                Save override
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Remove priority override */}
      {showRemoveOverrideDialog && (
        <div
          className="override-dialog-overlay"
          onClick={() => setShowRemoveOverrideDialog(false)}
        >
          <div
            className="remove-override-dialog"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="override-dialog-header">
              <h2>Remove priority override?</h2>
              <button onClick={() => setShowRemoveOverrideDialog(false)}>
                ×
              </button>
            </div>

            <p className="ad-remove-text">
              Current override: {currentQueuePriority}<br />
              Reason: {currentOverrideReason}
            </p>

            <p className="ad-remove-text">
              After you confirm, the latest calculated priority ({calculatedPriority}) applies again.
              The removal is recorded in the priority history.
            </p>

            <div className="override-dialog-actions">
              <button
                className="btn-secondary"
                onClick={() => setShowRemoveOverrideDialog(false)}
              >
                Keep override
              </button>

              <button
                className="btn-primary"
                onClick={() => {
                  const removedAt = new Date()
                    .toISOString()
                    .slice(0, 16)
                    .replace('T', ' ');

                  setOverrideRemovedAt(removedAt);
                  setCurrentQueuePriority(calculatedPriority);
                  setCurrentOverrideReason('');
                  saveOverride(alertId, null);
                  setShowRemoveOverrideDialog(false);
                }}
              >
                Remove override
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

