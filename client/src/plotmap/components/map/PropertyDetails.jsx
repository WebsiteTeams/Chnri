import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Mail, Phone, User, X } from 'lucide-react';
import StatusBadge from '../common/StatusBadge';
import { formatArea, formatPrice, propertyTitle } from '../../utils/format';
import { getStatus } from '../../utils/statusConfig';

// Images may be plain URLs (public snapshot) or { url } objects (admin data).
const imageSrc = (image) => (typeof image === 'string' ? image : image?.url);

/**
 * One unit's details, docked inside the map: a side panel where there is room,
 * a bottom sheet on a narrow map. The rest of the map stays usable.
 */
export default function PropertyDetails({ property, project, floors = [], narrow, onClose, showPrice = true, showStatus = true, fullPageHref }) {
  const [activeImage, setActiveImage] = useState(0);
  const closeRef = useRef(null);

  useEffect(() => { closeRef.current?.focus({ preventScroll: true }); }, []);

  const images = (property.images || []).map(imageSrc).filter(Boolean);
  const floor = floors.find((f) => String(f._id) === String(property.floorId));
  const phone = property.contactPhone || project.contactPhone;
  const email = project.contactEmail;
  const subject = encodeURIComponent(`Enquiry: ${propertyTitle(property)} - ${project.name}`);
  const enquiryHref = email ? `mailto:${email}?subject=${subject}` : phone ? `tel:${phone.replace(/[^+\d]/g, '')}` : null;

  const fields = [
    (floor || property.floorName) && ['Floor', floor?.floorName || property.floorName],
    property.flatType && ['Type', property.flatType],
    property.bhk && ['Configuration', property.bhk],
    formatArea(property.area, property.areaUnit) && ['Area', formatArea(property.area, property.areaUnit)],
    property.dimensions && ['Measurements', property.dimensions],
    property.facing && ['Facing', property.facing],
    showPrice && ['Price', formatPrice(property.price, property.priceType)],
    showStatus && ['Availability', getStatus(property.status).label],
  ].filter(Boolean);

  return (
    <aside
      role="dialog"
      aria-modal="false"
      aria-label={`${propertyTitle(property)} details`}
      data-details={narrow ? 'sheet' : 'side'}
      onPointerDown={(e) => e.stopPropagation()}
      className={`absolute z-20 flex flex-col overflow-hidden border-slate-200 bg-white shadow-2xl ${
        narrow ? 'pm-sheet-in inset-x-0 bottom-0 max-h-[78%] rounded-t-2xl border-t' : 'pm-panel-in bottom-3 right-3 top-3 w-[22rem] rounded-2xl border'
      }`}
    >
      <div className="flex flex-none items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div className="min-w-0">
          <h3 className="truncate text-base font-bold text-pm-navy">{propertyTitle(property)}</h3>
          {property.name && <p className="truncate text-sm text-slate-500">{property.name}</p>}
          {showStatus && <div className="mt-1"><StatusBadge status={property.status} /></div>}
        </div>
        <button ref={closeRef} type="button" onClick={onClose} className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200" aria-label="Close details">
          <X size={18} />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {images.length > 0 && (
          <div>
            <img
              key={activeImage}
              src={images[Math.min(activeImage, images.length - 1)]}
              alt={propertyTitle(property)}
              loading="lazy"
              className="pm-enter aspect-[16/10] w-full rounded-xl bg-slate-100 object-cover"
            />
            {images.length > 1 && (
              <div className="mt-2 flex gap-2 overflow-x-auto">
                {images.map((src, index) => (
                  <button
                    key={src}
                    type="button"
                    aria-label={`Photo ${index + 1}`}
                    onClick={() => setActiveImage(index)}
                    className={`h-12 w-16 flex-none overflow-hidden rounded-lg border-2 ${index === activeImage ? 'border-pm-600' : 'border-transparent opacity-70'}`}
                  >
                    <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <dl className="grid grid-cols-2 gap-2">
          {fields.map(([label, value]) => (
            <div key={label} className="rounded-xl bg-slate-50 px-3 py-2">
              <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</dt>
              <dd className="mt-0.5 text-sm font-semibold text-slate-900">{value}</dd>
            </div>
          ))}
        </dl>

        {property.description && <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">{property.description}</p>}

        {(property.contactName || phone || email) && (
          <div className="space-y-1.5 rounded-xl border border-slate-200 p-3 text-sm">
            <p className="font-semibold text-slate-900">Contact</p>
            {property.contactName && <p className="flex items-center gap-2 text-slate-600"><User size={14} /> {property.contactName}</p>}
            {phone && <p className="flex items-center gap-2 text-slate-600"><Phone size={14} /> {phone}</p>}
            {email && <p className="flex items-center gap-2 break-all text-slate-600"><Mail size={14} /> {email}</p>}
          </div>
        )}

        {fullPageHref && (
          <Link to={fullPageHref} className="inline-flex items-center gap-1 text-sm font-semibold text-pm-600 hover:underline">
            View full details <ArrowRight size={14} />
          </Link>
        )}
      </div>

      {enquiryHref && (
        <div className="flex flex-none gap-2 border-t border-slate-100 p-3">
          <a href={enquiryHref} className="pm-btn-primary flex-1 py-2.5"><Mail size={16} /> Enquire now</a>
          {phone && <a href={`tel:${phone.replace(/[^+\d]/g, '')}`} className="pm-btn-secondary flex-1 py-2.5"><Phone size={16} /> Call</a>}
        </div>
      )}
    </aside>
  );
}
