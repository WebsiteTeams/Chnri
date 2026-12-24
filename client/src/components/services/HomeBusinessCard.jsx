import { Link } from 'react-router-dom';
import { MapPin, Shield, Star, Wrench } from '../Icons.jsx';
import { fromLabel } from '../../utils/homeServices.js';
import { ratingText } from '../../utils/servicesPlatform.js';

/** A home service business in the discovery grid. */
export default function HomeBusinessCard({ b }) {
  const rating = ratingText(b.rating);
  return (
    <Link to={`/services/home/${b.slug}`} className="hs-card">
      <div className="cover" style={b.cover_image ? { backgroundImage: `url(${b.cover_image})` } : undefined}>
        {!b.cover_image && <Wrench width={34} height={34} />}
      </div>
      <div className="body">
        <div className="row" style={{ gap: 10, alignItems: 'center' }}>
          {b.logo && <img className="logo" src={b.logo} alt="" loading="lazy" />}
          <h3>{b.business_name}{b.verified && <span className="pro-vbadge" title="Verified"><Shield width={16} height={16} /></span>}</h3>
        </div>
        {b.tagline && <p className="small muted clamp-2">{b.tagline}</p>}
        <div className="tags">{b.categories.slice(0, 3).map((c) => <span key={c.key} className="tag">{c.label}</span>)}</div>
        <div className="meta">
          {b.cities?.length > 0 && <span><MapPin width={14} height={14} /> {b.cities.join(', ')}</span>}
          {rating && <span><Star width={14} height={14} style={{ color: '#e0a526' }} /> {rating.score} ({rating.count.split(' ')[0]})</span>}
          {b.completed_count > 0 && <span>{b.completed_count} jobs done</span>}
        </div>
        <div className="foot">
          <span>{fromLabel(b.starting_price)}</span>
          {b.accepting_bookings ? <span className="hs-go">Book now →</span> : <span className="muted">Not taking bookings</span>}
        </div>
      </div>
    </Link>
  );
}
