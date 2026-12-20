import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const countFormat = new Intl.NumberFormat(undefined, { notation: 'compact' });

export default function ResolutionChart({
  data,
}: {
  data: { label: string; fullLabel: string; count: number }[];
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart
        data={data}
        accessibilityLayer={false}
        margin={{ left: 0, right: 2, top: 8, bottom: 0 }}
      >
        <CartesianGrid vertical={false} stroke="var(--color-line)" />
        <XAxis
          dataKey="fullLabel"
          tickFormatter={(value: string) =>
            data.find((day) => day.fullLabel === value)?.label ?? value
          }
          interval="preserveStartEnd"
          minTickGap={8}
          tickLine={false}
          axisLine={false}
          tick={{ fill: 'var(--color-muted)', fontSize: 12 }}
        />
        <YAxis
          width="auto"
          allowDecimals={false}
          {...(data.every((day) => day.count <= 1) ? { ticks: [0, 1] } : {})}
          domain={[0, (maximum: number) => Math.max(1, maximum)]}
          tickFormatter={(count: number) => countFormat.format(count)}
          axisLine={false}
          tickLine={false}
          tick={{ fill: 'var(--color-muted)', fontSize: 12 }}
        />
        <Tooltip
          contentStyle={{
            borderRadius: 8,
            borderColor: 'var(--color-line)',
            fontSize: 13,
            padding: '6px 10px',
          }}
          cursor={{ fill: 'var(--color-accent-wash)' }}
          isAnimationActive={false}
        />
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
