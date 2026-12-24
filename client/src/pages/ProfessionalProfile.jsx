import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { useSeo } from '../service-site/useSeo.js';
import { PageLoader, LoadError, Crumbs, Empty, Modal, Avatar, Stars } from '../components/ui.jsx';
import { Shield, MapPin, Briefcase, Phone, Whatsapp, Mail, Clock, Award, Layers, Calendar, Check } from '../components/Icons.jsx';
import ProfessionalEnquiry from '../components/services/ProfessionalEnquiry.jsx';
import ProfessionalReviews from '../components/services/ProfessionalReviews.jsx';
import Lightbox from '../components/services/Lightbox.jsx';
import { MODE_LABEL, feeLabel, ratingText, yearsLabel, portfolioSections, whatsappLink } from '../utils/servicesPlatform.js';

export default function ProfessionalProfile() {
  const { slug } = useParams();
  const [sp] = useSearchParams();
  const preview = sp.get('preview') === '1';
  const [p, setP] = useState(null);
  const [error, setError] = useState(null);
  const [lightbox, setLightbox] = useState(null);
  const [enquire, setEnquire] = useState(false);
  const [active, setActive] = useState('about');

  useEffect(() => {
    let live = true;
    setP(null); setError(null);
    api.get(`/professional-services/${slug}`, { params: preview ? { preview: 1 } : undefined })
      .then(({ data }) => { if (live) setP(data.data || data); })
      .catch((e) => { if (live) setError(e); });
    window.scrollTo(0, 0);
    return () => { live = false; };
  }, [slug, preview]);

  const rating = p ? ratingText(p.rating) : null;
  useSeo(p && !preview ? {
    title: `${p.display_name}${p.designation ? `, ${p.designation}` : ''} | RNI Professional Services`,
    description: (p.headline || p.about || `${p.display_name} on RNI Professional Services.`).slice(0, 158),
    canonical: `${window.location.origin}/professionals/${p.slug}`,
    image: p.cover_image || p.photo || undefined,
    jsonLd: {
      '@context': 'https://schema.org', '@type': 'ProfessionalService', name: p.display_name,
      description: p.headline || undefined, image: p.photo || undefined,
      areaServed: (p.cities || []).map((c) => ({ '@type': 'City', name: c })),
      ...(p.rating?.count ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: p.rating.avg, reviewCount: p.rating.count } } : {}),
    },
  } : null, { noindex: !p || preview });

  // highlight the section being read
  useEffect(() => {
    if (!p) return undefined;
    const ids = portfolioSections(p).map((s) => s.id);
    const io = new IntersectionObserver((entries) => {
      const seen = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (seen) setActive(seen.target.id);
    }, { rootMargin: '-90px 0px -60% 0px' });
    ids.forEach((id) => { const el = document.getElementById(id); if (el) io.observe(el); });
    return () => io.disconnect();
  }, [p]);

  if (error) {
    const missing = error.response?.status === 404;
    return (
      <div className="container section">
        {missing
          ? <Empty title="Professional not found" action={<Link className="btn btn-primary" to="/services/professionals">Browse professionals</Link>}>This profile is not available. It may have been moved or is not yet published.</Empty>
          : <LoadError message={errMsg(error)} onRetry={() => window.location.reload()} />}
      </div>
    );
  }
  if (!p) return <PageLoader />;

  const sections = portfolioSections(p);
  const c = p.consultation || {};
  const contact = p.contact || {};
  const wa = whatsappLink(contact.whatsapp || contact.phone, `Hi ${p.display_name}, I found your profile on RNI Realestate.`);
  const fee = feeLabel(c.fee, c.fee_unit);
  const style = p.brand_color && /^#[0-9a-f]{6}$/i.test(p.brand_color) ? { '--pf-brand': p.brand_color } : undefined;

  return (
    <div className="svc pf" style={style}>
      {preview && (
        <div className="pf-preview"><div className="container">Preview{p.status ? ` · ${String(p.status).replace(/_/g, ' ')}` : ''}. Visitors cannot see this page until it is published.</div></div>
      )}
      <div className="pf-cover" style={p.cover_image ? { backgroundImage: `url(${p.cover_image})` } : undefined} />
      <div className="container">
        <div className="pf-head">
          <div className="pf-photo">{p.photo ? <img src={p.photo} alt={p.display_name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Avatar name={p.display_name} size="xl" />}</div>
          <div className="pf-id">
            <Crumbs items={[{ to: '/services', label: 'Services' }, { to: '/services/professionals', label: 'Professionals' }, { label: p.display_name }]} />
            <h1>{p.display_name}{p.verified && <span className="badge badge-green" style={{ fontSize: 13 }}><Shield width={14} height={14} /> Verified</span>}</h1>
            {p.designation && <div className="des">{p.designation}</div>}
            <div className="pf-facts">
              {(p.categories || []).length > 0 && <span><Layers width={16} height={16} /> {p.categories.map((x) => x.label).join(' · ')}</span>}
              {p.experience_years > 0 && <span><Briefcase width={16} height={16} /> {p.experience_years} years experience</span>}
              {p.cities?.length > 0 && <span><MapPin width={16} height={16} /> {p.cities.join(', ')}</span>}
              {rating && <span><Stars value={p.rating.avg} /> {rating.score} · {rating.count}</span>}
            </div>
          </div>
        </div>
      </div>

      <nav className="pf-nav" aria-label="Profile sections">
        <div className="container">
          {sections.map((s) => <a key={s.id} href={`#${s.id}`} className={active === s.id ? 'on' : ''}>{s.label}</a>)}
        </div>
      </nav>

      <div className="container pf-layout">
        <main>
          {p.about && <section className="pf-sec" id="about"><h2>About</h2>{p.headline && <p style={{ fontSize: 18, fontWeight: 600, marginTop: 0 }}>{p.headline}</p>}<div className="pf-about">{p.about}</div></section>}

          {p.expertise?.length > 0 && (
            <section className="pf-sec" id="expertise"><h2>Areas of expertise</h2>
              <div className="pf-chips">{p.expertise.map((x) => <span key={x} className="pf-chip">{x}</span>)}</div>
            </section>
          )}

          {p.services?.length > 0 && (
            <section className="pf-sec" id="services"><h2>Services offered</h2>
              <div className="pf-svcs">
                {p.services.map((s, i) => (
                  <div key={i} className="pf-svc">
                    <div><h4>{s.title}</h4>{s.description && <p>{s.description}</p>}</div>
                    <div className="fee">{feeLabel(s.fee_from, s.fee_unit) ? `From ${feeLabel(s.fee_from, s.fee_unit)}` : 'On request'}</div>
                  </div>
                ))}
              </div>
              {p.pricing_note && <p className="small muted mt-3">{p.pricing_note}</p>}
            </section>
          )}

          {p.projects?.length > 0 && (
            <section className="pf-sec" id="projects"><h2>Projects</h2>
              <div className="pf-projects">
                {p.projects.map((pr) => (
                  <button key={pr.id} className="pf-proj" onClick={() => setLightbox(pr)}>
                    <div className="im" style={pr.cover_image ? { backgroundImage: `url(${pr.cover_image})` } : undefined}>{!pr.cover_image && <Layers />}</div>
                    <div className="tx"><h4>{pr.title}</h4><small>{[pr.location, pr.year].filter(Boolean).join(' · ')}</small></div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {p.experience?.length > 0 && (
            <section className="pf-sec" id="experience"><h2>Experience</h2>
              <div className="pf-timeline">
                {p.experience.map((x, i) => (
                  <div key={i} className="pf-tl">
                    <h4>{x.role}{x.organisation ? ` · ${x.organisation}` : ''}</h4>
                    <div className="when">{yearsLabel(x.from_year, x.to_year)}</div>
                    {x.summary && <p>{x.summary}</p>}
                  </div>
                ))}
              </div>
            </section>
          )}

          {(p.qualifications?.length > 0 || p.credentials?.length > 0) && (
            <section className="pf-sec" id="qualifications"><h2>Qualifications and credentials</h2>
              <div className="pf-two">
                {p.qualifications?.length > 0 && (
                  <div className="pf-timeline">
                    {p.qualifications.map((q, i) => (
                      <div key={i} className="pf-tl"><h4>{q.title}</h4><div className="when">{[q.institution, q.year].filter(Boolean).join(' · ')}</div></div>
                    ))}
                  </div>
                )}
                {p.credentials?.length > 0 && (
                  <div className="stack" style={{ gap: 10 }}>
                    {p.credentials.map((x, i) => (
                      <div key={i} className="row" style={{ gap: 10, alignItems: 'flex-start' }}><Award width={20} height={20} style={{ color: 'var(--pf-brand)', flex: 'none' }} /><div><b>{x.title}</b>{x.text && <div className="small muted">{x.text}</div>}</div></div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {p.service_locations?.length > 0 && (
            <section className="pf-sec" id="locations"><h2>Where they work</h2>
              <div className="stack" style={{ gap: 10 }}>
                {p.service_locations.map((l, i) => (
                  <div key={i} className="row" style={{ gap: 10, alignItems: 'flex-start' }}><MapPin width={18} height={18} style={{ flex: 'none', marginTop: 3 }} /><div><b>{l.city}</b>{l.localities?.length > 0 && <div className="small muted">{l.localities.join(', ')}</div>}</div></div>
                ))}
              </div>
            </section>
          )}

          {p.listings?.length > 0 && (
            <section className="pf-sec" id="listings"><h2>Service listings</h2>
              <div className="pf-svcs">
                {p.listings.map((l) => (
                  <Link key={l.id || l.slug} className="pf-svc" to={`/service/${l.slug || l.id}`} style={{ textDecoration: 'none', color: 'inherit' }}>
                    <div><h4>{l.title || l.name}</h4>{l.category && <p>{l.category}</p>}</div><div className="fee">View →</div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          <section className="pf-sec" id="reviews"><h2>Reviews</h2>
            <ProfessionalReviews professional={p} reviews={p.reviews} />
          </section>
        </main>

        <aside className="pf-side">
          <div className="pf-card">
            <h3>Consultation</h3>
            {c.free_first_call && <span className="badge badge-green">Free first call</span>}
            <div className="pf-fee mt-2">{fee || 'Fee on request'}</div>
            {c.modes?.length > 0 && <div className="pf-modes">{c.modes.map((m) => <span key={m} className="badge badge-outline">{MODE_LABEL[m] || m}</span>)}</div>}
            {c.availability_text && <p className="small muted row" style={{ gap: 8, alignItems: 'flex-start' }}><Clock width={16} height={16} style={{ flex: 'none', marginTop: 2 }} /> {c.availability_text}</p>}
          </div>
          <div className="pf-card pf-enq">
            <ProfessionalEnquiry professional={p} modes={c.modes || []} />
          </div>
          {(contact.phone || wa || contact.email) && (
            <div className="pf-card">
              <h3>Contact directly</h3>
              <div className="stack" style={{ gap: 8, marginTop: 10 }}>
                {contact.phone && <a className="btn btn-outline btn-sm" href={`tel:${contact.phone}`}><Phone /> {contact.phone}</a>}
                {wa && <a className="btn btn-outline btn-sm" href={wa} target="_blank" rel="noopener noreferrer"><Whatsapp /> WhatsApp</a>}
                {contact.email && <a className="btn btn-outline btn-sm" href={`mailto:${contact.email}`}><Mail /> Email</a>}
              </div>
            </div>
          )}
          {p.member_since && <div className="small muted pf-since"><Check width={14} height={14} /> On RNI since {new Date(p.member_since).getFullYear()}</div>}
        </aside>
      </div>

      <div className="pf-bar">
        {contact.phone && <a className="btn btn-outline" href={`tel:${contact.phone}`}><Phone /> Call</a>}
        <button className="btn btn-primary" onClick={() => setEnquire(true)}><Calendar /> Send enquiry</button>
      </div>

      {enquire && (
        <Modal title={`Enquire with ${p.display_name}`} onClose={() => setEnquire(false)}>
          <ProfessionalEnquiry professional={p} modes={c.modes || []} title="" />
        </Modal>
      )}
      {lightbox && <Lightbox project={lightbox} onClose={() => setLightbox(null)} />}
    </div>
  );
}
