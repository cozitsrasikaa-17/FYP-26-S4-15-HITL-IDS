import './NetworkZones.css';

export default function NetworkZones() {
  return (
    <main className="network-zones-page">
      <div className="page-header flex-between">
        <h1>Network Zones</h1>
        <button className="sample-data-badge">Sample data</button>
      </div>

      <div className="info-banner">
        <span>ℹ️</span> Alerts are tagged with source and destination zones from these ranges. Any other valid address is External; an address that cannot be parsed is Unknown and is listed in the import summary. A change applies only to later imports.
      </div>

      <div className="zones-layout">
        {/* === zones left=== */}
        <div className="zones-left">
          {/* zones table */}
          <div className="zones-card">
            <table className="zones-table">
              <thead>
                <tr>
                  <th>Subnet (CIDR)</th>
                  <th>Zone label</th>
                  <th>Alerts</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>192.168.10.0/27</td>
                  <td>Clients</td>
                  <td>452</td>
                  <td className="actions"><button>Edit</button> <button>Delete</button></td>
                </tr>
                <tr>
                  <td>192.168.10.48/28</td>
                  <td>Servers</td>
                  <td>631</td>
                  <td className="actions"><button>Edit</button> <button>Delete</button></td>
                </tr>
                <tr>
                  <td>Any other valid IP</td>
                  <td>External</td>
                  <td>160</td>
                  <td className="actions">Automatic</td>
                </tr>
                <tr>
                  <td>Cannot be parsed</td>
                  <td>Unknown</td>
                  <td>5</td>
                  <td className="actions">Automatic</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* add range form */}
          <div className="zones-card">
            <h3>Add a range</h3>
            <div className="add-range-form">
              <div className="form-group">
                <label>Subnet (CIDR)</label>
                <input type="text" placeholder="[e.g. 192.168.10.32/28]" />
              </div>
              <div className="form-group">
                <label>Zone label</label>
                <input type="text" placeholder="[zone label]" />
              </div>
              <button className="btn-secondary" style={{ alignSelf: 'flex-end', height: '38px' }}>Add range</button>
            </div>
          </div>

          {/* zones table */}
          <div className="zones-card">
            <h3>Change history</h3>
            <table className="zones-table">
              <thead>
                <tr>
                  <th>Time (UTC)</th>
                  <th>By</th>
                  <th>Change</th>
                  <th>Applies to</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>2026-11-20 15:10</td>
                  <td>admin01</td>
                  <td>Added 192.168.10.48/28 → Servers</td>
                  <td>Later imports</td>
                </tr>
                <tr>
                  <td>2026-11-20 15:08</td>
                  <td>admin01</td>
                  <td>Added 192.168.10.0/27 → Clients</td>
                  <td>Later imports</td>
                </tr>
                <tr>
                  <td>2026-11-02 09:30</td>
                  <td>admin01</td>
                  <td>Removed 10.0.0.0/8 → Lab (unused)</td>
                  <td>Later imports</td>
                </tr>
              </tbody>
            </table>
            <p className="table-note">Each change is recorded with the user and time, and never rewrites the zones of alerts already imported.</p>
          </div>
        </div>

        {/* === zones card chart card === */}
        <div className="zones-right">
          <div className="zones-card chart-card">
            <h3>Alerts per zone</h3>
            <p className="table-note">Last import · alerts by destination zone<br/>Total 1,248 alerts</p>
            
            <div className="horizontal-bar-chart">
              <div className="bar-row">
                <span className="bar-label">Servers</span>
                <div className="bar-track"><div className="bar-fill bg-blue" style={{ width: '100%' }}></div></div>
                <span className="bar-value">631</span>
              </div>
              <div className="bar-row">
                <span className="bar-label">Clients</span>
                <div className="bar-track"><div className="bar-fill bg-blue" style={{ width: '71%' }}></div></div>
                <span className="bar-value">452</span>
              </div>
              <div className="bar-row">
                <span className="bar-label">External</span>
                <div className="bar-track"><div className="bar-fill bg-grey" style={{ width: '25%' }}></div></div>
                <span className="bar-value">160</span>
              </div>
              <div className="bar-row">
                <span className="bar-label">Unknown</span>
                <div className="bar-track"><div className="bar-fill bg-grey" style={{ width: '1%' }}></div></div>
                <span className="bar-value">5</span>
              </div>
            </div>

            <div className="form-actions flex-end" style={{ marginTop: '40px' }}>
              <button className="btn-primary">Save changes</button>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
