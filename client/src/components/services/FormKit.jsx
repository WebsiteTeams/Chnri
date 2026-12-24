import { useState } from 'react';
import { Plus, Trash } from '../Icons.jsx';

/** A list of short texts typed with Enter or a comma, shown as removable chips. */
export function TagsInput({ value = [], onChange, max = 20, placeholder = 'Type and press Enter' }) {
  const [text, setText] = useState('');
  const add = () => {
    const parts = text.split(',').map((t) => t.trim()).filter(Boolean);
    if (!parts.length) return;
    onChange([...new Set([...value, ...parts])].slice(0, max));
    setText('');
  };
  return (
    <div>
      <div className="pf-chips" style={{ marginBottom: value.length ? 8 : 0 }}>
        {value.map((t) => (
          <span key={t} className="pf-chip row" style={{ gap: 6 }}>{t}
            <button type="button" className="btn btn-icon btn-ghost" style={{ width: 18, height: 18, minHeight: 0 }} aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((x) => x !== t))}>×</button>
          </span>
        ))}
      </div>
      {value.length < max && (
        <input className="input" value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)}
               onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } }} onBlur={add} />
      )}
    </div>
  );
}

/** Repeatable group of fields: rows of objects with add/remove. `render(row, update)` draws one row. */
export function Rows({ rows = [], onChange, blank, render, max = 15, addLabel = 'Add' }) {
  const update = (i) => (patch) => onChange(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  return (
    <div className="stack" style={{ gap: 10 }}>
      {rows.map((r, i) => (
        <div key={i} className="fk-row">
          <div className="fk-fields">{render(r, update(i))}</div>
          <button type="button" className="btn btn-icon btn-ghost" aria-label="Remove" onClick={() => onChange(rows.filter((_, k) => k !== i))}><Trash /></button>
        </div>
      ))}
      {rows.length < max && <button type="button" className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => onChange([...rows, { ...blank }])}><Plus /> {addLabel}</button>}
    </div>
  );
}

/** A titled card section of a long form. */
export const Section = ({ title, hint, children }) => (
  <section className="card card-p">
    <h3>{title}</h3>
    {hint && <p className="small muted mt-1">{hint}</p>}
    <div className="fk-grid mt-3">{children}</div>
  </section>
);

/** Status chip text for a division or listing status. */
export const STATUS_TEXT = {
  none: ['Not registered', 'badge-outline'], draft: ['Draft', 'badge-outline'], submitted: ['Under review', 'badge-amber'], under_review: ['Under review', 'badge-amber'],
  active: ['Approved', 'badge-green'], rejected: ['Needs changes', 'badge-red'], suspended: ['Suspended', 'badge-red'],
  published: ['Live', 'badge-green'], hidden: ['Hidden', 'badge-amber'], inactive: ['Inactive', 'badge-outline'],
};
export const chip = (s) => STATUS_TEXT[s] || [String(s || '').replace(/_/g, ' '), 'badge-outline'];
