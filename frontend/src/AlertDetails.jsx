import { useState } from 'react';
import './AlertDetails.css';

export default function AlertDetails() {
  // Tab state
  const [activeTab, setActiveTab] = useState('details'); // 'details' | 'original' | 'status' | 'priority'
  
  // Modal states
  const [showWhyPriority, setShowWhyPriority] = useState(false);
  const [showOverrideDialog, setShowOverrideDialog] = useState(false);
  const [showRemoveDialog, setShowRemoveDialog] = useState(false);

  // Review Form states
  const [classification, setClassification] = useState(''); // 'confirmed', 'false-positive', 'needs-investigation'
  const [reasonCode, setReasonCode] = useState('');
  const [notes, setNotes] = useState('');
  const [reviewStatus, setReviewStatus] = useState('Reviewed');

  // Form validation logic (mimicking Figure 2 & 4)
  const isNoteRequired = classification === 'false-positive' && reasonCode === 'other';
  const hasValidationError = isNoteRequired && !notes.trim();

  return (
    <main className="alert-details-page">
      {/* Top Header Section */}
      <div className="page-header">
         <div>
            <span className="badge high">Severity 1 – High</span>
            <span className="badge reviewed">{reviewStatus}</span>
            <h1>ET SCAN Potential SSH Scan</h1>
            <p>2017-07-04 09:47:12 · TCP · 172.16.0.1:52312 → 192.168.10.50:22 · batch B3</p>
         </div>
         <div>
            <button onClick={() => setShowWhyPriority(true)}>Why this priority?</button>
            <select 
               value={reviewStatus} 
               onChange={(e) => setReviewStatus(e.target.value)}
               className="status-select"
            >
               <option value="Unreviewed">Unreviewed</option>
               <option value="In Review">In Review</option>
               <option value="Reviewed">Reviewed</option>
            </select>
         </div>
      </div>

      {/* Tab Navigation */}
      <div className="tabs">
        <button className={activeTab === 'details' ? 'active' : ''} onClick={() => setActiveTab('details')}>Details</button>
        <button className={activeTab === 'original' ? 'active' : ''} onClick={() => setActiveTab('original')}>Original event</button>
        <button className={activeTab === 'status' ? 'active' : ''} onClick={() => setActiveTab('status')}>Status history</button>
        <button className={activeTab === 'priority' ? 'active' : ''} onClick={() => setActiveTab('priority')}>Priority history</button>
      </div>

      <div className="content-split">
        {/* --- LEFT PANEL --- */}
        <div className="left-panel">
           {/* Tab 1: Details */}
           {activeTab === 'details' && (
  <div className="details-card">
    <h2>Alert fields</h2>
    <p style={{color: '#64748b', fontSize: '13px'}}>Parsed from the Suricata EVE record · original values kept</p>
    <div className="fields-grid">
      <div><span>Signature ID</span> <strong>2001219</strong></div>
      <div><span>Source</span> <strong>172.16.0.1:52312</strong></div>
      <div><span>Category</span> <strong>Attempted Information Leak</strong></div>
      <div><span>Destination</span> <strong>192.168.10.50:22</strong></div>
      <div><span>Original severity</span> <strong>1 (High)</strong></div>
      <div><span>Source zone</span> <strong>external</strong></div>
      <div><span>Protocol</span> <strong>TCP · app: ssh</strong></div>
      <div><span>Destination zone</span> <strong>internal-lan</strong></div>
      <div><span>Event time</span> <strong>2017-07-04 08:58:31</strong></div>
      <div><span>Port group</span> <strong>Remote access</strong></div>
    </div>
  </div>
)}

           {/* Tab 2: Original Event */}
           {activeTab === 'original' && (
             <div className="details-card">
               <div className="card-header-flex">
                 <h2>Original event (EVE JSON)</h2>
                 <button className="secondary-button">Copy</button>
               </div>
               <pre className="code-block">
{`{ "timestamp": "2017-07-04T09:47:12.418+0000",
  "flow_id": 1739204811573380, "event_type": "alert",
  "src_ip": "172.16.0.1", "src_port": 52312,
  "dest_ip": "192.168.10.50", "dest_port": 22, "proto": "TCP" }`}
               </pre>
             </div>
           )}

           {/* Tab 3: Status History */}
           {activeTab === 'status' && (
             <div className="details-card">
               <h2>Review status history</h2>
               <table className="status-table">
                 <thead>
                   <tr><th>Time</th><th>Event</th><th>Previous</th><th>New status</th><th>By</th></tr>
                 </thead>
                 <tbody>
                   <tr>
                     <td>28 Nov 15:20</td><td>Review saved</td>
                     <td><span className="badge in-review">In Review</span></td>
                     <td><span className="badge reviewed">Reviewed</span></td><td>Analyst A</td>
                   </tr>
                 </tbody>
               </table>
             </div>
           )}

           {/* Tab 4: Priority History */}
           {activeTab === 'priority' && (
             <div className="details-card">
               <h2>Priority change history</h2>
               <p>Priority chart placeholder...</p>
               <button className="primary-button" onClick={() => setShowOverrideDialog(true)}>Set override</button>
               <button className="secondary-button" onClick={() => setShowRemoveDialog(true)} style={{ marginLeft: '10px' }}>Remove override</button>
             </div>
           )}
        </div>

        {/* --- RIGHT PANEL (Review Form) --- */}
        <div className="right-panel">
          <h2>Your review</h2>
          
          <div className="review-form">
            <label>Classification *</label>
            <div className="radio-group">
               <label><input type="radio" name="class" value="confirmed" checked={classification === 'confirmed'} onChange={() => setClassification('confirmed')} /> Confirmed Threat</label>
               <label><input type="radio" name="class" value="false-positive" checked={classification === 'false-positive'} onChange={() => setClassification('false-positive')} /> False Positive</label>
               <label><input type="radio" name="class" value="needs-investigation" checked={classification === 'needs-investigation'} onChange={() => setClassification('needs-investigation')} /> Needs Investigation</label>
            </div>

            <label>Reason code *</label>
            <select value={reasonCode} onChange={(e) => setReasonCode(e.target.value)}>
              <option value="">Select a reason...</option>
              <option value="other">Other</option>
              <option value="malicious">Confirmed malicious</option>
            </select>

            <label>Analyst confidence</label>
            <div className="confidence-toggle">
               <button>Low</button><button className="active">Medium</button><button>High</button>
            </div>

            <label>Notes {isNoteRequired && <span style={{color: 'red'}}>*</span>}</label>
            <textarea 
               placeholder="Add investigation notes..." 
               value={notes} 
               onChange={(e) => setNotes(e.target.value)}
               className={hasValidationError ? 'input-error' : ''}
            />
            {hasValidationError && <p className="error-text">A note is required when the reason code is "Other".</p>}

            <div className="form-actions">
               <button className="primary-button" disabled={hasValidationError}>Save & next</button>
               <button className="secondary-button">Save</button>
               <button className="text-button">Cancel</button>
            </div>
          </div>
        </div>
      </div>

      {/* --- MODALS & DRAWERS --- */}
      
      {/* Why this priority Drawer */}
      {showWhyPriority && (
        <div className="modal-backdrop">
           <div className="modal drawer-right">
             <div className="modal-header">
                <h2>Why this priority?</h2>
                <button onClick={() => setShowWhyPriority(false)}>✕</button>
             </div>
             <p>Base score 68 + A_learned 14 = Calculated 82</p>
             {/* Fill in more details here based on Figure 5 */}
           </div>
        </div>
      )}

      {/* Set Override Dialog */}
      {showOverrideDialog && (
        <div className="modal-backdrop">
           <div className="modal">
             <h2>Set priority override</h2>
             <label>Priority value (0-100) *</label>
             <input type="number" defaultValue="90" />
             <label>Reason *</label>
             <textarea placeholder="Reason for override..."></textarea>
             <div className="form-actions">
                <button className="secondary-button" onClick={() => setShowOverrideDialog(false)}>Cancel</button>
                <button className="primary-button" onClick={() => setShowOverrideDialog(false)}>Set override</button>
             </div>
           </div>
        </div>
      )}

      {/* Remove Override Dialog */}
      {showRemoveDialog && (
        <div className="modal-backdrop">
           <div className="modal">
             <h2>Remove priority override</h2>
             <label>Reason for removal *</label>
             <textarea placeholder="Reason..."></textarea>
             <div className="form-actions">
                <button className="secondary-button" onClick={() => setShowRemoveDialog(false)}>Cancel</button>
                <button className="danger-button" onClick={() => setShowRemoveDialog(false)}>Remove override</button>
             </div>
           </div>
        </div>
      )}

    </main>
  );
}