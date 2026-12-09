import { useState } from 'react';
import './DataImport.css';

export default function DataImport() {
  const [view, setView] = useState('upload');

  return (
    <main className="data-import-page">
      {view === 'upload' ? (
        /* ================= 07: Upload EVE File ================= */
        <div>
          <div className="page-header">
            <h1>Data Import – Upload EVE File</h1>
          </div>

          <div className="info-banner">
            <span>ℹ️</span> Approved alert source: Suricata EVE JSON exported from Security Onion. Other sources are not accepted. File type: EVE JSON · maximum size 100 MB.
          </div>

          <div className="upload-zone">
            <p>Drag and drop an EVE JSON file (eve.json) here</p>
            <p className="upload-or">or</p>
            <button className="btn-primary">Browse files</button>
            <p className="upload-hint">Accepted: EVE JSON only (.json, one JSON event per line)</p>
          </div>

          <div className="selected-file-section">
            <h3>Selected file</h3>
            <table className="data-table">
              <thead>
                <tr>
                  <th>File name</th>
                  <th>Size</th>
                  <th>Format</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>eve-cicids2017-fri-0707.json</td>
                  <td>48.2 MB</td>
                  <td>EVE JSON</td>
                  <td>Ready to import</td>
                </tr>
              </tbody>
            </table>
            <p className="table-note">Each line is checked. Records without a signature ID or a valid timestamp are rejected, repeated records are counted as duplicates, and non-alert events are skipped.</p>
          </div>

          <div className="form-actions">
            <button className="btn-secondary">Cancel</button>
            <button className="btn-primary" onClick={() => setView('result')}>Start import</button>
          </div>
        </div>
      ) : (
        /* ================= 8: Import Result ================= */
        <div>
          <div className="page-header flex-between">
            <h1>Data Import – Result</h1>
            <button className="sample-data-badge">Sample data</button>
          </div>

          {/* stats-cards */}
          <div className="stats-cards">
            <div className="stat-card border-green">
              <span>Imported</span>
              <strong className="text-green">412</strong>
            </div>
            <div className="stat-card border-red">
              <span>Rejected</span>
              <strong className="text-red">12</strong>
            </div>
            <div className="stat-card border-orange">
              <span>Duplicates</span>
              <strong className="text-orange">31</strong>
            </div>
            <div className="stat-card border-grey">
              <span>Non-alert events (skipped)</span>
              <strong className="text-grey">95,957</strong>
            </div>
          </div>

          {/* charts row */}
          <div className="charts-row">
            {/* chart box */}
            <div className="chart-box">
              <h3>Outcome of 455 alert records in this file</h3>
              <div className="donut-layout">
                <div className="donut-chart">
                  <div className="donut-inner">
                    <strong>90.5%</strong>
                    <span>imported</span>
                  </div>
                </div>
                <div className="legend-vertical">
                  <div><i className="dot bg-green"></i> Imported</div>
                  <div><i className="dot bg-red"></i> Rejected</div>
                  <div><i className="dot bg-orange"></i> Duplicate</div>
                </div>
              </div>
            </div>

            {/* chart box flex-2 */}
            <div className="chart-box flex-2">
              <h3>Alert records per minute in the file · 17:00–17:19 UTC shown</h3>
              <p className="chart-sub">Spike at 17:09–17:11 · PortScan burst</p>
              <div className="bar-chart-area">
                <div className="y-axis"><span>59</span><span>44</span><span>29</span><span>14</span><span>0</span></div>
                <div className="bars-container">
                  <div className="red-dashed-line"></div>
                  <div className="bar" style={{ height: '15%' }}></div>
                  <div className="bar" style={{ height: '20%' }}></div>
                  <div className="bar" style={{ height: '18%' }}></div>
                  <div className="bar" style={{ height: '25%' }}></div>
                  <div className="bar" style={{ height: '22%' }}></div>
                  <div className="bar" style={{ height: '20%' }}></div>
                  <div className="bar" style={{ height: '30%' }}></div>
                  <div className="bar" style={{ height: '35%' }}></div>
                  {/* Spike */}
                  <div className="bar bar-red" style={{ height: '70%' }}></div>
                  <div className="bar bar-red" style={{ height: '85%' }}></div>
                  <div className="bar bar-red" style={{ height: '60%' }}></div>
                  {/* Back to normal */}
                  <div className="bar" style={{ height: '25%' }}></div>
                  <div className="bar" style={{ height: '20%' }}></div>
                  <div className="bar" style={{ height: '18%' }}></div>
                  <div className="bar" style={{ height: '15%' }}></div>
                </div>
              </div>
              <div className="x-axis-labels">
                <span>17:00</span><span>17:03</span><span>17:06</span><span>17:09</span><span>17:12</span><span>17:15</span><span>17:18</span>
              </div>
            </div>
          </div>

          {/* Rejected section */}
          <div className="rejected-section">
            <h3>Rejected records (12)</h3>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Line</th>
                  <th>Reason</th>
                  <th>Field</th>
                  <th>Excerpt</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>212</td>
                  <td>Missing signature ID</td>
                  <td>alert.signature_id</td>
                  <td>{"{ \"event_type\":\"alert\", ... }"}</td>
                </tr>
                <tr>
                  <td>377</td>
                  <td>Invalid timestamp</td>
                  <td>timestamp</td>
                  <td>{"\"2017-13-40T25:00\""}</td>
                </tr>
                <tr>
                  <td>509</td>
                  <td>Malformed JSON</td>
                  <td>(whole line)</td>
                  <td>{"{\"src_ip\":\"192.168.10.6\""}</td>
                </tr>
                <tr>
                  <td>733</td>
                  <td>Missing source address</td>
                  <td>src_ip</td>
                  <td>{"{\"dest_ip\":\"192.168.10.50\"..."}</td>
                </tr>
              </tbody>
            </table>
            <p className="table-note" style={{ textAlign: 'right', marginTop: '8px' }}>Showing 4 of 12 rejected records · 1 2 3</p>
          </div>

          {/* info boxes */}
          <div className="info-boxes-row">
            <div className="info-box">
              <h4>Import provenance · import #12 · 05 Dec 2026 10:12 UTC · by admin01</h4>
              <p>Source: Security Onion 3.x Import Node · PCAP replay of CIC-IDS2017 Friday (07 Jul 2017)</p>
              <p>Sensor: Suricata 8.0.x · file eve-cicids2017-fri-0707.json · SHA-256 39fa...c21e</p>
              <p>Subnet map v2 · all imports so far: 1,248 alerts (Overview total)</p>
            </div>
            <div className="info-box">
              <h4>Unknown-zone values (2) · still imported, zone = Unknown</h4>
              <p>line 41,207 · src_ip "192.168.10.250"</p>
              <p>line 88,930 · dest_ip "fe80::221"</p>
            </div>
          </div>

          <div className="form-actions flex-end">
            <button className="btn-secondary" onClick={() => setView('upload')}>Import another file</button>
            <button className="btn-primary">Open Alert Queue</button>
          </div>
        </div>
      )}
    </main>
  );
}
