// Small pieces shared by the pages redrawn to the wireframes (07–09, 17–20, 24–25, 27).
import './Wireframe.css'

// "Page 1 of 9 ‹ Prev 1 2 3 … Next ›" (wireframes 08 and 24)
// One pager for every list (Alert Queue, Feedback History, Audit Logs, Data Import): first page, the pages next to the
// current one, last page; the current page is a filled box. `children` holds extra controls (the queue's Rows per page).
export function Pager({ page, pages, onChange, label = 'Pages', children }) {
  const total = Math.max(1, pages || 1)
  const shown = [...new Set([1, page - 1, page, page + 1, total].filter((n) => n >= 1 && n <= total))].sort((a, b) => a - b)
  return <nav className="wf-pager" aria-label={label}>
    <span className="wf-pager-count">Page {page} of {total}</span>
    {total > 1 && <>
      <button type="button" disabled={page === 1} onClick={() => onChange(page - 1)}>‹ Prev</button>
      {shown.map((n, index) => <span key={n} className="wf-pager-group">
        {index > 0 && n - shown[index - 1] > 1 && <span aria-hidden="true">…</span>}
        <button type="button" className="wf-pager-num" aria-current={n === page ? 'page' : undefined} aria-label={`Page ${n}`} onClick={() => onChange(n)}>{n}</button>
      </span>)}
      <button type="button" disabled={page === total} onClick={() => onChange(page + 1)}>Next ›</button>
    </>}
    {children}
  </nav>
}

const DOTS = { High: '●●●', Medium: '●●○', Low: '●○○' }
export function Confidence({ value }) {
  return value ? <span className="wf-confidence"><span aria-hidden="true">{DOTS[value]}</span> {value}</span> : '—'
}

// Dashed placeholder for an empty, error or loading state (wireframes 18 and 25)
export function StateBox({ title, children, onRetry, tall = false }) {
  return <div className={`wf-state${tall ? ' tall' : ''}`} role={onRetry ? 'alert' : 'status'}>
    <p><strong>{title}</strong></p>
    {children && <p>{children}</p>}
    {onRetry && <button type="button" className="wf-link-button" onClick={onRetry}>Retry</button>}
  </div>
}

export function StatusPill({ status }) {
  const tone = status === 'Reviewed' ? 'reviewed' : status === 'In Review' ? 'in-review' : 'unreviewed'
  return <span className={`wf-status ${tone}`}>{status}</span>
}


// Horizontal bars "label ▇▇▇▇ value" with an optional dashed gate (wireframes 32–34, 36)
export function HBars({ rows, max, gate, gateLabel = '', labelWidth = 160, format = (v) => v }) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.value ?? 0))
  return <div className="ad-hbars" style={{ '--label': `${labelWidth}px` }}>
    {rows.map((row) => <div className="ad-hbar" key={row.key ?? row.label}>
      <span>{row.label}</span>
      <span className={`track${row.plain ? ' plain' : ''}`}>
        {row.value != null && <span className={`fill ${row.tone ?? ''}`} style={{ width: `${Math.min(100, (row.value / top) * 100)}%`, display: 'block' }} />}
        {gate != null && <span className="gate" style={{ left: `${(gate / top) * 100}%` }} aria-hidden="true" />}
      </span>
      <b>{row.value == null ? '—' : format(row.value)}</b>
    </div>)}
    {gate != null && <div className="ad-gate-label" aria-hidden="true"><span style={{ left: `${(gate / top) * 100}%` }}>{gateLabel || format(gate)}</span></div>}
  </div>
}

// Key for the dashed red line on activity charts. It sits above the chart, so no label covers the curve.
export function ThresholdKey({ children }) {
  return <p className="threshold-key"><span className="threshold-key-line" aria-hidden="true" />{children}</p>
}
