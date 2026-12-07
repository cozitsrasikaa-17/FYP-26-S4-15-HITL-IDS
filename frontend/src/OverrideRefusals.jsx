
import './OverrideRefusals.css';

export default function OverrideRefusals() {
  return (
    <main className="override-refusals-page">
      <div className="override-refusals-heading">
        <h1>Priority override · refusal messages</h1>
        <p>
          Nothing is saved when a rule is broken; the queue priority stays as it was
        </p>
      </div>

      <div className="override-refusals-grid">
        {/* Reason missing */}
        <section className="refusal-card">
          <h2>Reason missing</h2>

          <label>Priority value (0–100)</label>
          <input type="number" value="90" readOnly />

          <label>Reason</label>
          <input
            type="text"
            placeholder="Enter a reason..."
            className="refusal-invalid-input"
            readOnly
          />

          <p className="refusal-field-error">
            <span>!</span> A reason is required to set an override
          </p>

          <div className="refusal-message">
            Save is refused. The override is not applied.
          </div>
        </section>

        {/* Value out of range */}
        <section className="refusal-card">
          <h2>Value out of range</h2>

          <label>Priority value (0–100)</label>
          <input
            type="number"
            value="120"
            readOnly
            className="refusal-invalid-input"
          />

          <p className="refusal-field-error">
            <span>!</span> Enter a whole number from 0 to 100
          </p>

          <label>Reason</label>
          <input
            type="text"
            value="Active SSH brute force on web host"
            readOnly
          />

          <div className="refusal-message">
            Save is refused. Values below 0 or above 100 are not accepted.
          </div>
        </section>

        {/* Role not permitted */}
        <section className="refusal-card">
          <h2>Role not permitted</h2>

          <label>Priority value (0–100)</label>
          <input type="number" value="90" readOnly />

          <label>Reason</label>
          <input
            type="text"
            value="Active SSH brute force on web host"
            readOnly
          />

          <div className="refusal-message">
            Only a Senior Analyst / SOC Lead can set an override. The control is
            not shown to Security Analysts and the request is refused if sent.
          </div>
        </section>

        {/* Saving fails */}
        <section className="refusal-card">
          <h2>Saving fails</h2>

          <label>Priority value (0–100)</label>
          <input type="number" value="90" readOnly />

          <label>Reason</label>
          <input
            type="text"
            value="Active SSH brute force on web host"
            readOnly
          />

          <div className="refusal-message refusal-message-bottom">
            Could not save the override. The queue priority is unchanged and no
            history record was created. Try again.
          </div>
        </section>
      </div>
    </main>
  );
}
