import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { LazyMotion, MotionConfig, domAnimation, m, useInView } from 'framer-motion';
import api from '../api/client.js';
import SearchBar from '../components/SearchBar.jsx';
import SearchBot from '../components/SearchBot.jsx';
import { ROLES } from '../components/RoleTabs.jsx';
import PropertyCard from '../components/PropertyCard.jsx';
import ProjectCard from '../components/ProjectCard.jsx';
import BankAuctionCard from '../components/BankAuctionCard.jsx';
import AgentCard from '../components/AgentCard.jsx';
import ServiceCard from '../components/ServiceCard.jsx';
import { LoadError, SkeletonGrid } from '../components/ui.jsx';
import Carousel from '../components/Carousel.jsx';
import HeroSlides from '../components/HeroSlides.jsx';
import FairaMembersSection from '../components/faira/FairaMembersSection.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  CountUp, Reveal, Stagger, StaggerItem, fadeIn, fadeUp, imageReveal, scaleReveal, staggerContainer,
} from '../components/motion.jsx';
import { heroCounters, withoutShown } from '../utils/homeData.js';
import { readHomeCache, writeHomeCache } from '../utils/homeCache.js';
import {
  Shield, Handshake, Key, Cube, ArrowRight, Star, Award, Users, Building,
} from '../components/Icons.jsx';
import coimbatoreImg from '../../assets/coimbatore.jpg';
import hyderabadImg from '../../assets/hydrebad.jpg';
import '../styles/home.css';

const CITY_TILES = [
  { name: 'Chennai', img: 'https://images.unsplash.com/photo-1582510003544-4d00b7f74220?auto=format&fit=crop&w=700&q=80' },
  { name: 'Bengaluru', img: 'https://images.unsplash.com/photo-1596176530529-78163a4f7af2?auto=format&fit=crop&w=700&q=80' },
  { name: 'Coimbatore', img: coimbatoreImg },
  { name: 'Hyderabad', img: hyderabadImg },
];

const WHY = [
  { icon: Shield, title: 'Verified listings only', text: 'Every listing is checked for ownership documents and duplicate posts before it goes live.' },
  { icon: Cube, title: '3D walkthroughs', text: 'Shortlist from your sofa. Matterport and 360° tours let you walk the whole home before you visit.' },
  { icon: Handshake, title: 'Zero brokerage from owners', text: 'Deal directly with owners, or work with a RERA registered agent — your choice, always transparent.' },
  { icon: Key, title: 'End-to-end support', text: 'Home loan, legal verification, interiors and shifting — all handled by vetted partners on one platform.' },
];

/** Only quotes from real customers who agreed to be named belong here: add them
 *  with `verified: true`. The section stays off the page while there are none. */
const TESTIMONIALS = [];

/** One home page request: `data` is null while loading, `failed` offers a retry. */
function useHomeData(url, params, pick = (body) => body.data) {
  const key = `${url}?${JSON.stringify(params || {})}`;
  const [state, setState] = useState(() => ({ data: readHomeCache(key), failed: false }));
  const request = useRef({ url, params, pick });
  const load = useCallback(() => {
    const { url: path, params: query, pick: read } = request.current;
    const saved = readHomeCache(key);
    setState({ data: saved, failed: false });
    // with an earlier answer on screen, a failure leaves it there
    const fail = () => setState({ data: saved, failed: !saved });
    api.get(path, query ? { params: query } : undefined)
      .then((r) => {
        const data = read(r.data);
        if (!data) { fail(); return; }
        writeHomeCache(key, data);
        setState({ data, failed: false });
      })
      .catch(fail);
  }, [key]);
  useEffect(() => { load(); }, [load]);
  return { ...state, retry: load };
}

const readList = (body) => (Array.isArray(body?.data) ? body.data : null);

function SectionHead({ id, eyebrow, title, text, to, more, center, light }) {
  return (
    <Reveal className={`sec-head ${center ? 'sec-head-center' : ''}`}>
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h2 id={id}>{title}</h2>
        {text && <p>{text}</p>}
      </div>
      {to && <Link to={to} className={`btn ${light ? 'btn-light' : 'btn-outline'}`}>{more} <ArrowRight /></Link>}
    </Reveal>
  );
}

/** Cards that fill the row, with a short last row centred. `swipe` turns the
 *  list into a sideways row on phones, so the page stays short there. */
function CardGrid({ cols = 4, swipe, items, render }) {
  return (
    <Stagger className={`hm-grid hm-cols-${cols} ${swipe ? 'hm-swipe' : ''}`}>
      {items.map((it) => <StaggerItem key={it.id ?? it.key ?? it.title ?? it.name} className="hm-cell">{render(it)}</StaggerItem>)}
    </Stagger>
  );
}

/** Loading, failure, empty and success for a list that is always on the page. */
function ListState({ source, items = source.data, skeleton = 4, errorTitle, empty, children }) {
  if (source.failed) return <LoadError title={errorTitle} onRetry={source.retry} />;
  if (source.data === null) return <SkeletonGrid count={skeleton} />;
  if (!items.length) return <p className="muted hm-empty">{empty}</p>;
  return children(items);
}

function ProjectShelf({ id, tinted, carousel, eyebrow, title, text, projects }) {
  return (
    <section className={`section ${tinted ? 'section-tint' : ''}`} aria-labelledby={id}>
      <div className="container">
        <SectionHead id={id} eyebrow={eyebrow} title={title} text={text} to="/projects" more="All projects" />
        {carousel ? (
          <Reveal>
            <Carousel label={title.toLowerCase()} perView={3}>
              {projects.map((p) => <ProjectCard key={p.id} project={p} />)}
            </Carousel>
          </Reveal>
        ) : <CardGrid cols={3} items={projects} render={(p) => <ProjectCard project={p} />} />}
      </div>
    </section>
  );
}

function Hero({ stats }) {
  const counters = heroCounters(stats.data);
  const unusable = stats.failed || (stats.data !== null && !counters);
  const rise = { variants: fadeUp };
  return (
    <section className="hero">
      <HeroSlides />
      <m.div className="container hero-inner" variants={staggerContainer} initial="hidden" animate="visible">
        <m.span className="hero-tag" {...rise}><b>NEW</b> 3D walkthroughs on verified homes</m.span>
        <m.h1 {...rise}>Connecting <em>fortuners</em><br />of India.</m.h1>
        <m.p className="lede" {...rise}>
          Buy, rent or invest with confidence. Verified listings from owners, RERA registered
          agents and India&apos;s most trusted builders — all on one network.
        </m.p>

        <m.div className="hm-search" variants={scaleReveal}><SearchBar /></m.div>

        {unusable ? (
          <p className="hm-stats-error" role="status">
            Live figures are unavailable right now.
            <button type="button" className="btn btn-light btn-sm" onClick={stats.retry}>Reload figures</button>
          </p>
        ) : (
          <m.div className="hero-stats" variants={fadeIn} aria-busy={!counters}>
            {counters
              ? counters.map((c) => (
                <div key={c.label}><strong><CountUp value={c.value} suffix={c.suffix} /></strong><span>{c.label}</span></div>
              ))
              : Array.from({ length: 4 }, (_, i) => <div key={i} className="hm-stat-skel" />)}
          </m.div>
        )}
      </m.div>
    </section>
  );
}

export default function Home() {
  const { isAuthed } = useAuth();
  const stats = useHomeData('/stats/public');
  // more than the twelve shown, so that homes also in the elite shelf can be left out
  const featured = useHomeData('/properties', { featured: 'true', limit: 16 }, readList);
  // the ten most recently published auctions that are still upcoming or live
  const auctions = useHomeData('/public/bank-auctions', { sort: 'newest', limit: 10 }, readList);
  const agents = useHomeData('/users', { role: 'agent', limit: 4 }, readList);
  const services = useHomeData('/services', { limit: 4 }, readList);
  const cities = useHomeData('/properties/meta/cities', undefined, readList);
  const [showcase, setShowcase] = useState(() => readHomeCache('showcase'));
  const [showcaseFailed, setShowcaseFailed] = useState(false);

  const loadShowcase = useCallback(() => {
    setShowcaseFailed(false);
    api.get('/home/showcase').then((r) => { writeHomeCache('showcase', r.data.data); setShowcase(r.data.data); }).catch((e) => {
      // an older server does not have this route at all (404): there is nothing to show, so the sections stay out of the page.
      // Any other failure (no connection, a server error) is a real problem and keeps the retry box.
      if (e?.response?.status === 404) setShowcase({ elite_properties: [], featured_projects: [], trending_projects: [] });
      else if (!readHomeCache('showcase')) setShowcaseFailed(true);
    });
  }, []);
  useEffect(() => { loadShowcase(); }, [loadShowcase]);

  // phones hide the floating search button while the hero's own search is on screen
  const heroRef = useRef(null);
  const heroInView = useInView(heroRef, { amount: 0.25, initial: true });

  const elite = showcase?.elite_properties || [];
  const featuredProjects = showcase?.featured_projects || [];
  const trending = withoutShown(showcase?.trending_projects, featuredProjects);
  // wait for the elite shelf before choosing the featured homes, so cards do not swap after they appear
  const featuredReady = showcase !== null || showcaseFailed;
  const featuredItems = featuredReady && featured.data ? withoutShown(featured.data, elite, 4).slice(0, 12) : null;

  const cityCount = (name) => {
    if (!cities.data) return null;
    const count = cities.data.find((c) => c.city === name)?.count;
    return count > 0 ? `${count} ${count === 1 ? 'property' : 'properties'}` : 'Explore listings';
  };

  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">
        <div className={`home ${heroInView ? 'hero-in-view' : ''}`}>
          {/* ------------------------------------------------------- hero */}
          <div ref={heroRef}><Hero stats={stats} /></div>

          {/* ------------------- AI smart search — floating launcher, right edge */}
          <SearchBot />

          {/* -------------------------------------------- featured listings */}
          <section className="section" aria-labelledby="home-properties">
            <div className="container">
              <SectionHead id="home-properties" eyebrow="Handpicked" title="Featured properties"
                           text="Verified homes with complete documentation, real photographs and 3D walkthroughs."
                           to="/properties" more="View all properties" />
              <ListState source={{ ...featured, data: featuredItems }} skeleton={8}
                         errorTitle="We could not load the featured properties" empty="No featured properties to show right now.">
                {(list) => (
                  <Reveal>
                    <Carousel label="featured properties" perView={4} autoPlay={4000}>
                      {list.map((p) => <PropertyCard key={p.id} property={p} />)}
                    </Carousel>
                  </Reveal>
                )}
              </ListState>
            </div>
          </section>

          {/* ------------------------------------------ bank auction properties */}
          <section className="section section-tint" aria-labelledby="home-auctions">
            <div className="container">
              <SectionHead id="home-auctions" eyebrow="Bank auctions" title="Bank auction properties"
                           text="The latest properties banks are auctioning, with reserve price and auction date."
                           to="/bank-auction-properties" more="View all auction properties" />
              <ListState source={auctions} errorTitle="We could not load the auction properties" empty="No upcoming auctions to show right now.">
                {(list) => (
                  <Reveal>
                    <Carousel label="bank auction properties" perView={4}>
                      {list.map((p) => <BankAuctionCard key={p.id} item={p} />)}
                    </Carousel>
                  </Reveal>
                )}
              </ListState>
            </div>
          </section>

          {/* ---------------------------------------------------- services */}
          <section className="section" aria-labelledby="home-services">
            <div className="container">
              <SectionHead id="home-services" eyebrow="Home services" title="Everything after the keys"
                           text="Interiors, legal checks, home loans and shifting — from partners we have vetted."
                           to="/services" more="All services" />
              <ListState source={services} errorTitle="We could not load the services" empty="No services to show right now.">
                {(list) => <CardGrid swipe items={list} render={(s) => <ServiceCard service={s} />} />}
              </ListState>
            </div>
          </section>

          <FairaMembersSection />

          {/* ------------------------------------------------------ agents */}
          <section className="section" aria-labelledby="home-agents">
            <div className="container">
              <SectionHead id="home-agents" eyebrow="Trusted people" title="Top rated agents"
                           text="RERA registered professionals who know their micro-markets inside out."
                           to="/agents" more="Browse agents" />
              <ListState source={agents} errorTitle="We could not load the agents" empty="No agents to show right now.">
                {(list) => <CardGrid swipe items={list} render={(a) => <AgentCard user={a} />} />}
              </ListState>
            </div>
          </section>

          {/* --------------------------------------------------- why choose */}
          <section className="section section-tint" aria-labelledby="home-why">
            <div className="container">
              <SectionHead id="home-why" center eyebrow="Why RNI" title="Property buying, without the guesswork"
                           text="We removed the three things buyers hate most — fake listings, hidden brokerage and endless site visits." />
              <CardGrid items={WHY} render={(w) => {
                const Icon = w.icon;
                return (
                  <article className="ftile card card-hover">
                    <div className="ftile-ic"><Icon aria-hidden="true" /></div>
                    <h3>{w.title}</h3>
                    <p>{w.text}</p>
                  </article>
                );
              }} />
            </div>
          </section>

          {/* --------------------------------------------- elite properties */}
          {elite.length > 0 && (
            <section className="section section-elite" aria-labelledby="home-elite">
              <div className="container">
                <SectionHead id="home-elite" eyebrow="Elite collection" title="Elite properties"
                             text="A selection of premium homes picked by our team." to="/properties" more="View all properties" light />
                <Reveal variants={scaleReveal}>
                  <Carousel label="elite properties" perView={4}>
                    {elite.map((p) => <PropertyCard key={p.id} property={p} />)}
                  </Carousel>
                </Reveal>
              </div>
            </section>
          )}

          {/* ------------------------------------------------------ cities */}
          <section className="section" aria-labelledby="home-cities">
            <div className="container">
              <SectionHead id="home-cities" eyebrow="Locations" title="Explore by city" text="From beachside Chennai apartments to Coimbatore farmhouses." />
              <Stagger className="hm-cities">
                {CITY_TILES.map((c) => (
                  <StaggerItem key={c.name} variants={imageReveal} className="hm-cell">
                    <Link to={`/properties?city=${encodeURIComponent(c.name)}`} className="city">
                      <img src={c.img} alt={`${c.name} city view`} loading="lazy" decoding="async" />
                      <div className="city-txt">
                        <h3>{c.name}</h3>
                        {cityCount(c.name) && <span>{cityCount(c.name)}</span>}
                      </div>
                    </Link>
                  </StaggerItem>
                ))}
              </Stagger>
            </div>
          </section>

          {/* ---------------------------------------------------- projects */}
          {showcaseFailed && (
            <section className="section">
              <div className="container"><LoadError title="We could not load the highlighted projects" onRetry={loadShowcase} /></div>
            </section>
          )}
          {!showcaseFailed && showcase === null && (
            <section className="section section-tint">
              <div className="container"><SkeletonGrid count={3} cols="g-3" /></div>
            </section>
          )}
          {featuredProjects.length > 0 && (
            <ProjectShelf id="home-featured" tinted eyebrow="New launches" title="Featured projects"
                          text="Developments from builders, highlighted by our team." projects={featuredProjects} />
          )}
          {trending.length > 0 && (
            <ProjectShelf id="home-trending" carousel eyebrow="In demand" title="Trending projects"
                          text="Projects worth a look right now." projects={trending} />
          )}

          {/* ------------------------------------------------ testimonials */}
          {TESTIMONIALS.some((t) => t.verified) && (
            <section className="section" aria-labelledby="home-testimonials">
              <div className="container">
                <SectionHead id="home-testimonials" center eyebrow="Testimonials" title="What our customers say" />
                <CardGrid cols={3} items={TESTIMONIALS.filter((t) => t.verified)} render={(t) => (
                  <article className="card card-p hm-quote">
                    <div className="stars mb-2" aria-hidden="true">
                      {Array.from({ length: 5 }).map((_, i) => <Star key={i} />)}
                    </div>
                    <p>&ldquo;{t.text}&rdquo;</p>
                    <div className="row mt-3">
                      {t.img && <img src={t.img} alt="" className="avatar" loading="lazy" />}
                      <div>
                        <div className="strong small">{t.name}</div>
                        <div className="tiny muted">{t.role}</div>
                      </div>
                    </div>
                  </article>
                )} />
              </div>
            </section>
          )}

          {/* ----------------------------------------------------- cta band */}
          <section className="section-sm">
            <div className="container">
              <Reveal variants={scaleReveal} className="cta-band">
                <div>
                  <span className="eyebrow hm-cta-eyebrow">List with us</span>
                  <h2>Post your property free.<br />Reach serious buyers.</h2>
                  <p>
                    Owners, agents and builders all get a full dashboard — listings, 3D tours,
                    lead pipeline and performance insights. No listing fee, ever.
                  </p>
                  <div className="row mt-3 hm-cta-perks">
                    {[
                      { icon: Users, label: 'Direct buyer enquiries' },
                      { icon: Award, label: 'Verified badge' },
                      { icon: Building, label: 'Builder microsites' },
                    ].map(({ icon: Icon, label }) => (
                      <span key={label} className="row small"><Icon aria-hidden="true" /> {label}</span>
                    ))}
                  </div>
                </div>
                <div className="stack hm-cta-actions">
                  <Link to={isAuthed ? '/dashboard/property/new' : '/register?role=owner'} className="btn btn-primary btn-lg">
                    Post property free <ArrowRight />
                  </Link>
                  <Link to="/register?role=builder" className="btn btn-light">I&apos;m a builder</Link>
                </div>
              </Reveal>
            </div>
          </section>

          {/* ----------------------------------------------- role shortcuts */}
          <section className="section-sm hm-roles" aria-labelledby="home-roles">
            <div className="container">
              <SectionHead id="home-roles" center title="Get started on RNI" />
              <CardGrid cols={5} items={ROLES} render={(r) => {
                const Icon = r.icon;
                return (
                  <Link to={`/register?role=${r.key}`} className="card card-p card-hover hm-role">
                    <div className="ftile-ic"><Icon aria-hidden="true" /></div>
                    <h3>{r.title}</h3>
                    <p className="small muted">{r.blurb}</p>
                    <span className="row gold small strong">Get started <ArrowRight /></span>
                  </Link>
                );
              }} />
            </div>
          </section>
        </div>
      </MotionConfig>
    </LazyMotion>
  );
}
