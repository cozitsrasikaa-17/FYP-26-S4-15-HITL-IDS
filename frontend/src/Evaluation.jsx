import { useState } from 'react'
import { ChevronDown, Download, LockKeyhole, ScanSearch } from 'lucide-react'
import './Evaluation.css'

const number = new Intl.NumberFormat('en')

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

function RunDetails({ batch, run }) {
  const { matched, ambiguous, unmatched } = run.matches
  const matchRate = batch.total ? `${((matched / batch.total) * 100).toFixed(1)}%` : 'N/A'

  return (
    <details className="evaluation-panel evaluation-details">
      <summary>Run details <ChevronDown size={17} aria-hidden="true" /></summary>
      <dl className="evaluation-details-grid">
        <div><dt>Alerts in batch</dt><dd>{number.format(batch.total)}</dd></div>
        <div><dt>Matched</dt><dd>{number.format(matched)} <small>({matchRate})</small></dd></div>
        <div><dt>Ambiguous</dt><dd>{number.format(ambiguous)}</dd></div>
        <div><dt>Unmatched</dt><dd>{number.format(unmatched)}</dd></div>
      </dl>
      <p className="evaluation-muted">The metrics use the alerts that matched exactly one ground-truth label. Ambiguous and unmatched alerts are counted separately.</p>
    </details>
  )
}

export default function Evaluation({ batches, onExport }) {
  const [batchId, setBatchId] = useState(batches[0]?.id ?? '')
  const [version, setVersion] = useState('')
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

      {run ? (
        <>
          <div className="evaluation-columns">
            {run.rankings.map((ranking) => <RankingMetrics key={ranking.id} ranking={ranking} topK={topK} modelVersion={run.version} />)}
          </div>
          <div className="evaluation-columns">
            {run.rankings.map((ranking) => (
              <RankingTable key={ranking.id} ranking={ranking} matched={run.matches.matched} labelSource={run.labelSource} />
            ))}
          </div>
          <RunDetails batch={batch} run={run} />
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
