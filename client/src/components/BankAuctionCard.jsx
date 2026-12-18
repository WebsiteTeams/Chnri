import { Link } from 'react-router-dom';
import { money } from '../utils/format.js';
import { AUCTION_STATUS, CATEGORY_LABEL, POSSESSION_LABEL, dateTime, timeLeftLabel } from '../utils/bankAuction.js';
import { MapPin, Calendar, Building, Key, Clock, Camera, ArrowRight } from './Icons.jsx';

const FALLBACK = 'https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&w=800&q=80';

/** One auction property on the public list. The whole card is one link; the status is stated in words as well as colour. */
export default function BankAuctionCard({ item: p }) {
  const [statusLabel, statusClass] = AUCTION_STATUS[p.auctionStatus] || ['', 'badge-outline'];
  const left = timeLeftLabel(p.auctionStartAt, p.auctionStatus);
  const href = `/bank-auction-properties/${p.slug}`;
  return (
    <article className={`ba-card card card-hover ba-is-${String(p.auctionStatus).toLowerCase()}`}>
      <div className="ba-card-media">
        <img src={p.coverImage || FALLBACK} alt={p.title} loading="lazy" decoding="async" onError={(e) => { e.currentTarget.src = FALLBACK; }} />
        <div className="ba-card-tags">
          <span className={`badge ${statusClass}`}>{statusLabel}</span>
          {p.category && <span className="badge badge-navy">{CATEGORY_LABEL[p.category] || p.category}</span>}
        </div>
        {left && <span className="ba-card-left"><Clock /> {left}</span>}
        {p.imageCount > 1 && <span className="ba-card-photos"><Camera /> {p.imageCount}</span>}
      </div>
      <div className="ba-card-body">
        <div className="ba-card-bank"><Building /> <span>{p.bankName || 'Bank'}</span></div>
        <h3 className="clamp-2"><Link to={href} className="ba-card-link">{p.title}</Link></h3>
        <div className="ba-card-loc"><MapPin /> <span>{[p.locality, p.city, p.state].filter(Boolean).join(', ')}</span></div>
        <dl className="ba-card-price">
          <div>
            <dt>Reserve price</dt>
            <dd className="ba-card-amount">{p.reservePrice ? money(p.reservePrice) : 'Not stated'}</dd>
          </div>
          <div>
            <dt>EMD</dt>
            <dd>{p.emdAmount ? money(p.emdAmount) : 'Not stated'}</dd>
          </div>
        </dl>
        <dl className="ba-card-meta">
          <div><dt><Calendar /> Auction</dt><dd>{dateTime(p.auctionStartAt)}</dd></div>
          <div><dt><Key /> Possession</dt><dd>{POSSESSION_LABEL[p.possessionStatus] || 'Not specified'}</dd></div>
        </dl>
        <Link to={href} className="btn btn-outline btn-sm btn-block ba-card-btn">View details <ArrowRight /></Link>
      </div>
    </article>
  );
}
