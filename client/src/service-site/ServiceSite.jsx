// A service listing's own website: header, hero, sections and footer. It shows
// only what the listing actually has; a section with no content is left out.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import EnquiryForm from '../components/EnquiryForm.jsx';
import { rupees } from '../utils/format.js';
import { safeUrl } from '../utils/safeUrl.js';
import { brandColours, telLink, whatsappLink, mapLink, webLink, sectionsOf } from '../utils/serviceSite.js';
import {
  Shield, MapPin, Phone, Mail, Check, Menu, X, ArrowRight, Whatsapp, Facebook, Instagram, Linkedin, Youtube, ChevronLeft, ChevronRight, Briefcase, Clock, Plus,
} from '../components/Icons.jsx';
import './service-site.css';

const SOCIAL = [['facebook', 'Facebook', Facebook], ['instagram', 'Instagram', Instagram], ['linkedin', 'LinkedIn', Linkedin], ['youtube', 'YouTube', Youtube]];
const initials = (name) => String(name || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/** An image that holds its space while loading and shows a plain panel if there
 *  is none: never a stock photo that could be taken for the provider's work. */
function Picture({ src, alt, className = '', eager }) {
  const [state, setState] = useState('loading');
  useEffect(() => setState('loading'), [src]);
  const url = safeUrl(src);
  return (
    <span className={`ss-pic ${className} ${url && state === 'loading' ? 'skel' : ''}`}>
      {url && state !== 'failed'
        ? <img src={url} alt={alt} loading={eager ? 'eager' : 'lazy'} onLoad={() => setState('ready')} onError={() => setState('failed')} />
        : <span className="ss-nopic" role="img" aria-label={alt}><Briefcase /></span>}
    </span>
  );
}

function Logo({ provider }) {
  const [failed, setFailed] = useState(false);
  const url = safeUrl(provider.avatar);
  return url && !failed
    ? <img className="ss-logo" src={url} alt="" onError={() => setFailed(true)} />
    : <span className="ss-logo ss-logo-text" aria-hidden="true">{initials(provider.name)}</span>;
}

function Section({ id, eyebrow, title, lead, children }) {
  const still = useReducedMotion();
  return (
    <section id={`ss-${id}`} className="ss-section">
      <motion.div className="ss-wrap" initial={still ? false : { opacity: 0, y: 18 }} whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.08 }} transition={{ duration: 0.4 }}>
        {eyebrow && <p className="ss-eyebrow">{eyebrow}</p>}
        <h2>{title}</h2>
        {lead && <p className="ss-sublead">{lead}</p>}
        {children}
      </motion.div>
    </section>
  );
}

/** Which section is on screen, so the header can say where the visitor is. */
function useActiveSection(ids) {
  const [active, setActive] = useState('home');
  const key = ids.join();
  useEffect(() => {
    if (!window.IntersectionObserver) return undefined;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) setActive(entry.target.id.slice(3));
    }, { rootMargin: '-30% 0px -65% 0px' });
    for (const id of key.split(',')) { const el = document.getElementById(`ss-${id}`); if (el) observer.observe(el); }
    return () => observer.disconnect();
  }, [key]);
  return active;
}

function Lightbox({ images, index, title, onClose, onMove }) {
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') onMove(1);
      if (e.key === 'ArrowLeft') onMove(-1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose, onMove]);
  return (
    <div className="ss-light" role="dialog" aria-modal="true" aria-label="Gallery image" onClick={onClose}>
      <img src={safeUrl(images[index])} alt={`${title}: ${index + 1} of ${images.length}`} onClick={(e) => e.stopPropagation()} />
      <button type="button" className="ss-light-x" onClick={onClose} aria-label="Close" autoFocus><X /></button>
      {images.length > 1 && (
        <>
          <button type="button" className="ss-light-prev" onClick={(e) => { e.stopPropagation(); onMove(-1); }} aria-label="Previous image"><ChevronLeft /></button>
          <button type="button" className="ss-light-next" onClick={(e) => { e.stopPropagation(); onMove(1); }} aria-label="Next image"><ChevronRight /></button>
          <span className="ss-light-n">{index + 1} / {images.length}</span>
        </>
      )}
    </div>
  );
}

export default function ServiceSite({ site }) {
  const { provider, contact } = site;
  const [menu, setMenu] = useState(false);
  const [shown, setShown] = useState(null);
  const [asked, setAsked] = useState(null);
  const colours = brandColours(site.brand_color);
  const sections = sectionsOf(site);
  const has = (id) => sections.some((s) => s.id === id);
  const gallery = (site.gallery || []).filter((u) => u && safeUrl(u));
  const call = telLink(contact.phone);
  const chat = whatsappLink(contact.whatsapp, site.title);
  const website = webLink(contact.website);
  const social = SOCIAL.map(([key, label, Icon]) => ({ label, Icon, url: webLink(site.social?.[key]) })).filter((s) => s.url);
  const price = site.price_from > 0 ? rupees(site.price_from) : null;
  const unit = site.price_unit && site.price_unit !== 'starting' ? site.price_unit : '';
  const summary = String(site.description || '').replace(/\s+/g, ' ').trim();
  const inclusions = site.inclusions || [];
  const areas = site.service_areas || [];
  const packages = site.packages || [];
  const active = useActiveSection(sections.map((s) => s.id));
  const experience = provider.experience_years > 0 ? `${provider.experience_years} ${provider.experience_years === 1 ? 'year' : 'years'}` : null;
  const glance = [
    [MapPin, 'Location', contact.location],
    [Clock, 'Working hours', site.working_hours],
    [Briefcase, 'Experience', experience],
    [Check, 'Areas served', areas.length ? `${areas.slice(0, 3).join(', ')}${areas.length > 3 ? ` and ${areas.length - 3} more` : ''}` : null],
  ].filter(([, , value]) => value);

  const go = useCallback((id) => {
    setMenu(false);
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    document.getElementById(`ss-${id}`)?.scrollIntoView({ behavior, block: 'start' });
  }, []);
  const move = useCallback((by) => setShown((i) => (i + by + gallery.length) % gallery.length), [gallery.length]);
  const close = useCallback(() => setShown(null), []);
  const askAbout = (name) => { setAsked({ text: `I would like to know more about the "${name}" package.`, at: Date.now() }); go('contact'); };

  return (
    <div className="ss" style={{ '--ss-brand': colours.brand, '--ss-on-brand': colours.onBrand, '--ss-accent': colours.accentText }}>
      <header className="ss-header">
        <div className="ss-wrap ss-bar">
          <button type="button" className="ss-brand" onClick={() => go('home')}><Logo provider={provider} /><span>{provider.name}</span></button>
          <nav className="ss-nav" aria-label="Sections">
            {sections.filter((s) => s.id !== 'process' && s.id !== 'faq').map((s) => (
              <button key={s.id} type="button" className={`ss-link ${active === s.id ? 'on' : ''}`} aria-current={active === s.id || undefined} onClick={() => go(s.id)}>{s.label}</button>
            ))}
          </nav>
          <div className="ss-actions">
            {call && <a className="ss-link ss-phone" href={call}><Phone /> {contact.phone}</a>}
            <button type="button" className="ss-btn" onClick={() => go('contact')}>Enquire now</button>
            <button type="button" className="ss-burger" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-label="Menu">{menu ? <X /> : <Menu />}</button>
          </div>
        </div>
        {menu && (
          <nav className="ss-menu" aria-label="Sections menu">
            {sections.map((s) => <button key={s.id} type="button" onClick={() => go(s.id)}>{s.label}</button>)}
            {call && <a href={call}>Call {contact.phone}</a>}
          </nav>
        )}
      </header>

      <section id="ss-home" className={`ss-hero ${safeUrl(site.cover_image) ? 'ss-has-cover' : ''}`}>
        {safeUrl(site.cover_image) && <Picture src={site.cover_image} alt={site.title} className="ss-hero-img" eager />}
        <div className="ss-wrap ss-hero-in">
          <div>
            <div className="ss-chips">
              <span>{site.category || 'Category'}</span>
              {contact.location && <span><MapPin /> {contact.location}</span>}
              {provider.verified && <span className="ss-verified" title="RNI reviewed this provider's identity documents"><Shield /> Verified provider</span>}
            </div>
            <h1>{site.title || 'Your service title'}</h1>
            {site.tagline && <p className="ss-tagline">{site.tagline}</p>}
            {summary && <p className="ss-lead">{summary.length > 180 ? `${summary.slice(0, 177).trimEnd()}…` : summary}</p>}
            <div className="ss-cta">
              <button type="button" className="ss-btn ss-btn-lg ss-btn-main" onClick={() => go('contact')}>Get a quote <ArrowRight /></button>
              {call && <a className="ss-btn ss-btn-lg ss-btn-ghost" href={call}><Phone /> Call now</a>}
            </div>
          </div>
          <aside className="ss-glance" aria-label="At a glance">
            <p className="ss-glance-label">{price ? 'Starting from' : 'Price'}</p>
            <p className="ss-glance-price">{price || 'On request'} {price && unit && <small>{unit}</small>}</p>
            {glance.length > 0 && (
              <ul>
                {glance.map(([Icon, label, value]) => <li key={label}><Icon /><span><small>{label}</small>{value}</span></li>)}
              </ul>
            )}
            {chat
              ? <a className="ss-btn ss-btn-block" href={chat} target="_blank" rel="noopener noreferrer"><Whatsapp /> Chat on WhatsApp</a>
              : <button type="button" className="ss-btn ss-btn-block" onClick={() => go('contact')}>Send an enquiry</button>}
          </aside>
        </div>
      </section>

      <div className="ss-body">
      <Section id="about" eyebrow="About" title={`About ${provider.name}`}>
        <div className="ss-about">
          <div>
            {provider.about && <p className="ss-text">{provider.about}</p>}
            {site.description && <p className="ss-text">{site.description}</p>}
            {!provider.about && !site.description && <p className="ss-muted">{site.preview ? 'No description has been added yet.' : `${provider.name} offers ${site.category}${contact.location ? ` in ${contact.location}` : ''}.`}</p>}
            {inclusions.length > 0 && (
              <>
                <h3 className="ss-h3">What&apos;s included</h3>
                <ul className="ss-ticks">{inclusions.map((item, i) => <li key={`${item}-${i}`}><Check /> {item}</li>)}</ul>
              </>
            )}
          </div>
          <dl className="ss-facts">
            {provider.profession && <div><dt>Profession</dt><dd>{provider.profession}</dd></div>}
            {provider.experience_years > 0 && <div><dt>Experience</dt><dd>{provider.experience_years} {provider.experience_years === 1 ? 'year' : 'years'}</dd></div>}
            {contact.location && <div><dt>Location</dt><dd>{contact.location}</dd></div>}
            <div><dt>Verification</dt><dd>{provider.verified ? 'Verified by RNI' : 'Not verified'}</dd></div>
            {provider.credentials?.map((c) => <div key={c.title}><dt><Check /> {c.title}</dt><dd className="ss-muted">{c.text}</dd></div>)}
          </dl>
        </div>
      </Section>

      {has('services') && (
        <Section id="services" eyebrow="Services" title={`More from ${provider.name}`}>
          <div className="ss-grid">
            {site.related.map((r) => (
              <Link key={r.id} to={`/service/${r.slug || r.id}`} className="ss-card">
                <Picture src={r.cover_image} alt={r.title} />
                <span className="ss-card-body">
                  <span className="ss-eyebrow">{r.category}</span>
                  <b>{r.title}</b>
                  {(r.tagline || r.description) && <span className="ss-muted clamp-2">{r.tagline || r.description}</span>}
                  <span className="ss-card-foot"><span>{r.price_from > 0 ? `From ${rupees(r.price_from)}` : 'Price on request'}</span><span className="ss-more">View details <ArrowRight /></span></span>
                </span>
              </Link>
            ))}
          </div>
        </Section>
      )}

      {has('why') && (
        <Section id="why" eyebrow="Why choose us" title="What you get">
          <div className="ss-grid ss-fill">
            {site.features.map((f, i) => (
              <div className="ss-feature" key={`${f.title}-${i}`}><span className="ss-num">{String(i + 1).padStart(2, '0')}</span><b>{f.title}</b>{f.text && <p className="ss-muted">{f.text}</p>}</div>
            ))}
          </div>
        </Section>
      )}

      {has('gallery') && (
        <Section id="gallery" eyebrow="Gallery" title="Gallery">
          {gallery.length === 0 ? <p className="ss-muted">No gallery images yet. Without them, visitors will not see this section.</p> : (
            <div className={`ss-gallery ss-g${Math.min(gallery.length, 5)}`}>
              {gallery.map((url, i) => (
                <button type="button" key={`${url}-${i}`} onClick={() => setShown(i)} aria-label={`Open image ${i + 1}`}><Picture src={url} alt={`${site.title} ${i + 1}`} /></button>
              ))}
            </div>
          )}
        </Section>
      )}

      {has('process') && (
        <Section id="process" eyebrow="Process" title="How it works">
          <ol className="ss-steps">
            {site.process_steps.map((s, i) => <li key={`${s.title}-${i}`}><span>{i + 1}</span><div><b>{s.title}</b>{s.text && <p className="ss-muted">{s.text}</p>}</div></li>)}
          </ol>
        </Section>
      )}

      <Section id="pricing" eyebrow="Pricing" title={packages.length ? 'Choose where to start' : 'Pricing'}>
        {packages.length > 0 ? (
          <>
            <div className="ss-grid ss-fill">
              {packages.map((p, i) => (
                <div className="ss-plan" key={`${p.name}-${i}`}>
                  <b>{p.name || 'Package'}</b>
                  <p className="ss-amount">{p.price > 0 ? rupees(Number(p.price)) : 'On request'} {p.price > 0 && p.unit && <small>{p.unit}</small>}</p>
                  {p.text && <ul className="ss-ticks ss-ticks-one">{p.text.split('\n').filter((l) => l.trim()).map((l, n) => <li key={n}><Check /> {l}</li>)}</ul>}
                  <button type="button" className="ss-btn ss-btn-out ss-btn-block" onClick={() => askAbout(p.name)}>Ask about this</button>
                </div>
              ))}
            </div>
            <div className="ss-note">
              {site.pricing_note && <p className="ss-text">{site.pricing_note}</p>}
              <p className="ss-muted">Prices shown are indicative. Ask for a written quote before you agree to anything.</p>
            </div>
          </>
        ) : (
          <div className="ss-price">
            <div>
              <p className="ss-muted">{price ? 'Starting from' : 'Price'}</p>
              <p className="ss-amount">{price || 'On request'} {price && unit && <small>{unit}</small>}</p>
              {site.pricing_note && <p className="ss-text">{site.pricing_note}</p>}
              <p className="ss-muted">The final price depends on your requirement. Ask for a written quote before you agree to anything.</p>
            </div>
            <button type="button" className="ss-btn ss-btn-lg" onClick={() => go('contact')}>Get a quote <ArrowRight /></button>
          </div>
        )}
      </Section>

      {has('faq') && (
        <Section id="faq" eyebrow="FAQ" title="Common questions">
          <div className="ss-faqs">
            {site.faqs.map((q, i) => (
              <details key={`${q.question}-${i}`}><summary>{q.question}<Plus /></summary><p className="ss-text">{q.answer}</p></details>
            ))}
          </div>
        </Section>
      )}

      <Section id="contact" eyebrow="Contact" title="Tell us what you need" lead={`Your enquiry goes straight to ${provider.name}.`}>
        <div className="ss-contact">
          <div>
          <ul className="ss-ways">
            {contact.location && <li><MapPin /><div><b>{contact.location}</b><a href={mapLink(contact.location)} target="_blank" rel="noopener noreferrer">View on map</a></div></li>}
            {call && <li><Phone /><a href={call}>{contact.phone}</a></li>}
            {chat && <li><Whatsapp /><a href={chat} target="_blank" rel="noopener noreferrer">Message on WhatsApp</a></li>}
            {contact.email && <li><Mail /><a href={`mailto:${contact.email}`}>{contact.email}</a></li>}
            {website && <li><Briefcase /><a href={website} target="_blank" rel="noopener noreferrer">{website.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a></li>}
            {site.working_hours && <li><Clock /><span>{site.working_hours}</span></li>}
          </ul>
          {areas.length > 0 && (
            <>
              <h3 className="ss-h3">Areas we serve</h3>
              <ul className="ss-areas">{areas.map((a, i) => <li key={`${a}-${i}`}>{a}</li>)}</ul>
            </>
          )}
          </div>
          {site.preview ? (
            <div className="card card-p"><h3>Enquiry form</h3><p className="muted small mt-1">Visitors enquire here. It is switched off in a preview.</p></div>
          ) : (
            <EnquiryForm key={site.id} serviceId={site.id} contactPhone={contact.phone} title="Request a quote" messageLabel="Your requirement"
                         messagePlaceholder="What do you need, where, and by when?" prefill={asked} />
          )}
        </div>
      </Section>

      </div>

      <div className="ss-band">
        <div className="ss-wrap">
          <div><h2>Ready to talk about your requirement?</h2><p>{site.title}</p></div>
          <div className="ss-cta">
            <button type="button" className="ss-btn ss-btn-lg ss-btn-main" onClick={() => go('contact')}>Enquire today <ArrowRight /></button>
            {call && <a className="ss-btn ss-btn-lg ss-btn-ghost" href={call}><Phone /> {contact.phone}</a>}
          </div>
        </div>
      </div>

      <footer className="ss-footer">
        <div className="ss-wrap ss-foot">
          <div>
            <div className="ss-brand ss-brand-foot"><Logo provider={provider} /><span>{provider.name}</span></div>
            {(site.tagline || summary) && <p>{site.tagline || `${summary.slice(0, 140)}${summary.length > 140 ? '…' : ''}`}</p>}
            {social.length > 0 && <div className="ss-social">{social.map(({ label, Icon, url }) => <a key={label} href={url} target="_blank" rel="noopener noreferrer" aria-label={label}><Icon /></a>)}</div>}
          </div>
          <nav aria-label="Footer">{sections.map((s) => <button key={s.id} type="button" onClick={() => go(s.id)}>{s.label}</button>)}</nav>
          <div>
            {contact.location && <p>{contact.location}</p>}
            {call && <p><a href={call}>{contact.phone}</a></p>}
            {contact.email && <p><a href={`mailto:${contact.email}`}>{contact.email}</a></p>}
            <button type="button" className="ss-btn ss-btn-main" onClick={() => go('contact')}>Enquire now</button>
          </div>
        </div>
        <div className="ss-wrap ss-legal">
          <span>© {new Date().getFullYear()} {provider.name}</span>
          <Link to="/services">More services on RNI Realestate</Link>
        </div>
      </footer>

      <div className="ss-sticky">
        {call && <a className="ss-btn ss-btn-out" href={call}><Phone /> Call</a>}
        <button type="button" className="ss-btn" onClick={() => go('contact')}>Enquire now</button>
      </div>

      {shown !== null && gallery[shown] && <Lightbox images={gallery} index={shown} title={site.title} onClose={close} onMove={move} />}
    </div>
  );
}
