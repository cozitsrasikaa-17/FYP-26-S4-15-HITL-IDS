function ipv4(input) {
  const groups = input.split('.')
  if (groups.length !== 4 || !groups.every((part) => /^(0|[1-9][0-9]{0,2})$/.test(part) && Number(part) <= 255)) return null
  return groups.reduce((value, part) => (value << 8n) + BigInt(part), 0n)
}

export function address(input) {
  let text = typeof input === 'string' ? input.trim() : ''
  if (!text.includes(':')) {
    const value = ipv4(text)
    return value === null ? null : { value, bits: 32 }
  }
  if (text.includes('.')) {
    const last = text.lastIndexOf(':')
    const suffix = ipv4(text.slice(last + 1))
    if (suffix === null) return null
    text = `${text.slice(0, last + 1)}${(suffix >> 16n).toString(16)}:${(suffix & 65535n).toString(16)}`
  }
  const blocks = text.split('::')
  if (blocks.length > 2) return null
  const [left, right = ''] = blocks.map((block) => block ? block.split(':') : [])
  const length = left.length + right.length
  if (blocks.length === 1 ? length !== 8 : length >= 8) return null
  const groups = blocks.length === 1 ? left : [...left, ...Array(8 - length).fill('0'), ...right]
  if (groups.some((part) => !/^[0-9a-f]{1,4}$/i.test(part))) return null
  return { value: groups.reduce((value, part) => (value << 16n) + BigInt(`0x${part}`), 0n), bits: 128 }
}

export function subnet(input) {
  const pieces = input.trim().split('/')
  if (pieces.length !== 2 || !/^\d{1,3}$/.test(pieces[1])) return null
  const network = address(pieces[0])
  const prefix = Number(pieces[1])
  if (!network || prefix > network.bits) return null
  const hostMask = (1n << BigInt(network.bits - prefix)) - 1n
  return { first: network.value & ~hostMask, last: network.value | hostMask, bits: network.bits }
}

export function overlaps(left, right) {
  return left && right && left.bits === right.bits && left.first <= right.last && right.first <= left.last
}

export function zoneFor(input, zones) {
  const item = address(input)
  if (!item) return 'unknown'
  return zones.find(({ cidr }) => {
    const range = subnet(cidr)
    return range && range.bits === item.bits && item.value >= range.first && item.value <= range.last
  })?.id ?? 'external'
}

export const MAX_EVE_BYTES = 100 * 1024 * 1024

export function parseEve(text, repeated = false, zones = []) {
  const summary = { read: 0, alerts: 0, skipped: 0, imported: 0, duplicates: 0, rejected: 0, unknown: 0, issues: [], zoneMatches: Object.create(null) }
  const identities = new Set()
  function issue(line, kind, detail) {
    if (summary.issues.length < 50) summary.issues.push({ id: `${line}-${summary.issues.length}`, line, issue: kind, detail })
  }
  text.split(/\r?\n/).forEach((raw, index) => {
    if (!raw.trim()) return
    const line = index + 1
    summary.read += 1
    let record
    try { record = JSON.parse(raw) }
    catch {
      summary.rejected += 1
      issue(line, 'Malformed', 'Invalid JSON')
      return
    }
    if (!record || typeof record.event_type !== 'string') {
      summary.rejected += 1
      issue(line, 'Malformed', 'Missing event_type')
      return
    }
    if (record.event_type !== 'alert') {
      summary.skipped += 1
      return
    }
    summary.alerts += 1
    const timestamp = record.timestamp
    const signature = record.alert?.signature_id
    if (typeof timestamp !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(timestamp) || Number.isNaN(Date.parse(timestamp)) || !Number.isInteger(signature) || signature < 1) {
      summary.rejected += 1
      issue(line, 'Malformed', !Number.isInteger(signature) || signature < 1 ? 'Missing or invalid alert.signature_id' : 'Invalid timestamp')
      return
    }
    const key = JSON.stringify([new Date(timestamp).toISOString(), signature, record.flow_id, record.pcap_cnt, record.src_ip, record.src_port, record.dest_ip, record.dest_port, record.proto])
    if (repeated || identities.has(key)) {
      summary.duplicates += 1
      return
    }
    identities.add(key)
    summary.imported += 1
    for (const [label, ip] of [['source', record.src_ip], ['destination', record.dest_ip]]) {
      const zone = zoneFor(ip, zones)
      if (zone === 'unknown') {
        summary.unknown += 1
        issue(line, 'Unknown zone', `Invalid ${label} IP (imported)`)
      } else summary.zoneMatches[zone] = (summary.zoneMatches[zone] ?? 0) + 1
    }
  })
  return summary
}

export async function fileHash(data) {
  const digest = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
