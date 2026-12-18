import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight } from 'lucide-react';
import StatusBadge from '../common/StatusBadge';
import { formatArea, formatPrice, propertyTitle } from '../../utils/format';

const MARGIN = 8;
const GAP = 10;

/**
 * Hover card that sits above the hovered polygon (or below if there is no room)
 * and never leaves the browser window.
 * anchor: { x, top, bottom } in viewport (client) pixels.
 */
export default function PropertyPopup({ property, anchor, touch, onViewDetails, showPrice = true, showStatus = true, showDetails = true, container, portal }) {
  const ref = useRef(null);
  const doc = container?.ownerDocument || document;
  const win = doc.defaultView || window;
  const [position, setPosition] = useState({ left: -9999, top: -9999 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchor) return;
    const { offsetWidth: w, offsetHeight: h } = el;
    let top = anchor.top - h - GAP;
    if (top < MARGIN) top = anchor.bottom + GAP;
    if (top + h > win.innerHeight - MARGIN) top = Math.max(MARGIN, win.innerHeight - h - MARGIN);
    const left = Math.min(Math.max(anchor.x - w / 2, MARGIN), win.innerWidth - w - MARGIN);
    setPosition({ left, top });
  }, [anchor?.x, anchor?.top, anchor?.bottom, property?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!property || !anchor) return null;

  // A flat's mapping carries its own floor name, so the card can say which floor it is on.
  const details = [property.floorName, property.bhk, formatArea(property.area, property.areaUnit), property.dimensions, property.facing && `${property.facing} Facing`].filter(Boolean);

  const hasPrice = showPrice && property.price != null && property.price !== '';
  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      className={`pm-root fixed z-[110] w-64 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xl ring-1 ring-black/5 ${touch ? '' : 'pointer-events-none'}`}
      style={{ left: position.left, top: position.top }}
    >
      <div className="h-1 bg-gradient-to-r from-pm-500 to-pm-700" />
      <div className="p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h4 className="truncate text-base font-bold leading-tight text-slate-900">{propertyTitle(property)}</h4>
            {property.name && <p className="mt-0.5 truncate text-xs text-slate-500">{property.name}</p>}
          </div>
          {showStatus && <div className="shrink-0"><StatusBadge status={property.status} /></div>}
        </div>

        {details.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {details.map((line) => (
              <span key={line} className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700">{line}</span>
            ))}
          </div>
        )}

        {hasPrice && (
          <div className="mt-3 flex items-baseline justify-between border-t border-slate-100 pt-3">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Price</span>
            <span className="text-lg font-extrabold text-slate-900">{formatPrice(property.price, property.priceType, { short: true })}</span>
          </div>
        )}

        {showDetails && (touch ? (
          <button type="button" className="pm-btn-primary mt-3 w-full" onClick={onViewDetails}>
            View details <ArrowRight size={14} />
          </button>
        ) : (
          <p className="mt-3 flex items-center gap-1 text-xs font-semibold text-pm-600">
            Click for details <ArrowRight size={12} />
          </p>
        ))}
      </div>
    </div>,
    portal || doc.body
  );
}
