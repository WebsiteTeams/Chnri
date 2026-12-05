import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Expand, Maximize, Minus, Plus, Shrink } from 'lucide-react';
import useViewport from '../../hooks/useViewport';
import PolygonCanvas from '../mapping/PolygonCanvas';
import PolygonLayer from '../mapping/PolygonLayer';
import FloorSelector from './FloorSelector';
import PropertyPopup from './PropertyPopup';
import PropertyDetails from './PropertyDetails';
import StatusStats from '../common/StatusStats';
import { getBounds } from '../../utils/geometry';
import { filterUnits } from '../../utils/mapChecks';
import { propertyTitle } from '../../utils/format';
import { statusConfig, STATUS_KEYS, countByStatus } from '../../utils/statusConfig';

// The map's one image: { url } objects in admin data and plain strings in public data.
const layoutUrl = (project) => (typeof project.layoutImage === 'string' ? project.layoutImage : project.layoutImage?.url);

/**
 * Interactive read-only map: hover popups, click for details, floor switching,
 * zoom/pan and pinch. Data is passed in once; nothing is fetched on hover.
 */
export default function MapViewer({
  project,
  floors = [],
  properties = [],
  imageUrl: imageOverride,
  showPrice = true,
  showStatus = true,
  showDetails = true,
  heightClass = 'h-[65vh] min-h-[320px]',
  className = '',
  detailsHref, // optional (property) => URL of a full detail page
  initialFloorId,
}) {
  const isApartment = project.type === 'APARTMENT';
  // An apartment has ONE image for the whole building: every floor is shown on
  // it, and picking a floor only switches which flats are drawn. (A floor that
  // still carries its own image, as in older PlotMapper data, keeps using it.)
  const sharedImage = imageOverride || layoutUrl(project);
  const mapFloors = useMemo(() => floors.filter((f) => f.imageUrl || sharedImage), [floors, sharedImage]);
  const [floorId, setFloorId] = useState(initialFloorId || mapFloors[0]?._id || null);
  const [hover, setHover] = useState(null); // { id, touch }
  const [detailsId, setDetailsId] = useState(null);
  const [showHint, setShowHint] = useState(false);
  const hintTimer = useRef(null);
  const [onlyStatus, setOnlyStatus] = useState(null);
  const [root, setRoot] = useState(null);
  const [narrow, setNarrow] = useState(false);
  const [full, setFull] = useState(false);

  // Measured on the map itself: inside a microsite column or an iframe the
  // window's width says nothing about the room here.
  useEffect(() => {
    if (!root || typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(() => setNarrow(root.clientWidth < 640));
    watch.observe(root);
    return () => watch.disconnect();
  }, [root]);

  useEffect(() => {
    const doc = root?.ownerDocument;
    if (!doc) return undefined;
    const changed = () => setFull(doc.fullscreenElement === root);
    doc.addEventListener('fullscreenchange', changed);
    return () => doc.removeEventListener('fullscreenchange', changed);
  }, [root]);

  useEffect(() => {
    const doc = root?.ownerDocument;
    if (!doc || !detailsId) return undefined;
    const keys = (e) => e.key === 'Escape' && setDetailsId(null);
    doc.addEventListener('keydown', keys);
    return () => doc.removeEventListener('keydown', keys);
  }, [root, detailsId]);

  const canFill = Boolean(root?.ownerDocument.fullscreenEnabled && root.requestFullscreen);
  const toggleFull = () => {
    const doc = root.ownerDocument;
    const done = full ? doc.exitFullscreen() : root.requestFullscreen();
    done?.catch?.(() => {}); // refused by the browser or the host page: the map stays as it is
  };

  useEffect(() => {
    if (isApartment && !mapFloors.some((f) => f._id === floorId)) setFloorId(mapFloors[0]?._id || null);
  }, [isApartment, mapFloors, floorId]);

  const flashHint = useCallback(() => {
    setShowHint(true);
    clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => setShowHint(false), 1200);
  }, []);

  // Page scroll keeps working; Ctrl/⌘ + wheel zooms the map.
  const viewport = useViewport({ minZoom: 1, maxZoom: 10, wheelZoom: 'modifier', onWheelBlocked: flashHint });

  const activeFloor = mapFloors.find((f) => f._id === floorId);
  const imageUrl = isApartment ? activeFloor?.imageUrl || sharedImage : sharedImage;

  const visible = useMemo(
    () => (isApartment ? properties.filter((p) => String(p.floorId) === String(floorId)) : properties),
    [isApartment, properties, floorId]
  );
  const byId = useMemo(() => Object.fromEntries(visible.map((p) => [p._id, p])), [visible]);

  const hovered = hover ? byId[hover.id] : null;
  const detailsProperty = detailsId ? properties.find((p) => p._id === detailsId) : null;
  const findable = useMemo(() => filterUnits(visible), [visible]);

  const openDetails = (id) => {
    if (!showDetails) return;
    setHover(null);
    setDetailsId(id);
  };

  const idFromTarget = (target) => target.closest?.('[data-id]')?.getAttribute('data-id') || null;

  const handleHover = ({ target, pointerType }) => {
    if (pointerType !== 'mouse') return;
    const id = idFromTarget(target);
    if (id !== (hover?.id || null)) setHover(id ? { id, touch: false } : null);
  };

  const handleTap = ({ target, pointerType }) => {
    const id = idFromTarget(target);
    if (pointerType === 'mouse') {
      if (id) openDetails(id);
      return;
    }
    // Touch: first tap shows the card, second tap on the same shape opens details.
    if (!id) setHover(null);
    else if (hover?.id === id) openDetails(id);
    else setHover({ id, touch: true });
  };

  // Screen anchor for the popup, recomputed on every zoom/pan render.
  let anchor = null;
  if (hovered?.polygon?.length) {
    const b = getBounds(hovered.polygon);
    const top = viewport.normalizedToClient({ x: (b.minX + b.maxX) / 2, y: b.minY });
    const bottom = viewport.normalizedToClient({ x: (b.minX + b.maxX) / 2, y: b.maxY });
    if (top && bottom) anchor = { x: top.x, top: top.y, bottom: bottom.y };
  }

  // Counted from the flats/plots on screen, so the summary and legend always match the map.
  const counts = useMemo(() => countByStatus(visible), [visible]);

  const find = (id) => {
    const unit = byId[id];
    if (!unit) return;
    if (unit.polygon?.length) viewport.focusBounds(getBounds(unit.polygon));
    openDetails(id);
  };

  const changeFloor = (id) => {
    setHover(null);
    setDetailsId(null);
    setFloorId(id);
  };

  return (
    <div ref={setRoot} data-map-viewer className={`pm-root flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 ${className} ${full ? '!rounded-none !border-0' : ''}`}>
      {isApartment && mapFloors.length > 0 && (
        <div className="flex-none space-y-2.5 border-b border-slate-200 px-4 py-3">
          <FloorSelector floors={mapFloors} activeId={floorId} onChange={changeFloor} />
          {activeFloor && showStatus && <StatusStats title={activeFloor.floorName} counts={counts} />}
        </div>
      )}

      <div className={`relative ${full ? 'min-h-0 flex-1' : heightClass}`}>
        {imageUrl ? (
          <PolygonCanvas
            viewport={viewport}
            imageUrl={imageUrl}
            onTap={handleTap}
            onHover={handleHover}
            onLeave={() => !hover?.touch && setHover(null)}
            overlay={
              <>
                <div className="pointer-events-auto absolute top-3 flex flex-col gap-1.5" style={{ right: detailsProperty && !narrow ? '23.5rem' : '0.75rem' }}>
                  {[
                    { icon: Plus, label: 'Zoom in', onClick: viewport.zoomIn },
                    { icon: Minus, label: 'Zoom out', onClick: viewport.zoomOut },
                    { icon: Maximize, label: 'Fit map', onClick: viewport.fit },
                    canFill && { icon: full ? Shrink : Expand, label: full ? 'Leave full screen' : 'Full screen', onClick: toggleFull },
                  ].filter(Boolean).map(({ icon: Icon, label, onClick }) => (
                    <button
                      key={label}
                      type="button"
                      aria-label={label}
                      title={label}
                      onClick={onClick}
                      className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-md transition-colors hover:bg-pm-50 hover:text-pm-600"
                    >
                      <Icon size={16} />
                    </button>
                  ))}
                </div>
                <div
                  className={`absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-slate-900/85 px-3 py-1.5 text-xs text-white transition-opacity ${
                    showHint ? 'opacity-100' : 'opacity-0'
                  }`}
                >
                  Hold Ctrl and scroll to zoom
                </div>
              </>
            }
          >
            {({ width, height, scale }) => (
              <PolygonLayer
                properties={visible}
                width={width}
                height={height}
                scale={scale}
                hoveredId={hover?.id}
                selectedId={detailsId}
                onlyStatus={onlyStatus}
                hideIdle={project.mapStyle === 'HOVER'}
                // Flats are always filled with their status color (unless the project is
                // "hover only"); land layouts keep the clean number-only look.
                labelsOnly={!isApartment}
              />
            )}
          </PolygonCanvas>
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-slate-500">No map image available yet.</div>
        )}

        {detailsProperty && (
          <PropertyDetails
            key={detailsId}
            property={detailsProperty}
            project={project}
            floors={floors}
            narrow={narrow}
            onClose={() => setDetailsId(null)}
            showPrice={showPrice}
            showStatus={showStatus}
            fullPageHref={detailsHref ? detailsHref(detailsProperty) : undefined}
          />
        )}
      </div>

      <div className="flex flex-none flex-wrap items-center gap-2 border-t border-slate-200 px-3 py-2.5 text-xs text-slate-600">
        {showStatus && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Availability legend. Press one to highlight it.">
            {STATUS_KEYS.map((key) => (
              <button key={key} type="button" data-legend={key} aria-pressed={onlyStatus === key} onClick={() => setOnlyStatus(onlyStatus === key ? null : key)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 font-medium transition-colors ${
                        onlyStatus === key ? 'border-slate-500 bg-slate-100 text-slate-900' : 'border-slate-200 hover:bg-slate-50'}`}>
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: statusConfig[key].color }} />
                {statusConfig[key].label} <span className="tabular-nums text-slate-500">{counts[key]}</span>
              </button>
            ))}
          </div>
        )}
        {showDetails && findable.length > 0 && (
          <select className="pm-input ml-auto w-auto max-w-full py-1.5 text-xs" aria-label={`Find a ${isApartment ? 'flat' : 'plot'}`} value="" onChange={(e) => find(e.target.value)}>
            <option value="">Find a {isApartment ? 'flat' : 'plot'}…</option>
            {findable.map((p) => <option key={p._id} value={p._id}>{propertyTitle(p)}{showStatus ? ` — ${statusConfig[p.status]?.label || ''}` : ''}</option>)}
          </select>
        )}
      </div>

      {hovered && anchor && hovered._id !== detailsId && (
        <PropertyPopup
          property={hovered}
          anchor={anchor}
          touch={hover.touch}
          onViewDetails={() => openDetails(hovered._id)}
          showPrice={showPrice}
          showStatus={showStatus}
          showDetails={showDetails}
          container={viewport.getElement()}
          portal={full ? root : null}
        />
      )}
    </div>
  );
}
