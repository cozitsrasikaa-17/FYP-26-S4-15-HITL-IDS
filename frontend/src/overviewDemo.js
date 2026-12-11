const recentAlerts = [
  { id: 'A-10472', event_timestamp: '2026-11-28T09:47:12Z', signature: 'Potential SSH scan', src_ip: '192.0.2.18', dest_ip: '198.51.100.10' },
  { id: 'A-10471', event_timestamp: '2026-11-28T09:46:58Z', signature: 'Potential SSH scan', src_ip: '192.0.2.18', dest_ip: '198.51.100.10' },
  { id: 'A-10463', event_timestamp: '2026-11-28T09:31:40Z', signature: 'Possible HTTP flood', src_ip: '192.0.2.45', dest_ip: '198.51.100.12' },
  { id: 'A-10459', event_timestamp: '2026-11-28T09:20:05Z', signature: 'Suspicious scan activity', src_ip: '192.0.2.70', dest_ip: '198.51.100.11' },
]

const activityDates = Array.from({ length: 7 }, (_, index) => `2026-11-${22 + index}`)
const categories = [
  'Attempted Info Leak',
  'Policy Violation',
  'Denial of Service',
  'Misc Activity',
  'Other',
]

function sampleOverview(range, [unreviewed, in_review, reviewed], [high, medium, low], counts, reviews, alerts) {
  return {
    range,
    total_alerts: unreviewed + in_review + reviewed,
    review_status_counts: { unreviewed, in_review, reviewed },
    severity_counts: { 1: high, 2: medium, 3: low },
    category_counts: categories.map((category, index) => ({ category, count: counts[index] })),
    reviews_per_day: reviews.map((count, index) => ({ date: activityDates[index], count })),
    latest_unreviewed_severity_1_alerts: alerts,
  }
}

const recentReviewCounts = [0, 0, 54, 110, 82, 178, 90]
export const overviewSamples = {
  all: sampleOverview('all', [842, 96, 310], [180, 760, 308], [420, 310, 280, 138, 100], recentReviewCounts, recentAlerts),
  week: sampleOverview('week', [456, 20, 244], [104, 280, 336], [295, 176, 149, 60, 40], recentReviewCounts, recentAlerts),
  latest: sampleOverview('latest', [128, 8, 64], [29, 82, 89], [83, 48, 42, 17, 10], [0, 0, 0, 0, 0, 38, 31], recentAlerts.slice(0, 2)),
}

const demoHours = [
  ['2017-07-03', [12, 9, 8, 12, 13, 10, 9, 13, 15, 13, 10, 12, 14, 11, 9, 7, 53, 39, 11, 8, 7, 8, 11, 14]],
  ['2017-07-04', [66, 43, 16, 11, 9, 8, 11, 15, 13, 10, 12, 11, 10, 12, 10, 13, 16, 18, 16, 12, 13, 9, 11, 13]],
  ['2017-07-07', [12, 10, 9, 13, 11, 10, 14, 17, 24, 91, 42, 14, 23, 82, 47, 20, 15, 14, 10, 11, 13, 10, 9, 21]],
]
const hourMs = 60 * 60 * 1000
const dayStart = (date) => Date.parse(`${date}T00:00:00Z`)
const [wednesday, thursday] = ['2017-07-05', '2017-07-06'].map(dayStart)
const alertVolume = [
  ...demoHours.flatMap(([date, counts]) => counts.map((count, hour) => ({
    time: dayStart(date) + hour * hourMs,
    count,
  }))),
  { time: wednesday, count: null },
  { time: thursday, count: null },
].sort((a, b) => a.time - b.time)

const trends = {
  unreviewed: [802, 808, 804, 818, 829, 834, 842],
  'in-review': [99, 98, 104, 102, 100, 99, 96],
  reviewed: [263, 269, 279, 284, 295, 302, 310],
}

export const overviewAllDemo = {
  alertVolume,
  volumeTicks: demoHours.map(([date]) => dayStart(date)),
  trends: {
    total: trends.unreviewed.map((count, index) => count + trends['in-review'][index] + trends.reviewed[index]),
    ...trends,
  },
  topSignatures: [
    { id: 'nmap', label: 'Nmap -sS', count: 212 },
    { id: 'ssh', label: 'SSH brute', count: 188 },
    { id: 'loic', label: 'LOIC flood', count: 140 },
    { id: 'dns', label: 'DNS .top', count: 96 },
    { id: 'exec', label: 'Exec dll', count: 71 },
  ],
}

export const emptyOverview = {
  total_alerts: 0,
  review_status_counts: { unreviewed: 0, in_review: 0, reviewed: 0 },
  severity_counts: { 1: 0, 2: 0, 3: 0 },
  category_counts: [],
  reviews_per_day: [],
  latest_unreviewed_severity_1_alerts: [],
}
