export const classificationSeries = [
  { label: 'Confirmed Threat', color: '#ad3636' },
  { label: 'False Positive', color: '#287957' },
  { label: 'Needs Investigation', color: '#a36a18' },
]

export function groupByDay(records, field, labels) {
  const days = new Map()
  for (const record of records) {
    const day = record.time.slice(0, 10)
    const key = labels.indexOf(record[field])
    if (key === -1) continue
    const counts = days.get(day) ?? { day }
    counts[key] = (counts[key] ?? 0) + 1
    days.set(day, counts)
  }
  return Array.from(days.values()).sort((a, b) => a.day.localeCompare(b.day))
}
