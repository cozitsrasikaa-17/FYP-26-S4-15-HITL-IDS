import { useState, useEffect } from 'react';
import './AlertDetails.css';

export default function AlertDetails() {
   const [activeTab, setActiveTab] = useState('details');
   const [classification, setClassification] = useState('');
   const [reasonCode, setReasonCode] = useState('');
   const [confidence, setConfidence] = useState('Medium');
   const [notes, setNotes] = useState('');
   const [saveMessage, setSaveMessage] = useState('');
   const [reviewStatus, setReviewStatus] = useState('In Review');
   const [savedReview, setSavedReview] = useState(null);
   const [statusHistory, setStatusHistory] = useState([]);
   const [showPriorityDrawer, setShowPriorityDrawer] = useState(false);
   const [showOverrideDialog, setShowOverrideDialog] = useState(false);
   const [showRemoveOverrideDialog, setShowRemoveOverrideDialog] = useState(false);
   const [removalReason, setRemovalReason] = useState(
  'Host isolated and brute force contained at 11:15; calculated priority is enough now.'
);
   const [overrideValue, setOverrideValue] = useState('90');
   const [overrideReason, setOverrideReason] = useState(
  'Active SSH brute force on web host; keep at the top until contained.'
);
   const [currentQueuePriority, setCurrentQueuePriority] = useState(90);
   const [currentOverrideReason, setCurrentOverrideReason] = useState(
  'Active SSH brute force on web host'
);
const [overrideError, setOverrideError] = useState('');
   
   const alertId = 'A-10472';
   const [currentAnalyst, setCurrentAnalyst] = useState('analyst_a');
   const [isRoundOpen, setIsRoundOpen] = useState(() => {
    const savedRoundStatus = localStorage.getItem('blindRoundB3');
    return savedRoundStatus === null ? true : savedRoundStatus === 'open';
  });
   const [otherReviews, setOtherReviews] = useState([]);
   
   const originalEveEvent = {
      timestamp: '2017-07-04T09:47:12.000000+0000',
      flow_id: 1739204811573380,
      event_type: 'alert',
      src_ip: '172.16.0.1',
      src_port: 52312,
      dest_ip: '192.168.10.50',
      dest_port: 22,
      proto: 'TCP',
      app_proto: 'ssh',
      alert: {
        signature_id: 2001219,
        signature: 'ET SCAN Potential SSH Scan',
        category: 'Attempted Information Leak',
        severity: 1
      }
    };
   
    useEffect(() => 
{
  try 
{
    const savedReviews = JSON.parse
(
      localStorage.getItem('alertReviews') || '{}'
    );

    const savedReview = savedReviews[alertId]?.[currentAnalyst];
    const reviewsForAlert = savedReviews[alertId] || {};

const visibleOtherReviews = isRoundOpen
  ? []
  : Object.entries(reviewsForAlert)
      .filter(([analyst]) => analyst !== currentAnalyst)
      .map(([analyst, review]) => ({
        ...review,
        analyst
      }));

setOtherReviews(visibleOtherReviews);
    const savedHistory = JSON.parse(
      localStorage.getItem('alertStatusHistory') || '{}'
    );
    
    setStatusHistory(savedHistory[alertId] || []);

    if (savedReview
) {   setSavedReview(null);
      setClassification('');
      setReasonCode('');
      setConfidence('Medium');
      setNotes('');
      setReviewStatus('In Review');
      setSaveMessage('');
      setSavedReview(savedReview);
      setClassification(savedReview.classification || ''
);

      setReasonCode(savedReview.reasonCode || ''
);
      setConfidence(savedReview.confidence || 'Medium'
);
      setNotes(savedReview.notes || ''
);
      setReviewStatus('Reviewed'
);
      setSaveMessage('Previously saved review loaded.'
);
    }
  } 
catch 
{
    setSaveMessage('Unable to load saved review.'
);
  }
}, [currentAnalyst, isRoundOpen]);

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
   
   const handleSaveReview = () => {
     if (!classification) {
       setSaveMessage('Choose a classification first.');
       return false;
     }
   
     if (!reasonCode) {
       setSaveMessage('Select a reason code to save this decision.');
       return false;
     }
   
     if (reasonCode === 'Other' && !notes.trim()) {
       setSaveMessage('Please provide notes when selecting Other.');
       return false;
     }
   
     try {
       const savedReviews = JSON.parse(
         localStorage.getItem('alertReviews') || '{}'
       );

       const existingReview = savedReviews[alertId]?.[currentAnalyst];
       const reviewData = {
         classification,
         reasonCode,
         confidence,
         notes,
         savedAt: new Date().toISOString()
       };
       
       if (!savedReviews[alertId]) {
        savedReviews[alertId] = {};
      }
      
      savedReviews[alertId][currentAnalyst] = reviewData;
   
       localStorage.setItem(
         'alertReviews',
         JSON.stringify(savedReviews)
       );
   
       setSavedReview(reviewData);
       setReviewStatus('Reviewed');
       setSaveMessage('Review saved successfully.');
       if (!existingReview) {
         const historyEntry = {
           id: Date.now(),
           previousStatus: 'In Review',
           newStatus: 'Reviewed',
           changedBy: currentAnalyst,
           changedAt: new Date().toISOString()
         };
       
         const updatedHistory = [historyEntry, ...statusHistory];
       
         const allHistory = JSON.parse(
           localStorage.getItem('alertStatusHistory') || '{}'
         );
       
         allHistory[alertId] = updatedHistory;
       
         localStorage.setItem(
           'alertStatusHistory',
           JSON.stringify(allHistory)
         );
       
         setStatusHistory(updatedHistory);
       }

       return true;

     } catch {
       setSaveMessage('Unable to save review. Please try again.');
     }
   };

   const handleSaveAndNext = () => {
    const saved = handleSaveReview();
  
    if (!saved) return;
  
    setSaveMessage(
      'Review saved successfully. No next alert is available in this demo queue.'
    );
  };

  return (
    <main className="alert-details-page">
    {/* Breadcrumb */}
<div className="alert-breadcrumb">
  <span>Alert Queue</span>
  <span className="breadcrumb-separator">/</span>
  <strong>Alert details</strong>
</div>

      {/* ================= Blind Round Banner ================= */}
      <div className="blind-round-banner">
        <div className="blind-round-title">
          <span>🔒</span>
          <strong>
          Blind round B3 is {isRoundOpen ? 'open' : 'closed'}
          </strong>
        </div>

        <p>
          {isRoundOpen
          ? "Other reviewers' decisions and conflict flags for this round are hidden until the round closes."
          : "This round is closed. Other reviewers' feedback is now visible."
          }
        </p>
      </div>

      {/* ================= Header ================= */}
      <div className="page-header">
         <div className="header-left">
            <div className="header-tags">
              <span className="badge high">Severity 1 – High</span>
              <span className={`badge ${reviewStatus === 'Reviewed' ? 'reviewed' : 'in-review'}`}>
              {reviewStatus}
              </span>
              <span className="alert-id">Alert A-10472</span>
            </div>
            <h1>ET SCAN Potential SSH Scan</h1>
            <p className="header-meta">2017-07-04 09:47:12 · TCP · 172.16.0.1:52312 → 192.168.10.50:22 · batch B3</p>
         </div>
         <div className="header-right">
            <div className="priority-block">
               <span className="priority-label">Queue priority</span>
               <div className="priority-value">
                  <strong>90</strong> <span className="max">/ 100</span>
                  <span className="badge overridden">Overridden</span>
               </div>
               <span className="priority-sub">Calculated 82 · ↑ Rose +14 (v2)</span>
            </div>
            <button className="btn-secondary" onClick={() => setShowPriorityDrawer(true)}>
            Why this priority?
            </button>
            <select className="status-select" value={reviewStatus} disabled onChange={(e) => setReviewStatus(e.target.value)}>
         <option>In Review</option>
         <option>Reviewed</option>
         </select>
         </div>
      </div>

      {/* ================= Tabs ================= */}
      <div className="tabs">
        <button className={activeTab === 'details' ? 'active' : ''} onClick={() => setActiveTab('details')}>Details</button>
        <button className={activeTab === 'original' ? 'active' : ''} onClick={() => setActiveTab('original')}>Raw EVE</button>
        <button className={activeTab === 'status' ? 'active' : ''} onClick={() => setActiveTab('status')}>Status history</button>
        <button className={activeTab === 'priority' ? 'active' : ''} onClick={() => setActiveTab('priority')}>Priority history</button>
      </div>
      
      {activeTab === 'status' && (
             <div className="details-card">
               <h2>Review-status timeline</h2>
               <p className="card-subtitle">Times in SGT (UTC+08:00). Every change is kept. History cannot be edited.</p>
               
               <div className="timeline-container" style={{ marginTop: '24px', borderLeft: '2px solid #e2e8f0', paddingLeft: '24px', position: 'relative' }}>
                 
                 <div style={{ marginBottom: '24px', position: 'relative' }}>
                   <div style={{ position: 'absolute', left: '-31px', top: '2px', width: '12px', height: '12px', borderRadius: '50%', background: '#cbd5e1' }}></div>
                   <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '4px' }}>
                     <strong>2026-12-08 11:05 SGT</strong>
                     <span className="badge unreviewed">Unreviewed</span>
                   </div>
                   <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>Imported · by system</p>
                 </div>

                 <div style={{ marginBottom: '24px', position: 'relative' }}>
                   <div style={{ position: 'absolute', left: '-31px', top: '2px', width: '12px', height: '12px', borderRadius: '50%', background: '#2563eb' }}></div>
                   <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '4px' }}>
                     <strong>2026-12-08 10:05 SGT</strong>
                     <span className="badge in-review">In Review</span>
                   </div>
                   <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>Opened for review · by analyst01</p>
                 </div>

                 <div style={{ marginBottom: '24px', position: 'relative' }}>
                   <div style={{ position: 'absolute', left: '-31px', top: '2px', width: '12px', height: '12px', borderRadius: '50%', background: '#16a34a' }}></div>
                   <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '4px' }}>
                     <strong>2026-12-08 10:12 SGT</strong>
                     <span className="badge reviewed">Reviewed</span>
                   </div>
                   <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>Review saved (Confirmed Threat) · by analyst01</p>
                 </div>

                 <div style={{ marginBottom: '24px', position: 'relative' }}>
                   <div style={{ position: 'absolute', left: '-31px', top: '2px', width: '12px', height: '12px', borderRadius: '50%', background: '#f59e0b' }}></div>
                   <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '4px' }}>
                     <strong>2026-12-08 11:30 SGT</strong>
                     <span className="badge in-review">In Review</span>
                   </div>
                   <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>Reopened by Senior Analyst · by senior01</p>
                 </div>

               </div>
             </div>
           )}

{activeTab === 'priority' && (
  <div className="priority-history-layout">
    <div className="details-card priority-history-card">
      <h2>Priority change history</h2>
      <p className="card-subtitle">
        Newest first · records never change · select a row to open its Why This Priority
      </p>

      <div className="priority-history-table-wrapper">
        <table className="priority-history-table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Event</th>
              <th>Version</th>
              <th>Base</th>
              <th>A_learned</th>
              <th>Calculated</th>
              <th>Change</th>
            </tr>
          </thead>
          <tbody>
            <tr onClick={() => setShowPriorityDrawer(true)}>
              <td>28 Nov 09:40</td>
              <td>
                <strong>Override set by Lead S</strong>
                <small>Active SSH brute force on web host</small>
              </td>
              <td>—</td>
              <td>68</td>
              <td>+14</td>
              <td>82</td>
              <td><span className="priority-change-badge">Queue 90</span></td>
            </tr>
            <tr onClick={() => setShowPriorityDrawer(true)}>
              <td>28 Nov 09:00</td>
              <td>
                <strong>Model v2 activated</strong>
                <small>Leaf 7 · n = 34</small>
              </td>
              <td>v2</td>
              <td>68</td>
              <td>+14</td>
              <td>82</td>
              <td><span className="priority-rose-badge">↑ Rose +14</span></td>
            </tr>
            <tr onClick={() => setShowPriorityDrawer(true)}>
              <td>27 Nov 16:30</td>
              <td>
                <strong>Model v1 activated</strong>
                <small>Low model support (n = 7)</small>
              </td>
              <td>v1</td>
              <td>68</td>
              <td>0</td>
              <td>68</td>
              <td>No change</td>
            </tr>
            <tr onClick={() => setShowPriorityDrawer(true)}>
              <td>27 Nov 14:02</td>
              <td>
                <strong>Imported</strong>
                <small>Baseline score</small>
              </td>
              <td>w3</td>
              <td>68</td>
              <td>—</td>
              <td>68</td>
              <td>—</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h3 className="priority-chart-title">Priority over time</h3>

      <div className="priority-chart-legend">
  <span>
    <i className="legend-blue"></i>
    Calculated priority
  </span>
  <span>
    <i className="legend-purple"></i>
    Queue priority (override)
  </span>
</div>

<div className="priority-chart">
  <div className="priority-chart-labels">
    <span>100</span>
    <span>50</span>
    <span>0</span>
  </div>

  <div className="priority-chart-area">
    <svg
      className="priority-chart-svg"
      viewBox="0 0 400 180"
      preserveAspectRatio="none"
    >
      <polyline
        points="0,57.6 133,57.6 133,32.4 266,32.4 400,32.4"
        className="calculated-step-line"
      />

      <polyline
        points="0,57.6 133,57.6 133,32.4 266,32.4 266,18 400,18"
        className="override-step-line"
      />
    </svg>

    <div className="priority-chart-x-labels">
      <span>Import</span>
      <span>v1</span>
      <span>v2</span>
      <span>Override</span>
    </div>
  </div>
</div>

      <p className="hint-text">
        An override changes only the queue priority; the calculated priority and original severity stay as they were.
      </p>
    </div>

    <div className="priority-history-side">
      <div className="details-card">
        <h2>Current priority values</h2>
        <p className="card-subtitle">Each value is stored separately</p>

        <div className="priority-value-row">
          <span>Original severity</span>
          <strong>1 – High</strong>
        </div>

        <div className="priority-value-row">
          <span>Base score</span>
          <div className="priority-value-bar">
            <div style={{ width: '68%' }} />
          </div>
          <strong>68</strong>
        </div>

        <div className="priority-value-row">
          <span>Calculated (v2)</span>
          <div className="priority-value-bar calculated">
            <div style={{ width: '82%' }} />
          </div>
          <strong>82</strong>
        </div>

        <div className="priority-value-row">
          <span>Queue priority</span>
          <div className="priority-value-bar queue">
            <div style={{ width: '90%' }} />
          </div>
          <strong>90</strong>
        </div>

        <div className="priority-compare">
          <strong>Compare · last two calculated records</strong>
          <p>v1: 68 → v2: 82 · ↑ Rose +14</p>
        </div>
      </div>

      <div className="details-card">
  <h2>Override</h2>
  <p className="card-subtitle">Senior Analyst / SOC Lead only</p>

  <p className="hint-text">
  Current override: {currentQueuePriority}
  </p>

  <button
    className="btn-primary"
    onClick={() => setShowOverrideDialog(true)}
  >
    Set override
  </button>
  <button
  className="btn-remove-override"
  onClick={() => setShowRemoveOverrideDialog(true)}
  >
  Remove override
  </button>

        <div className="override-info">
          <span>Value</span>
          <strong>{currentQueuePriority}</strong>

          <span>Set by</span>
          <strong>Lead S · 28 Nov 09:40</strong>

          <span>Reason</span>
          <strong>{currentOverrideReason}</strong>
        </div>

        <div className="override-notice">
          Only a Senior Analyst / SOC Lead can change it.
          Removing the override restores priority 82.
        </div>
      </div>
    </div>
  </div>
)}

      {activeTab === 'original' && (
  <div className="details-card original-event-card">
    <h2>Original EVE event</h2>
    <p className="card-subtitle">
      Read-only raw event imported from Suricata
    </p>

    <pre className="raw-eve-json">
      {JSON.stringify(originalEveEvent, null, 2)}
    </pre>

    <p className="hint-text">
      Original event is read-only. Analyst reviews do not modify this record.
    </p>
  </div>
)}
      {activeTab === 'details' && (
  <div className="content-split">
        {/* ================= Left Panel ================= */}
        <div className="left-panel">
           
           {/* Card 1: Alert Fields */}
           <div className="details-card">
             <h2>Alert fields</h2>
             <p className="card-subtitle">Parsed from the Suricata EVE record · original values kept</p>
             <div className="fields-grid">
               <div><span>Signature ID</span> <strong>2001219</strong></div>
               <div><span>Source</span> <strong>172.16.0.1:52312</strong></div>
               <div><span>Category</span> <strong>Attempted Information Leak</strong></div>
               <div><span>Source zone</span> <strong>external</strong></div>
               <div><span>Original severity</span> <strong>1 (High)</strong></div>
               <div><span>Destination</span> <strong>192.168.10.50:22</strong></div>
               <div><span>Protocol</span> <strong>TCP · app: ssh</strong></div>
               <div><span>Destination zone</span> <strong>internal-lan</strong></div>
               <div><span>Event time</span> <strong>2017-07-04 09:47:12</strong></div>
               <div><span>Port group</span> <strong>Remote access</strong></div>
               <div><span>Flow ID</span> <strong>1739204811573380</strong></div>
               <div><span>Provenance</span> <strong>Suricata 8.0.x · import #7</strong></div>
             </div>
           </div>

           {/* Card 2: Similar Alerts */}
           <div className="details-card">
             <div className="card-header-flex">
               <div>
                 <h2>Similar alerts</h2>
                 <p className="card-subtitle">Same signature ID + source zone + protocol · previous 7 days of event time only</p>
               </div>
               <button className="btn-secondary mini">7 days ▼</button>
             </div>
             
             <div className="chips-row">
                <span className="chip">Signature ID 2001219</span>
                <span className="chip">Source zone: external</span>
                <span className="chip">Protocol: TCP</span>
                <a href="#view" className="link-right">View 18 alerts →</a>
             </div>

             

             <div className="similar-stats">
  <div className="similar-stat total">
    <strong>18</strong>
    <span>Matches</span>
  </div>

  <div className="similar-stat confirmed">
    <strong>11</strong>
    <span>Confirmed Threat</span>
  </div>

  <div className="similar-stat false-positive">
    <strong>4</strong>
    <span>False Positive</span>
  </div>

  <div className="similar-stat unresolved">
    <strong>3</strong>
    <span>Unresolved</span>
  </div>
</div>


<div className="similar-insights">
  <div className="common-reason">
    <span>Common reason</span>
    <strong>Confirmed malicious</strong>
    <p>Most common reason among resolved similar alerts.</p>
  </div>

  <div className="minority-alerts">
    <span>Minority alerts</span>
    <strong>4 False Positive</strong>
    <p>Some similar alerts were classified differently.</p>
    <a href="#minority">View 4 minority alerts →</a>
  </div>
</div>

<p className="similar-text">
  Counts appear once 5 resolved matches exist.
  Open-round decisions are not counted.
  <br /><br />

  {isRoundOpen ? (
    <>
      🔒 Other reviewers' feedback on this alert is hidden.
      <br />
      Visible to you again when round B3 closes.
      Your own earlier decisions stay visible.
    </>
  ) : (
    <>
      🔓 Blind round B3 is closed.
      <br />
      Other reviewers' feedback is now visible.
      Your own earlier decisions stay visible.
    </>
  )}
</p>
           </div>
        </div>

        {/* ================= Right Panel (Review Form) ================= */}
        <div className="right-panel">
        <div className="review-header">
  <h2>Your review</h2>

  <select
    value={currentAnalyst}
    onChange={(e) => setCurrentAnalyst(e.target.value)}
  >
    <option value="analyst_a">Analyst A</option>
    <option value="analyst_b">Analyst B</option>
  </select>

  <span className="round-lock">
  {isRoundOpen ? '🔒 Blind round B3 · Open' : '🔓 Blind round B3 · Closed'}
</span>

<button
  type="button"
  className="btn-secondary"
  onClick={() => {
    const nextStatus = !isRoundOpen;
    setIsRoundOpen(nextStatus);
    localStorage.setItem(
      'blindRoundB3',
      nextStatus ? 'open' : 'closed'
    );
  }}
>
  {isRoundOpen ? 'Close round' : 'Reopen round'}
</button>
</div>
          <p className="card-subtitle">Saved without leaving this page</p>
          
          <div className="review-form">
            <label>Classification *</label>
            <div className="radio-card-group">
               
               {/* Confirmed Threat */}
               <div className={`radio-card ${classification === 'confirmed' ? 'active' : ''}`} onClick={() => {
                  setClassification('confirmed');
                  setReasonCode('');
                  }}>
                  <div className="radio-content">
                     <input type="radio" checked={classification === 'confirmed'} readOnly />
                     <div>
                        <strong>Confirmed Threat</strong>
                        <span>Real malicious or policy-violating activity</span>
                     </div>
                  </div>
                  <span className="dot red"></span>
               </div>

               {/* False Positive */}
               <div className={`radio-card ${classification === 'false-positive' ? 'active' : ''}`} onClick={() => {
                  setClassification('false-positive');
                  setReasonCode('');
                  }}>
                  <div className="radio-content">
                     <input type="radio" checked={classification === 'false-positive'} readOnly />
                     <div>
                        <strong>False Positive</strong>
                        <span>Benign — scanner, admin tool or authorised test</span>
                     </div>
                  </div>
                  <span className="dot green"></span>
               </div>

               {/* Needs Investigation */}
               <div className={`radio-card ${classification === 'needs-investigation' ? 'active' : ''}`} onClick={() => {
                  setClassification('needs-investigation');
                  setReasonCode('');
                  }}>
                  <div className="radio-content">
                     <input type="radio" checked={classification === 'needs-investigation'} readOnly />
                     <div>
                        <strong>Needs Investigation</strong>
                        <span>Not enough context to decide yet</span>
                     </div>
                  </div>
                  <span className="dot orange"></span>
               </div>

            </div>

            <label>Reason code *</label>
            <select
  className="form-select"
  value={reasonCode}
  onChange={(e) => setReasonCode(e.target.value)}
>
  <option value="">Select a reason code</option>

  {(reasonOptions[classification] || []).map((reason) => (
    <option key={reason} value={reason}>
      {reason}
    </option>
  ))}
</select>
            <p className="hint-text">Codes for Confirmed Threat + "Other"</p>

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
            <p className="hint-text">Your own judgement — not a model probability.</p>

            <label>Notes</label>
            <textarea
            className="form-textarea"
            placeholder="Add investigation notes..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            />

            <div className="form-actions">
            <button
            type="button"
            className="btn-primary"
            onClick={handleSaveAndNext}
            >
            Save & next
            </button>

            <button
            type="button"
            className="btn-secondary"
            onClick={handleSaveReview}
            >
            Save
            </button>

            <button
  type="button"
  className="btn-text"
  onClick={() => {
    setClassification(savedReview?.classification || '');
    setReasonCode(savedReview?.reasonCode || '');
    setConfidence(savedReview?.confidence || 'Medium');
    setNotes(savedReview?.notes || '');
    setSaveMessage('');
  }}
>
  Cancel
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

{!isRoundOpen && otherReviews.length > 0 && (
  <div className="details-card">
    <h3>Other reviewers' feedback</h3>

    {otherReviews.map((review) => (
      <div key={review.analyst} className="saved-review-content">
        <h4>{review.analyst}</h4>

        <p>
          <strong>Classification:</strong> {review.classification}
        </p>

        <p>
          <strong>Reason code:</strong> {review.reasonCode}
        </p>

        <p>
          <strong>Confidence:</strong> {review.confidence}
        </p>

        <p>
          <strong>Notes:</strong> {review.notes || 'No notes provided'}
        </p>
      </div>
    ))}
  </div>
)}
            <p className="hint-text" style={{ marginTop: '16px' }}>Keys: 1 / 2 / 3 classify · Ctrl+S save · Ctrl+Enter save & next</p>
          </div>
        </div>
      </div>
      )}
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
                <h2>Why this priority?</h2>
                <p>
                  Alert A-10472 · ET SCAN Potential SSH Scan · original severity 1
                </p>
              </div>

              <button
                className="drawer-close-btn"
                onClick={() => setShowPriorityDrawer(false)}
              >
                ×
              </button>
            </div>

            <div className="priority-score-summary">
              <div>
                <span>Base score</span>
                <strong>68</strong>
              </div>
              <div>
                <span>+ A_learned</span>
                <strong>+14</strong>
              </div>
              <div>
                <span>= Raw score</span>
                <strong>82</strong>
              </div>
              <div>
                <span>Priority (0–100)</span>
                <strong className="calculated-score">82</strong>
                <small>calculated</small>
              </div>
            </div>

            <h3>Baseline factors · weights w3</h3>

            <table className="priority-factors-table">
              <thead>
                <tr>
                  <th>Factor</th>
                  <th>Input</th>
                  <th>Score</th>
                  <th>Weight</th>
                  <th>Points</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Severity</td>
                  <td>1 (High)</td>
                  <td>100</td>
                  <td>0.60</td>
                  <td>60.0</td>
                </tr>
                <tr>
                  <td>Category</td>
                  <td>Attempted Information Leak</td>
                  <td>20</td>
                  <td>0.25</td>
                  <td>5.0</td>
                </tr>
                <tr>
                  <td>Recurrence</td>
                  <td>14 alerts in the last hour</td>
                  <td>20</td>
                  <td>0.15</td>
                  <td>3.0</td>
                </tr>
              </tbody>
            </table>

            <h3>Model contribution · v2 (checkpoint after B2)</h3>

            <div className="model-path">
              <span>port group = remote access</span>
              →
              <span>source zone = external</span>
              →
              <span>recurrence ≥ 10</span>
              →
              <strong>leaf 7</strong>
            </div>

            <div className="model-details">
              <p>Leaf support <strong>n = 34 training examples (≥ 10, so adjustment applies)</strong></p>
              <p>Model estimate <strong>0.85</strong></p>
              <p>A_learned <strong>20 × (2 × 0.85 − 1) = +14 (bounded to ±20)</strong></p>
              <p>Snapshot <strong>236 eligible labels · cutoff 28 Nov 2026 08:00</strong></p>
            </div>

            <h3>Checks</h3>

            <div className="priority-checks">
              <p>Baseline fallback <strong>Not active</strong></p>
              <p>Low model support <strong>No (n = 34)</strong></p>
              <p>Severity-1 protection <strong>Not triggered — adjustment is positive</strong></p>
              <p>Clipping <strong>Not needed</strong></p>
              <p>Manual override <strong>Queue priority 90 · set by Lead S · kept separate</strong></p>
            </div>

            <p className="override-reason">
              Override reason: “Active SSH brute force on web host”
            </p>

            <div className="priority-before-after">
              <span>Before → after</span>
              <strong>v1: 68 (low model support, no adjustment) → v2: 82</strong>
              <span>↑ Rose +14</span>
            </div>

            <p className="historical-feedback">
              Historical feedback: similar alerts 11 Confirmed Threat ·
              4 False Positive (of 18).
            </p>
          </div>
        </div>
      )}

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
        A manual override changes queue priority only.
        Calculated priority and original severity are not changed.
      </p>

      <div className="override-current-values">
        <span>Original severity</span>
        <strong>1 – High</strong>
        <span>Base score</span>
        <strong>68</strong>
        <span>Calculated (v2)</span>
        <strong>82</strong>
      </div>

      <label htmlFor="overrideValue">New queue priority (0–100)</label>
      <input
        id="overrideValue"
        type="number"
        min="0"
        max="100"
        value={overrideValue}
        onChange={(e) => setOverrideValue(e.target.value)}
      />

      <label htmlFor="overrideReason">Reason (required)</label>
      <textarea
        id="overrideReason"
        rows="4"
        value={overrideReason}
        onChange={(e) => setOverrideReason(e.target.value)}
        placeholder="Explain why this priority override is needed..."
      />

      {overrideError && (
        <p className="override-error">{overrideError}</p>
      )}

      <div className="override-dialog-notes">
        <p>• Queue position only changes.</p>
        <p>• Evaluation ignores manual overrides.</p>
        <p>• Removing override restores priority 82.</p>
      </div>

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
              setOverrideError('Enter a valid priority between 0 and 100.');
              return;
            }

            if (!overrideReason.trim()) {
              setOverrideError('Please provide a reason for the override.');
              return;
            }

            setCurrentQueuePriority(value);
            setCurrentOverrideReason(overrideReason.trim());
            setShowOverrideDialog(false);
            setOverrideError('');
          }}
        >
          Set override
        </button>
      </div>
    </div>
  </div>
)}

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
        <h2>Remove priority override</h2>
        <button
          onClick={() => setShowRemoveOverrideDialog(false)}
        >
          ×
        </button>
      </div>

      <p className="card-subtitle">
        Alert A-10472 · ET SCAN Potential SSH Scan
      </p>

      <div className="remove-override-values">
        <div>
          <span>Queue priority now</span>
          <strong>{currentQueuePriority}</strong>
          <small>override</small>
        </div>

        <div>
          <span>After removal</span>
          <strong>82</strong>
          <small>calculated · v2</small>
        </div>

        <div>
          <span>Original severity</span>
          <strong>1 (High)</strong>
          <small>unchanged</small>
        </div>
      </div>

      <label htmlFor="removalReason">
        Reason for removal *
      </label>

      <textarea
        id="removalReason"
        rows="3"
        value={removalReason}
        onChange={(e) => setRemovalReason(e.target.value)}
        placeholder="Explain why this override is being removed..."
      />

      <div className="remove-override-notes">
        <p>✓ The alert returns to its latest calculated priority, 82.</p>
        <p>✓ Logged as "manual override removed" with your name, time and reason.</p>
        <p>✓ The original override record stays in the priority history.</p>
        <p>✓ Analysts see the new position after they select Refresh.</p>
      </div>

      <div className="override-dialog-actions">
        <button
          className="btn-secondary"
          onClick={() => setShowRemoveOverrideDialog(false)}
        >
          Cancel
        </button>

        <button
          className="btn-danger"
          onClick={() => {
            if (!removalReason.trim()) {
              return;
            }

            setCurrentQueuePriority(82);
            setCurrentOverrideReason('');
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