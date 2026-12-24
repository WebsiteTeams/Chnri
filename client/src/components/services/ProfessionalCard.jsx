import { Link } from 'react-router-dom';
import { Shield, MapPin, Briefcase, Star, Layers } from '../Icons.jsx';
import { Avatar } from '../ui.jsx';
import { consultationLine, ratingText } from '../../utils/servicesPlatform.js';

/** A professional in the discovery grid. Links to their own portfolio, never to a generic detail page. */
export default function ProfessionalCard({ p }) {
  const rating = ratingText(p.rating);
  const cats = (p.categories || []).map((c) => c.label).join(' · ');
  return (
    <Link to={`/professionals/${p.slug}`} className="pro-card">
      <div className="cover" style={p.cover_image ? { backgroundImage: `url(${p.cover_image})` } : undefined} />
      <div className="body">
        <div className="ph">
          {p.photo ? <img src={p.photo} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} loading="lazy" /> : <Avatar name={p.display_name} />}
        </div>
        <h3>
          {p.display_name}
          {p.verified && <span className="pro-vbadge" title="Verified professional"><Shield width={18} height={18} /></span>}
        </h3>
        <div className="des">{p.designation || cats}</div>
        {p.headline && <div className="small" style={{ color: 'var(--ink)' }}>{p.headline}</div>}
        <div className="meta">
          {p.cities?.length > 0 && <span><MapPin width={14} height={14} /> {p.cities.slice(0, 2).join(', ')}{p.cities.length > 2 ? ` +${p.cities.length - 2}` : ''}</span>}
          {p.experience_years > 0 && <span><Briefcase width={14} height={14} /> {p.experience_years} yrs</span>}
          {p.project_count > 0 && <span><Layers width={14} height={14} /> {p.project_count} project{p.project_count === 1 ? '' : 's'}</span>}
          {rating && <span><Star width={14} height={14} style={{ color: '#e0a526' }} /> {rating.score} ({rating.count.split(' ')[0]})</span>}
        </div>
        {p.expertise?.length > 0 && (
          <div className="tags">{p.expertise.slice(0, 3).map((x) => <span key={x} className="tag">{x}</span>)}</div>
        )}
        <div className="foot"><span>{consultationLine(p)}</span><span style={{ color: 'var(--svc-gold)' }}>View profile →</span></div>
      </div>
    </Link>
  );
}
