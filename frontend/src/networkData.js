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
// EVE parsing moved to the backend (backend/app/eve_import.py).
