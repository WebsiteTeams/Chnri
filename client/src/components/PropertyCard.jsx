import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { priceLabel, area, rupees, timeAgo, PURPOSE_LABEL, TYPE_LABEL, ROLE_LABEL } from '../utils/format.js';
import { COMPARE_LIMIT, readCompare, subscribeCompare, toggleCompare } from '../utils/compare.js';
import { MapPin, Bed, Bath, Ruler, Heart, Shield, Cube, Camera, Star, ChevronLeft, ChevronRight, ArrowRight, Layers, Award } from './Icons.jsx';
import { Avatar } from './ui.jsx';

const FALLBACK = 'https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&w=800&q=80';

/** A listing in a grid or list. The title link covers the card; the buttons
 *  sit above it, so each does only its own thing. */
export default function PropertyCard({ property: p, layout = 'grid', showFav = true }) {
  const { isAuthed } = useAuth();
  const toast = useToast();
  const [fav, setFav] = useState(!!p.is_favorite);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState(0);
  const [compared, setCompared] = useState(() => readCompare().some((x) => x.id === p.id));
  useEffect(() => setFav(!!p.is_favorite), [p.is_favorite]);
  useEffect(() => subscribeCompare((list) => setCompared(list.some((x) => x.id === p.id))), [p.id]);

  const price = priceLabel(p.purpose, p.price);
  const to = `/property/${p.slug || p.id}`;
  const photos = p.photos?.length ? p.photos : [p.cover_image || FALLBACK];
  const total = p.photo_count || photos.length;
  const rate = p.pricing?.rate_per_unit;
  const size = p.built_up_area || p.specs?.plot_area || p.specs?.total_area;
  const step = (by) => setPhoto((i) => (i + by + photos.length) % photos.length);

  async function toggleFav() {
    if (!isAuthed) { toast.info('Please login to shortlist this property'); return; }
    setBusy(true);
    try {
      const { data } = await api.post(`/properties/${p.id}/favorite`);
      setFav(data.is_favorite);
      toast.success(data.is_favorite ? 'Added to your shortlist' : 'Removed from shortlist');
    } catch {
      toast.error('Could not update your shortlist');
    } finally {
      setBusy(false);
    }
  }

  function compare() {
    const { full } = toggleCompare(p);
    if (full) toast.info(`You can compare up to ${COMPARE_LIMIT} properties`);
  }

  return (
    <article className={`pcard card card-hover ${layout === 'list' ? 'hz' : ''}`}>
      <div className="pcard-media">
        <img key={photos[photo]} src={photos[photo] || FALLBACK} alt={`${p.title}, photo ${photo + 1}`} loading="lazy" decoding="async"
             onError={(e) => { e.currentTarget.src = FALLBACK; }} />
        <div className="pcard-tags">
          <span className="badge badge-gold">{PURPOSE_LABEL[p.purpose] || p.purpose}</span>
          {!!p.is_elite && <span className="badge badge-navy"><Award /> Elite</span>}
          {!!p.is_featured && <span className="badge badge-navy"><Star /> Featured</span>}
          {!!p.is_verified && p.status !== 'pending' && <span className="badge badge-green"><Shield /> Verified</span>}
          {p.tour_url && <span className="badge badge-navy"><Cube /> 3D</span>}
          {p.status === 'sold' && <span className="badge badge-red">Sold</span>}
          {p.status === 'rented' && <span className="badge badge-red">Rented</span>}
        </div>
        {showFav && (
          <button type="button" className={`pcard-fav ${fav ? 'on' : ''}`} onClick={toggleFav} disabled={busy} aria-pressed={fav}
                  aria-label={fav ? `Remove ${p.title} from shortlist` : `Add ${p.title} to shortlist`}>
            <Heart />
          </button>
        )}
        {photos.length > 1 && (
          <>
            <button type="button" className="pcard-nav prev" onClick={() => step(-1)} aria-label="Previous photo"><ChevronLeft /></button>
            <button type="button" className="pcard-nav next" onClick={() => step(1)} aria-label="Next photo"><ChevronRight /></button>
          </>
        )}
        <span className="pcard-count"><Camera /> {photos.length > 1 ? `${photo + 1}/${total}` : total}</span>
        <div className="pcard-price">
          {price.main} {price.suffix && <small>{price.suffix}</small>}
          {rate ? <small className="rate">{rupees(rate)} / {p.area_unit}</small> : null}
        </div>
      </div>

      <div className="pcard-body">
        <h3><Link to={to} className="pcard-link">{p.title}</Link></h3>
        <div className="pcard-loc"><MapPin /> {p.locality}, {p.city}</div>

        <div className="pcard-specs">
          {p.property_type && <div><Layers /> {TYPE_LABEL[p.property_type] || p.property_type}</div>}
          {p.bhk ? <div><Bed /> {p.bhk} BHK</div> : null}
          {p.bathrooms ? <div><Bath /> {p.bathrooms} Bath</div> : null}
          {size ? <div><Ruler /> {area(size, p.area_unit)}</div> : null}
        </div>

        <div className="pcard-foot">
          <Avatar src={p.owner_avatar} name={p.owner_name} />
          <div style={{ minWidth: 0 }}>
            <div className="nm clamp-1">{p.owner_company || p.owner_name}</div>
            <div className="rl">{ROLE_LABEL[p.owner_role] || p.owner_role}{p.created_at ? ` · ${timeAgo(p.created_at)}` : ''}</div>
          </div>
        </div>
        <div className="pcard-actions">
          <button type="button" className={`btn btn-xs btn-outline ${compared ? 'on' : ''}`} aria-pressed={compared} onClick={compare}>
            {compared ? 'Comparing ✓' : 'Compare'}
          </button>
          <Link to={to} className="btn btn-xs btn-dark" aria-label={`View details of ${p.title}`}>View details <ArrowRight /></Link>
        </div>
      </div>
    </article>
  );
}
