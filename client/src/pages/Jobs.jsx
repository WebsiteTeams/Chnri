import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../api/client.js';
import { useSeo } from '../service-site/useSeo.js';
import { Crumbs, Empty, LoadError, Pagination } from '../components/ui.jsx';
import { Briefcase, Clock, Filter, MapPin, Search, X } from '../components/Icons.jsx';
import { timeAgo } from '../utils/format.js';
import { CATEGORIES, JOB_TYPE, WORK_MODE, EXPERIENCE, salaryText, experienceText, locationText, deadlineText } from '../utils/jobs.js';

const SITE = 'https://www.rnirealestate.com';

export function JobCard({ job }) {
  const left = deadlineText(job);
  return (
    <article className="card job-card">
      <div className="job-card-top">
        <span className="job-logo" aria-hidden="true"><Briefcase /></span>
        <div className="job-card-head">
          <h3 className="job-clamp"><Link to={`/jobs/${job.slug}`}>{job.title}</Link></h3>
          <p className="muted small job-clamp1">{job.companyName}</p>
        </div>
      </div>
      <p className="job-card-pay">{salaryText(job)}</p>
      <div className="job-card-meta">
        <span><MapPin /> {locationText(job)}</span>
        <span><Briefcase /> {JOB_TYPE[job.jobType]} · {WORK_MODE[job.workMode]}</span>
        <span>{experienceText(job)} experience</span>
      </div>
      <div className="job-card-foot">
        <span className="tiny muted row" style={{ gap: 5 }}><Clock style={{ width: 13, height: 13 }} /> {timeAgo(job.publishedAt)}{left ? ` · ${left}` : ''}</span>
        <Link to={`/jobs/${job.slug}`} className="btn btn-sm btn-outline">View details</Link>
      </div>
    </article>
  );
}

export function JobSkeletons({ count = 6 }) {
  return (
    <div className="grid g-3" aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => <div key={i} className="skel job-skel" />)}
    </div>
  );
}

const SORTS = [['newest', 'Newest first'], ['deadline', 'Closing soon']];
const SALARY_BANDS = [['', 'Any salary'], ['10000', '₹10,000+ / month'], ['20000', '₹20,000+ / month'], ['35000', '₹35,000+ / month'], ['50000', '₹50,000+ / month'], ['100000', '₹1,00,000+ / month']];

export default function Jobs() {
  const [params, setParams] = useSearchParams();
  const [result, setResult] = useState(null);
  const [meta, setMeta] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [q, setQ] = useState(params.get('q') || '');
  const [showFilters, setShowFilters] = useState(false);

  const get = (k) => params.get(k) || '';
  useEffect(() => { setQ(params.get('q') || ''); }, [params]);
  const setParam = (patch) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    if (!('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };

  useSeo({
    title: 'Real estate jobs & requirements | RNI Real Estates',
    description: 'Find real estate, construction, design and property-service jobs posted directly by agents, builders, owners and service providers across India. Apply in a minute.',
    canonical: `${SITE}/jobs`,
  });

  useEffect(() => { api.get('/jobs/meta').then((r) => setMeta(r.data)).catch(() => {}); }, []);

  useEffect(() => {
    let live = true;
    setResult(null); setFailed(false);
    api.get('/jobs', { params: { ...Object.fromEntries(params), limit: 12 } })
      .then((r) => live && setResult(r.data))
      .catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [params, attempt]);

  const filterKeys = ['category', 'city', 'type', 'mode', 'experience', 'minSalary'];
  const active = filterKeys.filter((k) => get(k));
  const clearAll = () => setParams(new URLSearchParams(), { replace: true });

  const filters = (
    <div className="job-filters">
      <label className="field"><span className="tiny strong">Category</span>
        <select className="select" value={get('category')} onChange={(e) => setParam({ category: e.target.value })} aria-label="Category">
          <option value="">All categories</option>
          {(meta?.categories || CATEGORIES).map((c) => <option key={c}>{c}</option>)}
        </select></label>
      <label className="field"><span className="tiny strong">Location</span>
        <select className="select" value={get('city')} onChange={(e) => setParam({ city: e.target.value })} aria-label="Location">
          <option value="">All locations</option>
          {(meta?.cities || []).map((c) => <option key={c.city} value={c.city}>{c.city} ({c.count})</option>)}
        </select></label>
      <label className="field"><span className="tiny strong">Job type</span>
        <select className="select" value={get('type')} onChange={(e) => setParam({ type: e.target.value })} aria-label="Job type">
          <option value="">Any type</option>
          {Object.entries(JOB_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select></label>
      <label className="field"><span className="tiny strong">Work mode</span>
        <select className="select" value={get('mode')} onChange={(e) => setParam({ mode: e.target.value })} aria-label="Work mode">
          <option value="">Any mode</option>
          {Object.entries(WORK_MODE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select></label>
      <label className="field"><span className="tiny strong">Experience</span>
        <select className="select" value={get('experience')} onChange={(e) => setParam({ experience: e.target.value })} aria-label="Experience">
          <option value="">Any experience</option>
          {Object.entries(EXPERIENCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select></label>
      <label className="field"><span className="tiny strong">Salary</span>
        <select className="select" value={get('minSalary')} onChange={(e) => setParam({ minSalary: e.target.value })} aria-label="Salary">
          {SALARY_BANDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select></label>
    </div>
  );

  return (
    <>
      <div className="pagehead">
        <div className="container">
          <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Jobs' }]} />
          <h1>Jobs &amp; requirements</h1>
          <p>Roles posted directly by agents, builders, property owners and service providers. No middlemen — apply and the employer hears from you straight away.</p>
        </div>
      </div>

      <section className="section-sm">
        <div className="container">
          <div className="card card-p mb-3">
            <form className="row job-search" onSubmit={(e) => { e.preventDefault(); setParam({ q: q.trim() }); }} role="search">
              <div className="input-icon job-search-box">
                <Search />
                <input className="input" placeholder="Job title, skill or company…" aria-label="Search jobs" value={q} maxLength={80}
                       onChange={(e) => setQ(e.target.value)} />
              </div>
              <button type="submit" className="btn btn-primary">Search</button>
              <button type="button" className="btn btn-outline job-filter-toggle" aria-expanded={showFilters} onClick={() => setShowFilters((s) => !s)}>
                <Filter /> Filters{active.length ? ` (${active.length})` : ''}
              </button>
            </form>
            <div className={`job-filter-wrap ${showFilters ? 'open' : ''}`}>{filters}</div>
          </div>

          <div className="row-between mb-3" style={{ flexWrap: 'wrap', gap: 10 }}>
            <p className="muted small" aria-live="polite">
              {result ? `${result.total} role${result.total === 1 ? '' : 's'} found` : 'Searching…'}
              {active.length > 0 || get('q') ? <> · <button type="button" className="linklike" onClick={clearAll}>Clear all</button></> : null}
            </p>
            <label className="row small" style={{ gap: 8 }}>Sort
              <select className="select" style={{ width: 160 }} value={get('sort') || 'newest'} onChange={(e) => setParam({ sort: e.target.value === 'newest' ? '' : e.target.value })} aria-label="Sort jobs">
                {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
          </div>

          {active.length > 0 && (
            <div className="job-chips mb-3">
              {active.map((k) => (
                <button key={k} type="button" className="job-chip" onClick={() => setParam({ [k]: '' })} aria-label={`Remove filter ${get(k)}`}>
                  {{ type: JOB_TYPE, mode: WORK_MODE, experience: EXPERIENCE }[k]?.[get(k)] || (k === 'minSalary' ? `₹${Number(get(k)).toLocaleString('en-IN')}+` : get(k))} <X style={{ width: 12, height: 12 }} />
                </button>
              ))}
            </div>
          )}

          {failed ? <LoadError title="Jobs could not be loaded" onRetry={() => setAttempt((n) => n + 1)} />
            : !result ? <JobSkeletons />
              : result.data.length === 0 ? (
                <Empty icon={Briefcase} title="No roles match" action={(active.length > 0 || get('q')) ? <button type="button" className="btn btn-dark" onClick={clearAll}>Clear filters</button> : null}>
                  {(active.length > 0 || get('q')) ? 'Try fewer filters or a different search.' : 'No roles are open right now. Please check back soon.'}
                </Empty>
              ) : (
                <>
                  <div className="grid g-3">{result.data.map((j) => <JobCard key={j.id} job={j} />)}</div>
                  <Pagination page={result.page} pages={result.pages} onChange={(p) => { setParam({ page: String(p) }); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
                </>
              )}

          <div className="card card-p mt-3 job-cta">
            <div>
              <h3>Hiring? Post a requirement for free</h3>
              <p className="muted small">Agents, builders, owners and service providers can publish a role in minutes and manage applicants from their dashboard.</p>
            </div>
            <Link to="/dashboard/jobs/new" className="btn btn-dark">Post a requirement</Link>
          </div>
        </div>
      </section>
    </>
  );
}
