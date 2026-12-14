// Node 22+. Run only against an empty, disposable Compose project.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const env = process.env
const origin = 'http://127.0.0.1:' + Number(env.TRIAGEKITE_HTTP_PORT || 8080)
async function request(path, token, options = {}, status = 200) {
  const response = await fetch(origin + '/api' + path, {
    ...options, redirect: 'error',
    headers: { Origin: origin, ...options.headers, ...(token && { Cookie: token }) },
  })
  assert.equal(response.status, status, path)
  return response
}
const post = (data) => ({
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
})
async function signIn(role) {
  const key = 'TRIAGEKITE_' + role.toUpperCase()
  assert(env[key + '_PASSWORD'], 'Set all three test account passwords')
  const response = await request('/auth/login', null, post({
    username: env[key + '_USERNAME'] || role, password: env[key + '_PASSWORD'],
  }))
  return response.headers.get('set-cookie').split(';')[0]
}
async function get(path, token = admin) {
  return (await request(path, token)).json()
}
const admin = await signIn('admin')
const analyst = await signIn('analyst')
const lead = await signIn('lead')
assert.equal((await get('/stats/overview')).total_alerts, 0, 'Use an empty test database')
assert.equal((await get('/stats/analytics')).totals.saves, 0)
await request('/stats/overview', null, {}, 401)
await request('/admin/audit-log', analyst, {}, 403)
await request('/conflicts', analyst, {}, 403)
await request('/admin/users', analyst, {}, 403)
assert.equal((await get('/admin/users')).users.length, 3)
await request('/auth/preferences', analyst, { ...post({ timezone: 'Asia/Singapore', feedback_rows: 5 }), method: 'PUT' })
assert.equal((await get('/auth/me', analyst)).timezone, 'Asia/Singapore')
assert.equal((await get('/auth/me', admin)).timezone, 'UTC')
await request('/auth/preferences', analyst, { ...post({ timezone: 'Invalid', feedback_rows: 5 }), method: 'PUT' }, 422)
await request('/reports/review-summary', analyst, {}, 403)
await request('/auth/logout', admin, { method: 'POST', headers: { Origin: 'https://invalid.example' } }, 403)

const batch = randomUUID()
const lines = Array.from({ length: 102 }, (_, i) => JSON.stringify({
  event_type: 'alert', src_ip: '192.0.2.' + (i + 1), batch,
  timestamp: i === 0 ? 'unknown' : i === 1 ? '2026-12-13T00:15:00+0800' : '2026-12-12T16:30:00Z',
  alert: { signature_id: i + 1, signature: i ? 'Test B' : 'Test A', severity: i ? 1 : null, category: 'Check' },
}))
const body = new FormData()
body.append('file', new Blob([[...lines, lines[0], '{}', 'invalid'].join('\n')]), 'check.json')
await request('/imports', lead, { method: 'POST', body }, 403)
const result = await (await request('/imports', admin, { method: 'POST', body })).json()
assert.deepEqual([result.imported, result.duplicates, result.rejected, result.skipped_non_alerts], [102, 1, 1, 1])
const overview = await get('/stats/overview')
assert.equal(overview.missing_time, 1)
assert.equal(overview.hourly.length, 1)
assert.equal(overview.hourly[0].count, 101)
assert.equal(overview.top_signatures[0].count, 101)
assert.equal(overview.latest_unreviewed_severity_1_alerts.length, 5)
const scope = '?severity=1&category=Check&reviewStatus=unreviewed&hour=' + overview.hourly[0].hour
const first = await get('/alerts' + scope)
assert.equal(first.alerts.length, 100)
const second = await get('/alerts' + scope + '&before=' + first.next_before)
assert.equal(second.alerts.length, 1)
assert.equal(second.next_before, null)
assert.equal((await get('/alerts?severity=other&signature=Test%20A')).alerts.length, 1)
assert.equal((await get('/alerts?q=Test%20A')).alerts.length, 1)
const id = result.alert_ids[0]
const path = '/alerts/' + id + '/reviews'
const threat = { classification: 'Confirmed Threat', reason: 'Confirmed malicious', confidence: 'High' }
const fp = { classification: 'False Positive', reason: 'Authorised test', confidence: 'High' }
const saved = await (await request(path, analyst, post(threat))).json()
await request(path, admin, post(fp))
assert.equal((await get('/conflicts', lead)).conflicts.length, 1)
await request(path, analyst, post(fp), 409)
await request(path, analyst, post({ ...fp, previous_id: saved.id }))
assert.equal((await get('/conflicts', lead)).conflicts.length, 0)
assert.equal((await get('/status-history', analyst)).events.length, 2)
assert.equal((await get('/admin/audit-log')).events.filter((e) => e.alert_id === id).length, 3)
const personal = await get('/stats/analytics?days=7', analyst)
assert.equal(personal.totals.saves, 2)
assert.equal(personal.reviewers.length, 1)
const team = await get('/stats/analytics?days=all', lead)
assert.equal(team.totals.saves, 3)
assert.equal(team.totals.alerts, 1)
assert.equal(team.totals.latest_fp, 1)
assert.equal(team.totals.revisions, 1)
assert.equal(team.signatures[0].latest_fp, 1)
assert.equal((await get('/reports/review-summary', lead)).reviewed_alerts, 1)
assert.equal((await get('/alerts?reviewStatus=reviewed')).alerts.length, 1)
// Cross the insert batch boundary and repeat an event in a later batch.
const extra = new FormData()
const rows = Array.from({ length: 251 }, (_, i) => JSON.stringify({
  event_type: 'alert', batch, index: i, alert: { signature_id: 402, signature: 'Batch check' },
}))
extra.append('file', new Blob([[...rows, rows[0]].join('\n')]), 'batch.json')
const inserted = await (await request('/imports', admin, { method: 'POST', body: extra })).json()
assert.deepEqual([inserted.imported, inserted.duplicates, new Set(inserted.alert_ids).size], [251, 1, 251])
assert.equal((await get('/stats/overview')).total_alerts, 353)
for (const token of [admin, lead, analyst]) await request('/auth/logout', token, { method: 'POST' })
console.log('Passed import, UTC grouping, queue pagination, search, roles, conflicts, revisions and aggregation.')
