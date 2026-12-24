import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import api from '../api/client.js';
import { useSeo } from '../service-site/useSeo.js';
import { Briefcase, Wrench, Check, ArrowRight, Search, Handshake, Shield, Calendar, Layers } from '../components/Icons.jsx';
import ProfessionalCard from '../components/services/ProfessionalCard.jsx';
import { legacyServicesTarget } from '../utils/servicesPlatform.js';

/** /services: two clearly different doors. Old flat-list links (?category=, ?q=, ?city=) go on to /services/listings. */
export default function ServicesLanding() {
  const { search } = useLocation();
  const legacy = legacyServicesTarget(search);
  const [pro, setPro] = useState([]);
  const [home, setHome] = useState([]);
  const [featured, setFeatured] = useState([]);

  useSeo({
    title: 'Services | Professionals and Home Services | RNI Realestate',
    description: 'Find verified architects, engineers, valuers, advocates and consultants, or book trusted plumbing, electrical, painting, cleaning and other home services.',
    canonical: `${window.location.origin}/services`,
  });

  useEffect(() => {
    if (legacy) return;
    api.get('/service-categories', { params: { division: 'professional' } }).then(({ data }) => setPro(data.data || [])).catch(() => {});
    api.get('/service-categories', { params: { division: 'home' } }).then(({ data }) => setHome(data.data || [])).catch(() => {});
    api.get('/professional-services', { params: { limit: 6, sort: 'experience' } }).then(({ data }) => setFeatured(data.data || [])).catch(() => {});
  }, [legacy]);

  if (legacy) return <Navigate to={legacy} replace />;

  return (
    <div className="svc">
      <section className="svc-hero">
        <div className="container">
          <h1>Experts for your property. Help for your home.</h1>
          <p>Hire a verified professional for advice and design work, or book a trusted provider for repairs and upkeep. Two services, each built for how that work really happens.</p>
        </div>
      </section>

      <div className="container">
        <div className="svc-entry">
          <Link to="/services/professionals" className="svc-door pro">
            <div className="ico"><Briefcase width={28} height={28} /></div>
            <h2>Professional Services</h2>
            <p>Find and connect with verified professionals.</p>
            <ul>
              <li><Check width={16} height={16} /> Architects, engineers, valuers, advocates and more</li>
              <li><Check width={16} height={16} /> Portfolios, qualifications and past projects</li>
              <li><Check width={16} height={16} /> Send an enquiry or request a consultation</li>
            </ul>
            <span className="go">Browse professionals <ArrowRight width={18} height={18} /></span>
          </Link>
          <Link to="/services/home" className="svc-door home">
            <div className="ico"><Wrench width={28} height={28} /></div>
            <h2>Home Services</h2>
            <p>Find and book trusted home service providers.</p>
            <ul>
              <li><Check width={16} height={16} /> Plumbing, electrical, AC, painting, cleaning and more</li>
              <li><Check width={16} height={16} /> Clear prices and time slots</li>
              <li><Check width={16} height={16} /> Book and track the job to completion</li>
            </ul>
            <span className="go">Book a home service <ArrowRight width={18} height={18} /></span>
          </Link>
        </div>
      </div>

      <section className="section">
        <div className="container">
          <div>
            <h2 className="mb-2">Professional categories</h2>
            <div className="svc-cats">
              {pro.map((c) => <Link key={c.key} className="svc-cat" to={`/services/professionals?category=${c.key}`}>{c.label}</Link>)}
            </div>
          </div>
        </div>
      </section>

      {featured.length > 0 && (
        <section className="section-sm">
          <div className="container">
            <div className="row-between mb-2"><h2>Featured professionals</h2><Link to="/services/professionals" className="btn btn-ghost btn-sm">See all <ArrowRight width={16} height={16} /></Link></div>
            <div className="pro-grid">{featured.map((p) => <ProfessionalCard key={p.id} p={p} />)}</div>
          </div>
        </section>
      )}

      {home.length > 0 && (
        <section className="section">
          <div className="container">
            <h2 className="mb-2">Home service categories</h2>
            <div className="svc-cats">
              {home.map((c) => <Link key={c.key} className="svc-cat" to={`/services/home?category=${c.key}`}>{c.label}</Link>)}
            </div>
          </div>
        </section>
      )}

      <section className="section-sm">
        <div className="container">
          <h2 className="mb-2">How it works</h2>
          <div className="svc-steps">
            <div className="svc-step"><b>1</b><h4><Search width={16} height={16} /> Find</h4><p className="small muted">Search by category and city. Verified providers are marked.</p></div>
            <div className="svc-step"><b>2</b><h4><Handshake width={16} height={16} /> Connect or book</h4><p className="small muted">Enquire with a professional, or pick a home service and a time slot.</p></div>
            <div className="svc-step"><b>3</b><h4><Shield width={16} height={16} /> Review</h4><p className="small muted">After the work, rate your experience to help the next customer.</p></div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="svc-cta">
            <div><h3>Offer your services on RNI</h3><p>Register once and list as a professional, a home service business, or both.</p></div>
            <Link className="btn btn-primary" to="/register/service">Become a provider</Link>
          </div>
        </div>
      </section>
    </div>
  );
}
