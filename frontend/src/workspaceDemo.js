import { useEffect, useState } from 'react'

export const roles = {
  analyst: { label: 'Security Analyst', name: 'Analyst A', initials: 'AA', username: 'analyst01' },
  lead: { label: 'Senior Analyst / SOC Lead', name: 'Lead S', initials: 'SL', username: 'senior01' },
  admin: { label: 'System Admin', name: 'Admin K', initials: 'SA', username: 'admin01' },
}

export const classifications = ['Confirmed Threat', 'False Positive', 'Needs Investigation']
export const reasonsByClassification = {
  'Confirmed Threat': ['Confirmed malicious', 'Policy violation', 'Other'],
  'False Positive': ['Authorised test', 'Known scanner', 'Internal admin tool', 'Other'],
  'Needs Investigation': ['Insufficient evidence', 'Insufficient context'],
}

export const classificationTone = {
  'Confirmed Threat': 'danger', 'False Positive': 'success', 'Needs Investigation': 'warning',
}

const wireframeFeedback = [
  ['#0972', roles.analyst.name, 'False Positive', 'Internal admin tool', 'High', '2026-12-05T15:31:00Z'],
  ['#0998', 'Analyst B', 'False Positive', 'Internal admin tool', 'Medium', '2026-12-04T16:12:00Z'],
  ['#0990', roles.analyst.name, 'Needs Investigation', 'Insufficient context', 'Medium', '2026-12-04T15:40:00Z'],
].map(([alert, analyst, classification, reason, confidence, time]) => ({
  id: `review-${alert.slice(1)}`, alert, analyst, classification, reason, confidence, time, type: 'Original', round: 'Live',
}))

export const simulatedFeedback = {
  id: 'review-simulated-0841', alert: '#0841', analyst: 'sim-user', classification: 'False Positive', reason: 'Other',
  confidence: 'High', time: '2026-12-02T14:00:00Z', type: 'Original', round: 'R4',
}

export const feedback = wireframeFeedback.concat([
  ['A-10472', 'ET SCAN Potential SSH Scan', 'Analyst A', 'B3', 'Confirmed Threat', 'Confirmed malicious', 'High', 'Revision 1', 'Confidence Medium → High', '28', '15:31'],
  ['A-10472', 'ET SCAN Potential SSH Scan', 'Analyst A', 'B3', 'Confirmed Threat', 'Confirmed malicious', 'Medium', 'Original', 'Repeated SSH auth from NAT', '28', '15:20'],
  ['A-10301', 'ET SCAN Nmap Scripting Engine', 'Analyst A', 'B3', 'Confirmed Threat', 'Confirmed malicious', 'High', 'Original', 'SMB probing from NAT host', '28', '14:12'],
  ['A-10612', 'ET SCAN Possible Nmap User-Agent', 'Analyst B', 'B3', 'False Positive', 'Known scanner', 'Medium', 'Original', 'Matches approved inventory scan', '28', '14:40'],
  ['A-10412', 'ET SCAN Possible Nmap User-Agent', 'Analyst C', 'B2', 'False Positive', 'Known scanner', 'Medium', 'Original', 'Scanner in asset list', '27', '17:20'],
  ['A-10388', 'ET POLICY Outbound DNS query', 'Analyst B', 'B2', 'False Positive', 'Internal admin tool', 'Medium', 'Original', 'Resolver set on workstation', '27', '16:52'],
  ['A-10102', 'ET SCAN Suspicious inbound MSSQL', 'Analyst B', 'B2', 'Confirmed Threat', 'Policy violation', 'Medium', 'Original', 'Unexpected inbound connection', '27', '16:05'],
  ['A-10095', 'ET POLICY Windows Update UA', 'Analyst A', 'B2', 'False Positive', 'Other', 'High', 'Original', 'Expected patch traffic', '27', '15:48'],
  ['A-10297', 'ET INFO HTTP Request to *.top', 'Analyst B', 'B2', 'False Positive', 'Authorised test', 'High', 'Independent review', 'Red-team test, 4 July', '27', '15:40'],
  ['A-10297', 'ET INFO HTTP Request to *.top', 'Analyst A', 'B2', 'Confirmed Threat', 'Confirmed malicious', 'Medium', 'Independent review', 'Looks like C2; new domain', '27', '15:02'],
].map(([alert, signature, analyst, round, classification, reason, confidence, type, note, day, time], index) => ({
  id: `review-${index}`, alert, signature, analyst, round, classification, reason, confidence, type, note,
  time: `2026-11-${day}T${time}:00`,
})))

export const statusHistory = [
  ['A-10472', 'ET SCAN Potential SSH Scan', 'Analyst A', 'In Review', 'Reviewed', '28', '15:20:41'],
  ['A-10472', 'ET SCAN Potential SSH Scan', 'Analyst A', 'Unreviewed', 'In Review', '28', '14:58:09'],
  ['A-10612', 'ET SCAN Possible Nmap User-Agent', 'Analyst B', 'In Review', 'Reviewed', '28', '14:40:12'],
  ['A-10301', 'ET SCAN Nmap Scripting Engine', 'Analyst A', 'In Review', 'Reviewed', '28', '14:12:37'],
  ['A-10301', 'ET SCAN Nmap Scripting Engine', 'Analyst A', 'Unreviewed', 'In Review', '28', '13:55:18'],
  ['A-10095', 'ET POLICY Windows Update UA', 'Analyst A', 'In Review', 'Reviewed', '27', '15:48:02'],
  ['A-10472', 'ET SCAN Potential SSH Scan', 'System', '—', 'Unreviewed', '27', '14:02:18'],
].map(([alert, signature, analyst, previous, status, day, time], index) => ({
  id: `status-${index}`, alert, signature, analyst, previous, status, time: `2026-11-${day}T${time}`,
}))

const conflicts = [
  ['A-10297', 'ET INFO HTTP Request to *.top', 3, 'B2', 'Analyst A', 'Analyst B'],
  ['A-10188', 'ET SCAN Nmap Scripting Engine', 2, 'B2', 'Analyst C', 'Analyst B'],
  ['A-10142', 'ET POLICY SSH session in progress', 2, 'B2', 'Analyst D', 'Analyst A'],
  ['A-10066', 'ET SCAN Potential FTP Brute-Force', 1, 'B1', 'Analyst B', 'Analyst C'],
  ['A-10488', 'ET POLICY Outbound DNS query', 2, 'B3', 'Analyst B', 'Analyst C'],
].map(([id, signature, severity, round, first, second]) => ({
  id, signature, severity, round,
  time: round === 'B1' ? '2026-11-26T17:30:00' : round === 'B3' ? '2026-11-28T18:00:00' : '2026-11-27T18:00:00',
  reviews: [
    { analyst: first, classification: 'Confirmed Threat', reason: 'Confirmed malicious', confidence: 'Medium', note: 'Unexpected traffic for this service.', time: '15:02' },
    { analyst: second, classification: 'False Positive', reason: 'Authorised test', confidence: 'High', note: 'Traffic matches the approved test window.', time: '15:40' },
  ],
}))

const wireframeConflict = {
  id: '#1005',
  signature: 'ET DOS Possible LOIC HTTP flood',
  severity: 1,
  round: 'R2',
  time: '2026-11-12T16:00:00Z',
  exampleDecision: { classification: 'Confirmed Threat', reason: 'Confirmed malicious' },
  reviews: [
    { analyst: 'analyst01', type: 'Original', classification: 'Confirmed Threat', reason: 'Confirmed malicious', confidence: 'High', note: 'Burst of HTTP GET requests from one source, matches LOIC.', time: '12 Nov 15:12 UTC' },
    { analyst: 'analyst02', type: 'Independent review', classification: 'False Positive', reason: 'Authorised test', confidence: 'Medium', note: 'Looks like a scheduled load test of the web server.', time: '12 Nov 15:40 UTC' },
  ],
}

const investigations = [
  ['#0985', 'ET INFO Executable download', 'Analyst B', 'Unclear traffic'],
  ['#0951', 'ET SCAN Potential SSH Scan', roles.analyst.name, 'Odd source port', 'Analyst B'],
  ['#0944', 'ET DNS Query to a *.top domain', 'Analyst B', 'Unknown domain owner', roles.analyst.name],
  ['#0921', 'ET POLICY TLS self-signed cert', 'Analyst C', 'Unknown certificate issuer'],
  ['#0907', 'ET SCAN Potential FTP Brute-Force', roles.analyst.name, 'Partial session only', roles.analyst.name],
  ['#0893', 'ET INFO Windows Update', 'Analyst B', 'Unusual update host', 'Analyst C'],
].map(([id, signature, analyst, note, assignee], index) => ({ id, signature, analyst, note, assignee, ageDays: index + 1 }))

const retiredInvestigationSamples = new Set(['A-10255', 'A-10231'])

const flags = [
  { id: 'FLAG-02', round: 'B2', analyst: 'Analyst D', time: '27 Nov 17:52', reason: 'Authorised test', alerts: ['A-10133', 'A-10141', 'A-10158'], duration: 9 },
  { id: 'FLAG-03', round: 'B3', analyst: 'Analyst B', time: '28 Nov 16:05', reason: 'Known scanner', alerts: ['A-10348', 'A-10350', 'A-10351'], duration: 11 },
  { id: 'FLAG-01', round: 'B1', analyst: 'Analyst C', time: '26 Nov 18:20', outcome: 'Kept excluded', note: 'The scope of the test could not be confirmed.', alerts: [], duration: 12 },
]

const users = [
  ['analyst01', 'Analyst A', 'analyst', 'Active', '28 Nov, 08:52', 158],
  ['analyst_b', 'Analyst B', 'analyst', 'Active', '28 Nov, 14:40', 130],
  ['analyst_c', 'Analyst C', 'analyst', 'Active', '28 Nov, 13:55', 118],
  ['analyst_d', 'Analyst D', 'analyst', 'Deactivated', '27 Nov, 17:40', 85],
  ['analyst_e', 'Analyst E', 'analyst', 'Locked', '—', 0],
  ['senior01', 'Lead S', 'lead', 'Active', '28 Nov, 13:30', 22],
  ['admin01', 'Admin K', 'admin', 'Active', '28 Nov, 15:50', 0],
].map(([id, name, role, status, lastSignIn, records]) => ({ id, name, role, status, lastSignIn, records }))

const weightVersions = [
  { id: 'w3', values: [0.60, 0.25, 0.15], time: '27 Nov 2026', reason: 'Approved register values' },
  { id: 'w2', values: [0.70, 0.20, 0.10], time: '24 Nov 2026', reason: 'Pilot B0 calibration' },
  { id: 'w1', values: [0.50, 0.30, 0.20], time: '20 Nov 2026', reason: 'Initial proposal' },
]

const models = [
  { id: 'v2', batches: 'B1–B2', snapshot: 's2', labels: 236, ct: 142, fp: 94, accuracy: 0.71, status: 'Validated', integrity: true, cutoff: '28 Nov 08:00' },
  { id: 'v1', batches: 'B1', snapshot: 's1', labels: 128, ct: 77, fp: 51, accuracy: 0.66, status: 'Validated', integrity: true, cutoff: '27 Nov 15:30' },
]

export const candidateModel = {
  id: 'v3', batches: 'B1–B3', snapshot: 's3', labels: 340, ct: 205, fp: 135, accuracy: 0.68, status: 'Validated', integrity: true, cutoff: '30 Nov 09:00',
}

const zones = [
  { id: 'internal-lan', cidr: '192.168.10.0/24', description: 'Victim network', count: 1315 },
  { id: 'management', cidr: '10.10.0.0/24', description: 'Admin hosts', count: 0 },
  { id: 'dmz', cidr: '192.168.20.0/24', description: 'Public servers', count: 0 },
]

const imports = [
  {
    id: 7, name: 'Tuesday PCAP', time: '2026-11-27T14:02:18', read: 4206, alerts: 562, skipped: 3644,
    imported: 528, duplicates: 31, rejected: 3, unknown: 2, result: 'Completed',
    provenance: 'Security Onion 3.x · Suricata 8.0.x · file hash 9f2c…e41a · CIC-IDS2017 Tuesday',
    issues: [
      { id: 812, issue: 'Malformed', detail: 'Missing alert.signature_id' },
      { id: 1090, issue: 'Malformed', detail: 'Invalid JSON' },
      { id: 3233, issue: 'Malformed', detail: 'Invalid timestamp' },
      { id: 2551, issue: 'Unknown zone', detail: 'Invalid destination IP (imported)' },
      { id: 4008, issue: 'Unknown zone', detail: 'Invalid source IP (imported)' },
    ],
  },
  { id: 6, name: 'Monday PCAP', time: '2026-11-26T10:15:00', imported: 212, result: 'Completed' },
  { id: 5, name: 'Friday PCAP', time: '2026-11-25T16:40:00', imported: 178, result: 'Completed' },
]

const audit = [
  ['2026-11-28T15:31:04', 'analyst01', 'Revision', 'A-10472', 'Confidence Medium → High (original kept)'],
  ['2026-11-28T15:20:41', 'analyst01', 'Classification', 'A-10472', 'Confirmed Threat · Confirmed malicious'],
  ['2026-11-28T15:20:41', 'analyst01', 'Review status', 'A-10472', 'In Review → Reviewed'],
  ['2026-11-28T14:32:10', 'analyst_e', 'Authentication', 'account', '5th failed sign-in · locked until 14:47'],
  ['2026-11-28T13:35:22', 'senior01', 'Assignment', 'A-10244', 'Assigned to Analyst A'],
  ['2026-11-28T09:00:00', 'admin01', 'Model', 'v2', 'Activated · balanced accuracy 0.71 · integrity verified'],
  ['2026-11-27T14:02:18', 'system', 'Import', 'Import #7', '528 imported · 31 duplicates · 3 rejected'],
  ['2026-11-27T13:40:55', 'admin01', 'Configuration', 'Zones', 'Added dmz 192.168.20.0/24'],
  ['2026-11-27T10:05:12', 'admin01', 'Configuration', 'Weights', 'Saved w3'],
].map(([time, user, event, target, detail], index) => ({ id: `audit-${index}`, time, user, event, target, detail }))

const rounds = [
  { id: 'B0', batch: 'B0 pilot', alerts: 54, reviewers: ['A', 'B', 'C', 'D'], status: 'Closed', detail: 'Calibration only', time: '24 Nov → 24 Nov' },
  { id: 'B1', batch: 'B1', alerts: 152, reviewers: ['A', 'B', 'C', 'D'], double: 30, seed: 1187, status: 'Closed', time: '25 Nov → 26 Nov 17:00' },
  { id: 'B2', batch: 'B2', alerts: 124, reviewers: ['A', 'B', 'C', 'D'], double: 25, seed: 2291, status: 'Closed', time: '27 Nov → 27 Nov 18:00' },
  { id: 'B3', batch: 'B3', alerts: 120, reviewers: ['A', 'B', 'C', 'Lead S'], double: 24, seed: 4127, status: 'Open', reviewed: 74, doubleReviewed: 15, time: '28 Nov →' },
  { id: 'B4', batch: 'B4', alerts: 134, reviewers: [], status: 'Planned', time: '—' },
  { id: 'B5', batch: 'B5 holdout', alerts: 200, reviewers: [], status: 'Locked', detail: 'Never reviewed', time: '—' },
]

const deviceTimezone = new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const initial = {
  feedback,
  conflicts: [wireframeConflict, ...conflicts],
  investigations, flags, users, weightVersions, models, activeModel: 'v2', zones, imports, audit, rounds,
  preferences: { timezone: deviceTimezone, rows: 25 }, importKeys: [],
}

const storageKey = 'hitl-ids-workspace-demo-v2'
export const number = new Intl.NumberFormat('en')

export function nowIso() {
  return new Date().toISOString()
}

export function timestamp(value) {
  return Date.parse(/(Z|[+-]\d{2}:?\d{2})$/i.test(value) ? value : value + '+08:00')
}

export function displayDate(value, timezone = 'Asia/Kuala_Lumpur') {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-GB', { timeZone: timezone, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(timestamp(value))
}

export function isInDateRange(value, filters) {
  const day = value.slice(0, 10)
  return (!filters.from || day >= filters.from) && (!filters.to || day <= filters.to)
}

function includeSamples(records, samples) {
  const ids = new Set(records.map(({ id }) => id))
  return [...samples.filter(({ id }) => !ids.has(id)), ...records]
}

export function useWorkspaceDemo() {
  const [data, setData] = useState(() => {
    try {
      const stored = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null')
      if (!stored) return initial
      const openInvestigations = (stored.investigations ?? []).filter(({ id, assignee }) => assignee || !retiredInvestigationSamples.has(id))
      return {
        ...initial, ...stored,
        feedback: includeSamples(stored.feedback ?? initial.feedback, wireframeFeedback),
        conflicts: includeSamples(stored.conflicts ?? initial.conflicts, [wireframeConflict]),
        investigations: includeSamples(openInvestigations, investigations),
      }
    } catch { return initial }
  })

  useEffect(() => {
    try { sessionStorage.setItem(storageKey, JSON.stringify(data)) }
    catch { /* The current page still works without browser storage. */ }
  }, [data])

  function commit(change, record) {
    const row = record && { id: crypto.randomUUID(), time: new Date().toISOString(), ...record }
    setData((current) => {
      const next = change(current)
      return row && next !== current ? { ...next, audit: [row, ...next.audit] } : next
    })
  }

  return { data, commit }
}
