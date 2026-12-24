const terms = [
  'DoS', 'DDoS', 'SSH', 'Brute Force', 'Port Scan', 'SQL Injection', 'XSS',
  'Malware', 'Ransomware', 'Botnet', 'Kerberos', 'DNS', 'TCP', 'UDP', 'HTTP',
  'port:22', 'port:443', 'High', 'Medium', 'Low', 'Unreviewed', 'In Review', 'Reviewed',
]

export default function SearchTerms({ id }) {
  return <datalist id={id}>{terms.map(term => <option key={term} value={term} />)}</datalist>
}
