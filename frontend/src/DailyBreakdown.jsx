import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

const eventColors = ['#276fe0', '#7756a8', '#287957', '#a36a18', '#ad3636', '#247881']

export default function DailyBreakdown({ data, series }) {
  return (
    <ResponsiveContainer width="100%" height={230} minWidth={0}>
      <BarChart data={data} margin={{ right: 12, top: 4 }}>
        <CartesianGrid vertical={false} stroke="#e3ebf5" />
        <XAxis dataKey="day" tickLine={false} />
        <YAxis width={38} allowDecimals={false} tickLine={false} />
        <Tooltip />
        <Legend />
        {series.map(({ label, color }, index) => (
          <Bar key={label} dataKey={(row) => row[index] ?? 0} name={label} fill={color ?? eventColors[index % eventColors.length]}
            stackId="daily" isAnimationActive={false} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}
