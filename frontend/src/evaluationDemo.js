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
  function sampleRun({ version, weights, frozen = false, matches, alerts, results }) {
    return {
      version,
      weights,
      frozen,
      labelSource: 'LYCOS ground truth · sample',
      matches,
      rankings: comparedRankings.map((ranking, index) => {
        const [precision, effort, order] = results[index]
        return { ...ranking, precision, effort, alerts: order.map((alertIndex) => alerts[alertIndex]) }
      }),
    }
  }
  
  const holdoutMatches = { matched: 184, ambiguous: 7, unmatched: 9 }
  const holdoutSeverity = [0, 1, 2, 3, 4, 5, 6, 7]
  const holdoutBaseline = [0, 3, 1, 2, 6, 4, 8, 5]
  
  export const evaluationDemoBatches = [
    {
      id: 'B5',
      name: 'Final holdout',
      total: 200,
      runs: [
        sampleRun({
          version: 'v4', weights: 'w3', frozen: true, matches: holdoutMatches, alerts: holdoutAlerts,
          results: [
            [0.40, 176, holdoutSeverity],
            [0.55, 151, holdoutBaseline],
            [0.70, 128, [0, 3, 1, 8, 9, 10, 2, 11]],
          ],
        }),
        sampleRun({
          version: 'v2', weights: 'w3', frozen: true, matches: holdoutMatches, alerts: holdoutAlerts,
          results: [
            [0.40, 176, holdoutSeverity],
            [0.55, 151, holdoutBaseline],
            [0.65, 140, [0, 3, 1, 8, 2, 9, 6, 4]],
          ],
        }),
      ],
    },
    {
      id: 'B2',
      name: 'Next batch after v1',
      total: 128,
      runs: [
        sampleRun({
          version: 'v1', weights: 'w2', matches: { matched: 124, ambiguous: 1, unmatched: 3 }, alerts: fixtureAlertRows('B2'),
          results: [
            [0.45, 90, [0, 1, 2, 3, 4, 5, 6, 7]],
            [0.55, 81, [0, 3, 1, 2, 6, 4, 8, 5]],
            [0.60, 71, [0, 3, 1, 8, 2, 6, 4, 9]],
          ],
        }),
      ],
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
  