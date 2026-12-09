const comparedRankings = [
  { id: 'severity', name: 'Original Suricata severity' },
  { id: 'baseline', name: 'Base score' },
  { id: 'adaptive', name: 'Adaptive priority' },
]

const holdoutAlerts = [
  { id: 'A-20114', signature: 'Repeated SSH connection attempts', label: 'Attack' },
  { id: 'A-20009', signature: 'Repeated FTP login attempts', label: 'Attack' },
  { id: 'A-20130', signature: 'SSH connection burst', label: 'Benign' },
  { id: 'A-20021', signature: 'HTTP request burst', label: 'Attack' },
  { id: 'A-20150', signature: 'FTP login retries', label: 'Benign' },
  { id: 'A-20077', signature: 'FTP login retries', label: 'Benign' },
  { id: 'A-20033', signature: 'Large HTTP request burst', label: 'Attack' },
  { id: 'A-20093', signature: 'SSH connection burst', label: 'Benign' },
  { id: 'A-20066', signature: 'High traffic volume alert', label: 'Attack' },
  { id: 'A-20101', signature: 'Repeated FTP connection attempts', label: 'Attack' },
  { id: 'A-20142', signature: 'Multiple connection attempts', label: 'Attack' },
  { id: 'A-20058', signature: 'Repeated SSH connection attempts', label: 'Attack' },
  { id: 'A-20190', signature: 'Repeated FTP login attempts', label: 'Attack' },
]

function fixtureAlertRows(batchId) {
  return holdoutAlerts.map(({ id, signature, label }) => ({
    id: `${id}-${batchId}`,
    signature,
    label,
  }))
}

// Each run is a saved example result. The displayed preview rows are only part
// of the ranked population, so metrics come from the run, not these rows.
function sampleRun({ version, weights, frozen = false, matches, alerts, results, changes, adjustments, modelErrors }) {
  return {
    version,
    weights,
    frozen,
    labelSource: 'LYCOS ground truth · sample',
    provenance: {
      manifest: frozen ? 'm3' : 'm1',
      corpus: 'c2',
      suricata: '8.0.x',
      ruleset: 'ET Open 2026-11-20',
      parameters: frozen ? 'p4 · frozen' : 'p2',
    },
    matches,
    rankingChanges: {
      affected: changes.map(([alertIndex, baselineRank, adaptiveRank]) => ({
        alert: alerts[alertIndex], baselineRank, adaptiveRank,
      })),
      severityOneDemotions: 0,
      adjustments,
    },
    modelErrors,
    rankings: comparedRankings.map((ranking, index) => {
      const [precision, effort, order] = results[index]
      return { ...ranking, precision, effort, alerts: order.map((alertIndex) => alerts[alertIndex]) }
    }),
  }
}

const holdoutMatches = { matched: 184, ambiguous: 7, unmatched: 9 }
const holdoutSeverity = [0, 1, 2, 3, 4, 5, 6, 7]
const holdoutBaseline = [0, 3, 1, 2, 6, 4, 7, 5]

const holdoutRuns = [
  { version: 'v4', precision: 0.70, effort: 128, order: [0, 3, 1, 8, 9, 10, 2, 11],
    changes: [[8, 31, 4], [9, 24, 5], [10, 27, 6], [11, 22, 8], [12, 18, 23]],
    adjustments: { fallback: 0, lowSupport: 23 }, errors: [14, 20] },
  { version: 'v3', precision: 0.70, effort: 132, order: [0, 3, 1, 9, 8, 10, 2, 11],
    changes: [[9, 24, 4], [8, 31, 5], [10, 27, 6], [11, 22, 8], [12, 18, 24]],
    adjustments: { fallback: 0, lowSupport: 26 }, errors: [16, 21] },
  { version: 'v2', precision: 0.65, effort: 140, order: [0, 3, 1, 8, 2, 9, 6, 4],
    changes: [[8, 31, 4], [9, 24, 6]],
    adjustments: { fallback: 0, lowSupport: 29 }, errors: [19, 22] },
  { version: 'v1', precision: 0.60, effort: 146, order: [0, 3, 1, 8, 2, 6, 4, 7],
    changes: [[8, 31, 4]], adjustments: { fallback: 0, lowSupport: 34 }, errors: [23, 24] },
].map(({ version, precision, effort, order, changes, adjustments, errors }) => sampleRun({
  version, weights: 'w3', frozen: true, matches: holdoutMatches, alerts: holdoutAlerts,
  results: [[0.40, 176, holdoutSeverity], [0.55, 151, holdoutBaseline], [precision, effort, order]],
  changes, adjustments,
  modelErrors: {
    maliciousPredictedBenign: { count: errors[0], total: 118 },
    benignPredictedMalicious: { count: errors[1], total: 66 },
  },
}))

const b2Run = sampleRun({
  version: 'v1', weights: 'w2', matches: { matched: 124, ambiguous: 1, unmatched: 3 }, alerts: fixtureAlertRows('B2'),
  results: [
    [0.45, 90, [0, 1, 2, 3, 4, 5, 6, 7]],
    [0.55, 81, [0, 3, 1, 2, 6, 4, 8, 5]],
    [0.60, 71, [0, 3, 1, 8, 2, 6, 4, 9]],
  ],
  changes: [[9, 25, 8]], adjustments: { fallback: 2, lowSupport: 19 },
})

const b2Checkpoint = {
  version: b2Run.version,
  batchId: 'B2',
  precision: b2Run.rankings.map(({ precision }) => precision),
  effort: b2Run.rankings.find(({ id }) => id === 'adaptive').effort,
  matched: b2Run.matches.matched,
}

export const evaluationDemoBatches = [
  {
    id: 'B5',
    name: 'Final holdout',
    total: 200,
    holdout: { expectedVersions: ['v1', 'v2', 'v3', 'v4'] },
    runs: holdoutRuns,
    checkpoints: [
      b2Checkpoint,
      { version: 'v2', batchId: 'B3', precision: [0.45, 0.60, 0.75], effort: 62, matched: 120 },
      { version: 'v3', batchId: 'B4', precision: [0.40, 0.55, 0.70], effort: 70, matched: 134 },
    ],
  },
  {
    id: 'B2',
    name: 'Next batch after v1',
    total: 128,
    runs: [b2Run],
    checkpoints: [b2Checkpoint],
  },
  {
    id: 'B0',
    name: 'Pilot round',
    total: 50,
    runs: [],
    notice: 'The pilot round is reserved for calibration. It has no independent evaluation results.',
  },
  {
    id: 'B4',
    name: 'Next batch',
    total: 140,
    runs: [],
    notice: 'This batch has no saved evaluation result available.',
  },
]

function csvCell(value) {
  const text = String(value ?? '')
  const safeText = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return `"${safeText.replaceAll('"', '""')}"`
}

export function evaluationPreviewCsv(batch, run) {
  const header = ['data', 'batch', 'model_version', 'weights_version', 'condition', 'matched_alerts', 'precision', 'effort_to_90_recall', 'rank', 'alert_id', 'signature', 'label']
  const rows = run.rankings.flatMap((ranking) => ranking.alerts.map((alert, index) => [
    'sample', batch.id, run.version, run.weights, ranking.id, run.matches.matched,
    ranking.precision, ranking.effort, index + 1, alert.id, alert.signature, alert.label,
  ]))
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

export function downloadEvaluationDemo(batch, run) {
  const file = new Blob([evaluationPreviewCsv(batch, run)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = `sample-evaluation-${batch.id}-${run.version}.csv`
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
