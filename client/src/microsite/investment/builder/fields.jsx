// The editing form of every section: which fields a provider can change.
// These mirror the server's strict schemas (services/investment/microsite/catalog.js);
// the server is the authority and refuses anything else.
import { useState } from 'react';
import { DOC_KIND_LABEL } from '../../../utils/investment.js';

const text = (key, label, max, more = {}) => ({ key, label, kind: 'text', max, ...more });
const area = (key, label, max, more = {}) => ({ key, label, kind: 'area', max, ...more });
const heading = text('heading', 'Heading', 80);

const BLOCK_KINDS = [['paragraph', 'Paragraph'], ['heading', 'Sub-heading'], ['list', 'Bulleted list']];
const NEARBY = [['transport', 'Transport'], ['school', 'School'], ['hospital', 'Hospital'], ['shopping', 'Shopping'], ['work', 'Work'], ['other', 'Other']];
const STATE = [['done', 'Done'], ['current', 'In progress'], ['upcoming', 'Upcoming']];

export const FORMS = {
  hero: [text('headline', 'Headline', 120, { hint: 'Leave empty to use your listing title' }), text('subheadline', 'Sub-headline', 240), { key: 'image', label: 'Cover picture', kind: 'image' }, { key: 'showBadges', label: 'Show category, model and verified badges', kind: 'bool' }, text('ctaLabel', 'Button label', 30)],
  overview: [heading, area('intro', 'Introduction', 600), { key: 'highlights', label: 'Highlights', kind: 'list', max: 6, title: 'label', item: [text('label', 'Label', 40), text('text', 'Text', 160)] }],
  gallery: [heading, { key: 'images', label: 'Pictures to show', kind: 'images', hint: 'Choose none to show all of your listing\'s pictures' }, { key: 'captions', label: 'Captions', kind: 'captions' }, { key: 'showVideos', label: 'Show the listing\'s videos', kind: 'bool' }],
  projectOverview: [heading, { key: 'blocks', label: 'Text blocks', kind: 'list', max: 20, title: 'kind', item: [{ key: 'kind', label: 'Type', kind: 'select', options: BLOCK_KINDS }, area('text', 'Text', 1500, { when: (it) => it.kind !== 'list' }), { key: 'items', label: 'Bullet points', kind: 'strings', max: 12, len: 200, when: (it) => it.kind === 'list' }], hint: 'Leave empty to show your listing description' }],
  structure: [heading, area('intro', 'Introduction', 400), area('explainer', 'Add your own explanation (shown with the standard one)', 600)],
  calculator: [heading, area('intro', 'Introduction', 300)],
  financials: [heading, area('intro', 'Introduction', 400)],
  timeline: [heading, { key: 'showProgress', label: 'Show a progress bar of milestones marked done', kind: 'bool' }, { key: 'items', label: 'Milestones (reported by you)', kind: 'list', max: 12, title: 'label', starter: 'timeline', starterLabel: 'Use the usual building stages', item: [text('label', 'Milestone', 80), text('date', 'Date', 10, { type: 'date' }), area('description', 'Details', 300), { key: 'state', label: 'Status', kind: 'select', options: STATE }] }],
  location: [heading, area('description', 'About the area', 800), { key: 'nearby', label: 'Nearby places', kind: 'list', max: 10, title: 'name', item: [text('name', 'Place', 60), text('distance', 'Distance', 30), { key: 'kind', label: 'Type', kind: 'select', options: NEARBY }] }],
  provider: [heading, area('bio', 'About you or your company', 1000), { key: 'highlights', label: 'Highlights', kind: 'strings', max: 6, len: 100 }],
  documents: [heading, area('intro', 'Introduction', 300), { key: 'groups', autogroup: true, label: 'Groups', kind: 'list', max: 6, title: 'title', item: [text('title', 'Group name', 60), { key: 'docs', label: 'Documents in this group', kind: 'docs' }], hint: 'Who can open each file is still decided by RNI\'s rules, not here' }],
  repayment: [heading, area('intro', 'Introduction', 300)],
  risk: [heading, area('extraNote', 'Your own note on risks (shown below the standard disclosure, never instead of it)', 800)],
  faq: [heading, { key: 'groups', label: 'Question groups', kind: 'list', max: 6, title: 'title', starter: 'faq', starterLabel: 'Use suggested questions', item: [text('title', 'Group name', 60), { key: 'items', label: 'Questions', kind: 'list', max: 15, title: 'question', item: [text('question', 'Question', 160), area('answer', 'Answer', 800)] }] }],
  disclaimers: [],
  cta: [heading, area('text', 'Text', 300), text('buttonLabel', 'Button label', 30)],
};

const Count = ({ v, max }) => (max ? <small className="ib-count">{(v || '').length}/{max}</small> : null);

function One({ f, value, onChange, ctx, siblings }) {
  const id = `f-${f.key}-${Math.random().toString(36).slice(2, 7)}`;
  switch (f.kind) {
    case 'text': return <label className="ib-f"><span>{f.label}</span><input type={f.type || 'text'} value={value ?? ''} maxLength={f.max} onChange={(e) => onChange(e.target.value)} /><Count v={value} max={f.max} />{f.hint && <em>{f.hint}</em>}</label>;
    case 'area': return <label className="ib-f"><span>{f.label}</span><textarea rows={3} value={value ?? ''} maxLength={f.max} onChange={(e) => onChange(e.target.value)} /><Count v={value} max={f.max} />{f.hint && <em>{f.hint}</em>}</label>;
    case 'bool': return <label className="ib-f ib-check"><input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} /><span>{f.label}</span></label>;
    case 'select': return <label className="ib-f"><span>{f.label}</span><select value={value} onChange={(e) => onChange(e.target.value)}>{f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;
    case 'image': return (
      <div className="ib-f"><span>{f.label}</span>
        <div className="ib-pics">
          <button type="button" className={`ib-pic ib-pic-none ${!value ? 'on' : ''}`} onClick={() => onChange('')}>First picture</button>
          {ctx.images.map((p) => <button key={p.name} type="button" className={`ib-pic ${value === p.name ? 'on' : ''}`} onClick={() => onChange(p.name)} aria-label="Use this picture"><img src={p.url} alt="" /></button>)}
        </div>
        {ctx.images.length === 0 && <em>Add pictures to your opportunity first.</em>}
      </div>
    );
    case 'images': return (
      <div className="ib-f"><span>{f.label}</span>
        <div className="ib-pics">
          {ctx.images.map((p) => { const on = (value || []).includes(p.name); return <button key={p.name} type="button" className={`ib-pic ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onChange(on ? value.filter((n) => n !== p.name) : [...(value || []), p.name])}><img src={p.url} alt="" /></button>; })}
        </div>
        {ctx.images.length === 0 ? <em>Add pictures to your opportunity first.</em> : f.hint && <em>{f.hint}</em>}
        {(value || []).length > 1 && (
          <ol className="ib-order" aria-label="Picture order">
            {value.map((n, i) => (
              <li key={n}><img src={ctx.images.find((p) => p.name === n)?.url} alt="" /><span>Picture {i + 1}</span>
                <button type="button" className="ib-x" aria-label="Move earlier" disabled={i === 0} onClick={() => { const a = [...value]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; onChange(a); }}>↑</button>
                <button type="button" className="ib-x" aria-label="Move later" disabled={i === value.length - 1} onClick={() => { const a = [...value]; [a[i + 1], a[i]] = [a[i], a[i + 1]]; onChange(a); }}>↓</button></li>
            ))}
          </ol>
        )}
      </div>
    );
    case 'captions': {
      const chosen = (siblings.images?.length ? siblings.images : ctx.images.map((p) => p.name));
      return <div className="ib-f"><span>{f.label}</span>{chosen.map((n, i) => <input key={n} placeholder={`Caption for picture ${i + 1}`} maxLength={120} value={value?.[n] || ''} onChange={(e) => { const next = { ...(value || {}) }; if (e.target.value) next[n] = e.target.value; else delete next[n]; onChange(next); }} />)}</div>;
    }
    case 'docs': return (
      <div className="ib-f"><span>{f.label}</span>
        {ctx.documents.length === 0 && <em>Upload documents to your opportunity first.</em>}
        {ctx.documents.map((d) => { const on = (value || []).includes(d.id); return <label key={d.id} className="ib-check"><input type="checkbox" checked={on} onChange={() => onChange(on ? value.filter((x) => x !== d.id) : [...(value || []), d.id])} /><span>{d.label}</span></label>; })}
      </div>
    );
    case 'strings': {
      const list = value || [];
      return (
        <div className="ib-f"><span>{f.label}</span>
          {list.map((v, i) => <div key={i} className="ib-inline"><input value={v} maxLength={f.len} onChange={(e) => onChange(list.map((x, j) => (j === i ? e.target.value : x)))} /><button type="button" className="ib-x" aria-label="Remove" onClick={() => onChange(list.filter((_, j) => j !== i))}>×</button></div>)}
          {list.length < f.max && <button type="button" className="ib-add" onClick={() => onChange([...list, ''])}>+ Add</button>}
        </div>
      );
    }
    case 'list': return <ListField f={f} value={value || []} onChange={onChange} ctx={ctx} id={id} />;
    default: return null;
  }
}

/** One group per kind of document; anything past the limit goes into "Other documents". */
export function autoGroup(documents, max) {
  const byKind = new Map();
  for (const d of documents) byKind.set(d.kind, [...(byKind.get(d.kind) || []), d.id]);
  const groups = [...byKind].map(([kind, docs]) => ({ title: DOC_KIND_LABEL[kind] || 'Other documents', docs: docs.slice(0, 12) }));
  if (groups.length <= max) return groups;
  const keep = groups.slice(0, max - 1);
  return [...keep, { title: 'Other documents', docs: groups.slice(max - 1).flatMap((g) => g.docs).slice(0, 12) }];
}

function ListField({ f, value, onChange, ctx }) {
  const [open, setOpen] = useState(0);
  const blank = () => Object.fromEntries(f.item.map((x) => [x.key, x.kind === 'list' || x.kind === 'strings' || x.kind === 'docs' ? [] : x.kind === 'select' ? x.options[0][0] : x.kind === 'bool' ? false : '']));
  const set = (i, patch) => onChange(value.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const label = (it, i) => (f.title && typeof it[f.title] === 'string' && it[f.title] ? it[f.title] : `${f.label.replace(/s$/, '')} ${i + 1}`);
  return (
    <div className="ib-f"><span>{f.label}</span>{f.hint && <em>{f.hint}</em>}
      {value.map((it, i) => (
        <div key={i} className={`ib-item ${open === i ? 'open' : ''}`}>
          <div className="ib-item-bar">
            <button type="button" className="ib-item-title" onClick={() => setOpen(open === i ? -1 : i)} aria-expanded={open === i}>{label(it, i)}</button>
            <button type="button" className="ib-x" aria-label="Move up" disabled={i === 0} onClick={() => { const n = [...value]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; onChange(n); setOpen(i - 1); }}>↑</button>
            <button type="button" className="ib-x" aria-label="Move down" disabled={i === value.length - 1} onClick={() => { const n = [...value]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; onChange(n); setOpen(i + 1); }}>↓</button>
            <button type="button" className="ib-x" aria-label="Remove" onClick={() => onChange(value.filter((_, j) => j !== i))}>×</button>
          </div>
          {open === i && <div className="ib-item-body">{f.item.filter((x) => !x.when || x.when(it)).map((x) => <One key={x.key} f={x} value={it[x.key]} onChange={(v) => set(i, { [x.key]: v })} ctx={ctx} siblings={it} />)}</div>}
        </div>
      ))}
      {value.length === 0 && f.starter && ctx.starters?.[f.starter] && <button type="button" className="ib-add" onClick={() => { onChange(JSON.parse(JSON.stringify(ctx.starters[f.starter]))); setOpen(0); }}>{f.starterLabel}</button>}
      {f.autogroup && ctx.documents.length > 0 && <button type="button" className="ib-add" onClick={() => onChange(autoGroup(ctx.documents, f.max))}>Group my documents by type</button>}
      {value.length < f.max && <button type="button" className="ib-add" onClick={() => { onChange([...value, blank()]); setOpen(value.length); }}>+ Add {f.label.toLowerCase().replace(/s$/, '')}</button>}
    </div>
  );
}

/** The form of one section's content. */
export function SectionForm({ section, onChange, ctx }) {
  const fields = FORMS[section.type] || [];
  if (!fields.length) return <p className="ib-hint">This section has no wording of its own. RNI supplies the text.</p>;
  return fields.map((f) => <One key={f.key} f={f} value={section.content[f.key]} onChange={(v) => onChange({ [f.key]: v })} ctx={ctx} siblings={section.content} />);
}
