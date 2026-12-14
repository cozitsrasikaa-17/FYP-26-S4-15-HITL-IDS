export const liveOnly = (import.meta.env.VITE_LIVE_ONLY ?? String(import.meta.env.PROD)) === 'true'
export const maxAlertSearchLength = 200
export const liveImportPath = '/admin/imports?source=live'
export const liveOverviewPath = '/?source=live'
export const liveReportPath = '/reports/round-quality?source=live'

export function liveFeedbackPath(alertId) {
  const params = new URLSearchParams({ source: 'live' })
  if (alertId != null) params.set('alert_id', alertId)
  return `/feedback-history?${params}`
}

export function signInPath(next = liveOverviewPath) {
  return `/login?${new URLSearchParams({ next })}`
}

const queueKeys = ['severity', 'category', 'signature', 'reviewStatus', 'hour', 'before']

export function queueFilters(params) {
  return Object.fromEntries(queueKeys.filter((key) => params.has(key)).map((key) => [key, params.get(key)]))
}

export function liveQueuePath(query = '', filters = {}) {
  const params = new URLSearchParams({ source: 'live', ...filters })
  if (query) params.set('q', query)
  return `/queue?${params}`
}

export function alertDetailPath(id, query = '', filters = {}) {
  const path = `/details/${encodeURIComponent(id)}`
  const params = new URLSearchParams(filters)
  if (query) params.set('q', query)
  return params.size ? `${path}?${params}` : path
}

export async function requestAlertApi(path, options) {
  let response
  try {
    response = await fetch(`/api${path}`, options)
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw new Error('Could not reach the alert API. Check that the backend is running.')
  }

  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = typeof payload?.detail === 'string' ? payload.detail : `The alert API returned HTTP ${response.status}.`
    const error = new Error(detail)
    error.status = response.status
    const seconds = Number(response.headers.get('Retry-After'))
    if (Number.isFinite(seconds) && seconds > 0) error.retryAfter = seconds
    throw error
  }
  if (!payload || typeof payload !== 'object') throw new Error('The alert API did not return JSON. Check that /api is routed to the backend.')
  return payload
}

export function alertJson(method, data) {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
}
