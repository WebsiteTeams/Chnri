import { Link } from 'react-router-dom';
import { money } from '../utils/format.js';
import { AUCTION_STATUS, CATEGORY_LABEL, POSSESSION_LABEL, dateTime } from '../utils/bankAuction.js';
import { MapPin, Calendar, Building } from './Icons.jsx';

const FALLBACK = 'https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&w=800&q=80';

/** One auction property on the public list. The whole card is one link; the status is stated in words as well as colour. */
export default function BankAuctionCard({ item: p }) {
  const [statusLabel, statusClass] = AUCTION_STATUS[p.auctionStatus] || ['', 'badge-outline'];
  return (
    <article className="ba-card card card-hover">
      <div className="ba-card-media">
        <img src={p.coverImage || FALLBACK} alt={p.title} loading="lazy" decoding="async" onError={(e) => { e.currentTarget.src = FALLBACK; }} />
        <div className="pcard-tags">
          <span className={`badge ${statusClass}`}>{statusLabel}</span>
          {p.category && <span className="badge badge-navy">{CATEGORY_LABEL[p.category] || p.category}</span>}
        </div>
      </div>
      <div className="ba-card-body">
        <div className="tiny muted row" style={{ gap: 6 }}><Building style={{ width: 13, height: 13 }} /> {p.bankName || 'Bank'}</div>
        <h3 className="clamp-2"><Link to={`/bank-auction-properties/${p.slug}`} className="ba-card-link">{p.title}</Link></h3>
        <div className="loc row" style={{ gap: 6 }}><MapPin style={{ width: 14, height: 14 }} /> {[p.locality, p.city, p.state].filter(Boolean).join(', ')}</div>
        <dl className="ba-facts">
          <div><dt>Reserve price</dt><dd className="gold">{p.reservePrice ? money(p.reservePrice) : 'Not stated'}</dd></div>
          <div><dt>EMD</dt><dd>{p.emdAmount ? money(p.emdAmount) : 'Not stated'}</dd></div>
          <div><dt>Auction</dt><dd><Calendar style={{ width: 13, height: 13, verticalAlign: -2 }} /> {dateTime(p.auctionStartAt)}</dd></div>
          <div><dt>Possession</dt><dd>{POSSESSION_LABEL[p.possessionStatus] || 'Not specified'}</dd></div>
        </dl>
        <Link to={`/bank-auction-properties/${p.slug}`} className="btn btn-dark btn-sm btn-block">View details</Link>
      </div>
    </article>
  );
}
