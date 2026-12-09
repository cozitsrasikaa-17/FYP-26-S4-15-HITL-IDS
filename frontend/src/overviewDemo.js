const alertVolume = [
  { time: '03 Jul 00:00', alerts: 22 },
  { time: '03 Jul 01:00', alerts: 19 },
  { time: '03 Jul 02:00', alerts: 25 },
  { time: '03 Jul 03:00', alerts: 21 },
  { time: '03 Jul 04:00', alerts: 28 },
  { time: '03 Jul 05:00', alerts: 23 },
  { time: '03 Jul 06:00', alerts: 26 },
  { time: '03 Jul 07:00', alerts: 22 },
  { time: '03 Jul 08:00', alerts: 19 },
  { time: '03 Jul 09:00', alerts: 58, outlier: true },
  { time: '03 Jul 10:00', alerts: 44, outlier: true },
  { time: '03 Jul 11:00', alerts: 27 },
  { time: '03 Jul 12:00', alerts: 24 },
  { time: '03 Jul 13:00', alerts: 26 },
  { time: '03 Jul 14:00', alerts: 25 },
  { time: '04 Jul 09:00', alerts: 68, outlier: true },
  { time: '04 Jul 10:00', alerts: 39 },
  { time: '04 Jul 11:00', alerts: 28 },
  { time: '04 Jul 12:00', alerts: 24 },
  { time: '04 Jul 13:00', alerts: 22 },
  { time: '04 Jul 14:00', alerts: 24 },
  { time: '04 Jul 15:00', alerts: 26 },
  { time: '04 Jul 16:00', alerts: 23 },
  { time: '04 Jul 17:00', alerts: 26 },
  { time: '07 Jul 17:00', alerts: 92, outlier: true },
  { time: '07 Jul 18:00', alerts: 30 },
  { time: '07 Jul 19:00', alerts: 88, outlier: true },
  { time: '07 Jul 20:00', alerts: 32 },
  { time: '07 Jul 21:00', alerts: 29 },
  { time: '07 Jul 22:00', alerts: 25 },
]

const sparklineData = {
  total: [18, 16, 20, 19, 25, 23, 31, 36],
  unreviewed: [14, 16, 15, 20, 23, 27, 30, 34],
  inReview: [25, 22, 31, 28, 24, 23, 20, 18],
  reviewed: [12, 15, 18, 21, 24, 27, 30, 34],
}

const sampleData = {
  reviewStatusCounts: [842, 96, 310],

  severityCounts: [180, 760, 308],

  categoryCounts: [420, 310, 280, 138, 100],

  topSignatures: [
    { name: 'Nmap -sS', count: 212 },
    { name: 'SSH brute', count: 188 },
    { name: 'LOIC flood', count: 140 },
    { name: 'DNS .top', count: 96 },
    { name: 'Exec dl', count: 71 },
  ],

  alertVolume,

  volumeThreshold: 39,

  sparklineData,

  metricChanges: {
    total: 12,
    unreviewed: 5,
    inReview: -3,
    reviewed: 18,
  },
}

export const overviewSamples = {
  all: sampleData,
  week: sampleData,
  latest: sampleData,
}

export const emptyOverview = {
  reviewStatusCounts: [0, 0, 0],
  severityCounts: [0, 0, 0],
  categoryCounts: [0, 0, 0, 0, 0],
  topSignatures: [],
  alertVolume: [],
  volumeThreshold: 0,
  sparklineData: {
    total: [],
    unreviewed: [],
    inReview: [],
    reviewed: [],
  },
  metricChanges: {
    total: 0,
    unreviewed: 0,
    inReview: 0,
    reviewed: 0,
  },
}
