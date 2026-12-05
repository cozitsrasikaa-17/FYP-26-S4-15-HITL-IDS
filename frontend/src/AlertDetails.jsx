import { useState } from 'react';
import {
  ArrowLeft,
  Clock,
  ShieldAlert,
  Save,
  ChevronDown
} from 'lucide-react';
import './AlertDetails.css';

function AlertDetails({ alert, onBack, onSave }) {
  const [activeTab, setActiveTab] = useState('Details');
  const [classification, setClassification] = useState('');
  const [reason, setReason] = useState('');
  const [confidence, setConfidence] = useState('Medium');
  const [notes, setNotes] = useState('');

  const currentAlert = alert || {
    id: 'A-10472',
    priority: 90,
    severity: '1 – High',
    signature: 'ET SCAN Potential SSH Scan',
    source: '172.16.0.1',
    destination: '192.168.10.50:22',
    time: '09:47:12',
    date: '04 Jul 2017',
    status: 'In Review'
  };

  const tabs = [
    'Details',
    'Original Event',
    'Status History',
    'Priority History',
    'Alert Fields',
    'Similar Alerts'
  ];

  
const handleSave = () => {
    const review = {
      alertId: currentAlert.id,
      classification,
      reason,
      confidence,
      notes,
      savedAt: new Date().toISOString()
    };
  
    const existingReviews = JSON.parse(
      localStorage.getItem('alertReviews') || '{}'
    );
  
    existingReviews[currentAlert.id] = review;
  
    localStorage.setItem(
      'alertReviews',
      JSON.stringify(existingReviews)
    );
  
    if (onSave) {
      onSave(review);
    }
  
    window.alert('Review saved successfully!');
  };
  

  return (
    <div className="alert-details-page">
      <button className="back-button" onClick={onBack}>
        <ArrowLeft size={16} />
        Back to Alert Queue
      </button>

      <div className="alert-details-heading">
        <div>
          <h1>Alert Details & Review</h1>
          <p>Review alert information and submit your analyst feedback.</p>
        </div>
        <span className="alert-id-badge">{currentAlert.id}</span>
      </div>

      <section className="alert-summary-card">
        <div className="alert-summary-top">
          <div>
            <span className="section-label">ALERT SUMMARY</span>
            <h2>{currentAlert.signature}</h2>
          </div>
          <span className="severity-badge">
            {currentAlert.severity}
          </span>
        </div>

        <div className="alert-summary-grid">
          <div>
            <span>Alert ID</span>
            <strong>{currentAlert.id}</strong>
          </div>
          <div>
            <span>Review Status</span>
            <strong>{currentAlert.status}</strong>
          </div>
          <div>
            <span>Event Time</span>
            <strong>{currentAlert.date} · {currentAlert.time}</strong>
          </div>
          <div>
            <span>Queue Priority</span>
            <strong>{currentAlert.priority}</strong>
          </div>
          <div>
            <span>Source IP</span>
            <strong>{currentAlert.source}</strong>
          </div>
          <div>
            <span>Destination</span>
            <strong>{currentAlert.destination}</strong>
          </div>
        </div>
      </section>

      <div className="alert-details-layout">
        <section className="alert-information-card">
          <div className="alert-tabs">
            {tabs.map(tab => (
              <button
                key={tab}
                className={activeTab === tab ? 'active' : ''}
                onClick={() => setActiveTab(tab)}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="alert-tab-content">
            {activeTab === 'Details' && (
              <>
                <h3>Alert Information</h3>
                <div className="detail-row">
                  <span>Signature</span>
                  <strong>{currentAlert.signature}</strong>
                </div>
                <div className="detail-row">
                  <span>Source Address</span>
                  <strong>{currentAlert.source}</strong>
                </div>
                <div className="detail-row">
                  <span>Destination Address</span>
                  <strong>{currentAlert.destination}</strong>
                </div>
                <div className="detail-row">
                  <span>Severity</span>
                  <strong>{currentAlert.severity}</strong>
                </div>
                <div className="detail-row">
                  <span>Event Date</span>
                  <strong>{currentAlert.date}</strong>
                </div>
              </>
            )}

            {activeTab === 'Original Event' && (
              <>
                <h3>Original Event</h3>
                <p>Original event information will be displayed here.</p>
              </>
            )}

            {activeTab === 'Status History' && (
              <>
                <h3>Status History</h3>
                <p>No additional status history available in this demo.</p>
              </>
            )}

            {activeTab === 'Priority History' && (
              <>
                <h3>Priority History</h3>
                <p>Priority changes will be displayed here.</p>
              </>
            )}

            {activeTab === 'Alert Fields' && (
              <>
                <h3>Alert Fields</h3>
                <p>Additional alert fields will be displayed here.</p>
              </>
            )}

            {activeTab === 'Similar Alerts' && (
              <>
                <h3>Similar Alerts</h3>
                <p>Related alerts will be displayed here.</p>
              </>
            )}
          </div>
        </section>

        <section className="alert-review-card">
          <div className="review-heading">
            <div>
              <span className="section-label">ANALYST FEEDBACK</span>
              <h2>Your Review</h2>
            </div>
            <ShieldAlert size={22} />
          </div>

          <label>Classification</label>
          <select
            value={classification}
            onChange={e => setClassification(e.target.value)}
          >
            <option value="">Select classification</option>
            <option value="True Positive">True Positive</option>
            <option value="False Positive">False Positive</option>
            <option value="Benign">Benign</option>
            <option value="Needs Investigation">Needs Investigation</option>
          </select>

          <label>Reason Code</label>
          <select
            value={reason}
            onChange={e => setReason(e.target.value)}
          >
            <option value="">Select reason</option>
            <option value="Confirmed malicious activity">Confirmed malicious activity</option>
            <option value="Expected network activity">Expected network activity</option>
            <option value="Insufficient evidence">Insufficient evidence</option>
            <option value="Other">Other</option>
          </select>

          <label>Analyst Confidence</label>
          <select
            value={confidence}
            onChange={e => setConfidence(e.target.value)}
          >
            <option value="Low">Low</option>
            <option value="Medium">Medium</option>
            <option value="High">High</option>
          </select>

          <label>Review Notes</label>
          <textarea
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Enter your review notes..."
            rows={5}
          />

          <div className="review-actions">
            <button className="save-next-button" onClick={handleSave}>
              <Save size={16} />
              Save Review
            </button>
            <button className="cancel-review-button" onClick={onBack}>
              Cancel
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

export default AlertDetails;
