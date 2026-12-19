import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export default function ResolutionChart({ data }: { data: { label: string; count: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart
        data={data}
        accessibilityLayer={false}
        margin={{ left: 0, right: 2, top: 8, bottom: 0 }}
      >
        <CartesianGrid vertical={false} stroke="var(--color-line)" />
        <XAxis
          dataKey="label"
          interval={0}
          tickLine={false}
          axisLine={false}
          tick={{ fill: 'var(--color-muted)', fontSize: 10 }}
        />
        <YAxis
          width="auto"
          allowDecimals={false}
          axisLine={false}
          tickLine={false}
          tick={{ fill: 'var(--color-muted)', fontSize: 10 }}
        />
        <Tooltip cursor={{ fill: 'var(--color-accent-wash)' }} isAnimationActive={false} />
        <Bar
          dataKey="count"
          name="Resolved incidents"
          fill="var(--color-accent-strong)"
          maxBarSize={36}
          radius={[3, 3, 0, 0]}
          isAnimationActive={false}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}
