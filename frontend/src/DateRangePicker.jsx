// One date-range control for every page with a date filter: a button that shows the chosen UTC days, and a
// panel with From / To, quick picks and Apply. Values are UTC days (YYYY-MM-DD), both ends included.
import { useEffect, useRef, useState } from 'react'
import { CalendarDays, ChevronDown } from 'lucide-react'
import { formatRange } from './api.js'
import './DateRange.css'

const todayUtc = () => new Date().toISOString().slice(0, 10)
const daysBefore = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10)

export function DateRangePicker({ value, onChange, label = 'Date range', emptyLabel = 'All dates', note, latest, align = 'left' }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(value)
  const box = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const outside = (event) => { if (box.current && !box.current.contains(event.target)) setOpen(false) }
    const escape = (event) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', escape) }
  }, [open])

  const apply = (range) => { onChange(range); setOpen(false) }
  const chosen = Boolean(value.from || value.to)
  const text = chosen ? formatRange(value.from, value.to) : emptyLabel
  const end = latest || todayUtc()

  return <div className="dr" ref={box}>
    <button type="button" className="dr-button" data-chosen={chosen || undefined} aria-haspopup="dialog" aria-expanded={open}
      aria-label={`${label} (UTC): ${text}`} onClick={() => { setDraft(value); setOpen(!open) }}>
      <CalendarDays size={16} aria-hidden="true" />
      <span>{text}</span>
      <small>UTC</small>
      <ChevronDown size={15} aria-hidden="true" />
    </button>
    {open && <form className="dr-panel" data-align={align} role="dialog" aria-label={`${label} (UTC)`}
      onSubmit={(event) => { event.preventDefault(); apply(draft) }}>
      <strong>{label} (UTC)</strong>
      {note && <p>{note}</p>}
      <div className="dr-fields">
        <label>From<input type="date" value={draft.from} max={draft.to || undefined} onChange={(event) => setDraft({ ...draft, from: event.target.value })} /></label>
        <label>To<input type="date" value={draft.to} min={draft.from || undefined} onChange={(event) => setDraft({ ...draft, to: event.target.value })} /></label>
      </div>
      <div className="dr-quick" role="group" aria-label="Quick picks">
        <button type="button" onClick={() => apply({ from: daysBefore(end, 6), to: end })}>Last 7 days{latest ? ' with reviews' : ''}</button>
        <button type="button" onClick={() => apply({ from: '', to: '' })}>{emptyLabel}</button>
      </div>
      <div className="dr-actions">
        <button type="button" onClick={() => setOpen(false)}>Cancel</button>
        <button type="submit" className="dr-primary">Apply</button>
      </div>
    </form>}
  </div>
}
