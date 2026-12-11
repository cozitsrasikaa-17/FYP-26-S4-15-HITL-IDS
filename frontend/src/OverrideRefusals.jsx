
import { useState } from 'react';
import './OverrideRefusals.css';

export default function OverrideRefusals() {
  const [cases, setCases] = useState([
    { value: '90', reason: '', message: '', error: '' },
    {
      value: '120',
      reason: 'Active SSH brute force on web host',
      message: '',
      error: ''
    },
    {
      value: '90',
      reason: 'Active SSH brute force on web host',
      message: '',
      error: ''
    },
    {
      value: '90',
      reason: 'Active SSH brute force on web host',
      message: '',
      error: ''
    }
  ]);

  const updateCase = (index, field, value) => {
    setCases(previous =>
      previous.map((item, i) =>
        i === index ? { ...item, [field]: value, message: '', error: '' } : item
      )
    );
  };

  const handleSave = index => {
    const item = cases[index];
    const value = Number(item.value);

    let message = '';
    let error = '';

    if (item.value.trim() === '' || !Number.isInteger(value) || value < 0 || value > 100) {
      error = 'Enter a whole number from 0 to 100.';
      message = 'Save is refused. Nothing was saved. Values below 0 and above 100 are not accepted.';
    } else if (!item.reason.trim()) {
      error = 'A reason is required to set an override.';
      message = 'Save is refused. The override is not applied.';
    } else if (index === 2) {
      message = 'Save is refused. Only a Senior Analyst / SOC Lead can set an override.';
    } else if (index === 3) {
      message = 'Could not save the override. The queue priority is unchanged and no history record was created. Try again.';
    } else {
      message = 'This test case is no longer invalid. The entered value and reason pass validation.';
    }

    setCases(previous =>
      previous.map((entry, i) =>
        i === index ? { ...entry, error, message } : entry
      )
    );
  };

  const resetCase = index => {
    const defaults = [
      { value: '90', reason: '' },
      { value: '120', reason: 'Active SSH brute force on web host' },
      { value: '90', reason: 'Active SSH brute force on web host' },
      { value: '90', reason: 'Active SSH brute force on web host' }
    ];

    setCases(previous =>
      previous.map((item, i) =>
        i === index
          ? { ...defaults[index], message: '', error: '' }
          : item
      )
    );
  };

  const cardTitles = [
    'Reason missing',
    'Value out of range',
    'Role not permitted',
    'Saving fails'
  ];

  return (
    <main className="override-refusals-page">
      <div className="override-refusals-heading">
        <h1>Priority override · refusal messages</h1>
        <p>
          Test how the system refuses invalid or unauthorised override requests.
          A refused request must not change the queue priority.
        </p>
      </div>

      <div className="override-refusals-grid">
        {cases.map((item, index) => (
          <section className="refusal-card" key={index}>
            <h2>{cardTitles[index]}</h2>

            <label htmlFor={`priority-${index}`}>Priority value (0–100)</label>
            <input
              id={`priority-${index}`}
              type="number"
              value={item.value}
              onChange={event =>
                updateCase(index, 'value', event.target.value)
              }
              className={item.error && index === 1 ? 'refusal-invalid-input' : ''}
            />

            <label htmlFor={`reason-${index}`}>Reason</label>
            <input
              id={`reason-${index}`}
              type="text"
              value={item.reason}
              placeholder="Enter a reason..."
              onChange={event =>
                updateCase(index, 'reason', event.target.value)
              }
              className={item.error && index === 0 ? 'refusal-invalid-input' : ''}
            />

            {item.error && (
              <p className="refusal-field-error" role="alert">
                <span>!</span> {item.error}
              </p>
            )}

            <div className="refusal-actions">
              <button type="button" onClick={() => handleSave(index)}>
                Save
              </button>
              <button type="button" onClick={() => resetCase(index)}>
                Reset
              </button>
            </div>

            {item.message && (
              <div className="refusal-message" role="status">
                {item.message}
              </div>
            )}
          </section>
        ))}
      </div>
    </main>
  );
}
