// End-to-end check of a running stack through the same address the browser uses (Node 22+).
// Adapted from the live-alerts branch's check-dashboard.mjs. Run it only against an EMPTY, disposable
// database, with all three TRIAGEKITE_*_PASSWORD accounts set, e.g. with Docker Compose:
//
//   docker compose -p tk-check up --build -d        (with a fresh .env)
//   node check-stack.mjs                            (TRIAGEKITE_HTTP_PORT if not 8080)
//   docker compose -p tk-check down -v              (removes only that project and its volume)
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const env = process.env
const origin = env.TRIAGEKITE_URL || 'http://127.0.0.1:' + Number(env.TRIAGEKITE_HTTP_PORT || 8080)

async function call(path, who, options = {}, status = 200) {
  const headers = { Origin: origin }
  if (who) Object.assign(headers, { Cookie: who.cookie }, options.method && options.method !== 'GET' ? { 'X-CSRF-Token': who.csrf } : {})
  Object.assign(headers, options.headers)  // a test may replace the token on purpose
  const response = await fetch(origin + '/api' + path, { ...options, headers, redirect: 'error' })
  assert.equal(response.status, status, `${options.method || 'GET'} ${path} → ${response.status}: ${await response.clone().text()}`)
  return response
}
const json = async (...args) => (await call(...args)).json()
const send = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

async function signIn(role) {
  const key = 'TRIAGEKITE_' + role.toUpperCase()
  assert(env[key + '_PASSWORD'], 'Set all three TRIAGEKITE_*_PASSWORD variables (as for the stack)')
  const response = await call('/auth/login', null, send('POST', { username: env[key + '_USERNAME'] || role, password: env[key + '_PASSWORD'] }))
  const cookies = response.headers.getSetCookie().map((c) => c.split(';')[0])
  const body = await response.json()
  assert.equal(body.must_change_password, false, 'accounts from environment variables are ready to use')
  return { cookie: cookies.join('; '), csrf: body.csrf_token, role: body.role }
}

assert.deepEqual(await (await fetch(origin + '/api/health/db')).json(), { database: 'ok' })
const admin = await signIn('admin')
const analyst = await signIn('analyst')
const lead = await signIn('lead')
assert.equal((await json('/overview', lead)).total_alerts, 0, 'Use an empty test database')

// Roles are enforced by the API, not only the menu
await call('/overview', null, {}, 401)
for (const path of ['/audit-log', '/users', '/imports', '/models']) await call(path, analyst, {}, 403)
await call('/alerts', admin, {}, 403)                  // the System Admin does not review alerts
await call('/conflicts', analyst, {}, 403)
await call('/reports/review-summary', analyst, {}, 403)
await call('/auth/logout', admin, { method: 'POST', headers: { 'X-CSRF-Token': 'wrong' } }, 403)

// Import: 102 alerts + 1 duplicate + 1 non-alert + 1 invalid line
const batch = randomUUID()
const lines = Array.from({ length: 102 }, (_, i) => JSON.stringify({
  event_type: 'alert', timestamp: `2026-12-12T16:${String(i % 60).padStart(2, '0')}:00.000000+0000`, flow_id: 900000 + i, batch,
  src_ip: '192.0.2.' + (i + 1), src_port: 40000 + i, dest_ip: '198.51.100.7', dest_port: 22, proto: 'TCP',
  alert: { signature_id: 9000000 + (i % 3), signature: `Check signature ${i % 3}`, severity: 1 + (i % 3), category: 'Check' },
}))
const body = new FormData()
body.append('file', new Blob([[...lines, lines[0], '{"event_type":"flow"}', 'invalid'].join('\n')]), 'check.json')
body.append('batch', 'B1')  // every file belongs to a batch of the manifest
await call('/imports', lead, { method: 'POST', body }, 403)
const result = await json('/imports', admin, { method: 'POST', body }, 201)
assert.deepEqual([result.imported, result.duplicates, result.non_alert, result.rejected], [102, 1, 1, 1])
assert.equal((await json('/overview', analyst)).total_alerts, 102)

// Search by IP and by alert ID; paging
const byIp = await json('/alerts?q=192.0.2.17', analyst)
assert(byIp.items.some((a) => a.src_ip === '192.0.2.17'))
const first = byIp.items.find((a) => a.src_ip === '192.0.2.17')
assert.equal((await json(`/alerts?q=%23${first.id}`, analyst)).items[0].id, first.id)
const page1 = await json('/alerts?page=1&page_size=25', analyst)
const page5 = await json('/alerts?page=5&page_size=25', analyst)
assert.equal(page1.total, 102); assert.equal(page5.items.length, 2)

// Review, stale tab, repeated click, revision
const review = (who, id, classification, reason_code, extra = {}) =>
  call(`/alerts/${id}/feedback`, who, send('POST', { classification, reason_code, confidence: 'High', notes: '', ...extra }), extra.expect ?? 201)
const original = await (await review(analyst, first.id, 'Confirmed Threat', 'Confirmed malicious', { previous_id: null })).json()
await review(analyst, first.id, 'False Positive', 'Known scanner', { previous_id: null, expect: 409 })
const again = await (await review(analyst, first.id, 'Confirmed Threat', 'Confirmed malicious', { previous_id: original.record.id })).json()
assert.equal(again.unchanged, true)
await review(analyst, first.id, 'False Positive', 'Known scanner', { previous_id: original.record.id })
await review(lead, first.id, 'Confirmed Threat', 'Policy violation')

// Feedback History: the analyst sees own and live records; lead sees both reviewers; the conflict is listed
const history = await json(`/feedback?alert_id=${first.id}`, lead)
assert(history.items.length >= 3)
const conflicts = await json('/conflicts', lead)
assert(conflicts.open.some((c) => c.alert_id === first.id))

// Report agrees with Analytics; the analyst cannot run it
const summary = await json('/reports/review-summary', admin)
assert.equal(summary.total_alerts, 102); assert.equal(summary.reviewed_alerts, 1); assert.equal(summary.revisions, 1)
assert.equal(summary.classifications.find((c) => c.label === 'Conflicting').count, 1)
const analytics = await json('/analytics/overview?source=all', lead)
assert.equal(analytics.total_alerts, summary.total_alerts)
assert.equal(Number(analytics.conflicting?.count ?? analytics.conflicting), 1)

// Sign-out ends the session on the server
await call('/auth/logout', analyst, { method: 'POST' })
await call('/overview', analyst, {}, 401)
console.log('Passed: health, roles, import counts, search by IP and ID, paging, stale-save refusal, revisions, conflicts, report and sign-out.')
