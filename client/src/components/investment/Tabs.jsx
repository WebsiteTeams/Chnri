/** Switches between a few sections of one page. `badge` is an optional count that needs attention. */
export default function Tabs({ tabs, value, onChange }) {
  return (
    <div className="inv-tabs" role="tablist">
      {tabs.map(([key, label, badge]) => (
        <button key={key} type="button" role="tab" aria-selected={value === key} className={`inv-tab${value === key ? ' on' : ''}`} onClick={() => onChange(key)}>
          {label}{badge ? <span className="n">{badge}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Label/value rows: `<Facts rows={[['Amount', '₹1 Cr'], …]} />`. Empty values are skipped. */
export function Facts({ rows }) {
  const shown = rows.filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== false);
  return <dl className="inv-kv">{shown.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

/** The area wrapper for every investment page inside the dashboard. */
export function Area({ children }) { return <div className="inv">{children}</div>; }
