// A bank auction property's own website, laid out like an auction "lot sheet":
// a cover with one card holding the price, the countdown and the main action;
// a strip that follows you down the page; the dates as a timeline that shows
// where the auction stands; the facts in sections; a short guide on what to do
// before bidding; the enquiry form; and a layout made for printing.
// It shows only what the listing has. Nothing here is invented: a missing fact
// says "Not disclosed" or "Not stated".
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api, { apiBase, errMsg } from '../api/client.js';
import EnquiryForm from '../components/EnquiryForm.jsx';
import Lightbox from '../components/property/Lightbox.jsx';
import Logo from '../components/Logo.jsx';
import { LoadError, PageLoader } from '../components/ui.jsx';
import { useSeo } from '../service-site/useSeo.js';
import {
  AUCTION_STATUS, AUCTION_TYPE_LABEL, CATEGORY_LABEL, DISCLAIMER, DISCLOSURE_LABEL, POSSESSION_LABEL, SPEC_LABEL, dateTime, dayOnly, officialLink,
} from '../utils/bankAuction.js';
import { money } from '../utils/format.js';
import {
  MapPin, Building, Calendar, Document, Shield, ArrowRight, Info, Menu, X, Clock, Check, CheckCircle, Bed, Bath, Ruler, Car, Expand, Send, Award, Eye, Key,
} from '../components/Icons.jsx';
import Countdown from './Countdown.jsx';
import { stepsOf, valuationInsight } from './lot.js';
import './auction-site.css';

const FALLBACK = 'https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&w=1600&q=80';
const LISTED_BY = { BANK_OFFICIAL: 'Bank official', PROPERTY_OWNER: 'Property owner', AGENT: 'Agent', BROKER: 'Broker' };
const unknown = (v, text = 'Not disclosed') => (v === null || v === undefined || v === '' ? <span className="muted">{text}</span> : v);
const SECTIONS = ['overview', 'auction', 'financials', 'property', 'legal', 'documents', 'guide', 'enquire'];

/** /bank-auction-properties/:slug */
export default function AuctionSite() {
  const { slug } = useParams();
  const [p, setP] = useState(null);
  const [offset, setOffset] = useState(0); // the server's clock minus this device's
  const [error, setError] = useState('');
  const [missing, setMissing] = useState(false);
  const [lightbox, setLightbox] = useState(null);
  const [menu, setMenu] = useState(false);
  const [active, setActive] = useState('overview');
  const [pastHero, setPastHero] = useState(false);
  const [copied, setCopied] = useState(false);
  const heroRef = useRef(null);

  const load = useCallback((quiet = false) => {
    if (!quiet) { setP(null); setError(''); setMissing(false); }
    api.get(`/public/bank-auctions/${slug}`).then((r) => {
      setP(r.data.data);
      if (r.data.serverTime) setOffset(new Date(r.data.serverTime).getTime() - Date.now());
    }).catch((e) => { if (e.response?.status === 404) setMissing(true); else if (!quiet) setError(errMsg(e)); });
  }, [slug]);
  useEffect(() => { load(); }, [load]);
  const reload = useCallback(() => load(true), [load]);

  useSeo(p ? {
    title: `${p.title} | Bank Auction Property | RNI Real Estate`,
    description: `${p.title}${p.bankName ? `, auctioned by ${p.bankName}` : ''}${p.city ? ` in ${p.city}` : ''}. Reserve price ${p.financial.reservePrice ? money(p.financial.reservePrice) : 'not stated'}. See the auction details and how to enquire.`.slice(0, 300),
    canonical: `${window.location.origin}/bank-auction-properties/${p.slug}`,
    image: p.coverImage || undefined,
    jsonLd: { '@context': 'https://schema.org', '@type': 'WebPage', name: p.title, description: `Bank auction property listing from ${p.bankName || 'a bank'}`, url: `${window.location.origin}/bank-auction-properties/${p.slug}` },
  } : null, { noindex: missing });

  // which section is on screen, and whether the cover has scrolled away
  useEffect(() => {
    if (!p) return undefined;
    const seen = new Map();
    const obs = new IntersectionObserver((entries) => {
      entries.forEach((e) => seen.set(e.target.id, e.isIntersecting ? e.intersectionRatio : 0));
      const best = [...seen.entries()].sort((a, b) => b[1] - a[1])[0];
      if (best && best[1] > 0) setActive(best[0]);
    }, { rootMargin: '-90px 0px -45% 0px', threshold: [0, 0.2, 0.5] });
    SECTIONS.map((id) => document.getElementById(id)).filter(Boolean).forEach((el) => obs.observe(el));
    const hero = new IntersectionObserver(([e]) => setPastHero(!e.isIntersecting), { rootMargin: '-70px 0px 0px 0px' });
    if (heroRef.current) hero.observe(heroRef.current);
    return () => { obs.disconnect(); hero.disconnect(); };
  }, [p]);

  const go = (id) => (e) => {
    e.preventDefault(); setMenu(false);
    document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  };
  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) { await navigator.share({ title: p.title, url }); return; }
      await navigator.clipboard.writeText(url);
      setCopied(true); setTimeout(() => setCopied(false), 2200);
    } catch { /* the person closed the share sheet */ }
  };

  if (missing) {
    return (
      <div className="au-site">
        <SiteHeader />
        <div className="au-wrap au-missing">
          <h1>This auction property is not available</h1>
          <p className="muted mt-2">It may have been removed, or it is not published. Browse the other bank auction properties.</p>
          <Link to="/bank-auction-properties" className="btn btn-primary mt-3">Bank Auction Properties <ArrowRight /></Link>
        </div>
      </div>
    );
  }
  if (error) return <div className="au-site"><SiteHeader /><div className="au-wrap" style={{ padding: '60px 0' }}><LoadError message={error} onRetry={load} /></div></div>;
  if (!p) return <PageLoader label="Loading the auction property…" />;

  const [statusLabel, statusClass] = AUCTION_STATUS[p.auctionStatus] || ['', 'badge-outline'];
  const images = p.images?.length ? p.images : [FALLBACK];
  // the bank's own website is offered only on a bank official's listing; everyone else's listing is reached through an enquiry
  const byBank = p.listedBy === 'BANK_OFFICIAL';
  const link = byBank ? officialLink(p.officialAuctionUrl) : null;
  const over = ['COMPLETED', 'EXPIRED', 'CANCELLED'].includes(p.auctionStatus);
  const a = p.auction; const f = p.financial; const g = p.legal;
  const map = p.latitude != null && p.longitude != null ? `https://www.google.com/maps?q=${p.latitude},${p.longitude}` : (p.fullAddress ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([p.fullAddress, p.city, p.state].filter(Boolean).join(', '))}` : null);
  const place = [p.locality, p.city, p.state].filter(Boolean).join(', ');
  const countdownSource = { auctionStatus: p.auctionStatus, startAt: a.startAt, endAt: a.endAt };
  const now = Date.now() + offset;
  const steps = stepsOf(a, now);
  const insight = valuationInsight(f);
  const lister = (LISTED_BY[p.listedBy] || 'lister').toLowerCase();
  const tiles = [
    p.bedrooms != null && [Bed, p.bedrooms, p.bedrooms === 1 ? 'Bedroom' : 'Bedrooms'],
    p.bathrooms != null && [Bath, p.bathrooms, p.bathrooms === 1 ? 'Bathroom' : 'Bathrooms'],
    p.parking != null && [Car, p.parking, 'Parking'],
    p.builtUpArea != null && [Ruler, `${p.builtUpArea}`, 'Built-up sq ft'],
    p.landArea != null && [Expand, `${p.landArea}`, `Land area, ${p.landAreaUnit || 'units'}`],
    p.buildingAge != null && [Building, `${p.buildingAge}`, p.buildingAge === 1 ? 'Year old' : 'Years old'],
  ].filter(Boolean);
  const specs = ['builtUpArea', 'buildingAge', 'bedrooms', 'bathrooms', 'parking'].filter((k) => p[k] !== null && p[k] !== undefined);
  const NAV = [['overview', 'Overview'], ['auction', 'Auction'], ['financials', 'Financials'], ['property', 'Property'], ['legal', 'Legal'], ...(p.noticeDocuments?.length ? [['documents', 'Notices']] : []), ['enquire', 'Enquire']];

  return (
    <div className="au-site">
      <header className="au-header">
        <div className="au-wrap au-bar">
          <Logo size={34} />
          <nav className="au-nav" aria-label="Sections">
            {NAV.map(([id, label]) => <a key={id} href={`#${id}`} onClick={go(id)} className={active === id ? 'on' : ''}>{label}</a>)}
          </nav>
          <div className="au-actions">
            <button type="button" className="au-tool" onClick={share}><Send /> <span>{copied ? 'Link copied' : 'Share'}</span></button>
            <button type="button" className="au-tool" onClick={() => window.print()}><Document /> <span>Print</span></button>
            <Link to="/bank-auction-properties" className="au-back">All auctions</Link>
            <button type="button" className="au-burger au-iconbtn" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-label={menu ? 'Close the menu' : 'Open the menu'}>{menu ? <X /> : <Menu />}</button>
          </div>
        </div>
        {menu && (
          <div className="au-menu">
            {NAV.map(([id, label]) => <a key={id} href={`#${id}`} onClick={go(id)}>{label}</a>)}
            <button type="button" onClick={share}>{copied ? 'Link copied' : 'Share this property'}</button>
            <Link to="/bank-auction-properties" onClick={() => setMenu(false)}>All bank auction properties</Link>
          </div>
        )}
      </header>

      {/* a strip that follows the reader once the cover has gone */}
      <div className={`au-strip ${pastHero && !over ? 'show' : ''}`} aria-hidden={!(pastHero && !over)}>
        <div className="au-wrap au-strip-row">
          <strong className="au-strip-title">{p.title}</strong>
          <Countdown listing={countdownSource} offset={offset} compact />
          <span className="au-strip-price">{f.reservePrice ? money(f.reservePrice) : 'Reserve not stated'}</span>
          {link ? <a tabIndex={pastHero ? 0 : -1} className="btn btn-primary btn-sm" href={link} target="_blank" rel="noopener noreferrer">Official website <ArrowRight /></a>
            : <a tabIndex={pastHero ? 0 : -1} className="btn btn-primary btn-sm" href="#enquire-form" onClick={go('enquire-form')}>Enquire now</a>}
        </div>
      </div>

      <section className="au-cover" id="overview" ref={heroRef} style={{ '--au-img': `url("${images[0]}")` }}>
        <div className="au-wrap au-cover-grid">
          <div className="au-cover-copy">
            <p className="au-eyebrow"><span /> Bank auction{p.bankName ? ` · ${p.bankName}` : ''}</p>
            <div className="row wrap" style={{ gap: 8 }}>
              <span className={`badge ${statusClass}`}>{statusLabel}</span>
              {p.category && <span className="badge badge-navy">{CATEGORY_LABEL[p.category]}</span>}
              {a.type && <span className="badge badge-outline au-badge-light">{AUCTION_TYPE_LABEL[a.type]}</span>}
            </div>
            <h1>{p.title}</h1>
            <ul className="au-cover-meta">
              <li><Building /> <span>{p.bankName}{p.branchName ? `, ${p.branchName}` : ''}</span></li>
              <li><MapPin /> <span>{place}</span></li>
              {p.auctionReferenceNumber && <li><Document /> <span>Ref: {p.auctionReferenceNumber}</span></li>}
            </ul>
            <div className="au-cover-trust">
              <span><Award /> Approved by an RNI administrator before publishing</span>
              {byBank && <span><Key /> Submitted by a verified bank official</span>}
            </div>
          </div>

          <aside className="au-lot" aria-label="Lot summary">
            <div className="au-lot-head"><span>LOT SUMMARY</span><span className={`au-pill au-pill-${p.auctionStatus.toLowerCase()}`}>{statusLabel}</span></div>
            <Countdown listing={countdownSource} offset={offset} onElapsed={reload} />
            <div className="au-lot-price">
              <span>Reserve price</span>
              <strong>{f.reservePrice ? money(f.reservePrice) : 'Not stated'}</strong>
            </div>
            <dl className="au-lot-mini">
              <div><dt>EMD</dt><dd>{f.emdAmount ? money(f.emdAmount) : 'Not stated'}</dd></div>
              <div><dt>Bid increment</dt><dd>{f.incrementalBidAmount ? money(f.incrementalBidAmount) : 'Not stated'}</dd></div>
            </dl>
            {!over && (link ? (
              <>
                <a className="btn btn-primary btn-lg btn-block" href={link} target="_blank" rel="noopener noreferrer">Visit Official Auction Website <ArrowRight /></a>
                <a className="au-lot-sub" href="#enquire-form" onClick={go('enquire-form')}>or ask a question</a>
              </>
            ) : (
              <a className="btn btn-primary btn-lg btn-block" href="#enquire-form" onClick={go('enquire-form')}>Enquire about this property <ArrowRight /></a>
            ))}
            {over && <p className="au-lot-over">This auction is no longer open for enquiries.</p>}
          </aside>
        </div>
      </section>

      <div className="au-facts">
        <div className="au-wrap au-facts-row">
          <Fact label="Auction date" value={a.startAt ? dateTime(a.startAt) : 'To be announced'} />
          <Fact label="Possession" value={POSSESSION_LABEL[g.possessionStatus] || 'Not specified'} />
          {p.landArea != null && <Fact label="Land area" value={`${p.landArea} ${p.landAreaUnit || ''}`.trim()} />}
          <Fact label="Listed by" value={LISTED_BY[p.listedBy] || 'RNI member'} />
          <Fact label="Location" value={p.city || place || '—'} />
        </div>
      </div>

      <div className="au-wrap au-body">
        <div className="au-main">
          <div className="ba-gallery au-gallery" aria-label="Property images">
            <button className="ba-gallery-main" onClick={() => setLightbox(0)} aria-label="Open the image gallery">
              <img src={images[0]} alt={p.title} onError={(e) => { e.currentTarget.src = FALLBACK; }} />
              <span className="au-zoom"><Eye /> {images.length > 1 ? `${images.length} photos` : 'View photo'}</span>
            </button>
            {images.slice(1, 5).map((src, i) => (
              <button key={src + i} className="ba-gallery-thumb" onClick={() => setLightbox(i + 1)} aria-label={`Open image ${i + 2}`}>
                <img src={src} alt="" loading="lazy" onError={(e) => { e.currentTarget.src = FALLBACK; }} />
                {i === 3 && images.length > 5 && <span className="ba-more">+{images.length - 5}</span>}
              </button>
            ))}
          </div>

          {p.description && <Block id="about" no="01" title="About this property"><p style={{ whiteSpace: 'pre-line' }}>{p.description}</p></Block>}

          <Block id="auction" no="02" title="Auction information">
            {steps.length > 0 && (
              <ol className="au-steps" aria-label="Auction timeline">
                {steps.map((s) => (
                  <li key={s.key} className={`au-step au-step-${s.state}`} aria-current={s.state === 'now' ? 'step' : undefined}>
                    <span className="au-step-dot">{s.state === 'done' ? <Check /> : null}</span>
                    <span className="au-step-label">{s.label}</span>
                    <b>{s.when}</b>
                    {s.state === 'now' && <em>Next</em>}
                  </li>
                ))}
              </ol>
            )}
            <Rows rows={[
              ['Bank', p.bankName], ['Branch', unknown(p.branchName, 'Not stated')], ['Auction type', AUCTION_TYPE_LABEL[a.type] || '—'],
              ['Reference number', unknown(p.auctionReferenceNumber, '—')], ['Notice published', dayOnly(a.noticeDate)],
              ['Auction date and time', dateTime(a.startAt)], ['Auction ends', a.endAt ? dateTime(a.endAt) : unknown(null, 'Not stated')],
              ['EMD payment deadline', a.emdDeadline ? dayOnly(a.emdDeadline) : unknown(null, 'Not stated')],
              ['Bid submission deadline', a.bidDeadline ? dayOnly(a.bidDeadline) : unknown(null, 'Not stated')],
              ['Property inspection', a.inspectionStart ? `${dayOnly(a.inspectionStart)}${a.inspectionEnd ? ` to ${dayOnly(a.inspectionEnd)}` : ''}` : unknown(null, 'Not stated')],
              ...(a.inspectionContact ? [['Inspection contact', a.inspectionContact]] : []),
              ['Platform', unknown(a.platform, '—')],
            ]} />
          </Block>

          <Block id="financials" no="03" title="Financial information" note="As given in the auction notice.">
            <div className="au-figures">
              <div className="au-figure au-figure-main"><span>Reserve price</span><b>{f.reservePrice ? money(f.reservePrice) : 'Not stated'}</b></div>
              <div className="au-figure"><span>EMD{insight.emdPercent != null ? ` (${insight.emdPercent}% of reserve)` : ''}</span><b>{f.emdAmount ? money(f.emdAmount) : 'Not stated'}</b></div>
              {insight.belowValuation != null && <div className="au-figure au-figure-good"><span>Reserve versus valuation</span><b>{insight.belowValuation}% below</b><i>Stated valuation {money(f.propertyValuation)}</i></div>}
            </div>
            <Rows rows={[
              ['Reserve price', f.reservePrice ? money(f.reservePrice) : unknown(null, 'Not stated')],
              ['EMD amount', f.emdAmount ? money(f.emdAmount) : unknown(null, 'Not stated')],
              ['Incremental bid amount', f.incrementalBidAmount ? money(f.incrementalBidAmount) : unknown(null, 'Not stated')],
              ['Property valuation', f.propertyValuation ? money(f.propertyValuation) : unknown(null, 'Not stated')],
              ['Inspection charges', f.inspectionCharges ? money(f.inspectionCharges) : unknown(null, 'Not stated')],
              ['Other charges', f.otherCharges ? money(f.otherCharges) : unknown(null, 'Not stated')],
            ]} />
          </Block>

          <Block id="property" no="04" title="Property information">
            {tiles.length > 0 && (
              <ul className="au-tiles">
                {tiles.map(([Icon, value, label]) => <li key={label}><Icon /><b>{value}</b><span>{label}</span></li>)}
              </ul>
            )}
            <Rows rows={[
              ['Category', CATEGORY_LABEL[p.category] || '—'], ['Type', unknown(p.type, '—')],
              ['Address', unknown(p.fullAddress, '—')], ['Locality', unknown(p.locality, '—')], ['City', unknown(p.city, '—')], ['District', unknown(p.district, '—')], ['State', unknown(p.state, '—')], ['Pincode', unknown(p.pincode, '—')],
              ...(p.landArea != null ? [['Land area', `${p.landArea} ${p.landAreaUnit || ''}`.trim()]] : []),
              ...specs.map((k) => [SPEC_LABEL[k].replace(' (sq ft)', ''), k === 'builtUpArea' ? `${p[k]} sq ft` : k === 'buildingAge' ? `${p[k]} years` : p[k]]),
            ]} />
            {p.additionalFeatures?.length > 0 && <div className="chipset mt-2">{p.additionalFeatures.map((x) => <span key={x} className="chipopt">{x}</span>)}</div>}
            {map && <p className="mt-2"><a href={map} target="_blank" rel="noopener noreferrer" className="au-maplink"><MapPin /> View on Google Maps</a></p>}
          </Block>

          <Block id="legal" no="05" title="Legal and possession information" note="Shown as the submitter gave it. “Unknown” and “Not disclosed” mean exactly that: RNI has not confirmed these facts.">
            <Rows rows={[
              ['Possession', POSSESSION_LABEL[g.possessionStatus] || 'Not specified'], ['Secured creditor', unknown(p.securedCreditor)],
              ['Encumbrance details', unknown(g.encumbranceDetails)], ['Pending litigation', DISCLOSURE_LABEL[g.pendingLitigation] || 'Not disclosed'],
              ...(g.litigationDetails ? [['Litigation details', g.litigationDetails]] : []),
              ['Occupancy', unknown(g.occupancyStatus)], ['Title documents available', DISCLOSURE_LABEL[g.titleDocumentAvailability] || 'Not disclosed'],
            ]} />
          </Block>

          {p.noticeDocuments?.length > 0 && (
            <Block id="documents" no="06" title="Auction notice documents">
              <ul className="ba-docs">
                {p.noticeDocuments.map((d) => (
                  <li key={d.id}><Document /> <a href={`${apiBase}/public/bank-auctions/${p.slug}/documents/${d.id}`} target="_blank" rel="noopener noreferrer">{d.kind === 'AUCTION_NOTICE' ? 'Official auction notice' : 'Sale notice'}{d.name ? ` (${d.name})` : ''}</a></li>
                ))}
              </ul>
            </Block>
          )}

          {!over && (
            <section id="guide" className="au-guide card card-p">
              <h2>Before you bid</h2>
              <p className="tiny muted">A general guide. The auction notice and the bank&apos;s rules always come first.</p>
              <ol>
                <li><span>1</span><div><b>Read the auction notice</b><p>{p.noticeDocuments?.length ? 'The notice is above. Read the terms, the extent and any dues before you go further.' : 'Ask the bank or the lister for the full notice and read the terms, the extent and any dues.'}</p></div></li>
                <li><span>2</span><div><b>Inspect the property</b><p>{a.inspectionStart ? `Inspection runs ${dayOnly(a.inspectionStart)}${a.inspectionEnd ? ` to ${dayOnly(a.inspectionEnd)}` : ''}. Visit and check the property yourself.` : 'Visit and check the property yourself. The inspection dates are not stated here.'}</p></div></li>
                <li><span>3</span><div><b>Pay the EMD on time</b><p>{a.emdDeadline ? `The EMD deadline is ${dayOnly(a.emdDeadline)}${f.emdAmount ? ` and the amount is ${money(f.emdAmount)}` : ''}.` : 'Find the EMD amount and deadline in the notice.'} RNI does not collect it.</p></div></li>
                <li><span>4</span><div><b>Bid on the official platform</b><p>{a.platform ? `Bidding happens on ${a.platform}.` : 'Bidding happens on the platform named in the notice.'} RNI does not take bids.</p></div></li>
              </ol>
            </section>
          )}
        </div>

        <aside className="au-side" id="enquire">
          <div className="card card-p ba-cta">
            {byBank ? (
              <>
                <h2>{over ? 'This auction is over' : 'Bid through the bank'}</h2>
                <p className="small muted">{over ? 'Check the official website for the outcome.' : 'Bidding happens only on the official auction website of the bank.'}</p>
                {link ? (
                  <a className="btn btn-primary btn-lg btn-block" href={link} target="_blank" rel="noopener noreferrer">Visit Official Auction Website <ArrowRight /></a>
                ) : <p className="alert alert-info small"><Info /> <span>The official website address is not available for this listing.</span></p>}
              </>
            ) : (
              <>
                <h2>{over ? 'This auction is over' : 'Interested in this auction?'}</h2>
                <p className="small muted">{over ? 'New enquiries are closed.' : `Send an enquiry and the ${lister} who listed this property will contact you. Read the auction notice for how and where to bid.`}</p>
                {!over && <a className="btn btn-primary btn-lg btn-block" href="#enquire-form" onClick={go('enquire-form')}>Enquire now <ArrowRight /></a>}
              </>
            )}
            <div className="ba-disclaimer" role="note"><Shield aria-hidden="true" /><p>{DISCLAIMER}</p></div>
          </div>
          {!over ? (
            <div id="enquire-form" style={{ scrollMarginTop: 90 }}><EnquiryForm bankAuctionId={p.id} title="Ask about this property"
                         messageLabel="Your question" messagePlaceholder="I would like more information about this property. (This is an enquiry, not a bid.)" /></div>
          ) : (
            <div className="card card-p"><p className="small muted"><Calendar style={{ width: 14, height: 14, verticalAlign: -2 }} /> This auction has ended, so new enquiries are closed.</p></div>
          )}
        </aside>
      </div>

      <footer className="au-footer">
        <div className="au-wrap">
          <div className="au-footer-top">
            <Logo size={34} onDark />
            <Link to="/bank-auction-properties" className="au-footer-link">Browse all bank auction properties <ArrowRight /></Link>
          </div>
          <p className="au-footer-note"><CheckCircle /> Information about this property comes from the submitter and the bank&apos;s own auction notice. {DISCLAIMER}</p>
          <p className="au-footer-copy">© {new Date().getFullYear()} RNI Real Estates Network India Pvt Ltd. <Link to="/">Home</Link> · <Link to="/contact">Contact</Link></p>
        </div>
      </footer>

      {!over && (
        <div className="au-mobilebar" role="region" aria-label="Quick actions">
          <Countdown listing={countdownSource} offset={offset} compact />
          {link ? <a className="btn btn-primary btn-sm" href={link} target="_blank" rel="noopener noreferrer">Official website <ArrowRight /></a> : <a className="btn btn-primary btn-sm" href="#enquire-form" onClick={go('enquire-form')}>Enquire</a>}
        </div>
      )}

      {lightbox !== null && <Lightbox photos={images} index={lightbox} onIndex={setLightbox} onClose={() => setLightbox(null)} />}
    </div>
  );
}

function SiteHeader() {
  return (
    <header className="au-header">
      <div className="au-wrap au-bar">
        <Logo size={34} />
        <nav className="au-nav" aria-label="Site"><Link to="/bank-auction-properties">All bank auction properties</Link></nav>
      </div>
    </header>
  );
}

function Fact({ label, value }) {
  return <div className="au-fact"><span>{label}</span><b>{value}</b></div>;
}

function Block({ id, no, title, note, children }) {
  return (
    <section id={id} className="card card-p ba-block au-block">
      <h2><span className="au-no" aria-hidden="true">{no}</span>{title}</h2>
      {note && <p className="tiny muted">{note}</p>}
      <div className="mt-2">{children}</div>
    </section>
  );
}

function Rows({ rows }) {
  return <dl className="ba-rows">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}
