// Pieces shared by the admin's performance pages and the telecaller's own.
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';
import { TELECALLING_STATUS, DISPOSITION_LABEL } from '../../../utils/format.js';

// validated pair; recharts needs literal colours
const ANSWERED = '#2a78d6';
const OTHER = '#eb6834';

const IST_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }); // YYYY-MM-DD
const daysAgo = (n) => IST_DAY.format(new Date(Date.now() - n * 24 * 60 * 60 * 1000));

const lastDays = (n) => ({ from: daysAgo(n - 1), to: daysAgo(0) });
export const defaultPeriod = () => lastDays(30);

const shortDay = (day) => new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
export const rate = (value) => (value === null || value === undefined ? '—' : `${value}%`);
export const talk = (seconds) => (seconds === null || seconds === undefined ? '—' : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`);

export function PeriodFilter({ value, onChange }) {
  const presets = [['Today', 1], ['7 days', 7], ['30 days', 30], ['90 days', 90]];
  // ignore a half-typed date
  const set = (key) => (e) => { if (e.target.value) onChange({ ...value, [key]: e.target.value }); };
  return (
    <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }} role="group" aria-label="Reporting period">
      {presets.map(([label, n]) => {
        const p = lastDays(n);
        const on = p.from === value.from && p.to === value.to;
        return (
          <button key={label} type="button" aria-pressed={on} className={`btn btn-sm ${on ? 'btn-primary' : 'btn-outline'}`}
                  onClick={() => onChange(p)}>{label}</button>
        );
      })}
      <input type="date" className="input" style={{ width: 'auto' }} aria-label="From date" value={value.from} max={value.to} onChange={set('from')} />
      <span className="muted small">to</span>
      <input type="date" className="input" style={{ width: 'auto' }} aria-label="To date" value={value.to} min={value.from} onChange={set('to')} />
    </div>
  );
}

/** `items`: [label, value, small print]. */
export function Stats({ title, hint, items }) {
  return (
    <section className="stack" style={{ gap: 8 }}>
      <div>
        <h3>{title}</h3>
        {hint && <p className="tiny muted">{hint}</p>}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10 }}>
        {items.map(([label, value, note]) => (
          <div key={label} className="card card-p" data-stat={label}>
            <div style={{ fontSize: 24, fontWeight: 700 }}>{value}</div>
            <div className="small muted">{label}</div>
            {note && <div className="tiny muted">{note}</div>}
          </div>
        ))}
      </div>
    </section>
  );
}

/** Counts and shares by status, as labelled bars. */
function StatusBreakdown({ statuses, movedOn, total }) {
  const rows = [...Object.entries(statuses).map(([key, n]) => [TELECALLING_STATUS[key].label, n]), ['Moved to someone else', movedOn]];
  return (
    <table className="tbl">
      <thead><tr><th>Status</th><th>Leads</th><th>Share</th><th aria-hidden="true" style={{ width: '45%' }} /></tr></thead>
      <tbody>
        {rows.map(([label, n]) => (
          <tr key={label}>
            <td className="small">{label}</td>
            <td className="small strong">{n}</td>
            <td className="small">{total ? `${Math.round((n / total) * 100)}%` : '—'}</td>
            <td aria-hidden="true">
              <div style={{ height: 10, borderRadius: '0 4px 4px 0', background: ANSWERED, width: `${total ? (n / total) * 100 : 0}%` }} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const TOOLTIP = { borderRadius: 10, border: '1px solid #e4e8ef', fontSize: 13 };

/** Calls per day (answered and the rest), with talk time as a separate chart. */
export function CallTrend({ trend }) {
  if (!trend.some((d) => d.calls)) return <p className="small muted">No calls in this period.</p>;
  const x = { dataKey: 'date', tickFormatter: shortDay, tick: { fontSize: 11 }, tickLine: false, minTickGap: 24 };
  const y = { allowDecimals: false, width: 32, tick: { fontSize: 11 }, axisLine: false, tickLine: false };
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div role="img" aria-label="Calls on each day" style={{ height: 220 }}>
        <ResponsiveContainer>
          <BarChart data={trend}>
            <CartesianGrid vertical={false} stroke="#eef1f5" />
            <XAxis {...x} />
            <YAxis {...y} />
            <Tooltip contentStyle={TOOLTIP} labelFormatter={shortDay} />
            <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span style={{ color: '#374151' }}>{v}</span>} />
            <Bar dataKey="answered" name="Answered" stackId="calls" fill={ANSWERED} stroke="#fff" strokeWidth={1} isAnimationActive={false} />
            <Bar dataKey="other" name="Not answered or no result" stackId="calls" fill={OTHER} stroke="#fff" strokeWidth={1} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      {trend.some((d) => d.talk_minutes) && (
        <div>
          <p className="small strong">Talk time (minutes), as timed by Superfone</p>
          <div role="img" aria-label="Talk minutes on each day" style={{ height: 140 }}>
            <ResponsiveContainer>
              <BarChart data={trend}>
                <CartesianGrid vertical={false} stroke="#eef1f5" />
                <XAxis {...x} />
                <YAxis {...y} />
                <Tooltip contentStyle={TOOLTIP} labelFormatter={shortDay} />
                <Bar dataKey="talk_minutes" name="Minutes" fill={ANSWERED} radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
      <details>
        <summary className="small">Show as a table</summary>
        <div className="table-wrap" style={{ maxHeight: 260, overflowY: 'auto' }}>
          <table className="tbl">
            <thead><tr><th>Date</th><th>Calls</th><th>Answered</th><th>Talk minutes</th></tr></thead>
            <tbody>
              {trend.filter((d) => d.calls).map((d) => (
                <tr key={d.date}><td className="small">{shortDay(d.date)}</td><td className="small">{d.calls}</td><td className="small">{d.answered}</td><td className="small">{d.talk_minutes}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/** One person's figures: summary, lead status, calls and follow-ups. */
export function PerformanceView({ p }) {
  const c = p.calls;
  return (
    <div className="stack" style={{ gap: 20 }}>
      <Stats title="Leads" hint="Leads handed over during the period."
             items={[
               ['Assigned', p.assigned],
               ['Contacted', p.contacted, `${p.phone_verified} confirmed by phone`],
               ['Not contacted', p.not_contacted],
               ['Contact rate', rate(p.contact_rate)],
               ['Interested', p.interested],
               ['Converted', p.converted],
               ['Conversion rate', rate(p.conversion_rate), 'of leads still held'],
             ]} />

      <div className="card card-p stack" style={{ gap: 10 }}>
        <h3>Lead status</h3>
        <p className="tiny muted">Where those leads stand now.</p>
        <div className="table-wrap"><StatusBreakdown statuses={p.statuses} movedOn={p.moved_on} total={p.assigned} /></div>
      </div>

      <Stats title="Calls" hint="Calls dated within the period."
             items={[
               ['Total calls', c.total],
               ['Incoming', c.incoming],
               ['Outgoing', c.outgoing],
               ['Direction not known', c.direction_unknown, 'recorded by hand'],
               ['Answered', c.answered],
               ['Unanswered', c.unanswered],
               ['No result yet', c.awaiting_result],
               ['Average call', talk(c.average_duration), 'minutes:seconds'],
             ]} />

      <div className="card card-p stack" style={{ gap: 10 }}>
        <h3>Call outcomes recorded</h3>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {Object.entries(c.outcomes).map(([key, n]) => <span key={key} className="badge badge-navy">{DISPOSITION_LABEL[key]}: {n}</span>)}
        </div>
        <CallTrend trend={p.trend} />
      </div>

      <Stats title="Follow-ups" hint="Pending ones as of now; completed and cancelled within the period."
             items={[
               ['Upcoming', p.follow_ups.upcoming],
               ['Overdue', p.follow_ups.overdue],
               ['Completed', p.follow_ups.completed],
               ['Cancelled', p.follow_ups.cancelled],
               ['Follow-up conversion', rate(p.follow_ups.conversion_rate), 'followed-up leads now converted'],
             ]} />
    </div>
  );
}
