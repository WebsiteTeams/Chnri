import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';

// recharts needs literal colours, not CSS variables
const BRAND = '#5b3fd1';
const TOOLTIP = { borderRadius: 10, border: '1px solid #e4e8ef', fontSize: 13, boxShadow: '0 8px 20px rgba(15,27,45,.08)' };

/** One headline figure. `hint` says what it does and does not mean. */
export function Stat({ label, value, hint, tone }) {
  return (
    <div className="inv-stat">
      <div className="k">{label}</div>
      <div className={`v${tone === 'warn' ? ' warn' : ''}`}>{value}</div>
      {hint && <div className="h">{hint}</div>}
    </div>
  );
}

export const StatGrid = ({ children }) => (
  <div className="inv-stats">{children}</div>
);

/** A small bar chart of { name, value } rows. Renders nothing for empty data. */
export function Bars({ data, height = 220, label = 'Count' }) {
  if (!data?.length) return <p className="muted small">Nothing to chart yet.</p>;
  return (
    <div role="img" aria-label={`${label}: ${data.map((d) => `${d.name} ${d.value}`).join(', ')}`} style={{ width: '100%', height }}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#eef0f5" vertical={false} />
          <XAxis dataKey="name" tick={{ fontSize: 12 }} interval={0} />
          <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
          <Tooltip contentStyle={TOOLTIP} cursor={{ fill: 'rgba(91,63,209,.06)' }} />
          <Bar dataKey="value" name={label} fill={BRAND} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
