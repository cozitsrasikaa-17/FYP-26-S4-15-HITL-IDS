const recentAlerts = [
  { id: 'A-10472', event_timestamp: '2026-11-28T09:47:12Z', signature: 'Potential SSH scan', src_ip: '192.0.2.18', dest_ip: '198.51.100.10' },
  { id: 'A-10471', event_timestamp: '2026-11-28T09:46:58Z', signature: 'Potential SSH scan', src_ip: '192.0.2.18', dest_ip: '198.51.100.10' },
  { id: 'A-10463', event_timestamp: '2026-11-28T09:31:40Z', signature: 'Possible HTTP flood', src_ip: '192.0.2.45', dest_ip: '198.51.100.12' },
  { id: 'A-10459', event_timestamp: '2026-11-28T09:20:05Z', signature: 'Suspicious scan activity', src_ip: '192.0.2.70', dest_ip: '198.51.100.11' },
]

const activityDates = Array.from({ length: 7 }, (_, index) => `2026-11-${22 + index}`)
const categories = [
  'Attempted Information Leak',
  'Attempted Denial of Service',
  'Attempted Admin Privilege Gain',
  'Potential Corporate Privacy Violation',
  'Misc activity',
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
  all: sampleOverview('all', [858, 22, 404], [186, 512, 586], [540, 312, 268, 98, 66], recentReviewCounts, recentAlerts),
  week: sampleOverview('week', [456, 20, 244], [104, 280, 336], [295, 176, 149, 60, 40], recentReviewCounts, recentAlerts),
  latest: sampleOverview('latest', [128, 8, 64], [29, 82, 89], [83, 48, 42, 17, 10], [0, 0, 0, 0, 0, 38, 31], recentAlerts.slice(0, 2)),
}

export const emptyOverview = {
  total_alerts: 0,
  review_status_counts: { unreviewed: 0, in_review: 0, reviewed: 0 },
  severity_counts: { 1: 0, 2: 0, 3: 0 },
  category_counts: [],
  reviews_per_day: [],
  latest_unreviewed_severity_1_alerts: [],
}
