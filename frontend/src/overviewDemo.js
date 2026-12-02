const recentAlerts = [
  { id: 'A-10472', time: '09:47:12', signature: 'Potential SSH scan', source: '192.0.2.18', destination: '198.51.100.10' },
  { id: 'A-10471', time: '09:46:58', signature: 'Potential SSH scan', source: '192.0.2.18', destination: '198.51.100.10' },
  { id: 'A-10463', time: '09:31:40', signature: 'Possible HTTP flood', source: '192.0.2.45', destination: '198.51.100.12' },
  { id: 'A-10459', time: '09:20:05', signature: 'Suspicious scan activity', source: '192.0.2.70', destination: '198.51.100.11' },
]

const reviewActivity = [
  { day: '22 Nov', reviews: 0 },
  { day: '23 Nov', reviews: 0 },
  { day: '24 Nov', reviews: 54 },
  { day: '25 Nov', reviews: 110 },
  { day: '26 Nov', reviews: 82 },
  { day: '27 Nov', reviews: 178 },
  { day: '28 Nov', reviews: 90 },
]

export const overviewSamples = {
  all: {
    reviewStatusCounts: [858, 22, 404],
    severityCounts: [186, 512, 586],
    categoryCounts: [540, 312, 268, 98, 66],
    reviewActivity,
    recentAlerts,
  },
  week: {
    reviewStatusCounts: [456, 20, 244],
    severityCounts: [104, 280, 336],
    categoryCounts: [295, 176, 149, 60, 40],
    reviewActivity,
    recentAlerts,
  },
  latest: {
    reviewStatusCounts: [128, 8, 64],
    severityCounts: [29, 82, 89],
    categoryCounts: [83, 48, 42, 17, 10],
    reviewActivity: reviewActivity.map(({ day }, index) => ({ day, reviews: [0, 0, 0, 0, 0, 38, 31][index] })),
    recentAlerts: recentAlerts.slice(0, 2),
  },
}

export const emptyOverview = {
  reviewStatusCounts: [0, 0, 0],
  severityCounts: [0, 0, 0],
  categoryCounts: [0, 0, 0, 0, 0],
  reviewActivity: [],
  recentAlerts: [],
}
