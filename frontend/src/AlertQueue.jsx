import SearchTerms from './SearchTerms'
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Area, AreaChart, CartesianGrid, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Check, Info, Search, X } from 'lucide-react';
import { announceModelChange, api, displayPreferences, HIGH_PRIORITY, formatClock, formatDay, outlierThreshold, query, useApi } from './api.js';
import { SidePanel } from './WorkspaceUI.jsx';
import { Pager, ThresholdKey } from './WireframeUI.jsx';
import './AlertQueue.css';

// All queue state lives in the URL, so filters survive opening an alert and coming back,
// and Overview charts can link straight to a filtered queue (A-DB-02).
const FILTER_KEYS = ['q', 'severity', 'status', 'classification', 'category', 'hour', 'src_zone', 'assigned'];
const ORDERS = [['priority', 'Adaptive priority'], ['newest', 'Newest first'], ['severity', 'Original severity']];
const VALID_ORDERS = ['priority', 'newest', 'severity', 'time', 'status'];
const SEVERITY = { 1: 'High', 2: 'Medium', 3: 'Low' };  // PUM 3.5.1
// Rose / Fell sit beside the score; model hints (Low model support, Model suggests FP) sit under the signature.
const movement = alert => (alert.badges ?? []).filter(badge => badge.kind === 'rose' || badge.kind === 'fell');
const modelHints = alert => (alert.badges ?? []).filter(badge => badge.kind !== 'rose' && badge.kind !== 'fell');
const CLASSIFICATIONS = ['Confirmed Threat', 'False Positive', 'Needs Investigation', 'Conflicting', 'Unclassified'];
const ROWS = [10, 25, 50, 100];

const clock = seconds => new Date(seconds * 1000).toISOString().slice(11, 19);
const dayLabel = day => `${new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })} ${formatDay(day)}`;
const endpoint = (ip, port) => (port == null ? ip : `${ip.includes(':') ? `[${ip}]` : ip}:${port}`);
const shortDate = iso => new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: displayPreferences().timezone });

// Wireframe 10 "Signature count last hour": six 10-minute bins, red when the last bin is a burst.
function SignatureTrend({ bins }) {
  const max = Math.max(1, ...bins);
  const points = bins.map((v, i) => `${2 + i * 13},${22 - (v / max) * 18}`).join(' ');
  const burst = bins[5] >= 3 && bins[5] > 2 * (bins.slice(0, 5).reduce((a, b) => a + b, 0) / 5);
  const colour = burst ? '#c0392b' : '#3b6ea8';
  const [lx, ly] = points.split(' ').at(-1).split(',');
  return <svg className="aq-trend" viewBox="0 0 70 24" role="img" aria-label={`${bins.reduce((a, b) => a + b, 0)} alerts with this signature in the last hour${burst ? ', rising' : ''}`}>
    <polyline points={points} fill="none" stroke={colour} strokeWidth="1.5" />
    <circle cx={lx} cy={ly} r="2.5" fill={colour} />
  </svg>;
}

function SortHeader({ label, column, order, dir, onSort }) {
  const active = order === column;
  return <th aria-sort={active ? (dir === 'desc' ? 'descending' : 'ascending') : 'none'}>
    <button type="button" className="aq-sort" onClick={() => onSort(column)}>{label}<span aria-hidden="true">{active ? (dir === 'desc' ? ' ↓' : ' ↑') : ' ↕'}</span></button>
  </th>;
}

const shortSignature = (name) => name.replace(/^ET (SCAN|POLICY|INFO|DOS|DNS|TROJAN|MALWARE|EXPLOIT|WEB_SERVER|ATTACK_RESPONSE) /, '');

// What changed (wireframe 13): alerts whose priority moved by 5 points or more under the new scoring, newest first.
function WhatChanged({ role, onClose, onRefresh, working }) {
  const { data, error, reload } = useApi('/alerts/what-changed');
  const max = Math.max(5, ...(data?.items ?? []).map(item => Math.abs(item.change)));
  return (
    <SidePanel title="What changed" onClose={onClose}
      footer={<><button type="button" className="aq-button" onClick={onClose}>Close</button>
        <button type="button" className="aq-button aq-primary" disabled={working || !data?.pending} onClick={onRefresh}>{working ? 'Applying…' : 'Refresh and apply new order'}</button></>}>
      {error ? <div className="aq-empty" role="alert"><h3>Could not load the changes</h3><p>{error.message}</p><button type="button" className="aq-button" onClick={reload}>Retry</button></div>
        : !data ? <p role="status">Loading…</p>
        : !data.pending ? <p className="wc-intro">Your queue already uses the latest scores. Nothing is waiting to be applied.</p>
        : <>
          <p className="wc-intro">Showing {data.items.length} of {data.moved.toLocaleString()} alerts that moved by {data.threshold} points or more ({data.rose.toLocaleString()} rose · {data.fell.toLocaleString()} fell) · newest first</p>
          {data.items.length ? <div className="wc-chart" role="list" aria-label="Priority score change per alert">
            {data.items.map(item => {
              const width = (Math.abs(item.change) / max) * 38;  // keep room for the number on each side
              return <div className="wc-row" role="listitem" key={item.alert_id}>
                <Link to={`/alerts/${item.alert_id}`} title={item.signature}>{item.ref} {shortSignature(item.signature)}</Link>
                <span className="wc-track">
                  <i className={item.change > 0 ? 'up' : 'down'} style={item.change > 0 ? { left: '50%', width: `${width}%` } : { right: '50%', width: `${width}%` }} />
                  <b style={item.change > 0 ? { left: `calc(${50 + width}% + 6px)` } : { right: `calc(${50 + width}% + 6px)` }}>{item.change > 0 ? `+${item.change}` : `−${Math.abs(item.change)}`}</b>
                </span>
              </div>;
            })}
            <p className="wc-axis">Priority score change (points)</p>
          </div> : <p className="wc-intro">No alert moved by {data.threshold} points or more.</p>}
          <p className="wc-legend"><span className="down" /> moved down · <span className="up" /> moved up</p>
          {data.largest_rise != null || data.largest_fall != null ? <p className="wc-largest">Largest moves: {data.largest_rise != null ? `+${data.largest_rise}` : '—'} and {data.largest_fall != null ? `−${Math.abs(data.largest_fall)}` : '—'}
            {role === 'lead' ? <> (<Link to="/analytics/before-after">Analytics › Before / After</Link>)</> : ''}</p> : null}
        </>}
    </SidePanel>
  );
}

export default function AlertQueue({ role = 'analyst' }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const get = key => params.get(key) ?? '';
  const order = VALID_ORDERS.includes(get('order')) ? get('order') : 'priority';
  const dir = get('dir');
  const page = Number(get('page')) || 1;
  const pageSize = Number(get('rows')) || displayPreferences().rows_per_page || 25;
  const hour = /^(?:[01]?\d|2[0-3])$/.test(get('hour')) ? Number(get('hour')) : null;
  const selected = location.state?.selected;

  function update(changes, { keepPage = false } = {}) {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([key, value]) => {
      if (value === null || value === undefined || value === '') next.delete(key);
      else next.set(key, String(value));
    });
    if (!keepPage) next.delete('page');
    setParams(next, { replace: true });
  }

  // Assigned to me is a Security Analyst list (B-FH-03); Senior Analysts assign on Needs Investigation instead (A-AC-01).
  const canBeAssigned = role === 'analyst';
  const filters = { q: get('q'), severity: get('severity'), status: get('status'), classification: get('classification'), category: get('category'),
    src_zone: get('src_zone'), assigned: canBeAssigned ? get('assigned') : '' };
  const facets = useApi('/alerts/facets');
  const histogram = useApi(`/alerts/histogram${query({ ...filters, classification: undefined, day: get('day') })}`);
  const day = histogram.data?.day;
  const [hourly, setHourly] = useState(false);
  const detail = !hourly && histogram.data?.detail;
  const step = detail ? 10 : 3600;
  const start = detail?.start ?? 0;
  const second = Number(get('second'));
  const fine = get('second') !== '' && Number.isInteger(second) && second >= 0 && second < 86400;
  const offset = fine ? second : hour * 3600;
  const end = offset + (fine ? 10 : 3600);
  const timeWindow = day && (fine || hour !== null)
    ? { from: `${day}T${clock(offset)}Z`, to: new Date(Date.parse(`${day}T00:00:00Z`) + end * 1000).toISOString() }
    : {};
  const list = useApi(`/alerts${query({ ...filters, ...timeWindow, order, dir, page, page_size: pageSize })}`);
  // C-AV-06: a new model's scores wait until the analyst presses Refresh. The queue checks every 30 seconds.
  const [polled, setPolled] = useState(null);
  const [showChanges, setShowChanges] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState('');
  useEffect(() => {
    const timer = setInterval(() => {
      api('/alerts/queue-state').then(state => { setPolled(state); if (state.pending) announceModelChange(); }).catch(() => {});
    }, 30000);
    return () => clearInterval(timer);
  }, []);
  const pendingUpdate = polled?.pending ? polled : list.data?.update?.pending && polled?.pending !== false ? list.data.update : null;
  // The top bar shows the system's active model: reload it as soon as the queue sees a newer one (wireframe 13).
  const listPending = Boolean(list.data?.update?.pending);
  useEffect(() => { if (listPending) announceModelChange(); }, [listPending]);
  async function applyNewOrder() {
    setRefreshing(true);
    try {
      const done = await api('/alerts/refresh', { method: 'POST' });
      setPolled(done); setShowChanges(false); setToast(done.message);
      announceModelChange();
      setTimeout(() => setToast(''), 5000);
      list.reload();
    } catch (failure) {
      setToast(`Could not apply the new order: ${failure.message}`);
    } finally {
      setRefreshing(false);
    }
  }

  const counts = useMemo(() => detail?.counts ?? histogram.data?.counts ?? Array(24).fill(0), [detail, histogram.data]);
  // P-29, the same rule as the Overview, import and source charts (MAD counted as at least 1).
  const spikeThreshold = outlierThreshold(counts);
  const yMax = Math.max(10, Math.ceil(Math.max(...counts) / 50) * 50);

  const data = list.data;
  const items = data?.items ?? [];
  const hasFilters = fine || FILTER_KEYS.some(key => (key === 'assigned' ? filters.assigned : get(key)));
  const fromOverview = get('from') === 'overview';  // Back to Overview only when the Overview opened this view (PUM 4.4.2)
  // Back to Heatmap reopens the cell that opened this view (signature × source zone, same checkpoint).
  const fromHeatmap = get('from') === 'heatmap';
  const heatmapBack = `/analytics${query({ view: 'heatmap', cp: get('cp'), sig: get('q'), zone: get('src_zone') })}`;
  const inInterval = (fine || hour !== null) && Boolean(day);
  const total = data?.total ?? 0;
  // Wireframes 11 and 15: the first number and the count line follow the filter that defines the view.
  const firstStat = filters.assigned === 'me' ? { value: total, label: 'assigned to me' }
    : inInterval ? { value: total, label: 'in this interval' } : { value: data?.to_review ?? 0, label: 'to review' };
  const countText = filters.assigned === 'me' ? `${total.toLocaleString()} alert${total === 1 ? '' : 's'} assigned to you · filters are kept when the order changes`
    : inInterval ? `${total.toLocaleString()} alerts in this interval · sorted by ${(ORDERS.find(([id]) => id === order)?.[1] ?? 'adaptive priority').toLowerCase()}`
    : `${total.toLocaleString()} alerts · filters are kept when the order changes`;
  const days = histogram.data?.days ?? [];
  const dayIndex = days.indexOf(day);

  function onSort(column) {
    if (order === column) update({ order: column, dir: dir === 'desc' ? 'asc' : 'desc' });
    else update({ order: column, dir: column === 'time' ? 'desc' : '' });
  }

  function clearFilters() {
    const next = new URLSearchParams();
    ['order', 'dir', 'rows', 'day', 'from', 'cp'].forEach(key => { if (params.get(key)) next.set(key, params.get(key)); });
    setParams(next, { replace: true });
  }

  function open(alert) {
    navigate(`/alerts/${alert.id}`, { state: { from: `${location.pathname}${location.search}` } });
  }

  return (
    <main className="aq-page">
      <h1 className="aq-title">Alert Queue</h1>

      {pendingUpdate && <p className="aq-update" role="status"><Info size={15} aria-hidden="true" />
        <span>{pendingUpdate.message}</span>
        <button type="button" className="aq-button aq-primary" disabled={refreshing} onClick={applyNewOrder}>{refreshing ? 'Applying…' : 'Refresh'}</button>
        <button type="button" className="aq-button" onClick={() => setShowChanges(true)}>What changed</button></p>}
      {showChanges && <WhatChanged role={role} onClose={() => setShowChanges(false)} onRefresh={applyNewOrder} working={refreshing} />}
      {toast && <p className="aq-toast" role="status"><Check size={16} aria-hidden="true" /> {toast}</p>}

      {data?.fallback?.active && (
        <p className="aq-fallback" role="status">
          ⚠ Baseline fallback: {data.fallback.reason}. Priority uses the base score until a model passes validation and is activated. No alert is hidden.
        </p>
      )}

      <section className="aq-top">
        <div className="aq-card aq-chart-card">
          <div className="aq-chart-head">
            <h2>Alerts per {detail ? '10 seconds' : 'hour'} · {counts.reduce((a,b) => a+b, 0).toLocaleString()} on this day</h2>
            {histogram.data?.detail && <button type="button" className="wf-button" onClick={() => {
              setHourly(!hourly); update({ hour: null, second: null });
            }}>{detail ? 'Show hourly view' : 'Show capture detail'}</button>}
            {day ? <div className="aq-day" role="group" aria-label="Chart day">
              <button type="button" aria-label="Previous day with alerts" disabled={dayIndex <= 0} onClick={() => update({ day: days[dayIndex - 1], hour: null, second: null })}>‹</button>
              <span aria-live="polite">{dayLabel(day)} <small>UTC</small></span>
              <button type="button" aria-label="Next day with alerts" disabled={dayIndex < 0 || dayIndex >= days.length - 1} onClick={() => update({ day: days[dayIndex + 1], hour: null, second: null })}>›</button>
            </div> : <span className="aq-day-none">No alerts yet</span>}
          </div>
          {counts.some(Boolean) && <ThresholdKey>Burst threshold: {spikeThreshold} alerts per {detail ? '10 seconds' : 'hour'} (median + 3×MAD) · circles mark bursts</ThresholdKey>}
          <div className="aq-chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={counts.map((count, index) => ({ hour: index, count }))} margin={{ top: 8, right: 10, bottom: 0, left: -22 }}
                accessibilityLayer={false} style={{ cursor: 'pointer' }}
                onClick={state => {
                  const value = Number(state?.activeTooltipIndex ?? state?.activeIndex);
                  if (Number.isInteger(value) && value >= 0 && value < counts.length) {
                    const slot = start + value * step;
                    update({ day, hour: detail || hour === value ? null : value,
                      second: detail && !(fine && second === slot) ? slot : null });
                  }
                }}>
                <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="3 3" />
                <XAxis dataKey="hour" type="number" domain={[0, counts.length - 1]} ticks={detail ? counts.map((_,i) => i).filter(i => i % Math.ceil(counts.length/7) === 0 || i === counts.length-1) : [0,3,6,9,12,15,18,21]} interval="preserveStartEnd" tickFormatter={v => detail ? clock(start + v * step) : String(v).padStart(2, '0')} tick={{ fontSize: 10 }} tickLine={false} />
                <YAxis domain={[0, yMax]} ticks={[0, yMax / 2, yMax]} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                <Tooltip labelFormatter={v => `${clock(start + v * step)}–${clock(start + (Number(v)+1) * step)} UTC · click to filter`} formatter={v => [v, 'Alerts']} />
                {inInterval && <ReferenceArea x1={(offset-start)/step - 0.5} x2={(end-start)/step - 0.5} fill="#1d4ed8" fillOpacity={0.25} ifOverflow="hidden" />}
                {counts.some(Boolean) && <ReferenceLine y={spikeThreshold} stroke="#dc2626" strokeDasharray="4 3" />}
                <Area type="linear" dataKey="count" stroke="#2f6db5" strokeWidth={1.5} fill="#dbe5f3" isAnimationActive={false}
                  dot={({ cx, cy, payload, index }) => payload.count > spikeThreshold
                    ? <circle key={index} cx={cx} cy={cy} r={6} fill="#fff" stroke="#dc2626" strokeWidth={2} /> : <g key={index} />}
                  activeDot={{ r: 4, fill: '#1d4ed8' }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="aq-card aq-stats">
          <span>In this view</span>
          <div>
            <p><strong>{data ? (firstStat.value).toLocaleString() : '—'}</strong>{firstStat.label}</p>
            <p><strong className="aq-high">{data ? data.high_severity.toLocaleString() : '—'}</strong>high severity</p>
          </div>
        </div>
      </section>

      <form className="aq-filters" onSubmit={event => { event.preventDefault(); update({ q: new FormData(event.currentTarget).get('q') }); }}>
        <label className="aq-search">
          <Search size={14} aria-hidden="true" />
          <SearchTerms id="queue-terms" />
          <input list="queue-terms" name="q" key={filters.q} defaultValue={filters.q} aria-label="Search signature, signature ID or IP" placeholder="Search alerts or port:22" maxLength={200}
            onBlur={event => { if (event.target.value !== filters.q) update({ q: event.target.value }); }} />
        </label>
        <select aria-label="Original severity" value={filters.severity} onChange={event => update({ severity: event.target.value })}>
          <option value="">All severities</option>
          {[1, 2, 3].map(level => <option key={level} value={level}>{level} – {SEVERITY[level]}</option>)}
        </select>
        <select aria-label="Category" value={filters.category} onChange={event => update({ category: event.target.value })}>
          <option value="">All categories</option>
          {(facets.data?.categories ?? []).map(value => <option key={value}>{value}</option>)}
        </select>
        <select aria-label="Classification" value={filters.classification} onChange={event => update({ classification: event.target.value })}>
          <option value="">Any classification</option>
          {CLASSIFICATIONS.map(value => <option key={value}>{value}</option>)}
        </select>
        <select aria-label="Review status" value={filters.status} onChange={event => update({ status: event.target.value })}>
          <option value="">Any status</option>
          {['Unreviewed', 'In Review', 'Reviewed'].map(value => <option key={value}>{value}</option>)}
        </select>
        {canBeAssigned && <label className="aq-check" title="Needs Investigation alerts a Senior Analyst assigned to you">
          <input type="checkbox" checked={filters.assigned === 'me'} onChange={event => update({ assigned: event.target.checked ? 'me' : '' })} /> Assigned to me
        </label>}
      </form>


      <div className="aq-orderbar">
        <span>Order by</span>
        <div className="aq-segment" role="group" aria-label="Order by">
          {ORDERS.map(([id, label]) => (
            <button type="button" key={id} aria-pressed={order === id} onClick={() => update({ order: id, dir: null })}>{label}</button>
          ))}
        </div>
        <span className="aq-count">
          {data ? countText : 'Loading…'}
          {data?.fallback?.active ? ' · model badges are hidden during fallback' : ''}
          {filters.classification ? ' · during an open round the classification filter uses only your own decisions' : ''}
        </span>
      </div>

      {data?.round_scope && <p className="wf-info aq-round-scope" role="status"><span aria-hidden="true">ⓘ</span>
        <span>Round {data.round_scope.rounds.join(', ')} is open: this queue lists batch {data.round_scope.batches.join(', ')} only.
          Search an alert ID (for example #400) to open an alert from another batch.</span></p>}

      {(hasFilters || fromOverview || fromHeatmap) && (
        <div className="aq-active">
          {hasFilters && <>
            <span>Active filters</span>
            {filters.assigned === 'me' && <Chip label="Assigned to me" onRemove={() => update({ assigned: null })} />}
            {filters.q && <Chip label={`Search: ${filters.q}`} onRemove={() => update({ q: null })} />}
            {filters.severity && <Chip label={`Severity ${filters.severity} – ${SEVERITY[filters.severity]}`} onRemove={() => update({ severity: null })} />}
            {filters.category && <Chip label={`Category: ${filters.category}`} onRemove={() => update({ category: null })} />}
            {filters.classification && <Chip label={`Classification: ${filters.classification}`} onRemove={() => update({ classification: null })} />}
            {filters.status && <Chip label={`Status: ${filters.status}`} onRemove={() => update({ status: null })} />}
            {filters.src_zone && <Chip label={`Source zone: ${filters.src_zone}`} onRemove={() => update({ src_zone: null })} />}
            {inInterval && <Chip label={`Time: ${dayLabel(day)} · ${clock(offset)}–${clock(end)} UTC`} onRemove={() => update({ hour: null, second: null })} />}
            <button type="button" className="aq-link" onClick={clearFilters}>Clear all</button>
          </>}
          {fromOverview && <Link className="aq-link aq-back" to="/">← Back to Overview</Link>}
          {fromHeatmap && <Link className="aq-link aq-back" to={heatmapBack}>← Back to Heatmap</Link>}
        </div>
      )}

      {list.error ? (
        <div className="aq-empty" role="alert">
          <h3>Could not load alerts</h3><p>{list.error.message}</p>
          <button type="button" className="aq-button" onClick={list.reload}>Retry</button>
        </div>
      ) : data && items.length === 0 ? (
        <div className="aq-empty aq-empty-state">
          {/* Wireframe 12: round magnifier, bold title, one line on what to do */}
          <span className="aq-empty-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="11.5" cy="8.5" r="5" /><path d="M7.8 12.2 3.5 16.5" /></svg>
          </span>
          {hasFilters ? <><h3>No matching alerts</h3><p>Suggestions are search terms. Only matching alerts in the current queue appear here. Try another term or clear filters.</p>
            <button type="button" className="aq-button aq-primary aq-empty-button" onClick={clearFilters}>Clear filters</button></>
            : <><h3>No alerts</h3><p>Alerts appear here after the System Admin imports an EVE file.</p></>}
        </div>
      ) : (
        <div className="aq-table-wrap" aria-busy={list.loading}>
          <table className="aq-table">
            {/* Fixed widths (wireframes 10, 14): columns stay put when the order or page changes. */}
            <colgroup><col className="aq-c-prio" /><col className="aq-c-sev" /><col className="aq-c-base" /><col />
              <col className="aq-c-flow" /><col className="aq-c-trend" /><col className="aq-c-time" /><col className="aq-c-status" /></colgroup>
            <thead>
              <tr>
                <th>Priority</th><th>Severity</th><th>Base</th><th>Signature</th><th>Source → Destination</th>
                <th>Signature count<br />last hour</th>
                <SortHeader label="Time" column="time" order={order} dir={dir || 'desc'} onSort={onSort} />
                <SortHeader label="Status" column="status" order={order} dir={dir || 'asc'} onSort={onSort} />
              </tr>
            </thead>
            <tbody>
              {items.map(alert => (
                <tr key={alert.id} data-severity={alert.severity} className={selected === alert.id ? 'aq-selected' : ''} tabIndex={0}
                  onClick={() => open(alert)} onKeyDown={event => { if (event.key === 'Enter') open(alert); }}>
                  <td>
                    <span className="aq-prio-line">
                      <strong>{Math.round(alert.priority)}</strong>
                      {alert.overridden && <span className="aq-badge aq-badge-override">Overridden</span>}
                      {movement(alert).map(badge => <span key={badge.kind} className={`aq-badge aq-badge-${badge.kind}`}>{badge.kind === 'rose' ? '▲ ' : '▼ '}{badge.label}</span>)}
                    </span>
                    <span className="aq-bar" aria-hidden="true"><i className={alert.priority >= HIGH_PRIORITY ? 'high' : ''} style={{ width: `${alert.priority}%` }} /></span>
                  </td>
                  <td><span className={`aq-sev aq-sev-${alert.severity}`}>{SEVERITY[alert.severity]}</span></td>
                  <td>{Math.round(alert.s_base)}</td>
                  <td className="aq-sig"><strong title={`${alert.ref} · ${alert.category}`}>{alert.signature}</strong>
                    {alert.double_review && <span className="aq-badge aq-badge-double" title="In the 20% double-review sample: another reviewer decides this alert independently">Double review</span>}
                    {modelHints(alert).map(badge => <span key={badge.kind} className={`aq-badge aq-badge-${badge.kind}`}>{badge.label}</span>)}</td>
                  <td className="aq-flow">{endpoint(alert.src_ip, alert.src_port)}<br />→ {endpoint(alert.dest_ip, alert.dest_port)}</td>
                  <td><SignatureTrend bins={alert.signature_last_hour} /></td>
                  <td className="aq-time">{shortDate(alert.event_time)}<br />{formatClock(alert.event_time)}</td>
                  <td><span className={`aq-status aq-status-${alert.review_status.replace(' ', '-').toLowerCase()}`}>{alert.review_status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && data.total > 0 && (
        <Pager page={data.page} pages={data.total_pages} label="Alert pages" onChange={number => update({ page: number }, { keepPage: true })}>
          <label>Rows per page:
            <select value={pageSize} onChange={event => update({ rows: event.target.value })}>
              {ROWS.map(rows => <option key={rows}>{rows}</option>)}
            </select>
          </label>
        </Pager>
      )}
    </main>
  );
}

function Chip({ label, onRemove }) {
  return <span className="aq-chip">{label}<button type="button" aria-label={`Remove ${label}`} onClick={onRemove}><X size={12} /></button></span>;
}
