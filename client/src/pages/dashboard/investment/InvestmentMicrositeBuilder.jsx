// The provider's page builder for an investment opportunity's microsite.
// Left: sections. Centre: live preview in a real iframe (true device widths).
// Right: settings of the selected section, or the page design.
// Presentation only — amounts, terms, risk text and files come from the listing.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { createAutosave } from '../../../microsite/builder/autosave.js';
import IframePreview from '../../../microsite/property/IframePreview.jsx';
import InvestmentMicrosite from '../../../microsite/investment/InvestmentMicrosite.jsx';
import { LABELS } from '../../../microsite/investment/sections.jsx';
import { SectionForm } from '../../../microsite/investment/builder/fields.jsx';
import * as ops from '../../../microsite/investment/builder/ops.js';
import { LoadError, PageLoader } from '../../../components/ui.jsx';
import '../../../microsite/investment/builder/investment-builder.css';

const DEVICES = [['desktop', 'Desktop', '100%'], ['tablet', 'Tablet', 768], ['mobile', 'Mobile', 390]];
const STATUS_TEXT = { saved: 'All changes saved', dirty: 'Unsaved changes…', saving: 'Saving…' };
const VERSION_LABEL = { draft: 'Draft', submitted: 'With RNI', approved: 'Approved', rejected: 'Changes asked', published: 'Live', previous: 'Previous', withdrawn: 'Withdrawn' };
const LAYOUT_LABEL = (s) => s.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());

export default function InvestmentMicrositeBuilder() {
  const { id: oppId } = useParams();
  const [boot, setBoot] = useState(null);
  const [failed, setFailed] = useState(null);
  const [doc, setDoc] = useState(null);
  const [selected, setSelected] = useState(null);
  const [tab, setTab] = useState('section');
  const [device, setDevice] = useState('desktop');
  const [pane, setPane] = useState('preview'); // small screens: which panel shows
  const [save, setSave] = useState({ state: 'saved', message: '' });
  const [adding, setAdding] = useState(false);
  const [versions, setVersions] = useState(null);
  const [flow, setFlow] = useState({ live: null, pending: null, suspended: null });
  const [history, setHistory] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const docRef = useRef(null);
  const saver = useRef(null);
  const frame = useRef(null);
  const dragId = useRef(null);

  const load = useCallback(async () => {
    setFailed(null);
    try {
      const [cat, ctx] = await Promise.all([api.get('/investments/microsites/catalog'), api.post(`/investments/microsites/opportunity/${oppId}`)]);
      const ms = ctx.data.data;
      const preview = (await api.get(`/investments/microsites/${ms.id}/preview`)).data.data;
      const catalog = ops.prepareCatalog(cat.data);
      const images = ms.opportunity.images.map((name) => ({ name, url: preview.images.find((u) => u.endsWith(`/${name}`)) }));
      saver.current?.dispose();
      const initial = { sections: ms.draft.sections, design: ms.draft.design };
      docRef.current = initial;
      saver.current = createAutosave({
        revision: ms.draft.revision,
        save: (d, rev) => api.put(`/investments/microsites/${ms.id}/draft`, { revision: rev, sections: d.sections, design: d.design }).then((r) => ({ revision: r.data.data.revision })),
        onState: (s) => setSave({ state: s.state, message: s.message }),
      });
      setFlow({ live: ms.live, pending: ms.pending, suspended: ms.suspended });
      setDoc(initial); setSelected(initial.sections[0]?.id || null); setSave({ state: 'saved', message: '' });
      setBoot({ catalog, ms, preview, images, documents: ctx.data.data.documents });
    } catch (e) { setFailed(e.response?.status === 404 ? 'missing' : errMsg(e)); }
  }, [oppId]);
  useEffect(() => { load(); return () => saver.current?.dispose(); }, [load]);

  useEffect(() => {
    const warn = (e) => { if (saver.current?.isDirty()) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  // one place for every edit: update what is shown and queue a save
  const apply = (fn) => {
    const next = fn(docRef.current);
    if (next === docRef.current) return;
    docRef.current = next; setDoc(next); saver.current.change(next);
  };
  const edit = (fn) => apply((d) => ({ ...d, sections: fn(d.sections) }));
  const design = (patch) => apply((d) => ({ ...d, design: { ...d.design, ...patch } }));

  const cat = boot?.catalog;
  const section = useMemo(() => doc?.sections.find((s) => s.id === selected) || null, [doc, selected]);

  // clicking a section in the preview selects it; selecting scrolls the preview to it
  useEffect(() => {
    if (!boot) return undefined;
    const t = setTimeout(() => {
      const d = frame.current?.contentDocument;
      if (!d || d.__ibBound) return;
      d.__ibBound = true;
      d.addEventListener('click', (e) => { const s = e.target.closest?.('section[id^="s-"]'); if (s) { setSelected(s.id); setTab('section'); } });
    }, 600);
    return () => clearTimeout(t);
  }, [boot, device]);
  useEffect(() => { if (selected) frame.current?.contentDocument?.getElementById(selected)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [selected]);

  if (failed === 'missing') return <div className="container section"><LoadError title="Opportunity not found" message="It may belong to another account." /></div>;
  if (failed) return <div className="container section"><LoadError message={failed} /></div>;
  if (!boot || !doc) return <PageLoader label="Opening the page builder…" />;

  const def = (s) => cat.byType[s.type];
  const ctx = { images: boot.images, documents: boot.documents, starters: cat.starters, preview: boot.preview };
  const checks = ops.pageChecks(doc.sections, ctx);
  const status = STATUS_TEXT[save.state] || save.message || 'Could not save';

  const pick = (id) => { setSelected(id); setTab('section'); setPane('settings'); };
  const addSection = (type) => { const r = ops.add(doc.sections, type, cat, selected); if (r.id) { apply((d) => ({ ...d, sections: r.sections })); setSelected(r.id); setTab('section'); } setAdding(false); };

  const applyTemplate = async (key) => {
    if (!window.confirm('Switch template? Sections are re-ordered and switched on or off to suit it. Your wording and pictures are kept.')) return;
    try {
      await saver.current.flush();
      const r = (await api.put(`/investments/microsites/${boot.ms.id}/draft`, { revision: saver.current.getRevision(), template: key })).data.data;
      saver.current.setRevision(r.revision);
      const next = { sections: r.sections, design: r.design };
      docRef.current = next; setDoc(next); setNote('Template applied.');
    } catch (e) { setNote(errMsg(e)); }
  };

  const openVersions = async () => {
    try { setVersions((await api.get(`/investments/microsites/${boot.ms.id}/versions`)).data.data); } catch (e) { setNote(errMsg(e)); }
  };
  const restore = async (v) => {
    if (!window.confirm(`Restore version ${v.number}? It becomes a new draft. Your current draft is kept in the history.`)) return;
    try {
      await saver.current.flush().catch(() => {});
      await api.post(`/investments/microsites/${boot.ms.id}/versions/${v.id}/restore`, { replaceDraft: true });
      setVersions(null); setNote(`Version ${v.number} restored as a new draft.`); await load();
    } catch (e) { setNote(errMsg(e)); }
  };
  const refreshFlow = async () => { const r = (await api.post(`/investments/microsites/opportunity/${oppId}`)).data.data; setFlow({ live: r.live, pending: r.pending, suspended: r.suspended }); };
  // one place for every workflow step: save first, run it, show the result, refresh the status
  const step = async (fn, done, { saveFirst = false } = {}) => {
    setBusy(true); setNote('');
    try { if (saveFirst) await saver.current.flush(); await fn(); setNote(done); await refreshFlow(); if (versions) openVersions(); } catch (e) { setNote(errMsg(e)); } finally { setBusy(false); }
  };
  const base = `/investments/microsites/${boot.ms.id}`;
  const submit = () => {
    if (!window.confirm('Send this version to RNI for review? RNI checks the page before it can be published. You can keep editing meanwhile; later edits are not part of what is reviewed.')) return;
    step(() => api.post(`${base}/submit`, {}), 'Sent to RNI for review.', { saveFirst: true });
  };
  const withdraw = () => step(() => api.post(`${base}/withdraw`), 'Withdrawn. You can send a version again when you are ready.');
  const publish = (v) => { if (window.confirm(v.status === 'previous' ? `Go back to version ${v.number}? It replaces the page that is live now.` : `Publish version ${v.number}? Visitors will see it straight away.`)) step(() => api.post(`${base}/versions/${v.id}/publish`), `Version ${v.number} is live.`); };
  const unpublish = () => { if (window.confirm('Take the page down? The listing goes back to the standard page. You can publish an approved version again later.')) step(() => api.post(`${base}/unpublish`), 'The page is no longer published.'); };
  const openHistory = async () => { try { setHistory((await api.get(`${base}/history`)).data.data); } catch (e) { setNote(errMsg(e)); } };
  const flush = async () => { try { await saver.current.flush(); setNote('Draft saved.'); } catch (e) { setNote(errMsg(e)); } };

  const onDrop = (overId) => { const from = dragId.current; dragId.current = null; if (!from || from === overId) return; edit((s) => ops.move(s, from, s.findIndex((x) => x.id === overId))); };
  const dev = DEVICES.find((d) => d[0] === device);

  return (
    <div className="ib" data-pane={pane}>
      <header className="ib-top">
        <Link className="ib-back" to="/dashboard/provider/investments">← My listings</Link>
        <div className="ib-title"><b>{boot.preview.projectName || boot.preview.title}</b><span>Page builder · working draft</span></div>
        <span className={`ib-status is-${save.state}`} role="status">{status}</span>
        <div className="ib-actions">
          <button type="button" className="btn btn-sm btn-outline" onClick={flush} disabled={save.state === 'saving'}>Save draft</button>
          <button type="button" className="btn btn-sm btn-outline" onClick={openVersions}>Versions</button>
          <button type="button" className="btn btn-sm btn-primary" disabled={busy || ['submitted', 'approved'].includes(flow.pending?.status) || !!flow.suspended} onClick={submit} title={flow.pending?.status === 'submitted' ? 'A version is already with RNI' : flow.pending?.status === 'approved' ? 'Publish the approved version first' : 'Send this version to RNI for review'}>Submit for review</button>
        </div>
      </header>
      <div className="ib-flow" role="region" aria-label="Review and publishing status">
        {flow.suspended && <div className="ib-flow-row is-err"><span><b>RNI has taken your page down.</b> {flow.suspended.reason}</span></div>}
        {flow.live && !flow.suspended && <div className="ib-flow-row is-ok"><span><b>Live:</b> version {flow.live.number}. Visitors see this page on your listing.</span><span className="ib-flow-act"><Link to={`/investments/${boot.preview.slug || boot.preview.id}`} target="_blank">View live page</Link><button type="button" onClick={unpublish} disabled={busy}>Unpublish</button></span></div>}
        {!flow.live && !flow.suspended && !flow.pending && <div className="ib-flow-row"><span>Not published. Your listing shows the standard page. Submit this page for review when it is ready.</span></div>}
        {flow.pending?.status === 'submitted' && <div className="ib-flow-row is-info"><span><b>With RNI for review:</b> version {flow.pending.number}. You can keep editing; those edits are not part of this review.</span><span className="ib-flow-act"><button type="button" onClick={withdraw} disabled={busy}>Withdraw</button></span></div>}
        {flow.pending?.status === 'approved' && <div className="ib-flow-row is-ok"><span><b>Approved by RNI:</b> version {flow.pending.number}.{flow.pending.reviewNote ? ` “${flow.pending.reviewNote}”` : ''}</span><span className="ib-flow-act"><button type="button" className="is-primary" onClick={() => publish(flow.pending)} disabled={busy}>Publish now</button></span></div>}
        {flow.pending?.status === 'rejected' && <div className="ib-flow-row is-err"><span><b>RNI asked for changes</b> (version {flow.pending.number}): {flow.pending.reviewNote}</span></div>}
      </div>
      {(note || save.state === 'conflict') && (
        <div className={`ib-note ${save.state === 'conflict' ? 'is-err' : ''}`} role="alert">
          {save.state === 'conflict' ? <>{save.message} <button type="button" className="ib-link" onClick={load}>Reload now</button></> : note}
          {save.state !== 'conflict' && <button type="button" className="ib-x" aria-label="Dismiss" onClick={() => setNote('')}>×</button>}
        </div>
      )}
      {save.state === 'error' && <div className="ib-note is-err" role="alert">{save.message}. Your edits are kept here and will save as soon as that wording is fixed.</div>}

      <nav className="ib-panes" aria-label="Builder panels">
        {[['sections', 'Sections'], ['preview', 'Preview'], ['settings', 'Settings']].map(([k, l]) => <button key={k} type="button" className={pane === k ? 'on' : ''} onClick={() => setPane(k)}>{l}</button>)}
      </nav>

      <div className="ib-body">
        {/* ---------------------------------------------------- left: sections */}
        <aside className="ib-left" aria-label="Sections">
          <div className="ib-panel-head"><b>Sections</b><button type="button" className="btn btn-xs btn-outline" onClick={() => setAdding(!adding)} aria-expanded={adding}>+ Add</button></div>
          {adding && (
            <ul className="ib-addmenu">
              {cat.sections.filter((s) => !s.system).map((s) => {
                const have = doc.sections.some((x) => x.type === s.type);
                const blocked = have && !s.repeatable;
                return <li key={s.type}><button type="button" disabled={blocked} onClick={() => addSection(s.type)}><b>{s.label}</b><small>{blocked ? 'Already on the page' : s.repeatable && have ? 'Add another' : s.bound.length ? `Shows: ${s.bound.slice(0, 2).join(', ')}` : 'Your own wording'}</small></button></li>;
              })}
            </ul>
          )}
          <ul className="ib-sections">
            {doc.sections.map((s, i) => {
              const d = def(s);
              return (
                <li key={s.id} className={`${selected === s.id ? 'on' : ''} ${s.enabled ? '' : 'off'}`} draggable onDragStart={() => { dragId.current = s.id; }} onDragOver={(e) => e.preventDefault()} onDrop={() => onDrop(s.id)}>
                  <button type="button" className="ib-row" onClick={() => pick(s.id)}>
                    <span className="ib-grip" aria-hidden="true">⠿</span>
                    <span className="ib-letter">{d.letter || '•'}</span>
                    <span className="ib-name">{d.label}{d.mandatory && <i className="ib-lock" title="Required on every page"> 🔒</i>}</span>
                  </button>
                  <div className="ib-row-act">
                    <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => edit((x) => ops.move(x, s.id, i - 1))}>↑</button>
                    <button type="button" aria-label="Move down" disabled={i === doc.sections.length - 1} onClick={() => edit((x) => ops.move(x, s.id, i + 1))}>↓</button>
                    <label className="ib-switch" title={d.mandatory ? 'Required — cannot be hidden' : s.enabled ? 'Shown — click to hide' : 'Hidden — click to show'}>
                      <input type="checkbox" checked={s.enabled} disabled={d.mandatory} onChange={() => edit((x) => ops.toggle(x, s.id, cat))} aria-label={`Show ${d.label}`} /><i />
                    </label>
                  </div>
                </li>
              );
            })}
          </ul>
          <details className="ib-checks" open={checks.some((c) => c.level === 'warn')}>
            <summary>Page checks{checks.some((c) => c.level === 'warn') && <span className="ib-count-badge">{checks.filter((c) => c.level === 'warn').length}</span>}</summary>
            {checks.length === 0 ? <p className="ok">Nothing to fix. Every shown section has something to show.</p> : (
              <ul>{checks.map((c, i) => <li key={i} className={c.level}><button type="button" onClick={() => pick(c.id)}>{c.text}</button></li>)}</ul>
            )}
          </details>
          <p className="ib-hint">🔒 Overview, terms, risks, legal notes and the Express interest button are required by RNI and always shown.</p>
        </aside>

        {/* ---------------------------------------------------- centre: preview */}
        <main className="ib-centre">
          <div className="ib-devices" role="group" aria-label="Preview size">
            {DEVICES.map(([k, l]) => <button key={k} type="button" className={device === k ? 'on' : ''} onClick={() => setDevice(k)}>{l}</button>)}
          </div>
          <div className="ib-stage">
            <IframePreview frameRef={frame} width={dev[2]} fit={1100} title="Page preview" style={{ margin: '0 auto', boxShadow: '0 4px 24px rgba(0,0,0,.15)', background: '#fff', height: '100%' }}>
              <InvestmentMicrosite o={boot.preview} microsite={{ design: doc.design, sections: doc.sections }} ctx={{ openDoc: () => {}, isAuthed: false }} />
            </IframePreview>
          </div>
        </main>

        {/* ---------------------------------------------------- right: settings */}
        <aside className="ib-right" aria-label="Settings">
          <div className="ib-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'section'} className={tab === 'section' ? 'on' : ''} onClick={() => setTab('section')}>Section</button>
            <button type="button" role="tab" aria-selected={tab === 'design'} className={tab === 'design' ? 'on' : ''} onClick={() => setTab('design')}>Page design</button>
          </div>

          {tab === 'section' && section && (
            <div className="ib-form">
              <div className="ib-panel-head"><b>{def(section).label}</b>
                <span className="ib-mini">
                  {def(section).repeatable && <button type="button" onClick={() => { const r = ops.duplicate(doc.sections, section.id, cat); apply((d) => ({ ...d, sections: r.sections })); if (r.id) setSelected(r.id); }}>Duplicate</button>}
                  <button type="button" onClick={() => { if (window.confirm('Put this section back to its standard wording and layout?')) edit((x) => ops.reset(x, section.id, cat)); }}>Reset</button>
                  {!def(section).mandatory && <button type="button" className="danger" onClick={() => { if (window.confirm('Remove this section from the page?')) { const idx = doc.sections.findIndex((x) => x.id === section.id); edit((x) => ops.remove(x, section.id, cat)); setSelected(doc.sections[Math.max(0, idx - 1)]?.id || null); } }}>Remove</button>}
                </span>
              </div>
              {def(section).bound.length > 0 && <p className="ib-bound">Shown from your approved listing: {def(section).bound.join(', ')}. These cannot be changed here — to change terms, edit the opportunity (RNI re-checks it).</p>}
              {def(section).mandatory && <p className="ib-bound">Required: this section is always on the page.</p>}

              <fieldset><legend>Look</legend>
                <div className="ib-presets" role="group" aria-label="Style presets">
                  {ops.PRESETS.map((p) => <button key={p.key} type="button" onClick={() => edit((x) => ops.patchSettings(x, section.id, p.settings))}>{p.label}</button>)}
                </div>
                {def(section).layouts.length > 1 && <label className="ib-f"><span>Layout</span><select value={section.settings.layout} onChange={(e) => edit((x) => ops.patchSettings(x, section.id, { layout: e.target.value }))}>{def(section).layouts.map((l) => <option key={l} value={l}>{LAYOUT_LABEL(l)}</option>)}</select></label>}
                <div className="ib-grid3">
                  <label className="ib-f"><span>Spacing</span><select value={section.settings.spacing} onChange={(e) => edit((x) => ops.patchSettings(x, section.id, { spacing: e.target.value }))}>{['compact', 'normal', 'spacious'].map((v) => <option key={v} value={v}>{LAYOUT_LABEL(v)}</option>)}</select></label>
                  <label className="ib-f"><span>Background</span><select value={section.settings.background} onChange={(e) => edit((x) => ops.patchSettings(x, section.id, { background: e.target.value }))}>{[['default', 'Plain'], ['tint', 'Tinted'], ['dark', 'Dark']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
                  <label className="ib-f"><span>Align</span><select value={section.settings.align} onChange={(e) => edit((x) => ops.patchSettings(x, section.id, { align: e.target.value }))}><option value="left">Left</option><option value="center">Centre</option></select></label>
                </div>
              </fieldset>
              <fieldset><legend>Wording</legend>
                <SectionForm section={section} ctx={ctx} onChange={(patch) => edit((x) => ops.patchContent(x, section.id, patch))} />
              </fieldset>
            </div>
          )}
          {tab === 'section' && !section && <p className="ib-hint" style={{ padding: 16 }}>Choose a section on the left, or click one in the preview.</p>}

          {tab === 'design' && (
            <div className="ib-form">
              <fieldset><legend>Template</legend>
                <p className="ib-hint">A template re-orders sections and picks a starting look. Your wording is never lost.</p>
                <div className="ib-templates">{cat.templates.map((t) => <button key={t.key} type="button" className={doc.design.template === t.key ? 'on' : ''} onClick={() => applyTemplate(t.key)}><b>{t.label}</b><small>{t.note}</small></button>)}</div>
              </fieldset>
              <fieldset><legend>Colour</legend>
                <label className="ib-f"><span>Theme</span><select value={doc.design.theme} onChange={(e) => design({ theme: e.target.value })}>{cat.themes.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select></label>
                <div className="ib-f"><span>Accent colour</span>
                  <div className="ib-swatches">{cat.accents.map((a) => <button key={a.key} type="button" title={LAYOUT_LABEL(a.key)} aria-label={LAYOUT_LABEL(a.key)} aria-pressed={doc.design.accent === a.key} className={doc.design.accent === a.key ? 'on' : ''} style={{ background: a.hex }} onClick={() => design({ accent: a.key })} />)}</div>
                  <em>Chosen from RNI's approved palette so text stays readable.</em>
                </div>
              </fieldset>
              <fieldset><legend>Style</legend>
                <div className="ib-grid2">
                  <label className="ib-f"><span>Typography</span><select value={doc.design.typography} onChange={(e) => design({ typography: e.target.value })}>{cat.typography.map((t) => <option key={t} value={t}>{LAYOUT_LABEL(t)}</option>)}</select></label>
                  <label className="ib-f"><span>Buttons</span><select value={doc.design.buttonStyle} onChange={(e) => design({ buttonStyle: e.target.value })}>{['solid', 'outline', 'pill'].map((t) => <option key={t} value={t}>{LAYOUT_LABEL(t)}</option>)}</select></label>
                  <label className="ib-f"><span>Corners</span><select value={doc.design.radius} onChange={(e) => design({ radius: e.target.value })}>{[['none', 'Square'], ['sm', 'Slight'], ['md', 'Rounded'], ['lg', 'Very rounded']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
                  <label className="ib-f"><span>Spacing</span><select value={doc.design.spacing} onChange={(e) => design({ spacing: e.target.value })}>{['compact', 'normal', 'spacious'].map((t) => <option key={t} value={t}>{LAYOUT_LABEL(t)}</option>)}</select></label>
                </div>
              </fieldset>
            </div>
          )}
        </aside>
      </div>

      {versions && (
        <div className="ib-modal" role="dialog" aria-modal="true" aria-label="Versions" onClick={() => setVersions(null)}>
          <div className="ib-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="ib-panel-head"><b>Version history</b><button type="button" className="ib-x" aria-label="Close" onClick={() => setVersions(null)}>×</button></div>
            <ul className="ib-versions">
              {versions.map((v) => (
                <li key={v.id}><div><b>Version {v.number}</b> <span className={`ib-badge is-${v.status}`}>{VERSION_LABEL[v.status]}</span><small>{new Date(v.updatedAt).toLocaleString()} · {v.note || v.source}</small></div>
                  <span className="ib-vact">
                    {(v.status === 'approved' || (v.status === 'previous' && v.approved)) && !flow.suspended && <button type="button" className="btn btn-xs btn-primary" disabled={busy} onClick={() => publish(v)}>{v.status === 'previous' ? 'Go back to this' : 'Publish'}</button>}
                    {v.status !== 'draft' && <button type="button" className="btn btn-xs btn-outline" onClick={() => restore(v)}>Edit a copy</button>}
                  </span></li>
              ))}
            </ul>
            <p className="ib-hint">"Edit a copy" puts an old version into your working draft. Nothing in the history is changed or deleted. Only versions RNI has approved can go live.</p>
            <button type="button" className="ib-link" onClick={openHistory}>Show who did what</button>
            {history && <ul className="ib-hist">{history.length === 0 ? <li>Nothing yet.</li> : history.map((h, i) => <li key={i}><b>{h.action.replace('microsite_', '').replace(/_/g, ' ')}</b>{h.to ? ` · ${h.to}` : ''}{h.reason ? ` — ${h.reason}` : ''}<small>{h.by || ''} · {new Date(h.at).toLocaleString()}</small></li>)}</ul>}
          </div>
        </div>
      )}
    </div>
  );
}
