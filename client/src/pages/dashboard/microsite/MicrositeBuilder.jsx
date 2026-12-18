import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  DndContext, closestCenter, PointerSensor, KeyboardSensor, useSensor, useSensors,
} from '@dnd-kit/core';
import {
  SortableContext, verticalListSortingStrategy, useSortable, sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Copy, Undo2, Redo2, Maximize2, Minimize2, ArrowUp, ArrowDown, MousePointerClick, Hand, Search,
  Layers, Palette, Navigation, Sparkles, Check,
} from 'lucide-react';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Modal, Notice, PageLoader } from '../../../components/ui.jsx';
import {
  Plus, Trash, Eye, EyeOff, Menu as GripIcon, Monitor, Tablet, Smartphone, Send,
} from '../../../components/Icons.jsx';
import MicrositeRenderer from '../../../microsite/property/MicrositeRenderer.jsx';
import IframePreview from '../../../microsite/property/IframePreview.jsx';
import { SECTION_REGISTRY } from '../../../microsite/property/registry.js';
import { resolveTheme } from '../../../microsite/property/theme.js';
import {
  propertyImages, heroSlides, imageMapSource, normalizeHotspots, HERO_SLIDE_LIMIT, HOTSPOT_LIMIT, HOTSPOT_IMAGE_LIMIT, HOTSPOT_CATEGORIES, BROCHURE_FILE_LIMIT, BROCHURE_KINDS, brochureFiles,
} from '../../../microsite/property/media.js';
import * as D from '../../../microsite/builder/document.js';
import { createHistory, record, undo, redo, canUndo, canRedo } from '../../../microsite/builder/history.js';
import { createAutosave } from '../../../microsite/builder/autosave.js';
import { writeBackup, clearBackup, findRecoverable } from '../../../microsite/builder/backup.js';
import { MapSyncNotice, PublishDialog, SlugDialog } from '../../../microsite/builder/dialogs.jsx';
import { sectionIcon } from '../../../microsite/builder/sectionIcons.js';
import {
  SECTION_INFO, PALETTES, applyPalette, matchesPalette, filterSections, countByType, neighbourId, suggestions,
} from '../../../microsite/builder/assist.js';
import { Chips } from '../../../components/property/FormControls.jsx';
import FeaturePicker from '../../../microsite/builder/FeaturePicker.jsx';
import { CONTENT_LENGTH, shownAmenities } from '../../../microsite/builder/features.js';
import DetailPicker from '../../../microsite/builder/DetailPicker.jsx';
import {
  Row, TextRow, ImageChooser, ImagePicker, GalleryPhotos, LocationFields, FooterFields, MenuItems,
} from '../../../microsite/builder/sectionFields.jsx';

const GROUPS = ['Basic', 'Property', 'Lead Generation', 'Other'];
const WIDTHS = { desktop: '100%', tablet: '768px', mobile: '390px' };
const SAVE_LABEL = {
  saved: ['badge-green', 'All changes saved'],
  dirty: ['badge-amber', 'Unsaved changes'],
  saving: ['badge-blue', 'Saving…'],
  error: ['badge-red', 'Save failed'],
  conflict: ['badge-red', 'Changed elsewhere'],
};

function defaultSectionData(type) {
  if (type === 'highlights') return { heading: 'Highlights', items: ['', ''] };
  if (type === 'testimonials') return { heading: 'What People Say', items: [{ name: '', text: '' }] };
  if (type === 'faq') return { heading: 'Frequently Asked Questions', items: [{ question: '', answer: '' }] };
  if (type === 'text') return { heading: '', text: '' };
  return {};
}

// sections drawn on the brand colour until the lister says otherwise
const DARK_BY_DEFAULT = ['amenities', 'location', 'pricing', 'footer'];
// a hero is a photo (or a fixed brand panel), so there is no background to choose
const NO_TONE = ['hero', 'splitHero'];

const TEXT_SIZES = [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large'], ['xlarge', 'Extra large']];

const ICON_BUTTON = { background: 'transparent', padding: '4px 5px' };
const ICON = { width: 14, height: 14 };

function SortableRow({ id, section, active, only, onSelect, onToggle, onDuplicate, onRemove }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1, boxShadow: isDragging ? '0 8px 20px rgba(15,27,45,.18)' : 'none' };
  const label = SECTION_REGISTRY[section.sectionType]?.label || section.sectionType;
  const Icon = sectionIcon(section.sectionType);

  return (
    <div ref={setNodeRef} style={style} data-row={id} className={`srow ${active ? 'on' : ''} ${section.isVisible === false ? 'off' : ''}`}>
      <button type="button" {...attributes} {...listeners} className="btn btn-xs" style={{ ...ICON_BUTTON, cursor: 'grab', touchAction: 'none' }} aria-label={`Reorder ${label}`}>
        <GripIcon style={ICON} />
      </button>
      <button type="button" className="small srow-name" aria-pressed={active} onClick={() => onSelect(id)}>
        <Icon size={14} aria-hidden="true" /> <span>{label}</span>
      </button>
      <button type="button" className="btn btn-xs" style={ICON_BUTTON} onClick={() => onToggle(id)}
              aria-label={section.isVisible === false ? `Show ${label}` : `Hide ${label}`} title={section.isVisible === false ? 'Hidden' : 'Visible'}>
        {section.isVisible === false ? <EyeOff style={ICON} /> : <Eye style={ICON} />}
      </button>
      <button type="button" className="btn btn-xs" style={ICON_BUTTON} onClick={() => onDuplicate(id)} aria-label={`Duplicate ${label}`} title="Duplicate">
        <Copy style={ICON} />
      </button>
      <button type="button" className="btn btn-xs" style={{ ...ICON_BUTTON, color: 'var(--red-600, #dc2626)' }} disabled={only}
              onClick={() => onRemove(id)} aria-label={`Remove ${label}`} title={only ? 'A microsite needs at least one section' : 'Remove'}>
        <Trash style={ICON} />
      </button>
    </div>
  );
}

export default function MicrositeBuilder() {
  const { id } = useParams();
  const toast = useToast();

  const [property, setProperty] = useState(null);
  const [microsite, setMicrosite] = useState(null);
  const [history, setHistory] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [error, setError] = useState('');
  const [panel, setPanel] = useState('section'); // 'section' | 'theme' | 'navbar'
  const [width, setWidth] = useState('desktop');
  const [full, setFull] = useState(false);
  const [save, setSave] = useState({ state: 'saved', message: '' });
  const [recovery, setRecovery] = useState(null);
  const [dialog, setDialog] = useState(null); // { type: 'remove' | 'publish' | 'unpublish' | 'slug', … }
  const [published, setPublished] = useState(null); // the outcome of the last publish
  const [busy, setBusy] = useState(false);
  const [styleClip, setStyleClip] = useState(null);
  const [backupWorks, setBackupWorks] = useState(true);
  const [editMode, setEditMode] = useState(true); // click the preview to pick a section
  const [query, setQuery] = useState('');
  const frame = useRef(null);
  const listRef = useRef(null);
  const reveal = useRef(null); // a section the preview should scroll to

  const saver = useRef(null);
  const lastSent = useRef(null); // the document the autosave already has

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const load = useCallback(async () => {
    setError(''); setRecovery(null); setPublished(null);
    saver.current?.dispose();
    saver.current = null;
    try {
      const { data } = await api.get(`/microsites/${id}`);
      const { microsite: m, sections, property: p } = data.data;
      const doc = D.fromServer({ microsite: m, sections });
      lastSent.current = doc;
      saver.current = createAutosave({
        revision: m.revision,
        onState: (next) => {
          setSave(next);
          if (next.state === 'saved') clearBackup(id);
        },
        save: async (payload, revision) => {
          const r = await api.put(`/microsites/${id}/draft`, { revision, ...payload });
          setMicrosite((cur) => ({ ...cur, ...r.data.data.microsite }));
          return { revision: r.data.data.microsite.revision };
        },
      });
      setSave({ state: 'saved', message: '' });
      setMicrosite(m);
      setProperty(p);
      setHistory(createHistory(doc));
      setSelectedId(doc.sections[0]?._localId || null);
      setRecovery(findRecoverable(id, D.toPayload(doc), m.revision));
    } catch (e) {
      setError(errMsg(e, 'Could not load this microsite'));
    }
  }, [id]);

  useEffect(() => {
    load();
    // leaving the builder: send what is waiting, then stop
    return () => {
      const leaving = saver.current;
      leaving?.flush().catch(() => {}).finally(() => leaving.dispose());
    };
  }, [load]);

  const doc = history?.present;

  // every change — an edit, an undo, a restore — goes to the autosave
  useEffect(() => {
    if (!doc || doc === lastSent.current || !saver.current) return;
    lastSent.current = doc;
    const payload = D.toPayload(doc);
    setBackupWorks(writeBackup(id, payload, saver.current.getRevision()));
    saver.current.change(payload);
  }, [doc, id]);

  const apply = useCallback((change, key) => setHistory((h) => record(h, change(h.present), { key })), []);

  // warn before unsaved edits are left behind
  useEffect(() => {
    const unsaved = () => !!saver.current?.isDirty();
    const beforeUnload = (e) => { if (unsaved()) { e.preventDefault(); e.returnValue = ''; } };
    const onLink = (e) => {
      const link = e.target.closest?.('a[href]');
      if (!link || link.target === '_blank' || !unsaved()) return;
      if (!window.confirm('Your latest changes are not saved yet. Leave anyway?')) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', onLink, true);
    return () => { window.removeEventListener('beforeunload', beforeUnload); document.removeEventListener('click', onLink, true); };
  }, []);

  const saveNow = useCallback(async () => {
    try {
      await saver.current.flush();
      return true;
    } catch (e) {
      toast.error(errMsg(e, 'Could not save'));
      return false;
    }
  }, [toast]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') setFull(false);
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 's') { e.preventDefault(); saveNow(); return; }
      // inside a text field the browser's own undo is the expected one
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (key === 'z') { e.preventDefault(); setHistory((h) => h && (e.shiftKey ? redo(h) : undo(h))); }
      if (key === 'y') { e.preventDefault(); setHistory((h) => h && redo(h)); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saveNow]);

  const rendererSections = useMemo(
    () => (doc ? doc.sections.map((s, i) => ({ ...s, sectionOrder: i, id: s._localId })) : []),
    [doc]
  );

  // bring a section picked from the list, or just added or moved, into view
  useEffect(() => {
    const wanted = reveal.current;
    if (!wanted) return;
    reveal.current = null;
    const target = frame.current?.contentDocument?.querySelector(`[data-ms-edit="${wanted}"]`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [selectedId, doc]);

  function selectSection(localId, from) {
    if (from === 'preview') {
      // only the list moves; the preview already shows what was clicked
      const row = listRef.current?.querySelector(`[data-row="${localId}"]`);
      const box = row?.closest('.builder-side');
      if (box) box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 3;
    } else reveal.current = localId;
    setSelectedId(localId);
    setPanel('section');
  }
  function move(localId, step) {
    reveal.current = localId;
    apply((d) => {
      const other = neighbourId(d.sections, localId, step);
      return other ? D.moveSection(d, localId, other) : d;
    });
  }

  function addSection(type) {
    const localId = D.newLocalId();
    reveal.current = localId;
    apply((d) => {
      const next = D.addSection(d, type, defaultSectionData(type), localId);
      const last = d.sections[d.sections.length - 1];
      // the footer stays at the bottom of the page
      return last?.sectionType === 'footer' && type !== 'footer' ? D.moveSection(next, localId, last._localId) : next;
    });
    setSelectedId(localId);
    setPanel('section');
  }
  function duplicate(localId) {
    const copyId = D.newLocalId();
    reveal.current = copyId;
    apply((d) => D.duplicateSection(d, localId, copyId));
    setSelectedId(copyId);
  }
  function remove(localId) {
    apply((d) => D.removeSection(d, localId));
    if (selectedId === localId) setSelectedId(null);
    setDialog(null);
  }
  function handleDragEnd({ active, over }) {
    if (over && active.id !== over.id) apply((d) => D.moveSection(d, active.id, over.id));
  }

  async function openPreview() {
    // opened before the save, while the browser still allows it
    const tab = window.open('', '_blank');
    if (!(await saveNow())) { tab?.close(); return; }
    const url = `/site/${microsite.slug}?preview=1`;
    if (tab) tab.location = url; else window.location.assign(url);
  }

  async function publish() {
    setBusy(true);
    try {
      await saver.current.flush();
      const { data } = await api.post(`/microsites/${id}/publish`, { revision: saver.current.getRevision() });
      setMicrosite((cur) => ({ ...cur, ...data.data }));
      setPublished({ mapSync: data.data.mapSync, hiddenBecause: data.meta?.hiddenBecause });
      setDialog(null);
      toast.success('Microsite published');
    } catch (e) {
      if (e?.response?.status === 409) setSave({ state: 'conflict', message: errMsg(e) });
      setDialog(null);
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function unpublish() {
    setBusy(true);
    try {
      const { data } = await api.post(`/microsites/${id}/unpublish`);
      setMicrosite((cur) => ({ ...cur, ...data.data }));
      setPublished(null);
      toast.success('Microsite taken offline. Your draft is kept.');
    } catch (e) { toast.error(errMsg(e)); }
    finally { setBusy(false); setDialog(null); }
  }

  async function retryMap() {
    setBusy(true);
    try {
      const { data } = await api.post(`/microsites/${id}/sync-map`);
      setMicrosite((cur) => ({ ...cur, mapSync: data.data.mapSync }));
      setPublished((p) => p && { ...p, mapSync: data.data.mapSync });
      if (data.data.mapSync.status === 'published') toast.success('Plot map published');
      else toast.info(data.data.mapSync.message);
    } catch (e) { toast.error(errMsg(e)); }
    finally { setBusy(false); }
  }

  async function changeSlug(slug) {
    await saver.current.flush();
    const { data } = await api.put(`/microsites/${id}`, { slug, revision: saver.current.getRevision() });
    saver.current.setRevision(data.data.revision);
    setMicrosite((cur) => ({ ...cur, ...data.data }));
    setDialog(null);
    toast.success('Web address changed');
  }

  function restore() {
    const restored = D.fromPayload(recovery.payload);
    setRecovery(null);
    apply(() => restored);
    setSelectedId(restored.sections[0]?._localId || null);
  }
  function discardBackup() { clearBackup(id); setRecovery(null); }

  if (error) {
    return (
      <div className="stack" style={{ gap: 16 }}>
        <Notice type="err">{error}</Notice>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn btn-dark" onClick={load}>Retry</button>
          <Link to="/dashboard/microsites" className="btn btn-outline">Back to My Microsites</Link>
        </div>
      </div>
    );
  }
  if (!property || !microsite || !doc) return <PageLoader label="Loading builder…" />;

  const selected = doc.sections.find((x) => x._localId === selectedId) || null;
  const isLive = microsite.status === 'published';
  const changed = isLive && (microsite.hasUnpublishedChanges || save.state !== 'saved');
  const liveUrl = `${window.location.origin}/site/${microsite.slug}`;
  const [badgeClass, badgeText] = SAVE_LABEL[save.state] || SAVE_LABEL.saved;
  const visibleCount = doc.sections.filter((x) => x.isVisible !== false).length;
  // a listing that is not public yet can be designed and previewed, not published
  const awaiting = ['pending', 'rejected', 'approved'].includes(property.status);

  const labelFor = (type) => SECTION_REGISTRY[type]?.label || type;
  const at = selected ? doc.sections.indexOf(selected) : -1;
  const counts = countByType(doc.sections);
  // what a menu link can point to: each anchor on the page, once
  const navTargets = [...new Map(doc.sections.filter((x) => x.isVisible !== false && SECTION_REGISTRY[x.sectionType]?.anchor)
    .map((x) => [SECTION_REGISTRY[x.sectionType].anchor, labelFor(x.sectionType)]).reverse())].reverse();
  const found = filterSections(Object.entries(SECTION_REGISTRY), query);
  const ideas = suggestions(doc.sections, { hasPhotos: propertyImages(property).length > 0, labelFor });

  const preview = (height, editable) => (
    <IframePreview key={full ? 'full' : 'inline'} frameRef={frame} width={WIDTHS[width]} fit={width === 'desktop' ? 1024 : undefined} style={{ maxWidth: '100%', height }}>
      <MicrositeRenderer property={property} sections={rendererSections} theme={doc.theme} navbar={doc.navbar}
                         editor={editable ? { selectedId: panel === 'section' ? selectedId : null, onSelect: (lid) => selectSection(lid, 'preview'), onNavbar: () => setPanel('navbar') } : null} />
    </IframePreview>
  );
  const widthButtons = (
    <div className="seg" role="group" aria-label="Preview size">
      {[['desktop', Monitor], ['tablet', Tablet], ['mobile', Smartphone]].map(([k, Icon]) => (
        <button key={k} type="button" className={`seg-btn ${width === k ? 'on' : ''}`} aria-pressed={width === k} onClick={() => setWidth(k)}
                aria-label={k[0].toUpperCase() + k.slice(1)} title={k[0].toUpperCase() + k.slice(1)}>
          <Icon style={ICON} /> <span>{k[0].toUpperCase() + k.slice(1)}</span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h2>{property.title}</h2>
          <p className="muted small mt-1 row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span className={`badge ${isLive ? 'badge-green' : 'badge-outline'}`}>{isLive ? 'Published' : 'Draft'}</span>
            {changed && <span className="badge badge-amber">Changes not published</span>}
            <span>/site/{microsite.slug}</span>
            <button type="button" className="tiny strong" style={{ background: 'none', border: 0, textDecoration: 'underline', cursor: 'pointer' }} onClick={() => setDialog({ type: 'slug' })}>Change address</button>
          </p>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span className={`badge ${badgeClass}`} role="status" aria-live="polite">{badgeText}</span>
          <button type="button" className="btn btn-outline btn-sm" disabled={!canUndo(history)} onClick={() => setHistory(undo)} aria-label="Undo" title="Undo (Ctrl+Z)"><Undo2 style={ICON} /></button>
          <button type="button" className="btn btn-outline btn-sm" disabled={!canRedo(history)} onClick={() => setHistory(redo)} aria-label="Redo" title="Redo (Ctrl+Shift+Z)"><Redo2 style={ICON} /></button>
          <button type="button" className="btn btn-outline btn-sm" disabled={save.state === 'saving' || save.state === 'conflict'} onClick={async () => { if (await saveNow()) toast.success('Draft saved'); }}>Save Draft</button>
          <button type="button" className="btn btn-outline btn-sm" onClick={openPreview}>Preview</button>
          {isLive && <button type="button" className="btn btn-outline btn-sm" onClick={() => setDialog({ type: 'unpublish' })}>Unpublish</button>}
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || awaiting || save.state === 'conflict'} title={awaiting ? 'Available after your property listing is published' : undefined} onClick={() => setDialog({ type: 'publish' })}>
            <Send style={ICON} /> Publish
          </button>
        </div>
      </div>

      {awaiting && (
        <Notice type="info">
          {property.status === 'approved'
            ? 'Your property is verified. Publish the listing first, then publish this microsite.'
            : property.status === 'rejected'
            ? 'This property was not approved. You can keep editing the microsite; publishing opens once a corrected listing is verified by RNI.'
            : 'Your microsite is ready for review. Public publishing will become available after your property is verified by RNI.'}{' '}
          <Link to={`/dashboard/property/${property.id}/status`} className="strong">View property status</Link>
        </Notice>
      )}

      {save.state === 'conflict' && (
        <Notice type="err">
          {save.message} Your edits are kept in this browser and can be restored after reloading.{' '}
          <button type="button" className="btn btn-xs btn-dark" onClick={load}>Reload latest version</button>
        </Notice>
      )}
      {save.state === 'error' && (
        <Notice type="err">
          Not saved: {save.message}.{' '}
          {backupWorks ? 'A copy is kept in this browser.' : 'This browser cannot keep a copy, so do not close the page.'}{' '}
          <button type="button" className="btn btn-xs btn-dark" onClick={saveNow}>Try again</button>
        </Notice>
      )}
      {published && (
        <Notice type="ok">
          Published at <a href={liveUrl} target="_blank" rel="noreferrer" className="strong">{liveUrl}</a>.{' '}
          <button type="button" className="btn btn-xs btn-outline" onClick={() => navigator.clipboard?.writeText(liveUrl).then(() => toast.success('Link copied'), () => toast.error('Could not copy'))}>Copy link</button>
          {published.hiddenBecause && <> {published.hiddenBecause}</>}
        </Notice>
      )}
      {isLive && <MapSyncNotice mapSync={microsite.mapSync} busy={busy} onRetry={retryMap} />}

      <div className="msbuilder-grid">
        {/* ---- left: section list + palette ---- */}
        <div className="card card-p stack builder-side" style={{ gap: 14 }}>
          <div className="seg wide" role="group" aria-label="What to edit">
            {[['section', 'Sections', Layers], ['theme', 'Theme', Palette], ['navbar', 'Navbar', Navigation]].map(([k, label, Icon]) => (
              <button key={k} type="button" className={`seg-btn ${panel === k ? 'on' : ''}`} aria-pressed={panel === k} onClick={() => setPanel(k)}>
                <Icon size={14} aria-hidden="true" /> {label}
              </button>
            ))}
          </div>

          <div ref={listRef}>
            <div className="builder-label">Your page · {visibleCount} of {doc.sections.length} showing</div>
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <SortableContext items={doc.sections.map((x) => x._localId)} strategy={verticalListSortingStrategy}>
                <div className="stack" style={{ gap: 4 }}>
                  {doc.sections.map((x) => (
                    <SortableRow key={x._localId} id={x._localId} section={x}
                                 active={x._localId === selectedId} only={doc.sections.length === 1}
                                 onSelect={selectSection}
                                 onToggle={(lid) => apply((d) => D.toggleVisible(d, lid))}
                                 onDuplicate={duplicate}
                                 onRemove={(lid) => setDialog({ type: 'remove', id: lid })} />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          </div>

          {ideas.length > 0 ? (
            <details className="ideas" open>
              <summary><Sparkles size={14} aria-hidden="true" /> Ideas to improve <span className="badge badge-amber">{ideas.length}</span></summary>
              <ul>
                {ideas.map((idea) => (
                  <li key={idea.key}>
                    <span>{idea.text}</span>
                    <button type="button" className="btn btn-xs btn-outline"
                            onClick={() => (idea.add ? addSection(idea.add) : selectSection(idea.open))}>
                      {idea.add ? `+ ${labelFor(idea.add)}` : 'Fill in'}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          ) : <p className="ideas done"><Check size={14} aria-hidden="true" /> The key parts of a good page are all here.</p>}

          <div className="stack" style={{ gap: 8 }}>
            <div className="builder-label">Add a section</div>
            <div className="input-icon palette-search">
              <Search aria-hidden="true" />
              <input className="input input-sm" type="search" aria-label="Search sections" placeholder="Search: photos, price, contact…"
                     value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            {!found.length && <p className="tiny muted" role="status">Nothing matches “{query}”.</p>}
            {GROUPS.map((g) => {
              const entries = found.filter(([, v]) => v.group === g);
              if (!entries.length) return null;
              return (
                <div key={g}>
                  <div className="tiny muted mb-1">{g}</div>
                  <div className="palette">
                    {entries.map(([type, v]) => {
                      const Icon = sectionIcon(type);
                      return (
                        <button key={type} type="button" className="ptile" aria-label={v.label} title={SECTION_INFO[type]} onClick={() => addSection(type)}>
                          <Icon size={18} aria-hidden="true" />
                          <span>{v.label}</span>
                          {counts[type] ? <em aria-hidden="true">{counts[type]}</em> : <i aria-hidden="true">+</i>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* ---- center: live canvas ----
            A real <iframe> (not a width-clamped div) so Tailwind's sm:/md:
            breakpoints — which key off the viewport, not the nearest
            container — actually respond to the Desktop/Tablet/Mobile toggle
            instead of staying frozen in their desktop arrangement. */}
        <div className="card pframe">
          <div className="pframe-bar">
            <div className="seg" role="group" aria-label="Preview mode">
              <button type="button" className={`seg-btn ${editMode ? 'on' : ''}`} aria-pressed={editMode} onClick={() => setEditMode(true)}><MousePointerClick size={14} aria-hidden="true" /> Click to edit</button>
              <button type="button" className={`seg-btn ${editMode ? '' : 'on'}`} aria-pressed={!editMode} onClick={() => setEditMode(false)}><Hand size={14} aria-hidden="true" /> Try the page</button>
            </div>
            <span style={{ flex: 1 }} />
            {widthButtons}
            <button type="button" className="btn btn-xs btn-outline" onClick={() => setFull(true)}><Maximize2 style={ICON} /> Full screen</button>
          </div>
          {editMode && (
            <div className="pframe-sel">
              {selected && panel === 'section' ? (
                <>
                  <span className="tiny strong">{labelFor(selected.sectionType)}{selected.isVisible === false ? ' (hidden)' : ''}</span>
                  <span style={{ flex: 1 }} />
                  <button type="button" className="tool" aria-label="Move selected up" title="Move up" disabled={at <= 0} onClick={() => move(selected._localId, -1)}><ArrowUp size={15} /></button>
                  <button type="button" className="tool" aria-label="Move selected down" title="Move down" disabled={at >= doc.sections.length - 1} onClick={() => move(selected._localId, 1)}><ArrowDown size={15} /></button>
                  <button type="button" className="tool" aria-label="Toggle selected visibility" title={selected.isVisible === false ? 'Show' : 'Hide'} onClick={() => apply((d) => D.toggleVisible(d, selected._localId))}>
                    {selected.isVisible === false ? <EyeOff style={ICON} /> : <Eye style={ICON} />}
                  </button>
                  <button type="button" className="tool" aria-label="Copy selected" title="Duplicate" onClick={() => duplicate(selected._localId)}><Copy style={ICON} /></button>
                  <button type="button" className="tool danger" aria-label="Delete selected" title="Delete" disabled={doc.sections.length === 1} onClick={() => setDialog({ type: 'remove', id: selected._localId })}><Trash style={ICON} /></button>
                </>
              ) : <span className="tiny muted">Click any part of the page to edit it.</span>}
            </div>
          )}
          <div className="pframe-body">{!full && preview(editMode ? 'calc(80vh - 96px)' : 'calc(80vh - 54px)', editMode)}</div>
        </div>

        {/* ---- right: settings ---- */}
        <div className="card card-p stack builder-side" style={{ gap: 14 }}>
          <div className="stack panel-in" key={panel === 'section' ? selectedId : panel} style={{ gap: 14 }}>
          {panel === 'section' && (
            selected ? (
              <>
                <div className="row" style={{ gap: 6 }}>
                  <button type="button" className="btn btn-xs btn-outline" onClick={() => { setStyleClip(D.copyStyle(selected)); toast.info('Style copied'); }}>Copy style</button>
                  <button type="button" className="btn btn-xs btn-outline" disabled={!styleClip}
                          title={styleClip && styleClip.sectionType !== selected.sectionType ? 'Different section type: only the background is applied' : 'Apply the copied style'}
                          onClick={() => apply((d) => D.pasteStyle(d, selected._localId, styleClip))}>Paste style</button>
                </div>
                <SectionSettings key={selected._localId} section={selected} property={property}
                                 onData={(p, ownStep) => apply((d) => D.patchData(d, selected._localId, p), ownStep ? undefined : `data:${selected._localId}:${Object.keys(p)}`)}
                                 onSettings={(p) => apply((d) => D.patchSettings(d, selected._localId, p), `settings:${selected._localId}:${Object.keys(p)}`)} />
              </>
            ) : <p className="muted small">Click a part of the page, or add a section, to edit it.</p>
          )}
          {panel === 'theme' && (
            <ThemeSettings theme={doc.theme} onPalette={(p) => apply((d) => applyPalette(d, p))}
                           onChange={(p) => apply((d) => D.patchTheme(d, p), `theme:${Object.keys(p)}`)} />
          )}
          {panel === 'navbar' && (
            <NavbarSettings navbar={doc.navbar} property={property} targets={navTargets} onChange={(p) => apply((d) => D.patchNavbar(d, p), `navbar:${Object.keys(p)}`)} />
          )}
          </div>
        </div>
      </div>

      {full && (
        <div role="dialog" aria-modal="true" aria-label="Full screen preview"
             style={{ position: 'fixed', inset: 0, zIndex: 1000, background: '#111827', display: 'flex', flexDirection: 'column' }}>
          <div className="row" style={{ gap: 8, padding: 10, background: '#fff' }}>
            {widthButtons}
            <span className="spacer" style={{ flex: 1 }} />
            <button type="button" className="btn btn-xs btn-dark" autoFocus onClick={() => setFull(false)}><Minimize2 style={ICON} /> Close (Esc)</button>
          </div>
          <div style={{ flex: 1, display: 'flex', justifyContent: 'center', minHeight: 0 }}>{preview('100%', false)}</div>
        </div>
      )}

      {recovery && (
        <Modal title="Unsaved changes found" onClose={() => {}}
               footer={
                 <>
                   <button type="button" className="btn btn-outline" onClick={discardBackup}>Discard them</button>
                   <button type="button" className="btn btn-primary" onClick={restore}>Restore my changes</button>
                 </>
               }>
          <p>Changes made in this browser on {new Date(recovery.at).toLocaleString('en-IN')} never reached the server.</p>
          {recovery.outdated && (
            <p className="mt-2"><b>This microsite has been saved elsewhere since.</b> Restoring replaces that newer content with your copy.</p>
          )}
        </Modal>
      )}

      {dialog?.type === 'remove' && (
        <Modal title="Remove this section?" onClose={() => setDialog(null)}
               footer={
                 <>
                   <button type="button" className="btn btn-outline" onClick={() => setDialog(null)}>Cancel</button>
                   <button type="button" className="btn btn-danger" onClick={() => remove(dialog.id)}>Remove section</button>
                 </>
               }>
          <p>The section and its content are removed from the draft. You can undo this.</p>
        </Modal>
      )}
      {dialog?.type === 'unpublish' && (
        <Modal title="Take this microsite offline?" onClose={() => setDialog(null)}
               footer={
                 <>
                   <button type="button" className="btn btn-outline" onClick={() => setDialog(null)}>Cancel</button>
                   <button type="button" className="btn btn-danger" disabled={busy} onClick={unpublish}>Unpublish</button>
                 </>
               }>
          <p>Visitors will no longer be able to open it. Your draft is kept and you can publish it again.</p>
        </Modal>
      )}
      {dialog?.type === 'publish' && (
        <PublishDialog url={liveUrl} isLive={isLive} visibleCount={visibleCount} hasMap={!!property.plot_map} busy={busy}
                       onCancel={() => setDialog(null)} onConfirm={publish} />
      )}
      {dialog?.type === 'slug' && (
        <SlugDialog micrositeId={id} current={microsite.slug} isLive={isLive} onCancel={() => setDialog(null)} onSave={changeSlug} />
      )}
    </div>
  );
}

function Pick({ label, options, value, onChange }) {
  return (
    <div className="stack" style={{ gap: 4 }}>
      <span className="tiny muted">{label}</span>
      <Chips label={label} options={options} value={value} onChange={onChange} required />
    </div>
  );
}

/** Image Mapping editor: pick the image, click it to drop a numbered point,
 *  then caption each point. Points are stored as % of the image so they hold
 *  their place at any screen size. */
function ImageMapEditor({ property, data, onData }) {
  const hotspots = normalizeHotspots(data.hotspots);
  const image = imageMapSource(property, data);
  const choices = [...new Set([property.floor_plan_url, ...propertyImages(property)].filter(Boolean))];
  const full = hotspots.length >= HOTSPOT_LIMIT;

  function addPoint(e) {
    if (full) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 10;
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 1000) / 10;
    onData({ image, hotspots: [...hotspots, { x, y, label: '', description: '', category: '', images: [] }] });
  }
  function updatePoint(i, patch) {
    onData({ hotspots: hotspots.map((h, idx) => (idx === i ? { ...h, ...patch } : h)) });
  }
  // Drag a numbered point to move it. Positions stay % of the image.
  function dragPoint(e, i) {
    e.stopPropagation();
    const box = e.currentTarget.parentElement.getBoundingClientRect();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const x = Math.min(100, Math.max(0, Math.round(((ev.clientX - box.left) / box.width) * 1000) / 10));
      const y = Math.min(100, Math.max(0, Math.round(((ev.clientY - box.top) / box.height) * 1000) / 10));
      updatePoint(i, { x, y });
    };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }
  function togglePhoto(i, src) {
    const have = hotspots[i].images || [];
    const next = have.includes(src) ? have.filter((u) => u !== src) : have.length >= HOTSPOT_IMAGE_LIMIT ? have : [...have, src];
    updatePoint(i, { images: next });
  }

  const plotMap = property.plot_map;
  const mappingLink = property.entity_type === 'property' && (
    <a href={`/dashboard/property/${property.id}/mapping`} target="_blank" rel="noreferrer" className="btn btn-xs btn-outline" style={{ alignSelf: 'flex-start' }}>
      {plotMap ? 'Open the mapping editor' : 'Map plots / flats with status'}
    </a>
  );

  // A listing with a plot map shows that map here — nothing to place by hand.
  if (plotMap) {
    const flats = plotMap.project.type === 'APARTMENT';
    return (
      <>
        <Row label="Subheading"><input className="input input-sm" value={data.subheading || ''} onChange={(e) => onData({ subheading: e.target.value })} /></Row>
        <p className="tiny muted">
          This section shows the listing's interactive {flats ? 'flat' : 'plot'} map: {plotMap.statistics.total} {flats ? 'flat' : 'plot'}{plotMap.statistics.total === 1 ? '' : 's'}
          {flats ? ` across ${plotMap.floors.length} floor${plotMap.floors.length === 1 ? '' : 's'}, all on one image` : ' on one layout image'}.
          Publishing this microsite also publishes the map.
        </p>
        {mappingLink}
      </>
    );
  }

  return (
    <>
      {mappingLink && (
        <div className="stack" style={{ gap: 6 }}>
          <p className="tiny muted">For plots or flats with availability, status colours and details, use the mapping editor — its map replaces the points below.</p>
          {mappingLink}
        </div>
      )}
      <Row label="Subheading"><input className="input input-sm" value={data.subheading || ''} onChange={(e) => onData({ subheading: e.target.value })} /></Row>
      <Row label="Image (from this listing)">
        <ImageChooser images={choices} selected={image ? [image] : []} onToggle={(src) => onData({ image: src })} />
      </Row>
      <Row label="…or image URL"><input className="input input-sm" value={data.image || ''} onChange={(e) => onData({ image: e.target.value })} /></Row>

      {image ? (
        <div className="stack" style={{ gap: 4 }}>
          <span className="tiny muted">{full ? `Maximum of ${HOTSPOT_LIMIT} points reached` : 'Click the image to add a point'}</span>
          <div onClick={addPoint} style={{ position: 'relative', cursor: full ? 'default' : 'crosshair', borderRadius: 6, overflow: 'hidden', border: '1px solid var(--line)' }}>
            <img src={image} alt="" style={{ width: '100%', display: 'block' }} />
            {hotspots.map((h, i) => (
              <span key={i} role="button" aria-label={`Point ${i + 1} — drag to move`} title="Drag to move" onPointerDown={(e) => dragPoint(e, i)} onClick={(e) => e.stopPropagation()}
                    style={{ position: 'absolute', left: `${h.x}%`, top: `${h.y}%`, transform: 'translate(-50%, -50%)', width: 24, height: 24, borderRadius: 12, background: '#e4a11b', border: '2px solid #fff', color: '#1a1a1a', fontSize: 11, fontWeight: 700, lineHeight: '20px', textAlign: 'center', cursor: 'grab', touchAction: 'none', boxShadow: '0 1px 4px rgba(0,0,0,.4)' }}>{i + 1}</span>
            ))}
          </div>
        </div>
      ) : <p className="tiny muted">Add a photo or floor plan to this listing, or paste an image URL above, to start mapping.</p>}

      {hotspots.map((h, i) => (
        <div key={i} className="card card-p stack" style={{ gap: 6, padding: 8 }}>
          <div className="row-between">
            <span className="tiny strong">Point {i + 1}</span>
            <button type="button" className="btn btn-xs" style={{ background: 'transparent', color: 'var(--red-600, #dc2626)' }} title="Remove point"
                    onClick={() => onData({ hotspots: hotspots.filter((_, idx) => idx !== i) })}>
              <Trash style={{ width: 14, height: 14 }} />
            </button>
          </div>
          <input className="input input-sm" placeholder="Label (e.g. Master bedroom)" value={h.label} onChange={(e) => updatePoint(i, { label: e.target.value })} />
          <select className="input input-sm" aria-label={`Point ${i + 1} area`} value={h.category} onChange={(e) => updatePoint(i, { category: e.target.value })}>
            {HOTSPOT_CATEGORIES.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
          <input className="input input-sm" placeholder="Description (optional)" value={h.description} onChange={(e) => updatePoint(i, { description: e.target.value })} />
          {choices.length > 0 && (
            <div className="stack" style={{ gap: 4 }}>
              <span className="tiny muted">Photos for this point (up to {HOTSPOT_IMAGE_LIMIT})</span>
              <ImageChooser images={propertyImages(property)} selected={h.images} onToggle={(src) => togglePhoto(i, src)} />
            </div>
          )}
        </div>
      ))}
    </>
  );
}

/** Download Brochure editor: the collection of files visitors can download. Each
 *  is a name, an address (a link to a PDF or image the lister already hosts) and a
 *  kind. The listing's floor plan is offered too unless switched off. */
function BrochureEditor({ property, data, onData }) {
  const files = Array.isArray(data.files) ? data.files : [];
  const full = files.length >= BROCHURE_FILE_LIMIT;
  const update = (i, patch) => onData({ files: files.map((f, idx) => (idx === i ? { ...f, ...patch } : f)) });
  const shown = brochureFiles(property, data);
  const badUrl = (u) => u && !/^https?:\/\//i.test(u.trim());
  return (
    <div className="stack" style={{ gap: 8 }} data-brochure-editor>
      <span className="tiny strong">Files to download ({files.length}/{BROCHURE_FILE_LIMIT})</span>
      <p className="tiny muted">Paste the link to each file (for example a PDF in your own storage). Visitors open it with one click. A file is saved once it has a name and a link.</p>
      {files.map((f, i) => (
        <div key={i} className="card card-p stack" style={{ gap: 6, padding: 8 }}>
          <div className="row-between">
            <span className="tiny strong">File {i + 1}</span>
            <button type="button" className="btn btn-xs" style={{ background: 'transparent', color: 'var(--red-600, #dc2626)' }} title="Remove file" aria-label={`Remove file ${i + 1}`}
                    onClick={() => onData({ files: files.filter((_, idx) => idx !== i) })}>
              <Trash style={{ width: 14, height: 14 }} />
            </button>
          </div>
          <input className="input input-sm" maxLength={80} placeholder="Name (e.g. Project brochure)" aria-label={`File ${i + 1} name`} value={f.label || ''} onChange={(e) => update(i, { label: e.target.value })} />
          <input className="input input-sm" maxLength={600} placeholder="https://… link to the file" aria-label={`File ${i + 1} address`} value={f.url || ''} onChange={(e) => update(i, { url: e.target.value })} />
          {badUrl(f.url) && <span className="tiny" style={{ color: 'var(--red-600, #dc2626)' }}>The address must start with http:// or https://</span>}
          <select className="input input-sm" aria-label={`File ${i + 1} kind`} value={f.kind || 'brochure'} onChange={(e) => update(i, { kind: e.target.value })}>
            {BROCHURE_KINDS.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </div>
      ))}
      <button type="button" className="btn btn-xs btn-outline" style={{ alignSelf: 'flex-start' }} disabled={full}
              onClick={() => onData({ files: [...files, { label: '', url: '', kind: files.length ? 'other' : 'brochure' }] })}>
        {full ? `Maximum of ${BROCHURE_FILE_LIMIT} files` : '+ Add a file'}
      </button>
      {property.floor_plan_url && (
        <label className="tiny" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input type="checkbox" checked={data.includeFloorPlan !== false} onChange={(e) => onData({ includeFloorPlan: e.target.checked })} />
          Also offer this listing’s floor plan
        </label>
      )}
      <p className="tiny muted">{shown.length ? `Visitors will see ${shown.length} download${shown.length === 1 ? '' : 's'}.` : 'Nothing to offer yet, so this section is not shown to visitors.'}</p>
    </div>
  );
}

function SectionSettings({ section, property, onData, onSettings }) {
  const type = section.sectionType;
  const data = section.sectionData || {};
  const settings = section.settings || {};
  const label = SECTION_REGISTRY[type]?.label || type;

  const listField = (key, itemFields) => {
    const items = Array.isArray(data[key]) ? data[key] : [];
    return (
      <div className="stack" style={{ gap: 8 }}>
        {items.map((item, i) => (
          <div key={i} className="card card-p stack" style={{ gap: 6, padding: 8 }}>
            {itemFields.map((f) => (f.options ? (
              <select key={f.key} className="input input-sm" aria-label={f.label} value={item[f.key] ?? f.fallback}
                      onChange={(e) => onData({ [key]: items.map((x, at) => (at === i ? { ...x, [f.key]: Number(e.target.value) } : x)) })}>
                {f.options.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
              </select>
            ) : (
              <input key={f.key} className="input input-sm" placeholder={f.label}
                     value={typeof item === 'string' ? item : (item[f.key] || '')}
                     onChange={(e) => {
                       const next = [...items];
                       next[i] = typeof item === 'string' ? e.target.value : { ...item, [f.key]: e.target.value };
                       onData({ [key]: next });
                     }} />
            )))}
            <button type="button" className="btn btn-xs btn-outline" onClick={() => onData({ [key]: items.filter((_, idx) => idx !== i) })}>Remove</button>
          </div>
        ))}
        <button type="button" className="btn btn-xs btn-outline"
                onClick={() => onData({ [key]: [...items, itemFields.length === 1 ? '' : Object.fromEntries(itemFields.map((f) => [f.key, f.options ? f.fallback : '']))] })}>
          <Plus style={{ width: 12, height: 12 }} /> Add
        </button>
      </div>
    );
  };

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div>
        <div className="strong small">{label} settings</div>
        <p className="tiny muted">{SECTION_INFO[type]}</p>
      </div>

      {(type === 'overview' || type === 'highlights' || type === 'imageMap' || type === 'gallery' || type === 'masonryGallery' || type === 'amenities' ||
        type === 'floorPlan' || type === 'location' || type === 'ownerInfo' || type === 'pricing' || type === 'enquiryForm' ||
        type === 'callCta' || type === 'whatsappCta' || type === 'siteVisitCta' || type === 'brochureCta' ||
        type === 'testimonials' || type === 'faq' || type === 'text' || type === 'imageText') && (
        <Row label="Heading">
          <input className="input input-sm" maxLength={120} value={data.heading || ''} placeholder={type === 'overview' ? 'Property Overview' : undefined}
                 onChange={(e) => onData({ heading: e.target.value })} />
        </Row>
      )}

      {type === 'overview' && (
        <>
          <Row label="Content (blank = listing description)">
            <textarea className="textarea" rows={6} maxLength={CONTENT_LENGTH} value={data.content || ''}
                      placeholder={property.description || 'Describe the property'} onChange={(e) => onData({ content: e.target.value })} />
          </Row>
          {!data.content && property.description && (
            <button type="button" className="btn btn-xs btn-outline" style={{ alignSelf: 'flex-start' }}
                    onClick={() => onData({ content: property.description.slice(0, CONTENT_LENGTH) }, true)}>
              Edit the listing description here
            </button>
          )}
          {data.content && (
            <button type="button" className="btn btn-xs btn-outline" style={{ alignSelf: 'flex-start' }} onClick={() => onData({ content: '' }, true)}>
              Use the listing description
            </button>
          )}
          <DetailPicker property={property} value={data.details} own={data.detailValues} onChange={onData} />
        </>
      )}

      {type === 'amenities' && (
        <>
          <FeaturePicker value={shownAmenities(property.amenities, data.features)} amenities={property.amenities}
                         empty="Nothing chosen, so this section is not shown." onChange={(features) => onData({ features }, true)} />
          {Array.isArray(data.features) ? (
            <button type="button" className="btn btn-xs btn-outline" onClick={() => onData({ features: null }, true)}>Show my listing’s amenities</button>
          ) : <p className="tiny muted">Showing your listing’s amenities. Only add what the property really has.</p>}
        </>
      )}

      {(type === 'hero' || type === 'splitHero') && (
        <>
          <Row label="Title (blank = property title)"><input className="input input-sm" value={data.title || ''} onChange={(e) => onData({ title: e.target.value })} /></Row>
          <Row label="Subtitle"><input className="input input-sm" value={data.subtitle || ''} onChange={(e) => onData({ subtitle: e.target.value })} /></Row>
          <Row label="Button text"><input className="input input-sm" value={data.buttonText || ''} onChange={(e) => onData({ buttonText: e.target.value })} /></Row>
          <TextRow label="Button link (blank = enquiry form)" placeholder="https://… or #ms-gallery" value={data.buttonLink} onChange={(v) => onData({ buttonLink: v })} />
        </>
      )}
      {type === 'hero' && (
        <>
          <Row label={`Background photos (up to ${HERO_SLIDE_LIMIT}, visitors can scroll through them)`}>
            <ImageChooser
              images={propertyImages(property)}
              selected={heroSlides(property, settings)}
              onToggle={(src) => {
                const cur = heroSlides(property, settings);
                const next = cur.includes(src) ? cur.filter((u) => u !== src) : [...cur, src].slice(-HERO_SLIDE_LIMIT);
                onSettings({ images: next });
              }}
            />
          </Row>
          <Pick label="Alignment" value={settings.alignment || 'center'} options={[['center', 'Center'], ['left', 'Left']]} onChange={(v) => onSettings({ alignment: v })} />
          <Pick label="Height" value={settings.height || 'normal'} options={[['normal', 'Normal'], ['tall', 'Tall']]} onChange={(v) => onSettings({ height: v })} />
          <Row label="Overlay darkness">
            <input type="range" min="0" max="0.8" step="0.05" value={settings.overlay ?? 0.5} onChange={(e) => onSettings({ overlay: Number(e.target.value) })} />
          </Row>
        </>
      )}
      {type === 'splitHero' && (
        <>
          <ImagePicker label="Photo (blank = cover photo)" property={property} value={settings.backgroundImage} onChange={(v) => onSettings({ backgroundImage: v })} />
          <Pick label="Photo side" value={settings.imagePosition || 'right'} options={[['left', 'Left'], ['right', 'Right']]} onChange={(v) => onSettings({ imagePosition: v })} />
        </>
      )}

      {(type === 'floorPlan' || type === 'callCta' || type === 'whatsappCta' || type === 'siteVisitCta' || type === 'brochureCta') && (
        <Row label="Button text override"><input className="input input-sm" value={data.buttonText || ''} onChange={(e) => onData({ buttonText: e.target.value })} /></Row>
      )}
      {(type === 'callCta' || type === 'whatsappCta' || type === 'siteVisitCta' || type === 'brochureCta') && (
        <Row label="Description"><textarea className="textarea" rows={2} value={data.description || ''} onChange={(e) => onData({ description: e.target.value })} /></Row>
      )}

      {type === 'imageMap' && <ImageMapEditor property={property} data={data} onData={onData} />}
      {type === 'brochureCta' && <BrochureEditor property={property} data={data} onData={onData} />}

      {type === 'gallery' && (
        <Pick label="Columns" value={settings.columns || 3} options={[['2', '2'], ['3', '3'], ['4', '4']]} onChange={(v) => onSettings({ columns: Number(v) })} />
      )}

      {type === 'highlights' && listField('items', [{ key: 'value', label: 'Highlight' }])}
      {type === 'testimonials' && listField('items', [{ key: 'name', label: 'Name' }, { key: 'text', label: 'Quote' },
        { key: 'rating', label: 'Star rating', fallback: 5, options: [[5, '5 stars'], [4, '4 stars'], [3, '3 stars'], [2, '2 stars'], [1, '1 star'], [0, 'No stars']] }])}
      {type === 'faq' && listField('items', [{ key: 'question', label: 'Question' }, { key: 'answer', label: 'Answer' }])}
      {type === 'text' && <Row label="Text"><textarea className="textarea" rows={4} value={data.text || ''} onChange={(e) => onData({ text: e.target.value })} /></Row>}
      {(type === 'image' || type === 'imageText') && (
        <>
          <ImagePicker label="Picture" property={property} value={data.image} onChange={(v) => onData({ image: v })} />
          <TextRow label="Picture description (for screen readers)" maxLength={160} value={data.alt} onChange={(v) => onData({ alt: v })} />
          {type === 'imageText' && (
            <>
              <Row label="Text"><textarea className="textarea" rows={3} value={data.text || ''} onChange={(e) => onData({ text: e.target.value })} /></Row>
              <Pick label="Picture side" value={settings.imagePosition || 'left'} options={[['left', 'Left'], ['right', 'Right']]} onChange={(v) => onSettings({ imagePosition: v })} />
            </>
          )}
        </>
      )}
      {(type === 'gallery' || type === 'masonryGallery') && <GalleryPhotos property={property} data={data} onData={onData} />}
      {type === 'floorPlan' && <ImagePicker label="Floor plan picture (blank = the listing’s)" property={property} value={data.image} onChange={(v) => onData({ image: v })} />}
      {type === 'location' && <LocationFields data={data} onData={onData} />}
      {type === 'footer' && <FooterFields data={data} onData={onData} />}
      {type === 'enquiryForm' && <TextRow label="Subheading" maxLength={200} value={data.subheading} onChange={(v) => onData({ subheading: v })} />}
      {type === 'spacer' && <Pick label="Height" value={settings.height || 40} options={[[24, 'Small'], [40, 'Normal'], [80, 'Large'], [160, 'Extra large']]} onChange={(v) => onSettings({ height: Number(v) })} />}

      {(type === 'image' || type === 'imageText' || type === 'imageMap') && (
        <Pick label="Picture size" value={settings.imageSize || 'full'} options={[['small', 'Small'], ['medium', 'Medium'], ['full', 'Full width']]} onChange={(v) => onSettings({ imageSize: v })} />
      )}
      {(type === 'gallery' || type === 'masonryGallery' || type === 'floorPlan') && (
        <Pick label={type === 'floorPlan' ? 'Picture size' : 'Photo size'} value={settings.imageSize || 'medium'} options={[['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']]} onChange={(v) => onSettings({ imageSize: v })} />
      )}
      {type !== 'spacer' && type !== 'divider' && (
        <Pick label="Text size" value={settings.textSize || 'page'} options={[['page', 'Same as page'], ...TEXT_SIZES]} onChange={(v) => onSettings({ textSize: v })} />
      )}

      {!NO_TONE.includes(type) && (
        <Pick label="Section background" value={settings.tone || (DARK_BY_DEFAULT.includes(type) ? 'dark' : 'light')} options={[['light', 'Light'], ['dark', 'Dark (brand color)']]} onChange={(v) => onSettings({ tone: v })} />
      )}
    </div>
  );
}

function ThemeSettings({ theme, onChange, onPalette }) {
  const t = resolveTheme(theme);
  const colorField = (key, label) => (
    <label className="colorfield">
      <input type="color" value={t[key]} onChange={(e) => onChange({ [key]: e.target.value })} />
      <span>{label}</span>
    </label>
  );
  const pick = (key, label, options) => <Pick label={label} value={t[key]} options={options} onChange={(v) => onChange({ [key]: v })} />;
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="strong small">Theme</div>
      {t.adjusted.length > 0 && <Notice type="info">Too hard to read as chosen, so the page uses a readable colour instead for: {t.adjusted.join(', ')}.</Notice>}
      <div className="stack" style={{ gap: 4 }}>
        <span className="tiny muted">Ready-made colours</span>
        <div className="palettes" role="group" aria-label="Ready-made colours">
          {PALETTES.map((p) => {
            const on = matchesPalette(t, p);
            return (
              <button key={p.id} type="button" className={`palcard ${on ? 'on' : ''}`} aria-pressed={on} aria-label={`Palette ${p.label}`} onClick={() => onPalette(p)}>
                <span aria-hidden="true">{[p.primaryColor, p.secondaryColor, p.backgroundColor].map((c, i) => <i key={i} style={{ background: c }} />)}</span>
                <b>{p.label}</b>
              </button>
            );
          })}
        </div>
      </div>
      <div className="colorfields">
        {colorField('primaryColor', 'Primary color')}
        {colorField('secondaryColor', 'Secondary color')}
        {colorField('backgroundColor', 'Background color')}
        {colorField('textColor', 'Text color')}
      </div>
      {pick('buttonStyle', 'Button style', [['solid', 'Solid'], ['outline', 'Outline'], ['pill', 'Pill']])}
      {pick('borderRadius', 'Corner radius', [['none', 'None'], ['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large'], ['full', 'Full']])}
      {pick('fontStyle', 'Font style', [['modern', 'Modern (sans)'], ['classic', 'Classic (serif)'], ['editorial', 'Editorial (serif)']])}
      {pick('textSize', 'Text size', TEXT_SIZES)}
      {pick('sectionSpacing', 'Section spacing', [['compact', 'Compact'], ['normal', 'Normal'], ['spacious', 'Spacious']])}
    </div>
  );
}

function NavbarSettings({ navbar = {}, property, targets, onChange }) {
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="strong small">Navbar</div>
      <label className="row" style={{ gap: 8 }}>
        <input type="checkbox" checked={navbar.showLogo !== false} onChange={(e) => onChange({ showLogo: e.target.checked })} />
        <span className="small">Show logo</span>
      </label>
      {navbar.showLogo !== false && (
        <Row label={property?.owner_avatar ? 'Logo URL (blank = your profile logo)' : 'Logo URL (or add a logo to your profile)'}>
          <input className="input input-sm" value={navbar.logoUrl || ''} onChange={(e) => onChange({ logoUrl: e.target.value })} />
        </Row>
      )}
      <Row label="Button text (blank = Enquire Now)">
        <input className="input input-sm" maxLength={40} value={navbar.ctaLabel || ''} onChange={(e) => onChange({ ctaLabel: e.target.value })} />
      </Row>
      <TextRow label="Button link (blank = enquiry form)" placeholder="https://…, tel:… or #ms-gallery" value={navbar.ctaLink} onChange={(v) => onChange({ ctaLink: v })} />
      <Row label="Background color">
        <input type="color" value={navbar.background || '#ffffff'} onChange={(e) => onChange({ background: e.target.value })} style={{ height: 32, width: '100%' }} />
      </Row>
      <label className="row" style={{ gap: 8 }}>
        <input type="checkbox" checked={navbar.sticky !== false} onChange={(e) => onChange({ sticky: e.target.checked })} />
        <span className="small">Sticky on scroll</span>
      </label>
      <MenuItems items={navbar.items} targets={targets} onChange={(next) => onChange({ items: next })}
                 eye={(on) => (on ? <Eye style={ICON} /> : <EyeOff style={ICON} />)} />
    </div>
  );
}
