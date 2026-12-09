// ONE shared source of sample data for the Alert Queue AND the Alert Details page.
// Both pages read from here by alert id, so a score or field can never disagree.
// (Later this file can be replaced by real API calls without touching the pages.)

// ---------------------------------------------------------------- alerts ---
// Array order = the queue order BEFORE Refresh (wireframe 10).
// priority = model v3 score. version2 = the earlier model v2 score.
// change   = badge text shown in the queue ('' = none).
// Only the fields that differ per alert are written; the rest is worked out in getDetails().
export const alerts = [
    {
      id: 'A-10481', assignedTo: 'analyst_a', priority: 77, baseScore: 70, version2: 77,
      severity: '1 – High', category: 'Denial of Service', classification: '',
      signature: 'ET DOS Possible LOIC HTTP flood',
      source: '172.16.0.1:50122', destination: '192.168.10.50:80',
      time: '18:58', date: '07 Jul', status: 'In Review', change: 'Rose +7', spark: 'up', hot: true
    },
    {
      id: '#1021', assignedTo: 'analyst_a', priority: 78, baseScore: 68, version2: 75,
      severity: '2 – Medium', category: 'Attempted Info Leak', classification: '',
      signature: 'ET SCAN NMAP -sS window 1024',
      source: '172.16.0.1:51234', destination: '192.168.10.50:445',
      time: '17:12', date: '07 Jul', status: 'Unreviewed', change: 'Rose +6', spark: 'up', hot: true,
      sigId: 2009582, leaf: { id: 12, n: 44 },
      similar: { fp: 18, ct: 3, ni: 2, conf: 1, resolved: 21, total: 24 }
    },
    {
      id: 'A-10472', assignedTo: 'analyst_a', priority: 66, baseScore: 61, version2: 66,
      severity: '2 – Medium', category: 'Attempted Info Leak', classification: '',
      signature: 'ET SCAN Potential SSH Scan',
      source: '172.16.0.1:44218', destination: '192.168.10.50:22',
      time: '17:20', date: '04 Jul', status: 'Unreviewed', change: 'Rose +5', spark: 'rise'
    },
    {
      id: 'A-10477', assignedTo: 'analyst_a', priority: 64, baseScore: 60, version2: 64,
      severity: '2 – Medium', category: 'Attempted Info Leak', classification: '',
      signature: 'ET SCAN Potential FTP Brute-Force',
      source: '172.16.0.1:38544', destination: '192.168.10.50:21',
      time: '12:41', date: '04 Jul', status: 'Unreviewed', change: '', spark: 'zig'
    },
    {
      id: 'A-10530', assignedTo: 'analyst_a', priority: 60, baseScore: 55, version2: 60,
      severity: '2 – Medium', category: 'Policy Violation', classification: '',
      signature: 'ET DNS Query to a *.top domain',
      source: '192.168.10.14:61522', destination: '192.168.10.3:53',
      time: '14:22', date: '03 Jul', status: 'Unreviewed', change: 'Rose +5', spark: 'wave'
    },
    {
      id: 'A-10544', assignedTo: 'analyst_a', priority: 44, baseScore: 44, version2: 44,
      severity: '3 – Low', category: 'Policy Violation', classification: '',
      signature: 'ET POLICY TLS self-signed cert',
      source: '192.168.10.51:443', destination: '192.168.10.3:49822',
      time: '13:15', date: '03 Jul', status: 'In Review', change: '', spark: 'zig2',
      leaf: { id: 5, n: 6 },
      tag: { kind: 'support', text: 'Low model support (n = 6)' }
    },
    {
      id: 'A-10511', assignedTo: 'analyst_b', priority: 40, baseScore: 28, version2: 40,
      severity: '3 – Low', category: 'Misc Activity', classification: 'False Positive',
      signature: 'ET INFO Executable download',
      source: '192.168.10.9:49733', destination: '52.84.145.12:80',
      time: '15:02', date: '03 Jul', status: 'Reviewed', change: 'Rose +12', spark: 'down'
    },
    {
      id: 'A-10583', assignedTo: 'analyst_b', priority: 33, baseScore: 47, version2: 33,
      severity: '3 – Low', category: 'Misc Activity', classification: 'False Positive',
      signature: 'ET INFO Windows Update',
      source: '192.168.10.15:49811', destination: '13.107.4.50:443',
      time: '15:11', date: '03 Jul', status: 'Reviewed', change: '', spark: 'down',
      tag: { kind: 'fp', text: 'Model suggests FP (n = 14)' }
    },
  
    // ---- alerts from the busy hours on the chart (wireframe 11: 17:00-18:00) ----
    { id: 'A-20102', assignedTo: 'analyst_a', priority: 74, baseScore: 61, version2: 65, severity: '2 – Medium', category: 'Attempted Info Leak', classification: '', signature: 'ET SCAN Suspicious inbound to MSSQL port 1433', source: '172.16.0.1:52133', destination: '192.168.10.50:1433', time: '17:28', date: '07 Jul', status: 'Unreviewed', change: 'Rose +9', spark: 'rise' },
    { id: 'A-20103', assignedTo: 'analyst_a', priority: 71, baseScore: 70, version2: 71, severity: '2 – Medium', category: 'Attempted Info Leak', classification: '', signature: 'ET SCAN NMAP -sS window 1024', source: '172.16.0.1:52187', destination: '192.168.10.50:139', time: '17:22', date: '07 Jul', status: 'In Review', change: '', spark: 'up', hot: true },
    { id: 'A-20104', assignedTo: 'analyst_a', priority: 64, baseScore: 60, version2: 64, severity: '2 – Medium', category: 'Attempted Info Leak', classification: '', signature: 'ET SCAN Suspicious inbound to mySQL port 3306', source: '172.16.0.1:52201', destination: '192.168.10.50:3306', time: '17:15', date: '07 Jul', status: 'Unreviewed', change: '', spark: 'zig' },
    { id: 'A-20105', assignedTo: 'analyst_a', priority: 52, baseScore: 55, version2: 59, severity: '2 – Medium', category: 'Attempted Info Leak', classification: '', signature: 'ET SCAN Potential VNC Scan 5900-5920', source: '172.16.0.1:52240', destination: '192.168.10.50:5900', time: '17:09', date: '07 Jul', status: 'Unreviewed', change: 'Fell -7', spark: 'wave' },
    { id: 'A-20106', assignedTo: 'analyst_a', priority: 44, baseScore: 40, version2: 44, severity: '3 – Low', category: 'Policy Violation', classification: '', signature: 'ET POLICY TLS self-signed cert', source: '192.168.10.51:443', destination: '192.168.10.3:50133', time: '17:04', date: '07 Jul', status: 'In Review', change: '', spark: 'zig2' },
  
    // ---- 19:00-20:00 ----
    { id: 'A-20201', assignedTo: 'analyst_a', priority: 76, baseScore: 70, version2: 72, severity: '1 – High', category: 'Denial of Service', classification: '', signature: 'ET DOS Possible LOIC HTTP flood', source: '172.16.0.1:52901', destination: '192.168.10.50:80', time: '19:42', date: '07 Jul', status: 'Unreviewed', change: 'Rose +4', spark: 'up', hot: true },
    { id: 'A-20202', assignedTo: 'analyst_a', priority: 69, baseScore: 61, version2: 64, severity: '2 – Medium', category: 'Attempted Info Leak', classification: '', signature: 'ET SCAN Potential SSH Scan', source: '172.16.0.1:52922', destination: '192.168.10.50:22', time: '19:20', date: '07 Jul', status: 'Unreviewed', change: 'Rose +5', spark: 'rise' },
    { id: 'A-20203', assignedTo: 'analyst_a', priority: 62, baseScore: 60, version2: 62, severity: '2 – Medium', category: 'Attempted Info Leak', classification: '', signature: 'ET SCAN Potential FTP Brute-Force', source: '172.16.0.1:52950', destination: '192.168.10.50:21', time: '19:05', date: '07 Jul', status: 'In Review', change: '', spark: 'zig' }
  ].map(alert => ({
    ...alert,
    hour: Number(alert.time.slice(0, 2)),
    // the A-20xxx rows only appear when that hour is picked on the chart
    intervalOnly: /^A-20/.test(alert.id)
  }));
  
  export function getAlertById(id) {
    return alerts.find(alert => alert.id === id) || null;
  }
  
  // ----------------------------------------------- alerts per hour (chart) ---
  // Fri 07 Jul 2017 (UTC), 24 hourly counts.
  const HOURLY_COUNTS = [23, 20, 26, 22, 30, 26, 28, 25, 31, 36, 30, 27, 24, 31, 28, 29, 27, 92, 35, 88, 36, 33, 30, 27];
  export const OUTLIER_LIMIT = 39; // median + 3×MAD
  export const hourlyData = HOURLY_COUNTS.map((count, hour) => ({ hour, count, outlier: count > OUTLIER_LIMIT }));
  export const highByHour = { 18: 1, 19: 2 };
  
  export function hourRange(hour) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(hour)}:00–${pad(hour + 1)}:00`;
  }
  
  // ------------------------------------------------- "What changed" drawer ---
  // Wireframe 13: seven sample alerts with priority changes of 5 points or more.
  export function getChangedAlerts() {
    return [
      { id: '#1021', label: 'Nmap-sS', change: 7 },
      { id: '#1018', label: 'SSH brute', change: 8 },
      { id: '#1014', label: 'LOIC flood', change: -6 },
      { id: '#0998', label: 'DNS top', change: -8 },
      { id: '#0985', label: 'Exec download', change: -19 },
      { id: '#0977', label: 'Port scan', change: 6 },
      { id: '#0981', label: 'SMB probe', change: 14 }
    ];
  }
  
  // ------------------------------------------------- Alert Details helpers ---
  const SEVERITY_SCORE = { 1: 100, 2: 60, 3: 20 };
  const CATEGORY_FULL = { 'Attempted Info Leak': 'Attempted Information Leak' };
  
  function portGroup(port) {
    if ([445, 139].includes(port)) return 'file sharing';
    if ([22, 5900].includes(port)) return 'remote access';
    if (port === 21) return 'file transfer';
    if ([80, 443, 8080].includes(port)) return 'web';
    if (port === 53) return 'dns';
    if ([1433, 3306].includes(port)) return 'database';
    return 'other';
  }
  
  function appProto(port) {
    return { 445: 'smb', 139: 'smb', 22: 'ssh', 80: 'http', 8080: 'http', 21: 'ftp', 53: 'dns', 443: 'tls' }[port] || null;
  }
  
  function splitEndpoint(endpoint) {
    const [ip, port] = endpoint.split(':');
    return { ip, port: Number(port) };
  }
  
  function zone(ip) {
    if (ip.startsWith('172.16.')) return 'External';
    if (ip.startsWith('192.168.')) return ip.startsWith('192.168.10.5') || ip === '192.168.10.3' ? 'Servers' : 'Clients';
    return 'External';
  }
  
  // Everything the Alert Details page shows for one alert, worked out from the shared record.
  export function getDetails(alert) {
    const severityNumber = Number(alert.severity[0]);
    const src = splitEndpoint(alert.source);
    const dst = splitEndpoint(alert.destination);
    const numeric = Number(alert.id.replace(/\D/g, ''));
    const day = alert.date.slice(0, 2);
    const isoDate = `2017-07-${day}`;
    const weekday = new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
  
    // model: A_learned = priority - baseline, estimate p, leaf support
    const leaf = alert.leaf || { id: 7 + (numeric % 20), n: 30 + (numeric % 20) };
    const lowSupport = leaf.n < 10;
    const learned = alert.priority - alert.baseScore;
    const estimate = Math.min(1, Math.max(0, (learned / 20 + 1) / 2));
  
    // baseline factors: severity 0.60, category 0.25, recurrence 0.15 (points add up to the baseline)
    const severityPoints = Math.round(0.6 * SEVERITY_SCORE[severityNumber]);
    const rest = alert.baseScore - severityPoints;
    const categoryPoints = Math.round(rest * 0.625);
    const recurrencePoints = rest - categoryPoints;
  
    // similar alerts
    const defaults = {
      1: { fp: 2, ct: 11, ni: 1, conf: 0 },
      2: { fp: 9, ct: 4, ni: 2, conf: 1 },
      3: { fp: 14, ct: 1, ni: 1, conf: 0 }
    }[severityNumber];
    const similar = { ...defaults, ...(alert.similar || {}) };
    similar.resolved = similar.resolved ?? similar.fp + similar.ct;
    similar.total = similar.total ?? similar.resolved + similar.ni + similar.conf;
  
    const pad = (n) => String(n).padStart(2, '0');
  
    return {
      severityNumber,
      sigId: alert.sigId || 2000000 + numeric,
      categoryFull: CATEGORY_FULL[alert.category] || alert.category,
      srcIp: src.ip,
      dstIp: dst.ip,
      srcZone: zone(src.ip),
      dstZone: zone(dst.ip),
      protocol: 'TCP',
      eventTime: `${isoDate} ${alert.time}:11 UTC`,
      importedAt: `${isoDate} ${alert.time} UTC`,
      dayLabel: `${weekday} ${day} Jul 2017`,
      base: alert.baseScore,
      previous: alert.version2,
      learned,
      estimate,
      leaf,
      lowSupport,
      portGroup: portGroup(dst.port),
      signatureKeyword: alert.signature.replace(/^ET \w+ /, '').slice(0, 22),
      factors: {
        severity: { weight: 0.6, input: SEVERITY_SCORE[severityNumber], points: severityPoints },
        category: { weight: 0.25, input: Math.round(categoryPoints / 0.25), points: categoryPoints },
        recurrence: { weight: 0.15, input: Math.round(recurrencePoints / 0.15), points: recurrencePoints }
      },
      similar,
      burst: alert.hot
        ? [2, 1, 3, 2, 3, 2, 4, 3, 5, 9, 38, 42]
        : [2, 3, 2, 4, 3, 3, 2, 4, 3, 3, 4, 3],
      // the raw record exactly as "imported"
      eve: {
        timestamp: `${isoDate}T${alert.time}:11.482913+0000`,
        flow_id: 1784903122450000 + numeric,
        event_type: 'alert',
        src_ip: src.ip,
        src_port: src.port,
        dest_ip: dst.ip,
        dest_port: dst.port,
        proto: 'TCP',
        alert: {
          action: 'allowed',
          gid: 1,
          signature_id: alert.sigId || 2000000 + numeric,
          rev: 3,
          signature: alert.signature,
          category: CATEGORY_FULL[alert.category] || alert.category,
          severity: severityNumber
        },
        ...(appProto(dst.port) ? { app_proto: appProto(dst.port) } : {})
      },
      pad
    };
  }
  
  // ----------------------------------------- saved reviews and overrides ---
  // Both pages read and write these in the browser (localStorage), keyed by alert id.
  export const CLASSIFICATION_FROM_REVIEW = {
    confirmed: 'Confirmed Threat',
    'false-positive': 'False Positive',
    'needs-investigation': 'Needs Investigation'
  };
  
  function readStore(key) {
    try {
      return JSON.parse(localStorage.getItem(key) || '{}');
    } catch {
      return {};
    }
  }
  
  export const readSavedReviews = () => readStore('alertReviews');
  export const readOverrides = () => readStore('alertOverrides');
  
  export function saveOverride(id, override) {
    const all = readOverrides();
    if (override) all[id] = override;
    else delete all[id];
    localStorage.setItem('alertOverrides', JSON.stringify(all));
  }
  
  // Returns the alert with any saved review / manual override applied (what the queue shows).
  export function withSavedState(alert, savedReviews, overrides) {
    let result = alert;
    const review = savedReviews[alert.id];
    if (review) {
      result = {
        ...result,
        status: 'Reviewed',
        classification: CLASSIFICATION_FROM_REVIEW[review.classification] || result.classification
      };
    }
    const override = overrides[alert.id];
    if (override) {
      result = { ...result, calculated: alert.priority, priority: override.value, change: 'Overridden' };
    }
    return result;
  }
  
