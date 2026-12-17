import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import EnquiryForm from '../components/EnquiryForm.jsx';
import TourEmbed from '../components/TourEmbed.jsx';
import PropertyBot from '../components/PropertyBot.jsx';
import Recommendations from '../components/bots/Recommendations.jsx';
import MicrositeRenderer from '../microsite/property/MicrositeRenderer.jsx';
import Lightbox from '../components/property/Lightbox.jsx';
import { propertyFacts, pricingRows } from '../utils/propertyFacts.js';
import { amenityIcon } from '../components/property/amenityIcons.js';
import { Avatar, Crumbs, Notice, PageLoader } from '../components/ui.jsx';
import { useSeo } from '../service-site/useSeo.js';
import * as SEO from '../seo/seo.js';
import {
  priceLabel, area, rupees, timeAgo, titleCase, PURPOSE_LABEL, TYPE_LABEL, ROLE_LABEL, shareUrl,
} from '../utils/format.js';
import {
  MapPin, Bed, Bath, Ruler, Heart, Shield, Cube, Camera, Eye, ChevronLeft, ChevronRight,
  Compass, Sofa, Stairs, Clock, Phone, Document, Play, Layers, Send, Expand, Calendar,
} from '../components/Icons.jsx';

const FALLBACK = 'https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&w=1200&q=80';
// a listing that is not live takes no enquiries (the API refuses them too)
const CLOSED_LABEL = { sold: 'This property has been sold', rented: 'This property has been rented out', inactive: 'This listing is paused' };

export default function PropertyDetail() {
  const { idOrSlug } = useParams();
  const { isAuthed } = useAuth();
  const toast = useToast();

  const [p, setP] = useState(null);
  const [error, setError] = useState('');
  const [idx, setIdx] = useState(0);
  const [fav, setFav] = useState(false);
  const [viewer, setViewer] = useState(null); // photo index in the full-window viewer
  const [amenity, setAmenity] = useState('');
  const [activeMedia, setActiveMedia] = useState(null); // null | 'tour' | 'plan' | 'video'
  // undefined = still checking, null = none published, object = render this instead
  const [microsite, setMicrosite] = useState(undefined);

  useEffect(() => {
    let live = true;
    setP(null); setError(''); setIdx(0); setActiveMedia(null); setViewer(null);
    api.get(`/properties/${idOrSlug}`)
      .then((r) => {
        if (!live) return;
        setP(r.data.data);
        setFav(!!r.data.data.is_favorite);
      })
      .catch((e) => live && setError(errMsg(e, 'Property not found')));
    return () => { live = false; };
  }, [idOrSlug]);

  // its own title and description; a listing that is not live, or not found, is kept out of search results
  useSeo(error ? { ...SEO.NOT_FOUND, title: `Property not found | ${SEO.SITE_NAME}` } : p ? SEO.property(p) : null, { noindex: !!error || (!!p && !SEO.indexable(p)) });

  // Fired in parallel with the property fetch above, not chained after it —
  // an owner can publish a microsite for their listing; when they have, that
  // fully replaces this page's own markup (see the early return below).
  //
  // Only a 404 means "no published microsite" — a timeout or 5xx (e.g. the
  // API waking from idle) says nothing either way, so that's retried rather
  // than treated as a no, which used to drop a listing that does have a
  // microsite back onto the plain page for that one visit.
  useEffect(() => {
    let live = true;
    let timer;
    setMicrosite(undefined);
    const load = (attempt) => {
      api.get(`/microsites/for-property/${idOrSlug}`)
        .then((r) => {
          if (!live) return;
          const d = r.data?.data;
          setMicrosite(d?.property && d?.microsite ? d : null);
        })
        .catch((e) => {
          if (!live) return;
          if (e.response?.status === 404 || attempt >= 2) setMicrosite(null);
          else timer = setTimeout(() => load(attempt + 1), 1200 * (attempt + 1));
        });
    };
    load(0);
    return () => { live = false; clearTimeout(timer); };
  }, [idOrSlug]);

  // The microsite brings its own navbar/footer — hide the site chrome (which
  // App.jsx mounts outside this component, by URL alone) while it's showing.
  useEffect(() => {
    document.body.classList.toggle('ms-page-active', !!microsite);
    return () => document.body.classList.remove('ms-page-active');
  }, [microsite]);

  async function toggleFav() {
    if (!isAuthed) { toast.info('Please login to shortlist this property'); return; }
    try {
      const { data } = await api.post(`/properties/${p.id}/favorite`);
      setFav(data.is_favorite);
      toast.success(data.is_favorite ? 'Added to shortlist' : 'Removed from shortlist');
    } catch { toast.error('Could not update shortlist'); }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl(p));
      toast.success('Link copied — paste it anywhere, WhatsApp shows the photo & price automatically');
    } catch {
      toast.error('Could not copy the link');
    }
  }

  // A published microsite for this listing fully replaces the rest of this
  // page — checked in parallel with the property fetch above, so this can
  // resolve and render before (or instead of) the plain layout below.
  if (microsite) {
    return (
      <>
        <MicrositeRenderer
          property={microsite.property}
          sections={microsite.sections}
          theme={microsite.microsite.theme}
          navbar={microsite.microsite.navbar}
        />
        <PropertyBot
          propertyId={microsite.property.id}
          title={microsite.property.title}
          price={microsite.property.price}
          purpose={microsite.property.purpose}
        />
      </>
    );
  }

  if (error) {
    return (
      <div className="container section">
        <Notice type="err">{error}</Notice>
        <Link to="/properties" className="btn btn-dark mt-3">Browse all properties</Link>
      </div>
    );
  }
  if (!p || microsite === undefined) return <PageLoader label="Loading property…" />;

  const plans = (p.images || []).filter((i) => ['floor-plan', 'layout-plan'].includes(i.category));
  const photos = (p.images || []).filter((i) => !plans.includes(i));
  const gallery = photos.length ? photos : [{ url: p.cover_image || FALLBACK }];
  // the cover opens the gallery
  gallery.sort((a, b) => (b.url === p.cover_image) - (a.url === p.cover_image));
  const images = gallery.map((i) => i.url);
  const planImages = [...(p.floor_plan_url ? [{ url: p.floor_plan_url, caption: 'Floor plan' }] : []), ...plans];
  const price = priceLabel(p.purpose, p.price);
  const amenities = Array.isArray(p.amenities) ? p.amenities : [];
  const rate = p.pricing?.rate_per_unit ? `${rupees(p.pricing.rate_per_unit)} / ${p.area_unit}` : '';

  const shortListingId = `RNI-${String(p.id).slice(-8).toUpperCase()}`;
  // only what the listing actually states
  const specs = [...propertyFacts(p), ['Listing ID', shortListingId]];
  const breakdown = pricingRows(p);
  const keyFacts = [
    { icon: Bed, label: 'Bedrooms', value: p.bhk && `${p.bhk} BHK` },
    { icon: Bath, label: 'Bathrooms', value: p.bathrooms },
    { icon: Ruler, label: 'Built-up', value: p.built_up_area && area(p.built_up_area, p.area_unit) },
    { icon: Ruler, label: 'Plot area', value: p.specs?.plot_area && area(p.specs.plot_area, p.area_unit) },
    { icon: Sofa, label: 'Furnishing', value: p.furnishing && titleCase(p.furnishing) },
    { icon: Compass, label: 'Facing', value: p.facing },
    { icon: Stairs, label: 'Floor', value: p.floor_no ? `${p.floor_no}${p.total_floors ? `/${p.total_floors}` : ''}` : null },
    { icon: Clock, label: 'Possession', value: p.possession && (p.possession === 'ready-to-move' ? 'Ready' : 'Under construction') },
  ].filter((k) => k.value);

  const otherMedia = [
    ...(p.tour_url ? [{ k: 'tour', label: '3D Walkthrough', icon: Cube }] : []),
    ...(planImages.length ? [{ k: 'plan', label: 'Floor & layout plans', icon: Layers }] : []),
    ...(p.video_url ? [{ k: 'video', label: 'Video', icon: Play }] : []),
  ];

  const address = [p.location?.street, p.locality, p.city].filter(Boolean).join(', ');
  const pin = p.location?.approx_latitude !== undefined && p.location?.approx_longitude !== undefined;
  const mapQuery = pin ? `${p.location.approx_latitude},${p.location.approx_longitude}` : `${p.locality}, ${p.city}, ${p.state || 'India'}`;
  const badge = p.verification_badge;
  const open = p.status === 'active';
  const bookVisit = () => window.dispatchEvent(new CustomEvent('rni:assistant', { detail: { tool: 'visit' } }));

  return (
    <>
      <div className="pd-crumbbar">
        <div className="container">
          <Crumbs items={[
            { label: 'Home', to: '/' },
            { label: 'Properties', to: `/properties?purpose=${p.purpose}` },
            { label: p.city, to: `/properties?city=${encodeURIComponent(p.city)}` },
            { label: p.title },
          ]} />
        </div>
      </div>

      {p.is_manager && ['pending', 'rejected', 'approved'].includes(p.status) && (
        <div className="container mt-2">
          <Notice type="info">Private preview: this listing is not public yet. <Link to={`/dashboard/property/${p.id}/status`} className="strong">View its status</Link></Notice>
        </div>
      )}

      <section className="section-sm">
        <div className="container detail-layout">
          {/* ------------------------------------------------- main */}
          <div className="stack" style={{ gap: 22 }}>
            {/* photo hero */}
            <div className="pd-hero">
              <div className="pd-hero-media">
                <img key={images[idx]} src={images[idx]} alt={gallery[idx]?.alt || gallery[idx]?.caption || p.title}
                     onError={(e) => { e.currentTarget.src = FALLBACK; }} />
                <div className="pd-hero-scrim" />

                <div className="pd-hero-badges">
                  <span className="badge badge-gold">{PURPOSE_LABEL[p.purpose]}</span>
                  {!!p.is_verified && <span className="badge badge-green"><Shield style={{ width: 12, height: 12 }} /> Verified</span>}
                  {p.tour_url && <span className="badge" style={{ background: '#fff', color: 'var(--navy-800)' }}><Cube style={{ width: 12, height: 12 }} /> 3D Tour</span>}
                </div>

                <div className="pd-hero-actions">
                  <div className="row">
                    <button onClick={() => setViewer(idx)} aria-label="View photos full screen" title="Full screen">
                      <Expand style={{ width: 17, height: 17 }} />
                    </button>
                    <button onClick={copyLink} aria-label="Share this property" title="Share">
                      <Send style={{ width: 17, height: 17 }} />
                    </button>
                    <button onClick={toggleFav} className={fav ? 'on' : ''} aria-label="Shortlist this property" title="Shortlist">
                      <Heart style={{ width: 18, height: 18, fill: fav ? 'currentColor' : 'none' }} />
                    </button>
                  </div>
                  {images.length > 1 && <span className="pd-hero-count">{idx + 1} / {images.length}</span>}
                </div>

                {images.length > 1 && (
                  <>
                    <button className="gallery-nav prev" aria-label="Previous photo"
                            onClick={() => setIdx((i) => (i - 1 + images.length) % images.length)}>
                      <ChevronLeft />
                    </button>
                    <button className="gallery-nav next" aria-label="Next photo"
                            onClick={() => setIdx((i) => (i + 1) % images.length)}>
                      <ChevronRight />
                    </button>
                  </>
                )}

                <div className="pd-hero-info">
                  <div>
                    <h1>{p.title}</h1>
                    <div className="addr"><MapPin style={{ width: 14, height: 14 }} /> {address}</div>
                  </div>
                  <div className="pd-hero-price">
                    <div className="amt">{price.main}{price.suffix && ` ${price.suffix}`}</div>
                    <div className="sub">
                      {rate}
                      {p.price_negotiable ? ' · Negotiable' : ''}
                    </div>
                  </div>
                </div>
              </div>

              {images.length > 1 && (
                <div className="gallery-thumbs" style={{ background: 'var(--navy-900)' }}>
                  {images.map((src, i) => (
                    <button key={i} className={i === idx ? 'on' : ''} onClick={() => setIdx(i)}>
                      <img src={src} alt="" loading="lazy" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* trust-at-a-glance */}
            <div className="pd-meta-strip">
              <span><Eye style={{ width: 15, height: 15 }} /> {p.views} views</span>
              <span><Clock style={{ width: 15, height: 15 }} /> Posted {timeAgo(p.created_at)}</span>
              <span><Document style={{ width: 15, height: 15 }} /> ID {shortListingId}</span>
            </div>

            {/* 3D tour / floor plan / video — kept as their own sections rather than
                forced into the photo hero, since TourEmbed carries its own control
                bar (fullscreen, open-in-new-tab) that doesn't fit an overlay frame */}
            {otherMedia.length > 0 && (
              <div className="pd-media-pills">
                {otherMedia.map((m) => {
                  const Icon = m.icon;
                  return (
                    <button key={m.k} className={activeMedia === m.k ? 'on' : ''}
                            onClick={() => setActiveMedia((cur) => (cur === m.k ? null : m.k))}>
                      <Icon style={{ width: 15, height: 15 }} /> {m.label}
                    </button>
                  );
                })}
              </div>
            )}

            {activeMedia === 'tour' && (
              <div className="card" style={{ overflow: 'hidden' }}>
                <TourEmbed url={p.tour_url} provider={p.tour_provider}
                           poster={images[0]} title={`3D walkthrough — ${p.title}`} />
              </div>
            )}
            {activeMedia === 'plan' && (
              <div className="plan-grid">
                {planImages.map((plan, i) => (
                  <figure className="card" key={`${plan.url}-${i}`}>
                    <a href={plan.url} target="_blank" rel="noopener noreferrer"><img src={plan.url} alt={plan.alt || plan.caption || 'Plan'} loading="lazy" /></a>
                    <figcaption className="small muted">{plan.caption || titleCase(plan.category || 'Floor plan')}</figcaption>
                  </figure>
                ))}
              </div>
            )}
            {activeMedia === 'video' && (
              <div className="card" style={{ overflow: 'hidden' }}>
                <TourEmbed url={p.video_url} provider="youtube" poster={images[0]} title="Property video" />
              </div>
            )}

            {keyFacts.length > 0 && (
              <div className="keyfacts">
                {keyFacts.map(({ icon: Icon, label, value }) => (
                  <div key={label} className="keyfact"><span className="ic"><Icon /></span><b>{value}</b><span>{label}</span></div>
                ))}
              </div>
            )}

            {/* description */}
            <div className="card card-p">
              <h3 className="mb-2">About this property</h3>
              <p style={{ whiteSpace: 'pre-line' }}>{p.description || 'The lister has not added a description.'}</p>
            </div>

            {/* specs */}
            <div className="card card-p">
              <h3 className="mb-2">Property details</h3>
              <div className="spec-grid">
                {specs.map(([k, v]) => (
                  <div className="spec-row" key={k}><span>{k}</span><b>{v}</b></div>
                ))}
              </div>
            </div>

            {amenities.length > 0 && (
              <div className="card card-p">
                <h3 className="mb-2">Amenities</h3>
                <div className="amenity-grid">
                  {amenities.map((a) => {
                    const Icon = amenityIcon(a);
                    return (
                      <button type="button" className={`amenity ${amenity === a ? 'on' : ''}`} key={a} aria-pressed={amenity === a}
                              onClick={() => setAmenity(amenity === a ? '' : a)}>
                        <span className="ic"><Icon /></span> {a}
                      </button>
                    );
                  })}
                </div>
                {amenity && (
                  <p className="small mt-2">
                    <Link className="strong" to={`/properties?purpose=${p.purpose}&city=${encodeURIComponent(p.city)}&amenities=${encodeURIComponent(amenity)}`}>
                      See other properties in {p.city} with {amenity} →
                    </Link>
                  </p>
                )}
              </div>
            )}

            {breakdown.length > 1 && (
              <div className="card card-p">
                <h3 className="mb-2">Pricing</h3>
                <div className="spec-grid">{breakdown.map(([k, v]) => <div className="spec-row" key={k}><span>{k}</span><b>{v}</b></div>)}</div>
              </div>
            )}

            {badge && (
              <div className="card card-p badge-card">
                <h3 className="mb-1"><Shield /> Reviewed by RNI</h3>
                <ul className="small">
                  <li>Listing reviewed on {new Date(badge.approved_at).toLocaleDateString('en-IN')}</li>
                  {badge.location_checked && <li>Location checked</li>}
                  {badge.documents_checked.length > 0 && <li>Documents checked: {badge.documents_checked.join(', ')}</li>}
                  {badge.rera_number && <li>RERA number given: {badge.rera_number}</li>}
                </ul>
                <p className="tiny muted mt-1">{badge.note}</p>
              </div>
            )}

            <div className="card card-p">
              <h3 className="mb-2">Location</h3>
              <p className="muted small mb-2">{address}{p.state ? `, ${p.state}` : ''} {p.pincode || ''}{p.location?.landmark ? ` · near ${p.location.landmark}` : ''}</p>
              <div style={{ borderRadius: 'var(--r)', overflow: 'hidden', border: '1px solid var(--line)' }}>
                <iframe title="Approximate location map" width="100%" height="320" style={{ border: 0, display: 'block' }}
                        loading="lazy" referrerPolicy="no-referrer-when-downgrade"
                        src={`https://www.google.com/maps?q=${encodeURIComponent(mapQuery)}&output=embed`} />
              </div>
              <p className="tiny muted mt-1">The map shows the approximate area. The exact address is shared when a visit is arranged.</p>
            </div>

          </div>

          {/* ------------------------------------------------- side */}
          <aside className="sticky-side">
            <div className="card price-box">
              <div className="row-between">
                <div>
                  <div className="p">{price.main}</div>
                  <div className="ps">
                    {price.suffix || rate}
                  </div>
                </div>
                {!!p.price_negotiable && <span className="badge badge-amber">Negotiable</span>}
              </div>

              <hr style={{ border: 'none', borderTop: '1px solid var(--line-2)', margin: '16px 0' }} />

              <div className="row" style={{ gap: 12 }}>
                <Avatar src={p.owner_avatar} name={p.owner_name} size="avatar-lg"
                        className="avatar-ring" style={{ width: 54, height: 54 }} />
                <div style={{ minWidth: 0 }}>
                  <div className="strong">{p.owner_company || p.owner_name}</div>
                  <div className="small muted">
                    {ROLE_LABEL[p.owner_role]}
                    {p.owner_experience ? ` · ${p.owner_experience} yrs exp.` : ''}
                  </div>
                  {!!p.owner_verified && (
                    <span className="badge badge-green mt-1"><Shield style={{ width: 11, height: 11 }} /> Verified</span>
                  )}
                </div>
              </div>

              <div className="stack mt-3" style={{ gap: 10 }}>
                {p.owner_phone && (
                  <a className="btn btn-dark btn-block" href={`tel:${p.owner_phone}`}>
                    <Phone /> Call Now
                  </a>
                )}
                {open && (
                  <button type="button" className="btn btn-primary btn-block" onClick={bookVisit}><Calendar /> Book a site visit</button>
                )}
                <Link to={`/profile/${p.owner_id}`} className="btn btn-outline btn-block btn-sm">
                  View all listings by this {ROLE_LABEL[p.owner_role].toLowerCase()}
                </Link>
              </div>
            </div>

            {p.status === 'active' ? (
              <EnquiryForm propertyId={p.id} contactPhone={p.owner_phone} />
            ) : (
              <div className="card card-p center">
                <h3>{CLOSED_LABEL[p.status] || 'Not available'}</h3>
                <p className="muted small mt-1">This listing is no longer taking enquiries.</p>
                <Link to="/properties" className="btn btn-outline btn-block mt-3">Browse similar properties</Link>
              </div>
            )}

            <div className="card card-p">
              <h4 className="mb-2">Safety tips</h4>
              <ul className="stack small muted" style={{ gap: 9 }}>
                {[
                  'Never pay an advance before verifying ownership documents.',
                  'Always visit the property in person before any payment.',
                  'Insist on a written agreement for every transaction.',
                ].map((t) => (
                  <li key={t} className="row" style={{ gap: 9, alignItems: 'flex-start' }}>
                    <Shield style={{ width: 15, height: 15, color: 'var(--gold-600)', flexShrink: 0, marginTop: 2 }} />
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        </div>
      </section>

      {viewer !== null && <Lightbox photos={gallery} index={viewer} onIndex={(i) => { setViewer(i); setIdx(i); }} onClose={() => setViewer(null)} />}

      {/* Floating AI assistant — fixed to the right edge, opens on click */}
      <PropertyBot propertyId={p.id} title={p.title} price={p.price} purpose={p.purpose} />

      {/* Recommendation bot — scored matches with a reason on each */}
      <section className="section section-tint">
        <div className="container">
          <Recommendations
            source={p.id}
            title={`Similar homes in ${p.city}`}
            subtitle="Scored on locality, budget and configuration — not just the same city."
            cols="g-4"
          />
        </div>
      </section>
    </>
  );
}
