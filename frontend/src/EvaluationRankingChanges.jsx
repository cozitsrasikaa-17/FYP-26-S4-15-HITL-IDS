import { CartesianGrid, LabelList, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

const number = new Intl.NumberFormat('en')
const rate = (value) => value?.toFixed(2) ?? 'N/A'

function AffectedAlerts({ affected, topK, labelSource }) {
  return (
    <>
      <h3>Affected alerts</h3>
      <p className="evaluation-muted">Malicious alerts that crossed the top {topK} cutoff · {labelSource}</p>
      {affected.length ? (
        <table className="evaluation-analysis-table">
          <thead>
            <tr><th scope="col">Alert</th><th scope="col">Measure</th><th scope="col">Base → adaptive rank</th></tr>
          </thead>
          <tbody>
            {affected.map(({ alert, baselineRank, adaptiveRank, measure }) => (
              <tr key={alert.id}>
                <th scope="row">{alert.id}<span className="evaluation-signature">{alert.signature}</span></th>
                <td><span className="evaluation-label" data-measure={measure}>{measure}</span></td>
                <td>{baselineRank} → {adaptiveRank}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="evaluation-muted evaluation-analysis-empty">No malicious alerts crossed the cutoff.</p>}
    </>
  )
}

function CheckpointComparison({ checkpoints }) {
  if (!checkpoints?.length) return null

  return (
    <section className="evaluation-checkpoints" aria-label="Next-batch checkpoint comparison">
      <h3>Next-batch checkpoints</h3>
      <p className="evaluation-muted">Compare rankings within each row. Each checkpoint uses a different batch.</p>
      <table className="evaluation-analysis-table">
        <thead>
          <tr>
            <th scope="col">Model · batch</th><th scope="col">Severity</th><th scope="col">Base</th>
            <th scope="col">Adaptive</th><th scope="col">Adaptive effort</th>
          </tr>
        </thead>
        <tbody>
          {checkpoints.map(({ version, batchId, precision, effort, matched }) => (
            <tr key={`${version}-${batchId}`}>
              <th scope="row">{version} · {batchId}</th>
              {precision.map((value, index) => <td key={index}>{rate(value)}</td>)}
              <td>{number.format(effort)} of {number.format(matched)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function ModelErrors({ errors, labelSource, isHoldout }) {
  return (
    <section className="evaluation-panel evaluation-analysis-panel">
      <h3>Model errors</h3>
      <p className="evaluation-muted">{labelSource}</p>
      {errors ? (
        <>
          <p className="evaluation-muted evaluation-error-threshold">A threat probability of 0.50 or higher counts as a malicious prediction.</p>
          <dl className="evaluation-error-rates">
            <div>
              <dt>Malicious alerts predicted benign</dt>
              <dd>{rate(errors.maliciousPredictedBenign.count / errors.maliciousPredictedBenign.total)} <small>n = {number.format(errors.maliciousPredictedBenign.total)}</small></dd>
            </div>
            <div>
              <dt>Benign alerts predicted malicious</dt>
              <dd>{rate(errors.benignPredictedMalicious.count / errors.benignPredictedMalicious.total)} <small>n = {number.format(errors.benignPredictedMalicious.total)}</small></dd>
            </div>
          </dl>
        </>
      ) : <p className="evaluation-muted evaluation-analysis-empty">No ground-truth error breakdown is available for this run.</p>}
      <div className="evaluation-analyst-agreement">
        <h4>Agreement with analyst labels</h4>
        <p className="evaluation-muted">{isHoldout ? 'N/A · The holdout has no analyst labels.' : 'N/A · No analyst agreement result is available for this run.'}</p>
      </div>
    </section>
  )
}

function LearningCurve({ batch, run, topK }) {
  const expectedVersions = batch.holdout?.expectedVersions ?? []
  const comparableRuns = batch.runs.filter((item) => item.frozen && item.weights === run.weights)
  const points = expectedVersions.flatMap((version) => {
    const precision = comparableRuns.find((item) => item.version === version)?.rankings.find(({ id }) => id === 'adaptive')?.precision
    return precision == null ? [] : [{ version, precision }]
  })
  const severity = run.rankings.find(({ id }) => id === 'severity')?.precision
  const baseline = run.rankings.find(({ id }) => id === 'baseline')?.precision
  const precisionLabel = `Precision@${topK}`

  return (
    <section className="evaluation-panel evaluation-analysis-panel">
      <h3>{batch.holdout ? `Learning curve on ${batch.id}` : 'Holdout learning curve'}</h3>
      {!batch.holdout ? (
        <p className="evaluation-muted">Select the final holdout batch to compare model versions on the same alerts.</p>
      ) : (
        <>
          <p className="evaluation-muted">{precisionLabel} for validated models on the same holdout.</p>
          {points.length ? (
            <>
              <p className="sr-only">{points.map(({ version, precision }) => `${version}: ${rate(precision)}`).join(', ')}.</p>
              <div className="evaluation-curve-legend" aria-label="Learning curve legend">
                <span data-series="adaptive">Adaptive priority</span>
                <span data-series="baseline">Base score {rate(baseline)}</span>
                <span data-series="severity">Original severity {rate(severity)}</span>
              </div>
              <div className="evaluation-curve-plot">
                <ResponsiveContainer width="100%" height={232}>
                  <LineChart data={points} margin={{ top: 20, right: 17, bottom: 0, left: 1 }}>
                    <CartesianGrid vertical={false} stroke="var(--eval-border)" />
                    <XAxis dataKey="version" axisLine={false} tickLine={false} padding={{ left: 18, right: 18 }} tick={{ fill: 'var(--eval-muted)', fontSize: 12 }} />
                    <YAxis domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} width={40} axisLine={false} tickLine={false} tickFormatter={rate} tick={{ fill: 'var(--eval-muted)', fontSize: 11 }} />
                    {severity != null && <ReferenceLine y={severity} stroke="var(--eval-severity)" strokeDasharray="4 4" />}
                    {baseline != null && <ReferenceLine y={baseline} stroke="var(--eval-baseline)" strokeDasharray="4 4" />}
                    <Tooltip formatter={(value) => [rate(value), precisionLabel]} />
                    <Line dataKey="precision" stroke="var(--eval-blue)" strokeWidth={2} dot={{ r: 4, fill: 'var(--eval-blue)' }} isAnimationActive={false}>
                      <LabelList dataKey="precision" position="top" offset={9} formatter={rate} fill="var(--eval-ink)" fontSize={12} />
                    </Line>
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </>
          ) : <p className="evaluation-muted evaluation-analysis-empty">No comparable model versions are available.</p>}
          {points.length < expectedVersions.length && (
            <p className="evaluation-muted evaluation-analysis-empty">Incomplete curve · {points.length} of {expectedVersions.length} versions available.</p>
          )}
        </>
      )}
    </section>
  )
}

export default function EvaluationRankingChanges({ batch, run, topK }) {
  if (!run.rankingChanges) {
    return <section className="evaluation-panel evaluation-analysis-panel"><h2>No ranking changes available</h2><p className="evaluation-muted">This run has no saved ranking change breakdown.</p></section>
  }

  const { affected, severityOneDemotions, adjustments } = run.rankingChanges
  const gains = affected.filter(({ baselineRank, adaptiveRank }) => baselineRank > topK && adaptiveRank <= topK)
  const losses = affected.filter(({ baselineRank, adaptiveRank }) => baselineRank <= topK && adaptiveRank > topK)
  const movements = [...gains.map((item) => ({ ...item, measure: 'Gain' })), ...losses.map((item) => ({ ...item, measure: 'Loss' }))]
  const baseline = run.rankings.find(({ id }) => id === 'baseline')?.precision
  const adaptive = run.rankings.find(({ id }) => id === 'adaptive')?.precision
  const metrics = [
    [`Top-${topK} ranking gain`, gains.length, 'Malicious alerts entering the adaptive top ranks', 'Gain'],
    [`Top-${topK} ranking loss`, losses.length, 'Malicious alerts leaving the adaptive top ranks', 'Loss'],
    ['Severity-1 demotions', severityOneDemotions, `Severity-1 alerts leaving the top ${topK}`],
    ['Adjustment set to 0', adjustments.fallback + adjustments.lowSupport, `${number.format(adjustments.fallback)} fallback · ${number.format(adjustments.lowSupport)} low model support`],
  ]

  return (
    <section className="evaluation-analysis" aria-labelledby="evaluation-analysis-title">
      <h2 id="evaluation-analysis-title">Ranking changes</h2>
      <dl className="evaluation-analysis-metrics">
        {metrics.map(([label, value, detail, measure]) => (
          <div className="evaluation-panel" data-measure={measure} key={label}>
            <dt>{label}</dt><dd>{number.format(value)}<span>{detail}</span></dd>
          </div>
        ))}
      </dl>
      <p className="evaluation-muted">
        {batch.id} · {run.version} vs base score · {number.format(run.matches.matched)} matched alerts
        {baseline != null && adaptive != null && ` · Precision@${topK} ${rate(baseline)} → ${rate(adaptive)}`}
      </p>
      <div className="evaluation-analysis-grid">
        <section className="evaluation-panel evaluation-analysis-panel">
          <AffectedAlerts affected={movements} topK={topK} labelSource={run.labelSource} />
          <CheckpointComparison checkpoints={batch.checkpoints} />
        </section>
        <div className="evaluation-analysis-stack">
          <ModelErrors errors={run.modelErrors} labelSource={run.labelSource} isHoldout={Boolean(batch.holdout)} />
          <LearningCurve batch={batch} run={run} topK={topK} />
        </div>
      </div>
    </section>
  )
}
