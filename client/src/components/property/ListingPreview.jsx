import { area, priceLabel, PURPOSE_LABEL, TYPE_LABEL } from '../../utils/format.js';
import { NO_ROOMS, listingStrength } from '../../utils/propertyForm.js';
import { MapPin, Camera, Bed, Bath, Ruler, ArrowRight, CheckCircle } from '../Icons.jsx';

/** The card buyers will see, built as the form is filled, and what would make
 *  it better. Only public details appear here. */
export default function ListingPreview({ form: f, editing, documents, onJump }) {
  const { percent, todo } = listingStrength(f, { editing, documents });
  const cover = f.cover_image || f.images[0]?.url;
  const price = Number(f.price) > 0 ? priceLabel(f.purpose, Number(f.price)) : null;
  const size = f.built_up_area || f.specs.plot_area || f.specs.total_area;
  const rooms = !NO_ROOMS.includes(f.property_type);

  return (
    <aside className="form-aside" aria-label="Listing preview">
      <div className="card preview-card">
        <div className="preview-media">
          {cover ? <img src={cover} alt="" /> : <span><Camera /> Your cover photo appears here</span>}
          <span className="badge badge-gold">{PURPOSE_LABEL[f.purpose]}</span>
        </div>
        <div className="preview-body">
          <div className="preview-price">{price ? <>{price.main} <small>{price.suffix}</small></> : <small>Price not entered</small>}</div>
          <h4 className="clamp-2">{f.title.trim() || `Your ${TYPE_LABEL[f.property_type].toLowerCase()} title`}</h4>
          <p className="tiny muted"><MapPin /> {[f.locality, f.city].filter(Boolean).join(', ')}</p>
          <div className="preview-specs">
            {rooms && f.bhk ? <span><Bed /> {f.bhk} BHK</span> : null}
            {rooms && f.bathrooms ? <span><Bath /> {f.bathrooms}</span> : null}
            {Number(size) > 0 ? <span><Ruler /> {area(size, f.area_unit)}</span> : null}
            {f.images.length > 0 && <span><Camera /> {f.images.length}</span>}
          </div>
        </div>
      </div>

      <div className="card strength">
        <div className="strength-head">
          <div className="ring" style={{ '--p': percent }} role="img" aria-label={`Listing ${percent}% complete`}><b>{percent}%</b></div>
          <div>
            <h4>Listing completeness</h4>
            <p className="tiny muted">{percent >= 90 ? 'Looking thorough.' : percent >= 60 ? 'Good. A few details to go.' : 'More detail helps buyers decide.'}</p>
          </div>
        </div>
        {todo.length === 0 ? <p className="small strength-done"><CheckCircle /> Everything suggested is filled in.</p> : (
          <ul>
            {todo.slice(0, 4).map((t) => (
              <li key={t.label}><button type="button" onClick={() => onJump(t.step)}>{t.label} <ArrowRight /></button></li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
