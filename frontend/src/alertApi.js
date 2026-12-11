export const maxAlertSearchLength = 200
export const liveImportPath = '/admin/imports?source=live'
export const liveOverviewPath = '/?source=live'

export function liveQueuePath(query = '') {
  const params = new URLSearchParams({ source: 'live' })
  if (query) params.set('q', query)
  return `/queue?${params}`
}

export function alertDetailPath(id, query = '') {
  const path = `/details/${encodeURIComponent(id)}`
  return query ? `${path}?${new URLSearchParams({ q: query })}` : path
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
    throw new Error(detail)
  }
  if (!payload || typeof payload !== 'object') throw new Error('The alert API did not return JSON. Check that /api is routed to the backend.')
  return payload
}
