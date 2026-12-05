import { useState } from 'react';
import { Link } from 'react-router-dom';
import { rupees } from '../utils/format.js';
import { safeUrl } from '../utils/safeUrl.js';
import { Avatar } from './ui.jsx';
import { Shield, MapPin, ArrowRight, Wrench } from './Icons.jsx';

/** A listing in search results; it opens the listing's microsite. */
export default function ServiceCard({ service: s }) {
  const [broken, setBroken] = useState(false);
  const cover = safeUrl(s.cover_image);
  const business = s.provider_company || s.provider_name;
  return (
    <Link to={`/service/${s.slug || s.id}`} className="scard card card-hover">
      <div className="scard-media">
        {cover && !broken
          ? <img src={cover} alt={s.title} loading="lazy" onError={() => setBroken(true)} />
          : <span className="scard-blank" aria-hidden="true"><Wrench /></span>}
        <span className="badge badge-navy scard-cat">{s.category}</span>
      </div>
      <div className="scard-body">
        <h3>{s.title}</h3>
        <p className="d">{s.tagline || s.description}</p>

        <div className="row" style={{ gap: 8 }}>
          <Avatar src={s.provider_avatar} name={business} className="" style={{ width: 30, height: 30 }} />
          <div style={{ minWidth: 0 }}>
            <div className="tiny strong">{business}</div>
            {s.provider_verified
              ? <div className="tiny scard-ok" title="RNI reviewed this provider's identity documents"><Shield /> Verified provider</div>
              : s.provider_experience > 0 && <div className="tiny muted">{s.provider_experience} yrs experience</div>}
          </div>
        </div>

        <div className="scard-foot">
          <div>
            <div className="tiny muted">{s.price_from > 0 ? 'Starting from' : 'Price'}</div>
            <div className="strong gold">{s.price_from > 0 ? rupees(s.price_from) : 'On request'}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            {s.city && <div className="tiny muted scard-city"><MapPin /> {s.city}</div>}
            <div className="tiny strong scard-city">View <ArrowRight /></div>
          </div>
        </div>
      </div>
    </Link>
  );
}
