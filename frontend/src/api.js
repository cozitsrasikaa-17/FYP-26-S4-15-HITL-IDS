// Thin client for the TriageKite API (backend/). The session lives in an HttpOnly cookie that
// JavaScript cannot read; every change request also sends the CSRF token the server issued.
import { useCallback, useEffect, useRef, useState } from 'react'

let csrfToken = ''
const sessionListeners = new Set()

export function setCsrfToken(token) {
  csrfToken = token || ''
}

// Called when the server says the session is gone (signed out elsewhere, idle timeout, deactivated).
export function onSessionLost(listener) {
  sessionListeners.add(listener)
  return () => sessionListeners.delete(listener)
}

export class ApiError extends Error {
  constructor(status, body = {}) {
    super(body.message || (status ? `Request failed (${status}).` : 'Request failed.'))
    this.status = status
    this.code = body.code || 'error'
    this.body = body
  }
}

function readCookie(name) {
  return document.cookie.split('; ').find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1) ?? ''
}

export function query(params = {}) {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '' && value !== false) search.set(key, String(value))
  })
  const text = search.toString()
  return text ? `?${text}` : ''
}

export async function api(path, { method = 'GET', body, form, signal, headers: extra = {} } = {}) {
  const headers = { Accept: 'application/json', ...extra }
  if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken || readCookie('tk_csrf')
  let payload
  if (form) payload = form
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }
  let response
  try {
    response = await fetch(`/api${path}`, { method, headers, body: payload, credentials: 'same-origin', signal })
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw new ApiError(0, { code: 'network', message: 'The server cannot be reached. Check that the backend is running, then retry.' })
  }
  const data = response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok) {
    const error = new ApiError(response.status, data ?? {})
    const lost = response.status === 401 && !path.startsWith('/auth/login')
    if (lost || error.code === 'password_change_required') sessionListeners.forEach((listener) => listener(error))
    throw error
  }
  return data
}

// Loads `path` and reloads when it changes. Returns { data, error, loading, reload }.
export function useApi(path, { keep = true } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: Boolean(path) })
  const [tick, setTick] = useState(0)
  const keepRef = useRef(keep)
  useEffect(() => {
    if (!path) return undefined
    const controller = new AbortController()
    // Keep the previous data while reloading so tables do not jump (PUM 4.15 loading state).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState((current) => ({ data: keepRef.current ? current.data : null, error: null, loading: true }))
    api(path, { signal: controller.signal })
      .then((data) => setState({ data, error: null, loading: false }))
      .catch((error) => { if (error.name !== 'AbortError') setState((current) => ({ data: current.data, error, loading: false })) })
    return () => controller.abort()
  }, [path, tick])
  const reload = useCallback(() => setTick((value) => value + 1), [])
  return { ...state, reload }
}

// Display preferences (wireframe 54), set from the signed-in user's saved preferences.
let display = { timezone: 'UTC', date_format: 'DD MMM YYYY', rows_per_page: 25 }

export function setDisplayPreferences(preferences) {
  display = { ...display, ...(preferences ?? {}) }
}

export function displayPreferences() {
  return display
}

function parts(date, timeZone) {
  const values = {}
  new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).forEach(({ type, value }) => { values[type] = value })
  values.monthNumber = new Intl.DateTimeFormat('en-GB', { timeZone, month: '2-digit' }).format(date)
  return values
}

function zoneLabel(date, timeZone) {
  if (timeZone === 'UTC') return 'UTC'
  return new Intl.DateTimeFormat('en-GB', { timeZone, timeZoneName: 'short' }).formatToParts(date)
    .find(({ type }) => type === 'timeZoneName')?.value ?? timeZone
}

export function formatDate(iso, { timeZone = display.timezone } = {}) {
  if (!iso) return '—'
  const date = new Date(iso)
  const p = parts(date, timeZone)
  return {
    'YYYY-MM-DD': `${p.year}-${p.monthNumber}-${p.day}`,
    'DD/MM/YYYY': `${p.day}/${p.monthNumber}/${p.year}`,
    'MM/DD/YYYY': `${p.monthNumber}/${p.day}/${p.year}`,
  }[display.date_format] ?? `${p.day} ${p.month} ${p.year}`
}

// A UTC day (YYYY-MM-DD) in the user's date format, and the short form used on chart axes ("16 Dec").
export function formatDay(day) {
  return day ? formatDate(`${day}T00:00:00Z`, { timeZone: 'UTC' }) : '—'
}

export function formatDayShort(day) {
  if (!day) return '—'
  const p = parts(new Date(`${day}T00:00:00Z`), 'UTC')
  return display.date_format === 'DD MMM YYYY' ? `${p.day} ${p.month}` : formatDay(day).replace(/[-/]?\d{4}[-/]?/, '')
}

// A range of UTC days for date-range buttons: "10–16 Dec 2026", "28 Nov – 03 Dec 2026", "From 10 Dec 2026".
export function formatRange(from, to) {
  if (!from && !to) return ''
  if (!to) return `From ${formatDay(from)}`
  if (!from) return `Until ${formatDay(to)}`
  if (from === to) return formatDay(from)
  if (display.date_format === 'DD MMM YYYY') {
    const a = parts(new Date(`${from}T00:00:00Z`), 'UTC'), b = parts(new Date(`${to}T00:00:00Z`), 'UTC')
    if (a.year === b.year && a.month === b.month) return `${a.day}–${formatDay(to)}`
    if (a.year === b.year) return `${a.day} ${a.month} – ${formatDay(to)}`
  }
  return `${formatDay(from)} – ${formatDay(to)}`
}

// Date and time in the user's time zone and date format, with the zone named (UTC by default).
export function formatTime(iso, { seconds = false, zone = true, timeZone = display.timezone } = {}) {
  if (!iso) return '—'
  const date = new Date(iso)
  const p = parts(date, timeZone)
  const time = `${p.hour}:${p.minute}${seconds ? `:${p.second}` : ''}`
  return `${formatDate(iso, { timeZone })} ${time}${zone ? ` ${zoneLabel(date, timeZone)}` : ''}`
}

export function formatClock(iso, { seconds = false, timeZone = display.timezone } = {}) {
  if (!iso) return '—'
  const p = parts(new Date(iso), timeZone)
  return `${p.hour}:${p.minute}${seconds ? `:${p.second}` : ''}`
}

// Fired when the scores in use may have changed (the queue applied a new model), so the top bar reloads its status.
export const MODEL_CHANGED = 'triagekite:model-changed'
export function announceModelChange() {
  window.dispatchEvent(new Event(MODEL_CHANGED))
}

// Wireframes 10, 14 and 23: a priority bar (and the score on Alert Details) is red from this score up, blue below.
export const HIGH_PRIORITY = 70

// P-29 activity-outlier rule, sent with the signed-in user (/api/auth/me). Same rule as the backend (app/outliers.py):
// a count above median + k × max(MAD, minimum MAD) is circled on the activity charts. Display only.
let outlierRule = { mad_multiplier: 3, min_mad: 1 }

export function setOutlierRule(rule) {
  if (rule) outlierRule = { ...outlierRule, ...rule }
}

function medianOf(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

export function outlierThreshold(values) {
  if (!values.length) return 0
  const median = medianOf(values)
  const mad = medianOf(values.map((value) => Math.abs(value - median)))
  return Math.round((median + outlierRule.mad_multiplier * Math.max(mad, outlierRule.min_mad)) * 10) / 10
}
