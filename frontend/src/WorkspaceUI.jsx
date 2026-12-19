import { useEffect, useRef } from 'react'
import { AlertCircle, ChevronLeft, ChevronRight, Inbox, X } from 'lucide-react'

export function WorkspacePage({ title, description, actions, children }) {
  return (
    <main className="workspace-page">
      <header className="workspace-heading">
        <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
        {actions && <div className="workspace-actions">{actions}</div>}
      </header>
      {children}
    </main>
  )
}

export function Panel({ title, description, action, children }) {
  return (
    <section className="workspace-panel">
      {title && <header className="workspace-panel-heading"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{action}</header>}
      {children}
    </section>
  )
}

export function Button({ kind = 'secondary', type = 'button', children, ...props }) {
  return <button type={type} className="workspace-button" data-kind={kind} {...props}>{children}</button>
}

export function Badge({ tone = 'neutral', children }) {
  return <span className="workspace-badge" data-tone={tone}>{children}</span>
}

export function Notice({ tone = 'info', children }) {
  return <div className="workspace-notice" data-tone={tone} role={tone === 'error' ? 'alert' : 'status'}>{children}</div>
}

export function EmptyState({ title, children, action, error = false }) {
  const Icon = error ? AlertCircle : Inbox
  return (
    <div className="workspace-empty" role={error ? 'alert' : undefined}>
      <span><Icon aria-hidden="true" size={22} /></span>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  )
}

export function Field({ label, children, hint }) {
  return <label className="workspace-field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
}

export function SelectField({ label, options, value, onChange, ...props }) {
  return <Field label={label}><select value={value} onChange={(event) => onChange(event.target.value)} {...props}>
    {options.map((item) => {
      const option = typeof item === 'string' ? { value: item, label: item } : item
      return <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>
    })}
  </select></Field>
}

export function Check({ children, checked, onChange, ...props }) {
  return <label className="workspace-check"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} {...props} />{children}</label>
}

export function DataTable({ columns, rows, caption, empty = 'No records found.' }) {
  if (!rows.length) return <EmptyState title={empty} />
  return (
    <div className="workspace-table-scroll" tabIndex={0} role="region" aria-label={caption}>
      <table className="workspace-table">
        <caption className="sr-only">{caption}</caption>
        <thead><tr>{columns.map(({ key, label }) => <th key={key} scope="col">{label}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id}>
          {columns.map(({ key, render }, index) => {
            const content = render ? render(row) : row[key]
            return index === 0 ? <th key={key} scope="row">{content}</th> : <td key={key}>{content}</td>
          })}
        </tr>)}</tbody>
      </table>
    </div>
  )
}

export function Pagination({ page, total, size, onChange }) {
  const last = Math.max(1, Math.ceil(total / size))
  return (
    <div className="workspace-pagination">
      <p>{total ? `Showing ${(page - 1) * size + 1}–${Math.min(page * size, total)} of ${total}` : 'No records'}</p>
      {last > 1 && <div className="workspace-actions">
        <Button aria-label="Previous page" disabled={page === 1} onClick={() => onChange(page - 1)}><ChevronLeft size={16} /></Button>
        <span>{page} / {last}</span>
        <Button aria-label="Next page" disabled={page === last} onClick={() => onChange(page + 1)}><ChevronRight size={16} /></Button>
      </div>}
    </div>
  )
}

export function Stats({ items }) {
  return <dl className="workspace-stats">{items.map(({ label, value, detail, tone }) => (
    <div className="workspace-panel" key={label} data-tone={tone}><dt>{label}</dt><dd>{value}{detail && <span>{detail}</span>}</dd></div>
  ))}</dl>
}

export function Facts({ items }) {
  return <dl className="workspace-facts">{items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
}

export function Modal({ title, description, onClose, children, wide = false }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return <dialog ref={ref} className="workspace-dialog" data-wide={wide} aria-label={title}
    onCancel={(event) => { event.preventDefault(); onClose() }}>
    <div className="workspace-dialog-content">
      <header className="workspace-panel-heading">
        <div><h2>{title}</h2>{description && <p>{description}</p>}</div>
        <Button kind="quiet" aria-label="Close dialog" onClick={onClose}><X size={18} /></Button>
      </header>
      {children}
    </div>
  </dialog>
}

// Right-hand side panel (wireframes 13 and 26): a modal dialog docked to the right, full height, with a footer row.
export function SidePanel({ title, onClose, children, footer }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} className="side-panel" aria-label={title} onCancel={(event) => { event.preventDefault(); onClose() }}
    onClick={(event) => { if (event.target === ref.current) onClose() }}>
    <header className="side-panel-head"><h2>{title}</h2>
      <button type="button" className="side-panel-x" aria-label="Close panel" onClick={onClose}><X size={18} /></button></header>
    <div className="side-panel-body">{children}</div>
    {footer && <footer className="side-panel-foot">{footer}</footer>}
  </dialog>
}
