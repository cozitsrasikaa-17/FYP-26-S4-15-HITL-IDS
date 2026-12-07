import { lazy, Suspense, useState } from 'react'
import { ChevronDown, Download, LockKeyhole, ScanSearch } from 'lucide-react'
import './Evaluation.css'

const number = new Intl.NumberFormat('en')
const EvaluationRankingChanges = lazy(() => import('./EvaluationRankingChanges.jsx'))

function RankingMetrics({ ranking, topK, modelVersion }) {
  const label = ranking.id === 'adaptive' ? `${ranking.name} (${modelVersion})` : ranking.name

  return (
    <section className="evaluation-panel evaluation-metrics" data-condition={ranking.id}>
      <h2>{label}</h2>
      <dl>
        <div>
          <dt>Precision@{topK}</dt>
          <dd>{ranking.precision === null ? 'N/A' : ranking.precision.toFixed(2)}</dd>
        </div>
        <div>
          <dt>Effort to 90% recall</dt>
          <dd>{ranking.effort === null ? 'N/A' : <>{number.format(ranking.effort)} <small>alerts</small></>}</dd>
        </div>
      </dl>
    </section>
  )
}

function RankingTable({ ranking, matched, labelSource }) {
  return (
    <section className="evaluation-panel evaluation-ranking" data-condition={ranking.id}>
      <h2>{ranking.name} ranking</h2>
      <p className="evaluation-muted">Top {ranking.alerts.length} of {number.format(matched)} matched · {labelSource}</p>
      <table>
        <thead><tr><th scope="col">Rank</th><th scope="col">Alert</th><th scope="col">Label</th></tr></thead>
        <tbody>
          {ranking.alerts.map((alert, index) => (
            <tr key={alert.id}>
              <td>{index + 1}</td>
              <td><strong>{alert.id}</strong><span className="evaluation-signature">{alert.signature}</span></td>
              <td><span className="evaluation-label" data-label={alert.label}>{alert.label}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function RunDetails({ batch, run, topK }) {
  const { matched, ambiguous, unmatched } = run.matches
  const matchRate = batch.total ? `${((matched / batch.total) * 100).toFixed(1)}%` : 'N/A'
  const versions = run.provenance

  return (
    <details className="evaluation-panel evaluation-details">
      <summary>Run details <ChevronDown size={17} aria-hidden="true" /></summary>
      <div className="evaluation-run-grid">
        <section className="evaluation-panel evaluation-run-card">
          <h3>Run record</h3>
          <p className="evaluation-muted">Configuration saved with the evaluation.</p>
          <dl className="evaluation-run-facts">
            {[
              ['Batch', `${batch.id} · ${batch.name}`], ['Batch manifest', versions?.manifest],
              ['Corpus', versions?.corpus], ['Suricata', versions?.suricata], ['Ruleset', versions?.ruleset],
              ['Parameter register', versions?.parameters], ['Model', run.version], ['Weights', run.weights],
            ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}
          </dl>
        </section>
        <section className="evaluation-panel evaluation-run-card">
          <h3>Match rate</h3>
          <p className="evaluation-muted">Only alerts with exactly one ground-truth match are scored.</p>
          <dl className="evaluation-details-grid">
            <div><dt>Alerts in batch</dt><dd>{number.format(batch.total)}</dd></div>
            <div><dt>Matched</dt><dd>{number.format(matched)} <small>({matchRate})</small></dd></div>
            <div><dt>Ambiguous</dt><dd>{number.format(ambiguous)}</dd></div>
            <div><dt>Unmatched</dt><dd>{number.format(unmatched)}</dd></div>
          </dl>
          <p className="evaluation-muted">Precision@{topK} uses the malicious alerts in the top {topK} matched results. The evaluation labels are held out of training and reviewer views.</p>
        </section>
      </div>
      <h3>Top-{topK} results per condition</h3>
      <div className="evaluation-columns">
        {run.rankings.map((ranking) => {
          const malicious = ranking.precision == null ? null : Math.round(ranking.precision * topK)
          return <section className="evaluation-panel evaluation-run-card" key={ranking.id}>
            <h4>{ranking.name}</h4>
            <dl className="evaluation-run-facts">
              <div><dt>Precision@{topK}</dt><dd>{ranking.precision?.toFixed(2) ?? 'N/A'}</dd></div>
              <div><dt>Malicious / benign in the top {topK}</dt><dd>{malicious == null ? 'N/A' : `${malicious} / ${topK - malicious}`}</dd></div>
              <div><dt>Effort to 90% recall</dt><dd>{ranking.effort == null ? 'N/A' : `${number.format(ranking.effort)} alerts`}</dd></div>
            </dl>
          </section>
        })}
      </div>
      <div className="evaluation-run-refused">
        <h3>Refused run conditions</h3>
        <ul>
          <li><strong>B0 pilot</strong> is reserved for calibration.</li>
          <li><strong>Training overlap</strong> occurs when the batch labels were included in the selected checkpoint snapshot.</li>
          <li><strong>B5 configuration</strong> must be frozen before evaluation.</li>
        </ul>
      </div>
    </details>
  )
}

export default function Evaluation({ batches, onExport }) {
  const [batchId, setBatchId] = useState(batches[0]?.id ?? '')
  const [version, setVersion] = useState('')
  const [view, setView] = useState('comparison')
  const batch = batches.find(({ id }) => id === batchId) ?? batches[0]
  const run = batch?.runs.find((item) => item.version === version) ?? batch?.runs[0]
  const topK = run ? Math.min(20, run.matches.matched) : 20
  const canExport = Boolean(run && onExport)

  function changeBatch(event) {
    setBatchId(event.target.value)
    setVersion('')
  }

  return (
    <main className="evaluation-page" id="evaluation">
      <header>
        <h1>Evaluation</h1>
        <p className="evaluation-muted">Compare original severity, the baseline score and adaptive priority on the same alert batch.</p>
      </header>

      <div className="evaluation-toolbar">
        <label>
          <span>Batch</span>
          <select value={batch?.id ?? ''} onChange={changeBatch} disabled={!batches.length}>
            {!batches.length && <option value="">No batches available</option>}
            {batches.map(({ id, name, total }) => (
              <option key={id} value={id}>{id} · {name} ({number.format(total)} alerts)</option>
            ))}
          </select>
        </label>
        <label>
          <span>Model version</span>
          <select value={run?.version ?? ''} onChange={(event) => setVersion(event.target.value)} disabled={!run}>
            {!run && <option value="">No model results</option>}
            {batch?.runs.map((item) => (
              <option key={item.version} value={item.version}>{item.version}{item.frozen ? ' (frozen)' : ''}</option>
            ))}
          </select>
        </label>
        <div className="evaluation-weights">
          <span>Weights</span>
          <p>{run ? run.weights : '—'}{run?.frozen && <><small>Locked</small><LockKeyhole size={14} aria-hidden="true" /></>}</p>
        </div>
        <div className="evaluation-toolbar-actions">
          {run?.frozen && <span className="evaluation-frozen"><LockKeyhole size={13} aria-hidden="true" /> Configuration frozen</span>}
          <button className="evaluation-export" type="button" disabled={!canExport} onClick={() => onExport(batch, run)}>
            <Download size={16} aria-hidden="true" /> Export CSV
          </button>
        </div>
      </div>

      <div className="evaluation-view-switch" role="group" aria-label="Evaluation view">
        <button type="button" aria-pressed={view === 'comparison'} onClick={() => setView('comparison')}>Ranking comparison</button>
        <button type="button" aria-pressed={view === 'changes'} onClick={() => setView('changes')}>Ranking changes &amp; learning curve</button>
      </div>

      {run ? (
        view === 'changes' ? (
          <Suspense fallback={<p className="evaluation-muted" role="status">Loading ranking changes…</p>}>
            <EvaluationRankingChanges batch={batch} run={run} topK={topK} />
          </Suspense>
        ) : <>
          <div className="evaluation-columns">
            {run.rankings.map((ranking) => <RankingMetrics key={ranking.id} ranking={ranking} topK={topK} modelVersion={run.version} />)}
          </div>
          <div className="evaluation-columns">
            {run.rankings.map((ranking) => (
              <RankingTable key={ranking.id} ranking={ranking} matched={run.matches.matched} labelSource={run.labelSource} />
            ))}
          </div>
          <RunDetails batch={batch} run={run} topK={topK} />
        </>
      ) : (
        <section className="evaluation-panel evaluation-empty">
          <span><ScanSearch size={25} aria-hidden="true" /></span>
          <h2>No evaluation results</h2>
          <p className="evaluation-muted">{batch?.notice ?? 'Results will appear when there is a completed evaluation for an alert batch.'}</p>
        </section>
      )}
    </main>
  )
}
