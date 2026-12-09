import { useCallback, useEffect, useRef, useState } from 'react';
import usePlotToast from '../../toast';
import { AlertTriangle, ArrowLeft, Check, Eye, Maximize, PenTool, Redo2, Rocket, Save, Undo2, X, ZoomIn, ZoomOut } from 'lucide-react';

import useViewport from '../../hooks/useViewport';
import useMappingEditor from '../../hooks/useMappingEditor';
import useMediaQuery from '../../hooks/useMediaQuery';
import { useConfirm } from '../../confirm';
import { propertyService } from '../../services';
import { getBounds } from '../../utils/geometry';
import { circlePolygon, rectPolygon } from '../../utils/mapFilters';
import { propertyTitle } from '../../utils/format';
import { countByStatus } from '../../utils/statusConfig';
import { packRecovery, readRecovery, recoveryKey } from '../../utils/mapChecks';

import PolygonCanvas from './PolygonCanvas';
import PolygonLayer from './PolygonLayer';
import PolygonEditor from './PolygonEditor';
import MappingToolbar from './MappingToolbar';
import PropertyForm from './PropertyForm';
import PropertyListPanel from './PropertyListPanel';
import Modal from '../common/Modal';
import { PublishBadge } from '../common/StatusBadge';
import StatusStats from '../common/StatusStats';
import { PageLoader, ErrorState, Spinner } from '../common/Feedback';
import MapPreview from '../map/MapPreview';
import PublishReview from '../workflow/PublishReview';
import useAllUnits from '../workflow/useAllUnits';

const CLOSE_SNAP_DISTANCE = 12; // screen px: clicking this close to the first point closes the shape

const MODE_HINTS = {
  select: 'Click a shape to view its details. Drag to pan · scroll to zoom.',
  rect: 'Drag from one corner to the opposite corner. The shape can be refined afterwards with Edit.',
  circle: 'Drag from the centre out to the edge. The shape can be refined afterwards with Edit.',
  draw: 'Click each corner of the plot or flat. Click the first point or press Enter to finish · Esc to cancel.',
  edit: 'Select a shape, then drag its corners. Click a + to add a corner · double-click or right-click a corner to delete it.',
  delete: 'Click a shape to delete it.',
  pan: 'Drag to move the image · scroll or pinch to zoom.',
};

const stored = {
  get: (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set: (key, value) => { try { if (value) localStorage.setItem(key, JSON.stringify(value)); else localStorage.removeItem(key); } catch { /* no storage: nothing to recover later */ } },
};

function SaveState({ saving, failed, unsaved, savedAt }) {
  const [tone, dot, text] = saving ? ['text-slate-600', 'bg-slate-400 animate-pulse', 'Saving…']
    : failed ? ['text-red-700', 'bg-red-600', 'Save failed — changes kept here']
      : unsaved ? ['text-amber-700', 'bg-amber-500', `${unsaved} unsaved change${unsaved === 1 ? '' : 's'}`]
        : ['text-slate-500', 'bg-emerald-500', savedAt ? `Saved at ${savedAt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : 'No unsaved changes'];
  return (
    <span role="status" data-save-state className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium ${tone}`}>
      <span className={`h-2 w-2 rounded-full ${dot}`} /> {text}
    </span>
  );
}

const IconButton = ({ label, children, ...props }) => (
  <button type="button" className="pm-btn-ghost h-10 w-10 !p-0" aria-label={label} title={label} {...props}>{children}</button>
);

// "A-402" -> "A-403", "07" -> "08"
const incrementNumber = (value) =>
  String(value).replace(/(\d+)(?!.*\d)/, (digits) => String(Number(digits) + 1).padStart(digits.length, '0'));

/**
 * The polygon editor for one image. LAND: every plot of the layout.
 * APARTMENT: `floor` is the floor being mapped — its flats are drawn on the
 * building's single image (`imageUrl`), the same image every other floor uses.
 */
export default function ImageMapper({ project, floor, floors = [], imageUrl, initialUnitId, onBack, onFloor, onManageFloors, onHelp, onProjectChange, onChanged }) {
  const toast = usePlotToast();
  const editor = useMappingEditor();
  const viewport = useViewport({ minZoom: 0.5, maxZoom: 16 });
  const confirm = useConfirm();
  const isDesktop = useMediaQuery('(min-width: 1024px)');

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [cursorPoint, setCursorPoint] = useState(null);
  const [shapePreview, setShapePreview] = useState(null); // outline while a rectangle / circle is being dragged
  const [hoveredId, setHoveredId] = useState(null);
  const [savingAll, setSavingAll] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [tab, setTab] = useState('units');
  const [drafts, setDrafts] = useState({}); // unsaved detail typing, by shape
  const [saveFailed, setSaveFailed] = useState(false);
  const [savingOne, setSavingOne] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const [recovery, setRecovery] = useState(null);
  const wanted = useRef(initialUnitId);

  const projectId = project._id;
  const floorId = floor?._id || null;
  const isApartment = project.type === 'APARTMENT';
  const noun = isApartment ? 'Flat' : 'Plot';
  const { items, mode, draft, selectedItem } = editor;
  const unsavedCount = editor.dirtyIds.length;
  const pendingIds = Object.keys(drafts).filter((id) => items.some((i) => i._id === id));
  const unsaved = new Set([...editor.dirtyIds, ...editor.newItemIds, ...pendingIds]).size;
  const storeKey = recoveryKey(projectId, floorId);
  const all = useAllUnits(projectId, floorId, items, previewOpen || reviewOpen);

  const setDraft = (id, values) => setDrafts((current) => {
    if (!values && !current[id]) return current;
    const next = { ...current };
    if (values) next[id] = values;
    else delete next[id];
    return next;
  });

  // ---------- Load properties for this image ----------
  const loadProperties = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    propertyService
      .list(projectId, floorId ? { floorId } : undefined)
      .then((data) => {
        editor.load(data);
        setRecovery(readRecovery(stored.get(storeKey), data));
      })
      .catch((err) => setLoadError(err.message))
      .finally(() => setLoading(false));
    // editor.load is stable
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, floorId]);

  useEffect(loadProperties, [loadProperties]);

  // Warn before closing the tab with unsaved work.
  useEffect(() => {
    if (!unsaved) return undefined;
    const handler = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [unsaved]);

  // Unsaved outlines are also kept in this browser, to survive a reload or a
  // dropped session. Nothing is saved to the server by itself.
  useEffect(() => {
    if (loading || loadError || recovery) return;
    stored.set(storeKey, packRecovery(editor));
  }, [loading, loadError, recovery, items, editor.saved]); // eslint-disable-line react-hooks/exhaustive-deps

  // Opened on a particular unit: select it and bring it into view.
  useEffect(() => {
    if (loading || !viewport.natural || !wanted.current) return;
    const item = items.find((i) => i._id === wanted.current);
    wanted.current = null;
    if (item) focusItem(item._id);
  }, [loading, viewport.natural, items]); // eslint-disable-line react-hooks/exhaustive-deps

  // A newly chosen shape shows its details.
  useEffect(() => { setTab(editor.selectedId ? 'details' : 'units'); }, [editor.selectedId]);

  const leave = async (go) => {
    if (unsaved) {
      const ok = await confirm({
        title: 'Leave with unsaved changes?',
        message: `${unsaved} unsaved change${unsaved === 1 ? '' : 's'} on ${floor ? floor.floorName : 'this layout'} will be discarded.`,
        confirmText: 'Discard and leave',
        cancelText: 'Stay',
      });
      if (!ok) return;
    }
    stored.set(storeKey, null);
    go();
  };

  const markChanged = () => { setSaveFailed(false); setSavedAt(new Date()); onChanged?.(); };

  // ---------- Drawing ----------
  const nextPropertyNumber = () => {
    const withNumbers = items.filter((i) => /\d/.test(i.propertyNumber || ''));
    if (withNumbers.length) {
      const highest = withNumbers.reduce((best, item) =>
        Number(item.propertyNumber.match(/(\d+)(?!.*\d)/)[1]) > Number(best.propertyNumber.match(/(\d+)(?!.*\d)/)[1]) ? item : best
      );
      return incrementNumber(highest.propertyNumber);
    }
    if (floor) return floor.floorNumber > 0 ? `${floor.floorNumber}01` : 'G01';
    return '01';
  };

  const newShapeDefaults = () => ({
    propertyNumber: nextPropertyNumber(),
    name: '',
    status: 'AVAILABLE',
    areaUnit: 'sq.ft',
    // Plots are priced per sq.ft, flats as a total — either can be changed in the form.
    priceType: isApartment ? 'TOTAL' : 'PER_SQFT',
    type: isApartment ? 'FLAT' : 'PLOT',
    floorId,
    images: [],
  });

  const completeDraft = () => {
    if (draft.length < 3) {
      toast.error('A shape needs at least 3 corners');
      return;
    }
    const isRedraw = Boolean(editor.redrawId);
    editor.completeDraft(newShapeDefaults());
    setCursorPoint(null);
    if (isRedraw) toast.success('Shape replaced. Click Save to keep it.');
  };

  // Rectangle / circle: one drag makes the whole outline, stored as a polygon.
  const outlineFor = (start, end) => {
    const ratio = viewport.natural ? viewport.natural.width / viewport.natural.height : 1;
    return mode === 'circle' ? circlePolygon(start, end, ratio) : rectPolygon(start, end);
  };

  const isNearFirstPoint = (point) => {
    const first = viewport.normalizedToClient(draft[0]);
    const current = viewport.normalizedToClient(point);
    return first && current && Math.hypot(first.x - current.x, first.y - current.y) <= CLOSE_SNAP_DISTANCE;
  };

  // ---------- Canvas interaction ----------
  const handleTap = ({ point, target }) => {
    if (!point || mode === 'pan' || mode === 'rect' || mode === 'circle') return;
    const id = target.closest?.('[data-id]')?.getAttribute('data-id') || null;

    if (mode === 'draw') {
      if (draft.length >= 3 && (target.closest?.('[data-draft-first]') || isNearFirstPoint(point))) {
        completeDraft();
        return;
      }
      if (point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1) {
        toast('Click inside the image to add a corner');
        return;
      }
      editor.addPoint(point);
      return;
    }
    if (mode === 'delete') {
      if (id) requestDelete(id);
      return;
    }
    if (mode === 'edit' && (target.closest?.('[data-vertex]') || target.closest?.('[data-midpoint]'))) return;
    editor.select(id);
  };

  const handleDragStart = ({ point, target }) => {
    if ((mode === 'rect' || mode === 'circle') && point) {
      const start = point;
      let last = point;
      return {
        move: (p) => { last = p; setShapePreview(outlineFor(start, p)); },
        end: () => {
          setShapePreview(null);
          const outline = outlineFor(start, last);
          if (!outline) { toast('Drag a larger area to draw the shape'); return; }
          editor.setDraft(outline);
          editor.completeDraft(newShapeDefaults());
        },
      };
    }
    if (mode !== 'edit' || !editor.selectedId) return null;
    const id = editor.selectedId;

    const vertexEl = target.closest?.('[data-vertex]');
    if (vertexEl) {
      const index = Number(vertexEl.getAttribute('data-vertex'));
      editor.selectVertex(index);
      let started = false;
      return {
        move: (p) => {
          // Only record an undo step once the corner actually moves.
          if (!started) {
            editor.beginChange();
            started = true;
          }
          editor.moveVertex(id, index, p);
        },
      };
    }

    const midpointEl = target.closest?.('[data-midpoint]');
    if (midpointEl) {
      const index = Number(midpointEl.getAttribute('data-midpoint')) + 1;
      editor.insertVertex(id, index, point);
      return { move: (p) => editor.moveVertex(id, index, p) };
    }
    return null;
  };

  const handleHover = ({ point, target, pointerType }) => {
    if (mode === 'draw') setCursorPoint(point);
    if (pointerType === 'mouse') {
      const id = target.closest?.('[data-id]')?.getAttribute('data-id') || null;
      if (id !== hoveredId) setHoveredId(id);
    }
  };

  const deleteVertexAt = ({ target }) => {
    const vertexEl = mode === 'edit' && target.closest?.('[data-vertex]');
    if (!vertexEl || !editor.selectedId) return;
    const polygon = selectedItem?.polygon || [];
    if (polygon.length <= 3) {
      toast.error('A shape needs at least 3 corners');
      return;
    }
    editor.deleteVertex(editor.selectedId, Number(vertexEl.getAttribute('data-vertex')));
  };

  // ---------- Persistence ----------
  // Success is only ever reported once the server has answered.
  const saveProperty = async (item, values) => {
    const payload = { ...values, polygon: item.polygon, floorId: values.floorId || floorId };
    const sameImage = !floorId || String(payload.floorId) === String(floorId);
    if (sameImage && items.some((other) => other._id !== item._id && !other.isNew && other.propertyNumber === payload.propertyNumber)) {
      throw new Error(`${noun} ${payload.propertyNumber} already exists on this ${floorId ? 'floor' : 'layout'}`);
    }
    setSavingOne(true);
    try {
      const saved = item.isNew
        ? await propertyService.create(projectId, payload)
        : await propertyService.update(item._id, payload);

      setDraft(item._id, null);
      if (floorId && String(saved.floorId) !== String(floorId)) {
        editor.itemRemoved(item._id);
        toast.success(`${saved.propertyNumber} moved to another floor`);
      } else {
        editor.itemSaved(saved, item.isNew ? item._id : undefined);
        editor.select(null);
        toast.success(`${propertyTitle(saved)} saved`);
      }
      markChanged();
    } catch (err) {
      setSaveFailed(true);
      throw err;
    } finally {
      setSavingOne(false);
    }
  };

  const saveAllShapes = async () => {
    const dirty = items.filter((item) => editor.dirtyIds.includes(item._id));
    if (!dirty.length) {
      if (editor.newItemIds.length || pendingIds.length) toast('Open the shapes marked new or unsaved and press Save in their details');
      return true;
    }
    setSavingAll(true);
    try {
      const results = await Promise.allSettled(dirty.map((item) => propertyService.update(item._id, { polygon: item.polygon })));
      results.forEach((result) => result.status === 'fulfilled' && editor.itemSaved(result.value));
      const failed = results.filter((r) => r.status === 'rejected');
      if (failed.length < results.length) markChanged();
      if (failed.length) {
        setSaveFailed(true);
        toast.error(`${failed.length} shape(s) could not be saved: ${failed[0].reason.message}`);
      } else toast.success(`Saved ${dirty.length} shape change${dirty.length > 1 ? 's' : ''}`);
      return failed.length === 0;
    } finally {
      setSavingAll(false);
    }
  };

  const requestDelete = async (id) => {
    const item = items.find((i) => i._id === id);
    if (!item) return;
    if (item.isNew) {
      setDraft(id, null);
      editor.itemRemoved(id);
      return;
    }
    const ok = await confirm({
      title: `Delete ${propertyTitle(item)}?`,
      message: 'The shape and all of its details will be removed. This cannot be undone.',
      confirmText: 'Delete',
    });
    if (!ok) return;
    try {
      await propertyService.remove(id);
      setDraft(id, null);
      editor.itemRemoved(id);
      toast.success(`${propertyTitle(item)} deleted`);
      markChanged();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const focusItem = (id) => {
    const item = items.find((i) => i._id === id);
    editor.select(id);
    if (item?.polygon?.length) viewport.focusBounds(getBounds(item.polygon));
    setListOpen(false);
  };

  // ---------- Keyboard shortcuts ----------
  useEffect(() => {
    const handleKey = (e) => {
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="alertdialog"]')) return;
      if (previewOpen || reviewOpen) return;
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;

      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) editor.redo();
        else editor.undo();
      } else if (mod && key === 'y') {
        e.preventDefault();
        editor.redo();
      } else if (mod && key === 's') {
        e.preventDefault();
        saveAllShapes();
      } else if (mod) {
        // leave other browser shortcuts alone
      } else if (key === 'escape') {
        if (mode === 'draw') editor.cancelDraft();
        else if (editor.selectedId) editor.select(null);
        else editor.setMode('select');
      } else if (key === 'enter' && mode === 'draw') {
        completeDraft();
      } else if (key === 'backspace' && mode === 'draw') {
        e.preventDefault();
        editor.undoPoint();
      } else if (key === 'delete' || key === 'backspace') {
        if (mode === 'edit' && editor.selectedVertex !== null && editor.selectedId) {
          if ((selectedItem?.polygon?.length || 0) > 3) editor.deleteVertex(editor.selectedId, editor.selectedVertex);
        } else if (editor.selectedId) requestDelete(editor.selectedId);
      } else if (key === 'v') editor.setMode('select');
      else if (key === 'h') editor.setMode('pan');
      else if (key === 'd') editor.setMode('draw');
      else if (key === 'r') editor.setMode('rect');
      else if (key === 'c') editor.setMode('circle');
      else if (key === 'e') editor.setMode('edit');
      else if (key === 'x') editor.setMode('delete');
      else if (key === '+' || key === '=') viewport.zoomIn();
      else if (key === '-') viewport.zoomOut();
      else if (key === '0') viewport.fit();
      else if (key === '1') viewport.resetZoom();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  });

  // ---------- Render ----------
  const cursor = mode === 'draw' || mode === 'rect' || mode === 'circle' ? 'crosshair' : mode === 'delete' ? 'not-allowed' : 'grab';
  const published = project.publishStatus === 'PUBLISHED';
  const savedItems = items.filter((i) => !i.isNew);
  const editPolygon = mode === 'edit' && selectedItem ? selectedItem.polygon : null;

  const renderForm = (compact) =>
    selectedItem && (
      <PropertyForm
        key={selectedItem._id}
        property={selectedItem}
        projectType={project.type}
        floors={floors}
        compact={compact}
        onSave={(values) => saveProperty(selectedItem, values)}
        draft={drafts[selectedItem._id]}
        onDraft={(values) => setDraft(selectedItem._id, values)}
        onCancel={() => {
          setDraft(selectedItem._id, null);
          if (selectedItem.isNew) editor.itemRemoved(selectedItem._id);
          else editor.select(null);
        }}
        onDelete={() => requestDelete(selectedItem._id)}
        onEditShape={() => editor.setMode('edit')}
        onRedraw={() => editor.startRedraw(selectedItem._id)}
        onResetShape={() => editor.resetPolygon(selectedItem._id)}
        isShapeDirty={editor.isDirty(selectedItem._id)}
      />
    );

  const overlay = (
    <>
      {/* Mode hint */}
      <div key={mode} className="pm-enter pointer-events-auto absolute left-1/2 top-3 hidden max-w-[90%] -translate-x-1/2 rounded-full bg-slate-900/85 px-4 py-1.5 text-center text-xs text-white shadow-lg sm:block">
        {editor.redrawId ? `Redrawing ${selectedItem?.propertyNumber}: ` : ''}
        {MODE_HINTS[mode]}
      </div>

      {/* Nothing on this image yet */}
      {!items.length && mode === 'select' && !recovery && (
        <div className="pm-enter pointer-events-auto absolute bottom-6 left-1/2 w-[min(92%,22rem)] -translate-x-1/2 rounded-2xl border border-slate-200 bg-white p-4 text-center shadow-xl">
          <p className="text-sm font-semibold text-slate-900">No {noun.toLowerCase()}s on {floor ? floor.floorName : 'this layout'} yet</p>
          <p className="mt-1 text-xs text-slate-500">Choose Draw, click each corner, then click the first point again.</p>
          <button type="button" className="pm-btn-primary mt-3" onClick={() => editor.setMode('draw')}><PenTool size={15} /> Start drawing</button>
        </div>
      )}

      {/* Drawing actions */}
      {mode === 'draw' && (
        <div className="pointer-events-auto absolute bottom-4 left-1/2 flex max-w-[96%] -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-slate-200 bg-white p-1.5 shadow-lg">
          <span className="px-2 text-xs font-medium text-slate-600">{draft.length} pts</span>
          <button type="button" className="pm-btn-ghost px-2.5 py-1.5 text-xs" onClick={editor.undoPoint} disabled={!draft.length}>
            <Undo2 size={14} /> <span className="hidden sm:inline">Undo point</span>
          </button>
          <button type="button" className="pm-btn-ghost px-2.5 py-1.5 text-xs" onClick={editor.cancelDraft}>
            <X size={14} /> Cancel
          </button>
          <button type="button" className="pm-btn-primary px-3 py-1.5 text-xs" onClick={completeDraft} disabled={draft.length < 3}>
            <Check size={14} /> <span className="hidden sm:inline">Complete polygon</span><span className="sm:hidden">Done</span>
          </button>
        </div>
      )}

      {/* Mobile: finish editing a shape */}
      {!isDesktop && mode === 'edit' && selectedItem && (
        <div className="pointer-events-auto absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
          <span className="px-2 text-xs font-medium">Editing {selectedItem.propertyNumber}</span>
          <button type="button" className="pm-btn-primary px-3 py-1.5 text-xs" onClick={() => editor.setMode('select')}>
            <Check size={14} /> Done
          </button>
        </div>
      )}

      <div className="pointer-events-none absolute bottom-3 left-3 rounded-md bg-white/90 px-2 py-1 text-[11px] font-medium text-slate-600 shadow">
        {viewport.zoomPercent}%
      </div>
    </>
  );

  const list = (
    <PropertyListPanel
      items={items}
      dirtyIds={editor.dirtyIds}
      pendingIds={pendingIds}
      selectedId={editor.selectedId}
      hoveredId={hoveredId}
      onHover={setHoveredId}
      onSelect={focusItem}
      projectType={project.type}
    />
  );
  const heading = selectedItem && (selectedItem.isNew ? `New ${noun.toLowerCase()}` : `${noun} ${selectedItem.propertyNumber}`);

  return (
    <div className="pm-root flex h-full min-h-0 flex-col bg-slate-50 text-slate-900">
      {/* Top toolbar */}
      <header className="flex flex-none flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-slate-200 bg-white px-2 py-2 sm:px-4">
        <IconButton label="Back to mapping overview" onClick={() => leave(onBack)}><ArrowLeft size={18} /></IconButton>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-bold text-pm-navy sm:text-base">{project.name}</h1>
          <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
            <span>{floor ? `${floor.floorName} · Flat mapping` : 'Plot mapping'}</span>
            <PublishBadge project={project} />
            <SaveState saving={savingAll || savingOne} failed={saveFailed && unsaved > 0} unsaved={unsaved} savedAt={savedAt} />
          </div>
        </div>

        <div className="order-last flex w-full items-center gap-0.5 overflow-x-auto xl:order-none xl:w-auto">
          {floors.length > 0 && (
            <select className="pm-input mr-1 w-auto max-w-[11rem] py-1.5 text-xs lg:hidden" aria-label="Floor being mapped" value={floor._id}
                    onChange={(e) => { const next = e.target.value; leave(() => onFloor(next)); }}>
              {floors.map((f) => <option key={f._id} value={f._id}>{f.floorName} ({f.stats?.total || 0})</option>)}
            </select>
          )}
          {floors.length > 0 && <button type="button" className="pm-btn-ghost px-2.5 py-2 text-xs lg:hidden" onClick={onManageFloors}>Floors</button>}
          <IconButton label="Undo (Ctrl+Z)" onClick={editor.undo} disabled={!editor.canUndo}><Undo2 size={17} /></IconButton>
          <IconButton label="Redo (Ctrl+Y)" onClick={editor.redo} disabled={!editor.canRedo}><Redo2 size={17} /></IconButton>
          <span className="mx-1 h-6 w-px flex-none bg-slate-200" />
          <IconButton label="Zoom out (-)" onClick={viewport.zoomOut}><ZoomOut size={17} /></IconButton>
          <button type="button" className="min-w-[3.5rem] flex-none rounded-lg py-2 text-xs font-semibold tabular-nums text-slate-600 hover:bg-slate-100"
                  onClick={viewport.resetZoom} title="Show at 100% (1)">{viewport.zoomPercent}%</button>
          <IconButton label="Zoom in (+)" onClick={viewport.zoomIn}><ZoomIn size={17} /></IconButton>
          <IconButton label="Fit image (0)" onClick={viewport.fit}><Maximize size={16} /></IconButton>
        </div>

        <div className="flex flex-none items-center gap-1.5">
          <button type="button" className="pm-btn-secondary h-10 px-3" onClick={() => setPreviewOpen(true)} aria-label="Preview" title="Preview as a buyer">
            <Eye size={16} /> <span className="hidden md:inline">Preview</span>
          </button>
          <button type="button" className="pm-btn-secondary h-10 px-3" onClick={saveAllShapes} disabled={savingAll || unsavedCount === 0}
                  aria-label="Save draft" title="Save shape changes (Ctrl+S)">
            {savingAll ? <Spinner size={16} /> : <Save size={16} />} <span className="hidden md:inline">Save draft</span>
            {unsavedCount > 0 && <span className="rounded-full bg-amber-500 px-1.5 text-xs text-white">{unsavedCount}</span>}
          </button>
          <button type="button" className="pm-btn-primary h-10 px-3" onClick={() => setReviewOpen(true)} disabled={Boolean(project.publishBlocked)}
                  aria-label={published ? 'Publish changes' : 'Publish map'} title={project.publishBlocked || 'Review and publish'}>
            <Rocket size={16} /> <span className="hidden md:inline">{published ? 'Publish changes' : 'Publish'}</span>
          </button>
        </div>
      </header>

      {project.publishBlocked && (
        <p className="flex flex-none items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-xs text-amber-900">
          <AlertTriangle size={14} /> {project.publishBlocked}
        </p>
      )}

      {recovery && (
        <div className="pm-enter flex flex-none flex-wrap items-center gap-2 border-b border-slate-200 bg-pm-50 px-4 py-2 text-sm text-slate-700" role="alert">
          <span className="min-w-0 flex-1">
            Unsaved shapes from {new Date(recovery.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} were
            kept in this browser ({recovery.added.length} new, {recovery.moved.length} edited).
          </span>
          <button type="button" className="pm-btn-primary px-3 py-1.5 text-xs" onClick={() => { editor.restore(recovery); setRecovery(null); }}>Restore</button>
          <button type="button" className="pm-btn-ghost px-3 py-1.5 text-xs" onClick={() => { stored.set(storeKey, null); setRecovery(null); }}>Discard</button>
        </div>
      )}

      {/* Floor statistics stay visible while mapping and follow every saved flat. */}
      {floor && (
        <div className="flex-none border-b border-slate-200 bg-white px-4 py-1.5">
          <StatusStats title={floor.floorName} counts={countByStatus(savedItems)} />
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <MappingToolbar
          mode={mode}
          onMode={editor.setMode}
          onList={() => { if (isDesktop) setTab('units'); else setListOpen(true); }}
          onHelp={onHelp}
          floors={floors}
          floorId={floorId}
          onFloor={(id) => id !== floorId && leave(() => onFloor(id))}
          onManageFloors={onManageFloors}
        />

        <main className="relative min-h-0 flex-1">
          {loading ? (
            <PageLoader label="Loading shapes…" />
          ) : loadError ? (
            <div className="p-6">
              <ErrorState message={loadError} onRetry={loadProperties} />
            </div>
          ) : (
            <PolygonCanvas
              viewport={viewport}
              imageUrl={imageUrl}
              cursor={cursor}
              onTap={handleTap}
              onDragStart={handleDragStart}
              onHover={handleHover}
              onLeave={() => {
                setCursorPoint(null);
                setHoveredId(null);
              }}
              onDoubleClick={deleteVertexAt}
              onContextMenu={deleteVertexAt}
              overlay={overlay}
            >
              {({ width, height, scale }) => (
                <>
                  <PolygonLayer
                    properties={items}
                    width={width}
                    height={height}
                    scale={scale}
                    hoveredId={mode === 'draw' ? null : hoveredId}
                    selectedId={editor.selectedId}
                    dimmedId={editPolygon ? editor.selectedId : null}
                    interactive={mode !== 'draw' && mode !== 'rect' && mode !== 'circle'}
                  />
                  {shapePreview && (
                    <polygon points={shapePreview.map((p) => `${p.x * width},${p.y * height}`).join(' ')} fill="#2563eb" fillOpacity="0.2"
                             stroke="#2563eb" strokeWidth={2 / scale} strokeDasharray={`${6 / scale} ${4 / scale}`} pointerEvents="none" />
                  )}
                  <PolygonEditor
                    width={width}
                    height={height}
                    scale={scale}
                    draft={draft}
                    cursorPoint={mode === 'draw' ? cursorPoint : null}
                    editPolygon={editPolygon}
                    selectedVertex={editor.selectedVertex}
                  />
                </>
              )}
            </PolygonCanvas>
          )}
        </main>

        {/* Desktop side panel */}
        {isDesktop && (
          <aside className="flex w-80 flex-none flex-col border-l border-slate-200 bg-white xl:w-96">
            <div className="flex flex-none items-center gap-1 border-b border-slate-200 p-2" role="tablist" aria-label="Side panel">
              {[['details', 'Unit details'], ['units', `${noun}s (${savedItems.length})`]].map(([key, label]) => (
                <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
                        className={`flex-1 rounded-full px-3 py-1.5 text-sm font-semibold transition-colors ${tab === key ? 'bg-pm-100 text-pm-700' : 'text-slate-500 hover:bg-slate-100'}`}>
                  {label}
                </button>
              ))}
            </div>
            {/* the form stays mounted behind the list, so what was typed stays */}
            <div className={`flex min-h-0 flex-1 flex-col ${tab === 'details' ? '' : 'hidden'}`}>
              {selectedItem ? (
                <div key={selectedItem._id} className="pm-panel-in flex min-h-0 flex-1 flex-col">
                  <div className="flex flex-none items-center justify-between px-5 pt-3">
                    <h2 className="font-bold text-pm-navy">{heading}</h2>
                    <IconButton label="Close details" onClick={() => editor.select(null)}><X size={18} /></IconButton>
                  </div>
                  <div className="min-h-0 flex-1">{renderForm(false)}</div>
                </div>
              ) : (
                <div className="p-8 text-center text-sm text-slate-500">
                  <PenTool className="mx-auto mb-2 text-slate-300" />
                  No unit selected. Click a shape on the image, or pick one from the list.
                </div>
              )}
            </div>
            {tab === 'units' && <div className="min-h-0 flex-1">{list}</div>}
          </aside>
        )}
      </div>

      {/* Mobile bottom sheets */}
      {!isDesktop && (
        <>
          <Modal
            open={Boolean(selectedItem) && mode === 'select' && !previewOpen && !reviewOpen}
            onClose={() => editor.select(null)}
            title={heading || ''}
            variant="drawer"
          >
            {renderForm(true)}
          </Modal>
          <Modal open={listOpen} onClose={() => setListOpen(false)} title={`${noun}s`} variant="drawer">
            <div className="h-[70vh]">{list}</div>
          </Modal>
        </>
      )}

      <MapPreview
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        project={project}
        floors={floors}
        initialFloorId={floorId}
        units={all.units}
        loading={all.loading}
        error={all.error}
        onRetry={all.reload}
        imageUrl={imageUrl}
        onSaveDraft={saveAllShapes}
        onPublish={() => { setPreviewOpen(false); setReviewOpen(true); }}
        savingDraft={savingAll}
        hasUnsaved={unsavedCount > 0}
      />

      <PublishReview
        open={reviewOpen}
        onClose={() => setReviewOpen(false)}
        project={project}
        floors={floors}
        units={all.units}
        loading={all.loading}
        unsavedShapes={editor.newItemIds.length}
        unsavedDetails={pendingIds.filter((id) => !editor.newItemIds.includes(id)).length}
        beforePublish={unsavedCount ? saveAllShapes : undefined}
        onPublished={(result) => onProjectChange?.(result.project)}
      />
    </div>
  );
}
