// Alert Details (wireframes 17–20, 22–23, 26–27): Details with the review panel, Raw EVE, Status History and
// Priority History tabs. IDS fields and the raw record are read-only (A-IN-05); each panel fails on its own.
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Area, CartesianGrid, ComposedChart, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, formatClock, formatDayShort, formatTime, HIGH_PRIORITY, useApi } from './api.js';
import { Modal, SidePanel } from './WorkspaceUI.jsx';
import { StateBox, StatusPill, ThresholdKey } from './WireframeUI.jsx';
import './AlertDetails.css';

// Reason codes per classification (B-CL-02). The API enforces the same list.
const REASONS = {
  'Confirmed Threat': ['Confirmed malicious', 'Policy violation', 'Other'],
  'False Positive': ['Known scanner', 'Internal admin tool', 'Authorised test', 'Other'],
  'Needs Investigation': ['Insufficient context', 'Other'],
};
const CLASSES = [
  ['Confirmed Threat', 'Real malicious or policy-violating activity'],
  ['False Positive', 'Benign — scanner, admin tool or authorised test'],
  ['Needs Investigation', 'Not enough context to decide yet'],
];
const SEVERITY = { 1: 'High', 2: 'Medium', 3: 'Low' };  // PUM 3.5.1
const TABS = [['details', 'Details'], ['raw', 'Raw EVE'], ['status', 'Status History'], ['priority', 'Priority History']];
const emptyForm = { classification: '', reason_code: '', notes: '', confidence: '', adjudicate: false };
const endpoint = (ip, port) => (port == null ? ip : `${ip.includes(':') ? `[${ip}]` : ip}:${port}`);
const utc = iso => formatTime(iso, { timeZone: 'UTC' });
const utcSeconds = iso => formatTime(iso, { timeZone: 'UTC', seconds: true });
// Event names as in wireframe 27 ("Imported and scored", "Model v3 activated"), sentence case.
const eventName = row => {
  const text = row.event === 'Imported' ? 'Imported and scored' : row.event;
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const scoreTone = value => (value >= HIGH_PRIORITY ? 'high' : 'low');  // red from 70 up, blue below (wireframes 10, 14, 23)
const signed = value => (value > 0 ? `+${value}` : `${value}`);

export default function AlertDetails({ role }) {
  const { alertId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const backTo = location.state?.from ?? '/queue';
  const [tab, setTab] = useState('details');
  const [showWhy, setShowWhy] = useState(false);

  const detail = useApi(`/alerts/${alertId}`); // remounted per alert (key), so keeping data only spans reloads
  const feedback = useApi(`/alerts/${alertId}/feedback`);
  const similar = useApi(tab === 'details' ? `/alerts/${alertId}/similar` : null);
  const activity = useApi(tab === 'details' ? `/alerts/${alertId}/source-activity` : null);
  const raw = useApi(tab === 'raw' ? `/alerts/${alertId}/raw` : null);
  const statusHistory = useApi(tab === 'status' ? `/alerts/${alertId}/status-history` : null, { keep: false });
  const priorityHistory = useApi(tab === 'priority' ? `/alerts/${alertId}/priority-history` : null);

  const alert = detail.data;
  // Another reviewer may change the shared status while this page is open (e.g. mark it Reviewed). Reload when
  // the window is back in focus, so the status pill and the review form never show an old status.
  const { reload: reloadDetail } = detail;
  const { reload: reloadFeedback } = feedback;
  useEffect(() => {
    const onFocus = () => { if (document.visibilityState === 'visible') { reloadDetail(); reloadFeedback(); } };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => { window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onFocus); };
  }, [reloadDetail, reloadFeedback]);
  const back = () => navigate(backTo, { state: { selected: Number(alertId) } });

  if (detail.error) {
    const missing = detail.error.code === 'alert_not_found';
    return <main className="wf-page ad-page">
      <h1>Alert Details</h1>
      <StateBox title={missing ? `Alert #${alertId} is not available` : 'Could not load this alert'} onRetry={missing ? undefined : detail.reload} tall>
        {detail.error.message} <button type="button" className="wf-link-button" onClick={back}>Back to queue</button>
      </StateBox>
    </main>;
  }
  if (!alert) return <main className="wf-page ad-page"><h1>Alert Details</h1><StateBox title="Loading alert…" /></main>;

  function refresh() {
    detail.reload();
    feedback.reload();
    statusHistory.reload();
  }

  return (
    <main className="wf-page ad-page">
      <h1>Alert Details</h1>
      <div className="ad-title-row">
        <h2>Alert {alert.ref} · {alert.signature}</h2>
        <span className="wf-spacer" />
        {alert.conflicting && <span className="wf-status ad-conflicting">Conflicting</span>}
        <StatusPill status={alert.review_status} />
        <Link className="wf-button ad-back" to={backTo} state={{ selected: alert.id }}>‹ Back to queue</Link>
      </div>
      {/* Wireframe 23: one info line under the title. In a numbered round decisions stay hidden until it closes (B-SF-03, PUM 3.4.3). */}
      {feedback.data?.blind && <p className="wf-info ad-blind" role="status"><span aria-hidden="true">ⓘ</span><span>{alert.double_review
        ? `Blind review: another reviewer is also reviewing ${alert.ref}. Their decision and any conflict flag stay hidden until round ${feedback.data.blind.round} closes.`
        : `Blind round ${feedback.data.blind.round} is open: other reviewers' decisions on this alert stay hidden until it closes.`}</span></p>}
      {feedback.data && !alert.round && !alert.holdout && <p className="wf-info ad-blind ad-live" role="status"><span aria-hidden="true">ⓘ</span>
        <span>Live review: this alert is not in a review round, so other reviewers see your decision right away.</span></p>}

      <div className="ad-tabs" role="tablist" aria-label="Alert sections">
        {TABS.map(([id, label]) => (
          <button type="button" role="tab" key={id} aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      {tab === 'details' && (
        <div className="ad-split">
          <div className="ad-column">
            <IdsFields alert={alert} />
            <SourceActivity state={activity} />
            <SimilarAlerts state={similar} />
          </div>
          <div className="ad-column">
            <PriorityCard alert={alert} role={role} onWhy={() => setShowWhy(true)} onChanged={refresh} />
            <ReviewPanel alert={alert} feedback={feedback} role={role} onSaved={refresh} />
            <FeedbackList feedback={feedback} />
          </div>
        </div>
      )}
      {tab === 'raw' && <RawEve state={raw} />}
      {tab === 'status' && <StatusTimeline state={statusHistory} />}
      {tab === 'priority' && <PriorityHistory state={priorityHistory} role={role} onChanged={refresh} alert={alert} onWhy={() => setShowWhy(true)} />}

      {showWhy && <WhyThisPriority alert={alert} similar={similar.data} close={() => setShowWhy(false)} />}
    </main>
  );
}

function IdsFields({ alert }) {
  const rows = [
    ['Signature ID', `${alert.signature_id} · ${alert.signature}`],
    ['Severity / category', `${alert.severity} (${SEVERITY[alert.severity]}) · ${alert.category}`],
    ['Source', `${endpoint(alert.src_ip, alert.src_port)} (${alert.src_zone})`],
    ['Destination', `${endpoint(alert.dest_ip, alert.dest_port)} (${alert.dest_zone})`],
    ['Protocol / time', `${alert.protocol}${alert.app_proto ? ` (${alert.app_proto})` : ''} · ${utcSeconds(alert.event_time)}`],
  ];
  const p = alert.provenance;
  return (
    <section className="wf-card">
      <h2>Original IDS fields (read-only)</h2>
      <dl className="ad-fields">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <p className="wf-muted ad-provenance">
        Flow ID {alert.flow_id ?? '—'} · import #{p.import_id} ({p.file_name}) · zone map {p.zone_map_version}
        {alert.batch ? ` · batch ${alert.batch}` : ''}{alert.round ? ` · round ${alert.round.label} (${alert.round.status})` : ''}
        {' · '}file SHA-256 <span title={p.sha256}>{p.sha256.slice(0, 12)}…</span>
      </p>
    </section>
  );
}

function SourceActivity({ state }) {
  const { data, error, reload } = state;
  const day = data && new Date(`${data.day}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return (
    <section className="wf-card">
      <h2>Alerts from {data?.src_ip ?? 'this source'}{day ? ` · ${day} (UTC)` : ''}</h2>
      {error ? <StateBox title="Could not load source activity" onRetry={reload} />
        : !data ? <p className="wf-muted">Loading…</p>
        : <>
          <ThresholdKey>Burst threshold: {data.threshold} alerts/hour from this address (median + 3×MAD)</ThresholdKey>
          <div style={{ height: 170 }}>
            <ResponsiveContainer>
              <ComposedChart data={data.hours} margin={{ top: 18, right: 12, bottom: 0, left: -20 }}>
                <CartesianGrid vertical={false} strokeDasharray="4 4" stroke="#d6dadf" />
                <XAxis dataKey="hour" tickFormatter={h => `${String(h).padStart(2, '0')}:00`} interval={3} tickLine={false} fontSize={11} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} />
                <Tooltip labelFormatter={h => `${String(h).padStart(2, '0')}:00–${String(h).padStart(2, '0')}:59 UTC`} formatter={value => [value, 'Alerts']} />
                <Area dataKey="count" stroke="#3b6ea8" strokeWidth={2} fill="#dbe4ef" isAnimationActive={false} />
                <ReferenceLine y={data.threshold} stroke="#c0392b" strokeDasharray="5 4" />
                <ReferenceLine x={data.hour_of_alert} stroke="#94a3b8" strokeDasharray="2 3" />
                {data.hours.filter(h => h.burst).map(h => <ReferenceDot key={h.hour} x={h.hour} y={h.count} r={7} fill="#fff" stroke="#c0392b" strokeWidth={2} />)}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <p className="wf-muted">
            {data.total} alert{data.total === 1 ? '' : 's'} from this address that day · this alert at {String(data.hour_of_alert).padStart(2, '0')}:00 (grey line)
            {data.hours.some(h => h.burst) ? ` · burst: ${data.hours[data.peak].count} in 1 h at ${String(data.peak).padStart(2, '0')}:00` : ' · no burst'}
          </p>
        </>}
    </section>
  );
}

function SimilarAlerts({ state }) {
  const { data, error, reload } = state;
  const [open, setOpen] = useState(false);
  const header = (
    <div className="ad-similar-head">
      <h2>Similar Alerts</h2>
      {data && <span className="wf-muted ad-similar-criteria">Same signature ID, source zone, protocol<br />
        {data.resolved} of {data.total} resolved · rates shown from {data.min_resolved}</span>}
      <span className="ad-pill">Previous {data?.criteria.window_days ?? 7} days (fixed)</span>
    </div>
  );
  if (error) return <section className="wf-card">{header}<StateBox title="Could not load similar alerts" onRetry={reload} /></section>;
  if (!data) return <section className="wf-card">{header}<p className="wf-muted">Loading…</p></section>;
  const c = data.counts;
  if (data.total === 0) {
    return <section className="wf-card">{header}<StateBox title="No similar alerts">
      No earlier alert has the same signature ID, source zone and protocol in the previous {data.criteria.window_days} days.</StateBox></section>;
  }
  if (!data.enough_history) {
    return <section className="wf-card">{header}
      <p className="ad-low-title">Low similar-alert history ({data.resolved} of {data.min_resolved})</p>
      <div className="wf-state ad-low">Only {data.resolved} similar alert{data.resolved === 1 ? ' has' : 's have'} a resolved decision, so no rates are shown.
        {c['Needs Investigation'] ? ` ${c['Needs Investigation']} Needs Investigation ${c['Needs Investigation'] === 1 ? 'is' : 'are'} counted separately.` : ''}
        {' '}{data.total} match{data.total === 1 ? '' : 'es'} in total.</div>
    </section>;
  }
  const less = data.less_common?.classification;
  const bars = [['False Positive', '#9ca3ab'], ['Confirmed Threat', '#3b6ea8'], ['Needs Investigation', '#d89b2b'], ['Conflicting', '#c0392b']];
  const max = Math.max(1, ...bars.map(([name]) => c[name]));
  return (
    <section className="wf-card">
      {header}
      <div className="ad-bars">
        {bars.map(([name, color]) => <div key={name} className="ad-bar-row">
          <span>{name}{name === less ? ' (less common)' : ''}</span>
          <span className="ad-bar-track"><i style={{ width: `${(c[name] / max) * 100}%`, background: color }} /></span>
          <strong>{c[name]}</strong>
        </div>)}
      </div>
      {data.common_reason && <p className="wf-muted">Most common reason among resolved matches: {data.common_reason}.</p>}
      {data.less_common && <>
        <button type="button" className="wf-link-button ad-less" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? '⌄' : '›'} View the {data.less_common.alert_ids.length} less common ({less}) alert{data.less_common.alert_ids.length === 1 ? '' : 's'}
        </button>
        {open && <p className="ad-less-list">{data.less_common.alert_ids.map((id, index) => <span key={id}>{index ? ', ' : ''}<Link to={`/alerts/${id}`}>#{id}</Link></span>)}</p>}
      </>}
      <p className="wf-muted">Similar does not mean the same incident. You make the final decision.</p>
    </section>
  );
}

// Set / remove a manual priority override (Senior Analyst, C-RP-04, wireframes 28–30)
function OverrideDialog({ alert, remove, close }) {
  const score = alert.score;
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState(null);
  const [saving, setSaving] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    try {
      await api(`/alerts/${alert.id}/override`, remove ? { method: 'DELETE' } : { method: 'POST', body: { priority: value, reason } });
      close(true);
    } catch (failure) {
      setErrors(failure.body?.fields ?? { form: failure.message });
      setSaving(false);
    }
  }
  if (remove) {
    return <Modal title="Remove priority override?" onClose={() => close(false)}>
      <form className="ov-form" onSubmit={submit}>
        <p>Current override: {score.override.value}<br />Reason: {score.override.reason}</p>
        <p>After you confirm, the latest calculated priority ({Math.round(score.s_final)}) applies again. The removal is recorded in the priority history.</p>
        {errors?.form && <p className="ov-error" role="alert">{errors.form}</p>}
        <div className="ov-actions"><button type="button" className="wf-button" onClick={() => close(false)}>Keep override</button>
          <button type="submit" className="wf-button primary" disabled={saving}>Remove override</button></div>
      </form>
    </Modal>;
  }
  return <Modal title="Set priority override" onClose={() => close(false)}>
    <form className="ov-form" onSubmit={submit} noValidate>
      {errors && <p className="ov-nothing" role="alert">⚠ Nothing was saved.</p>}
      <p>Calculated priority: {Math.round(score.s_final)}</p>
      <label htmlFor="ov-value">Override value (0–100)</label>
      <input id="ov-value" className="ov-value" inputMode="decimal" placeholder="0 to 100" value={value} aria-invalid={Boolean(errors?.priority)}
        onChange={(event) => setValue(event.target.value)} />
      {errors?.priority && <span className="ov-field-error">⚠ {errors.priority}</span>}
      <label htmlFor="ov-reason">Reason (required)</label>
      <textarea id="ov-reason" rows={3} placeholder="Why is the priority being changed?" value={reason} aria-invalid={Boolean(errors?.reason)}
        onChange={(event) => setReason(event.target.value)} />
      {errors?.reason && <span className="ov-field-error">⚠ {errors.reason}</span>}
      {errors?.form && <span className="ov-field-error">⚠ {errors.form}</span>}
      <p>The override is recorded with your name and time. Evaluation keeps using the calculated priority.</p>
      <div className="ov-actions"><button type="button" className="wf-button" onClick={() => close(false)}>Cancel</button>
        <button type="submit" className="wf-button primary" disabled={saving}>Save override</button></div>
    </form>
  </Modal>;
}

function PriorityCard({ alert, role, onWhy, onChanged }) {
  const score = alert.score;
  const value = Math.round(score.effective);
  const [dialog, setDialog] = useState(null);
  const overridden = Boolean(score.override);
  const change = score.badges?.find(b => b.kind === 'rose' || b.kind === 'fell');
  const others = (score.badges ?? []).filter(b => b !== change);
  return (
    <section className="wf-card ad-priority">
      <span className="ad-priority-label">Priority score</span>
      <div className="ad-priority-main">
        <strong className={`ad-score ${scoreTone(value)}`}>{value}</strong>
        {overridden ? <span className="ad-change ov-badge">Overridden</span>
          : change && <span className={`ad-change-pill ${change.kind}`}>{change.kind === 'rose' ? '▲' : '▼'} {change.label}</span>}
        <div className="ad-priority-bar" aria-label={`Priority ${value} of 100, baseline ${score.s_base}`}>
          <span className="track"><i className={scoreTone(value)} style={{ width: `${value}%` }} /><b style={{ left: `${score.s_base}%` }} title={`Baseline ${score.s_base}`} /></span>
          <small>{overridden ? `Effective priority ${value} · Calculated priority ${Math.round(score.s_final)} · override by ${score.override.by}`
            : `baseline ${score.s_base} · ${score.fallback.active ? 'baseline fallback' : `model ${score.model_version}`} · weights ${alert.provenance.weights_version} · no override`}</small>
        </div>
      </div>
      {others.length > 0 && <p className="wf-muted">{others.map(b => b.label).join(' · ')}</p>}
      {overridden && <p className="wf-muted">Override reason: {score.override.reason}</p>}
      <div className="ov-buttons">
        <button type="button" className="wf-button ad-why" onClick={onWhy}>Why this priority?</button>
        {role === 'lead' && (overridden
          ? <button type="button" className="wf-button" onClick={() => setDialog('remove')}>Remove override</button>
          : <button type="button" className="wf-button" onClick={() => setDialog('set')}>Set override</button>)}
      </div>
      {dialog && <OverrideDialog alert={alert} remove={dialog === 'remove'} close={(changed) => { setDialog(null); if (changed) onChanged(); }} />}
    </section>
  );
}

function ReviewPanel({ alert, feedback, role, onSaved }) {
  const [form, setForm] = useState(emptyForm);
  const [status, setStatus] = useState('');
  const [message, setMessage] = useState(null);
  const [saving, setSaving] = useState(false);
  const info = feedback.data;
  const currentStatus = status || alert.review_status;
  const canAdjudicate = role === 'lead' && info?.can_adjudicate;
  const locked = info?.holdout || (info?.round_closed && !canAdjudicate);
  const set = (key, value) => setForm(current => ({ ...current, [key]: value }));

  function choose(classification) {
    // Changing the classification clears a reason code that no longer fits (B-CL-02).
    setForm(current => ({ ...current, classification, reason_code: REASONS[classification].includes(current.reason_code) ? current.reason_code : '' }));
  }

  function problem() {
    if (!form.classification) return 'Choose a classification.';
    if (!form.reason_code) return 'Select a reason code to save this decision.';
    if (form.reason_code === 'Other' && !form.notes.trim()) return 'Add a note when the reason code is Other.';
    if (form.adjudicate && !form.notes.trim()) return 'Add a note explaining the deciding classification.';
    if (form.adjudicate && form.classification === 'Needs Investigation') return 'An adjudication must be Confirmed Threat or False Positive.';
    return null;
  }

  async function save(event) {
    event.preventDefault();
    const invalid = problem();
    if (invalid) return setMessage({ tone: 'error', text: `Nothing was saved. ${invalid}` });
    setSaving(true);
    try {
      const result = await api(`/alerts/${alert.id}/feedback`, {
        method: 'POST',
        body: {
          ...form, confidence: form.confidence || null, status: currentStatus !== alert.review_status ? currentStatus : null,
          // Refused (409) if this reviewer saved a newer decision in another tab since the panel loaded.
          ...(form.adjudicate ? {} : { previous_id: info?.my_latest?.id ?? null }),
        },
      });
      setMessage({ tone: 'success', text: result.unchanged ? 'No change: this is already your latest decision.'
        : `Saved as ${result.record.type}${result.record.simulated ? ` · Simulated · round ${result.record.round}` : ''}.` });
      setForm(emptyForm);
      setStatus('');
      onSaved();
    } catch (failure) {
      setMessage({ tone: 'error', text: `Nothing was saved. ${failure.message}` });
      onSaved();  // reload: a refusal often means the alert changed since this page opened
    } finally {
      setSaving(false);
    }
  }

  async function saveStatusOnly() {
    setSaving(true);
    try {
      await api(`/alerts/${alert.id}/status`, { method: 'POST', body: { status: currentStatus } });
      setMessage({ tone: 'success', text: `Status set to ${currentStatus}.` });
      setStatus('');
      onSaved();
    } catch (failure) {
      setMessage({ tone: 'error', text: failure.message });
      onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="wf-card ad-review" onSubmit={save} noValidate>
      <div className="ad-review-head">
        <h2>Review</h2>
      </div>
      {alert.double_review && alert.round?.status === 'Open' && <p className="wf-info ad-double" role="status"><span aria-hidden="true">ⓘ</span>
        <span>Double review: this alert is in the 20% sample of round {alert.round.label}. Decide it on your own.</span></p>}
      {info?.holdout && <p className="override-banner" role="status">This alert belongs to the final evaluation holdout (B5) and cannot be reviewed.</p>}
      {info?.round_closed && !canAdjudicate && <p className="override-banner" role="status">Round {alert.round?.label} is closed. Decisions can no longer be added to it.</p>}
      {/* Status is separate from the classification, so it stays editable after a round closes (A06-FR02). */}
      <fieldset className="ad-status-row" disabled={info?.holdout || saving}>
        <label htmlFor="review-status">Status</label>
        <select id="review-status" value={currentStatus} onChange={event => setStatus(event.target.value)}>
          {['Unreviewed', 'In Review', 'Reviewed'].map(value => <option key={value}>{value}</option>)}
        </select>
        {currentStatus !== alert.review_status && (locked || !form.classification) &&
          <button type="button" className="wf-button ad-status-save" onClick={saveStatusOnly}>Save status</button>}
      </fieldset>
      <fieldset className="ad-review-fields" disabled={locked || saving}>
        <span className="ad-label" id="classification-label">Classification *</span>
        <div className="ad-radios" role="radiogroup" aria-labelledby="classification-label">
          {CLASSES.map(([value, description]) => (
            <label key={value} title={description} className={form.classification === value ? 'active' : ''}>
              <input type="radio" name="classification" value={value} checked={form.classification === value} onChange={() => choose(value)} /> {value}
            </label>
          ))}
        </div>

        <label className="ad-label" htmlFor="reason-code">Reason code *</label>
        <select id="reason-code" value={form.reason_code} disabled={!form.classification} onChange={event => set('reason_code', event.target.value)}>
          <option value="">{form.classification ? 'Select a reason code' : 'Choose a classification first'}</option>
          {(REASONS[form.classification] ?? []).map(reason => <option key={reason}>{reason}</option>)}
        </select>

        <label className="ad-label" htmlFor="review-notes">Notes{form.reason_code === 'Other' || form.adjudicate ? ' *' : ''}</label>
        <textarea id="review-notes" maxLength={4000} placeholder="Add investigation notes…" value={form.notes} onChange={event => set('notes', event.target.value)} />

        <span className="ad-label" id="confidence-label">Analyst confidence</span>
        <div className="ad-confidence" role="group" aria-labelledby="confidence-label">
          {['Low', 'Medium', 'High'].map(level => (
            <button key={level} type="button" aria-pressed={form.confidence === level} onClick={() => set('confidence', form.confidence === level ? '' : level)}>{level}</button>
          ))}
        </div>
        <p className="wf-muted">Your own judgement, not a model probability. Optional.</p>

        {canAdjudicate && (
          <label className="adjudicate-check">
            <input type="checkbox" checked={form.adjudicate} onChange={event => set('adjudicate', event.target.checked)} />
            Save as the deciding classification for this Conflicting alert (adjudication)
          </label>
        )}

        <div className="wf-actions">
          {feedback.data?.blind && <span className="wf-muted ad-hidden-note">Other reviewers’ decisions are hidden.</span>}
          <button type="button" className="wf-button" onClick={() => { setForm(emptyForm); setStatus(''); setMessage(null); }}>Cancel</button>
          <button type="submit" className="wf-button primary">{saving ? 'Saving…' : 'Save review'}</button>
        </div>
      </fieldset>
      {message && <p className={`review-message ${message.tone}`} role={message.tone === 'error' ? 'alert' : 'status'}>{message.text}</p>}
    </form>
  );
}

function FeedbackList({ feedback }) {
  const { data, error, reload } = feedback;
  return (
    <section className="wf-card ad-feedback">
      <div className="ad-review-head">
        <h2>Feedback history</h2>
        {data && <span className={`wf-status ${data.conflicting ? 'ad-conflicting' : 'unreviewed'}`}>{data.classification}</span>}
      </div>
      {error ? <StateBox title="Could not load feedback history" onRetry={reload} />
        : !data ? <p className="wf-muted">Loading…</p>
        : !data.items.length ? <StateBox title="No previous decisions">Decisions appear here after the first review.</StateBox>
        : data.items.map(row => (
          <div key={row.id} className="saved-review-content">
            <p><strong>{row.classification}</strong> · {row.reason_code} · {row.type}{row.simulated && <span className="wf-sim">Simulated · {row.round}</span>}</p>
            <p className="wf-muted">{row.analyst} · {formatTime(row.time, { seconds: true })} · Analyst confidence: {row.confidence ?? '—'}</p>
            {row.notes && <p className="review-notes-text">{row.notes}</p>}
          </div>
        ))}
    </section>
  );
}

function RawEve({ state }) {
  const { data, error, reload } = state;
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(data.raw);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  return (
    <section className="ad-raw">
      <p className="ad-raw-banner"><span aria-hidden="true">🔒</span> Read-only · exactly as imported</p>
      {error ? <StateBox title="Could not load the raw EVE record" onRetry={reload} tall />
        : <pre className="ad-raw-box" tabIndex={0} aria-label="Raw EVE record">{data ? JSON.stringify(data.parsed, null, 2) : 'Loading…'}</pre>}
      <div className="wf-actions">
        <span className="wf-muted ad-raw-note">Shown with indentation; Copy record copies the original line unchanged.</span>
        <button type="button" className="wf-button" disabled={!data} onClick={copy}>{copied ? 'Copied' : 'Copy record'}</button>
      </div>
    </section>
  );
}

const DOT = { Unreviewed: 'grey', 'In Review': 'blue', Reviewed: 'green' };
function StatusTimeline({ state }) {
  const { data, error, reload } = state;
  return (
    <section className="wf-card">
      <h2>Review-status timeline</h2>
      <p className="wf-sub">Times in UTC · read-only</p>
      {error ? <StateBox title="Could not load status history" onRetry={reload} />
        : !data ? <p className="wf-muted">Loading…</p>
        : !data.items.length
          ? <StateBox title="No review status changes yet." tall>Changes appear here after the alert is opened for review.</StateBox>
          : <ol className="ad-timeline">
            {data.items.map(item => (
              <li key={item.id}>
                <span className={`ad-dot ${item.event.startsWith('Reopened') ? 'orange' : DOT[item.new]}${item.unchanged ? ' hollow' : ''}`} aria-hidden="true" />
                <span className="ad-time">{utc(item.time)}</span>
                <strong className="ad-event">{item.event}</strong>
                <StatusPill status={item.new} />
                <span className="ad-by">by {item.user === 'System' ? 'system' : item.user}</span>
              </li>
            ))}
          </ol>}
      {data?.items.length === 1 && <p className="wf-muted">No review status changes yet. Changes appear here after the alert is opened for review.</p>}
      <p className="wf-muted">Changing the status never changes the classification.</p>
    </section>
  );
}

function PriorityHistory({ state, alert, onWhy, role, onChanged }) {
  const [editing, setEditing] = useState(false);
  const { data, error, reload } = state;
  const [record, setRecord] = useState(null);
  if (error) return <section className="wf-card"><h2>Priority over time</h2><StateBox title="Could not load priority history" onRetry={reload} tall /></section>;
  if (!data) return <section className="wf-card"><h2>Priority over time</h2><p className="wf-muted">Loading…</p></section>;
  const newest = data.items;
  const points = [...newest].reverse().map((row, index) => ({ ...row, index, label: `${formatDayShort(row.time.slice(0, 10))} ${formatClock(row.time, { timeZone: 'UTC' })}` }));
  const [latest, previous] = newest;
  const diff = previous ? Math.round(latest.s_final - previous.s_final) : 0;
  return (
    <div className="ad-priority-history">
      <section className="wf-card">
        <div className="fh-chart-head">
          <div>
            <h2>Priority over time (from import)</h2>
            <p className="wf-sub">Dashed line = baseline score · weights {alert.provenance.weights_version}{alert.score.weights_saved_at ? `, effective ${formatTime(alert.score.weights_saved_at, { timeZone: 'UTC' })}` : ''}</p>
          </div>
          <div className="wf-legend"><span><i style={{ background: '#c0392b' }} />Priority</span><span><i style={{ background: '#9ca3ab' }} />Baseline</span></div>
        </div>
        <div style={{ height: 148 }}>
          <ResponsiveContainer>
            <LineChart data={points} margin={{ top: 22, right: 24, bottom: 0, left: -16 }}>
              <CartesianGrid vertical={false} strokeDasharray="4 4" stroke="#d6dadf" />
              <XAxis dataKey="index" type="number" domain={[0, Math.max(1, points.length - 1)]} ticks={points.map(p => p.index)}
                tickFormatter={i => points[i]?.label ?? ''} tickLine={false} fontSize={11} />
              <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickLine={false} axisLine={false} fontSize={11} />
              <Tooltip labelFormatter={i => `${points[i]?.event} · ${points[i]?.label} UTC`} />
              <Line dataKey="s_base" name="Baseline" stroke="#9ca3ab" strokeDasharray="6 4" type="stepAfter" dot={false} isAnimationActive={false} />
              <Line dataKey="s_final" name="Priority" stroke="#c0392b" strokeWidth={2.5} type="stepAfter" dot={{ r: 3 }} isAnimationActive={false} />
              {points.map(p => <ReferenceLine key={p.id} x={p.index} stroke="#c7d2df" strokeDasharray="2 3"
                label={{ value: `${eventName(p)}${p.model_version ? ` · model ${p.model_version}` : ''}`, position: p.index === 0 ? 'insideTopLeft' : 'insideTopRight', fill: '#2f5d8c', fontSize: 11 }} />)}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>
      <div className="wf-table-wrap"><table className="wf-table">
        <thead><tr><th>Time (UTC)</th><th>Event</th><th>Model</th><th>Weights</th><th>Baseline</th><th>Priority</th><th>Override</th></tr></thead>
        <tbody>
          {newest.map((row, index) => (
            <tr key={row.id} className={`clickable${index === 0 ? ' shaded' : ''}`} tabIndex={0} onClick={() => setRecord(row)}
              onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setRecord(row); } }}>
              <td>{utc(row.time).replace(' UTC', '')}</td><td>{eventName(row)}</td><td>{row.model_version ?? '—'}</td><td>{row.weights_version}</td>
              <td>{Math.round(row.s_base)}</td><td>{Math.round(row.s_final)}</td><td>{row.override == null ? '—' : `${row.override} (${row.user})`}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <div className="wf-two">
        <section className="wf-card ad-compare">
          <h2>Previous{previous ? ` (${previous.model_version ? `model ${previous.model_version}` : 'baseline'})` : ''}</h2>
          <strong className="ad-big">{previous ? Math.round(previous.s_final) : '—'}</strong>
          {!previous && <p className="wf-muted">Only one record so far: no earlier value to compare.</p>}
        </section>
        <section className="wf-card ad-compare">
          <h2>Latest ({latest?.model_version ? `model ${latest.model_version}` : 'baseline'})</h2>
          <div className="ad-priority-main">
            <strong className={`ad-big ${scoreTone(latest?.s_final ?? 0)}`}>{latest ? Math.round(latest.s_final) : '—'}</strong>
            {previous && Math.abs(diff) >= 5 && <span className={`ad-change-pill ${diff > 0 ? 'rose' : 'fell'}`}>{diff > 0 ? '▲ Rose' : '▼ Fell'} {signed(diff)}</span>}
          </div>
        </section>
      </div>
      <div className="wf-head">
        <p className="wf-muted">Select a row to see why that priority was given.</p>
        <span className="wf-spacer" />
        {role === 'lead' && <button type="button" className="wf-button" onClick={() => setEditing(true)}>
          {alert.score.override ? 'Remove priority override' : 'Set priority override'}
        </button>}
      </div>
      {editing && role === 'lead' && <OverrideDialog alert={alert} remove={Boolean(alert.score.override)}
        close={changed => { setEditing(false); if (changed) { reload(); onChanged(); } }} />}
      {record && <Modal title="Priority record" description={`${eventName(record)} · ${utc(record.time)}`} onClose={() => setRecord(null)}>
        <dl className="ad-fields">
          <div><dt>Baseline (S_base)</dt><dd>{Math.round(record.s_base)}</dd></div>
          <div><dt>Learned adjustment (A_learned)</dt><dd>{record.a_learned == null ? 'none' : signed(record.a_learned)}</dd></div>
          <div><dt>Priority</dt><dd>{record.s_final}</dd></div>
          {record.override != null && <div><dt>Override</dt><dd>{record.override} · set by {record.user}{record.reason ? ` · ${record.reason}` : ''}</dd></div>}
          <div><dt>Model / weights</dt><dd>{record.model_version ?? 'none (baseline)'} · {record.weights_version}</dd></div>
        </dl>
        <p className="wf-muted">{record.a_learned == null ? 'Priority = baseline score.' : `${Math.round(record.s_base)} ${record.a_learned >= 0 ? '+' : '−'} ${Math.abs(record.a_learned)} = ${record.s_final} (clipped to 0–100).`}</p>
        {record.id === latest.id && <div className="wf-actions"><button type="button" className="wf-button primary" onClick={() => { setRecord(null); onWhy(); }}>Full explanation</button></div>}
      </Modal>}
    </div>
  );
}

const WHY_FACTOR = { 'Mapped severity': 'Severity', 'Category weight': 'Category', Recurrence: 'Recurrence' };

function WhyBar({ label, value, max, tone, from = 0, text }) {
  const left = (Math.min(from, from + value) / max) * 100;
  const width = (Math.abs(value) / max) * 100;
  return <div className="why-bar-row">
    <span>{label}</span>
    <span className="why-bar-track"><i className={`why-bar ${tone}`} style={{ left: `${Math.max(0, left)}%`, width: `${Math.max(0.6, Math.min(100, width))}%` }} /></span>
    <strong>{text ?? value}</strong>
  </div>;
}

// Why this priority? (wireframe 26): baseline factors, the model's decision path, the score step by step and the checks.
function WhyThisPriority({ alert, similar, close }) {
  const score = alert.score;
  const model = score.model;
  const fallback = score.fallback.active;
  const sBase = Math.round(score.s_base);
  const a = score.a_learned;
  const raw = Math.round(score.s_final_raw ?? score.s_final);
  const final = Math.round(score.s_final);
  const weightMax = Math.max(...score.factors.map(f => f.weight)) * 100;
  const used = score.model_version;
  const prev = score.previous == null ? null : Math.round(score.previous);
  const change = prev == null ? 0 : final - prev;
  const check = (state, text) => <span className={`why-pill ${state}`}>{text}</span>;
  const checks = [
    ['Baseline fallback', fallback ? check('warn', `Active · ${score.fallback.reason}`) : check('ok', `Not active · validated model ${used ?? '—'} in use`)],
    ['Low model support', !used || score.leaf_support == null ? check('na', 'Not applicable · no model score')
      : score.low_support ? check('warn', `Yes · leaf n = ${score.leaf_support} (adjustment needs ≥ ${score.min_support}) · learned adjustment set to 0`)
        : check('ok', `No · leaf n = ${score.leaf_support} (adjustment needs ≥ ${score.min_support})`)],
    ['Severity-1 protection', alert.severity !== 1 ? check('na', `Not applicable · original severity ${alert.severity}`)
      : score.severity_1_protection ? check('warn', `Applied · the model's ${signed(score.a_raw)} was blocked, so the alert is not pushed down`)
        : check('ok', 'Not needed · the model did not lower this severity-1 alert')],
    ['Clipping', score.clipped ? check('warn', `Applied · raw score ${raw} → ${final} (range 0–100)`) : check('ok', `Not needed · raw score ${raw} is within 0–100`)],
    ['Manual override', score.override ? check('warn', `Set · queue priority ${score.override.value} by ${score.override.by} · calculated ${final} kept`)
      : check('na', `None · queue priority = calculated ${final}`)],
  ];
  const sim = similar && similar.total > 0 ? similar : null;
  return (
    <SidePanel title={`Why this priority? Alert ${alert.ref}`} onClose={close}
      footer={<button type="button" className="wf-button" onClick={close}>Close</button>}>
      <p className="why-meta">{fallback ? 'Baseline fallback' : used ? `Model ${used}` : 'No model'}{model?.cutoff ? ` · training cutoff ${formatTime(model.cutoff, { timeZone: 'UTC' })}` : ''}
        {' · '}weights {alert.provenance.weights_version}{score.weights_saved_at ? ` (saved ${formatTime(score.weights_saved_at, { timeZone: 'UTC' })})` : ''}</p>

      <h3 className="why-h">1 Baseline factors (S_base = {sBase})</h3>
      <div className="why-bars">
        {score.factors.map((f, i) => <WhyBar key={f.name} max={weightMax} value={f.contribution} tone={['t1', 't2', 't3'][i]}
          label={`${WHY_FACTOR[f.name] ?? f.name}${f.name === 'Mapped severity' ? ` ${alert.severity}` : ''} ${f.weight.toFixed(2)} × ${Math.round(f.factor * 100)}`}
          text={Math.round(f.contribution)} />)}
      </div>
      <p className="why-note">{score.factors.map(f => `${WHY_FACTOR[f.name] ?? f.name}: ${f.input}`).join(' · ')}</p>

      <h3 className="why-h">2 Decision path of the model</h3>
      {fallback ? <p className="why-note">No learned adjustment: {score.fallback.message ?? score.fallback.reason}.</p>
        : model?.error ? <p role="alert" className="why-note">Could not read the model: {model.error}</p>
        : model ? <>
          <ol className="why-path-boxes">
            {model.path.map(step => <li key={step}>{step}</li>)}
            <li className="leaf">Leaf #{model.leaf}<br />n = {model.support}</li>
          </ol>
          <p className="why-note">Model estimate: p(Confirmed Threat) in leaf #{model.leaf} · support n = {model.support}</p>
          <div className="why-prob"><span className="why-bar-track"><i className="why-bar t1" style={{ width: `${model.p_threat * 100}%` }} /></span><strong>{model.p_threat.toFixed(2)}</strong></div>
          <p className="why-note">A_learned = {score.a_max} × (2 × {model.p_threat.toFixed(2)} − 1) = {signed(score.a_raw)} (limited to ±{score.a_max})
            {(score.low_support || score.severity_1_protection) && <> → <b>0</b> ({score.low_support ? 'low model support' : 'severity-1 protection'})</>}</p>
        </> : <p className="why-note">This alert was scored by an earlier model ({used ?? 'baseline'}); its tree is not the active one.</p>}

      <h3 className="why-h">3 Score step by step</h3>
      <div className="why-bars why-steps">
        <WhyBar label="S_base" max={100} value={sBase} tone="grey" />
        <WhyBar label={`+ A_learned (${used ? `model ${used}` : 'none'})`} max={100} from={sBase} value={a ?? 0} tone={(a ?? 0) < 0 ? 'down' : 't1'} text={signed(Math.round(a ?? 0))} />
        <WhyBar label="Raw → clipped to 0–100" max={100} value={final} tone="red" text={`${raw} → ${final}`} />
        <div className="why-axis"><span /><span><i>0</i><i>100</i></span><span /></div>
      </div>
      {prev != null && <p className={`why-prev ${change > 0 ? 'up' : change < 0 ? 'down' : ''}`}>
        Previous score {prev} ({score.previous_model ?? '—'}) → {final} ({used ? `model ${used}` : 'baseline'})
        {change >= 5 ? ` ▲ Rose +${change}` : change <= -5 ? ` ▼ Fell ${change}` : ' · unchanged (under 5 points)'}</p>}

      <h3 className="why-h">4 Checks</h3>
      <dl className="why-checks">{checks.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      {sim && <p className="why-note">Similar alerts (same signature ID, source zone, protocol · previous {sim.criteria.window_days} days): {sim.total}<br />
        {sim.counts['False Positive']} False Positive · {sim.counts['Confirmed Threat']} Confirmed Threat · {sim.counts['Needs Investigation']} Needs Investigation · {sim.counts.Conflicting} conflicting</p>}
    </SidePanel>
  );
}
