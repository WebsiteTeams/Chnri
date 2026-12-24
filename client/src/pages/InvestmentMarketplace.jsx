import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useSeo } from '../service-site/useSeo.js';
import { Crumbs, Empty, LoadError, Notice, Pagination, SkeletonGrid } from '../components/ui.jsx';
import { MapPin } from '../components/Icons.jsx';
import { CATEGORY_LABEL, MODEL_LABEL, PROJECT_STATUS_LABEL, RISK_NOTE, paiseLabel, rupeesToPaise } from '../utils/investment.js';
import { shortDate } from '../utils/format.js';

export function OpportunityCard({ o }) {
  return (
    <article className="card" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      <Link to={`/investments/${o.slug || o.id}`} aria-label={o.title}>
        {o.image ? <img src={o.image} alt="" loading="lazy" style={{ width: '100%', aspectRatio: '16/10', objectFit: 'cover', display: 'block' }} />
          : <div style={{ height: 56, background: 'linear-gradient(120deg, var(--navy-800, #12284a), var(--brand-700, #15803d))' }} />}
      </Link>
      <div className="card-p stack" style={{ gap: 8, flex: 1 }}>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <span className="badge badge-navy">{CATEGORY_LABEL[o.category] || o.category}</span>
          <span className="badge badge-outline">{MODEL_LABEL[o.model]}</span>
        </div>
        <h3 style={{ margin: 0, fontSize: '1.05rem' }}><Link to={`/investments/${o.slug || o.id}`}>{o.projectName || o.title}</Link></h3>
        <p className="muted small row" style={{ gap: 4 }}><MapPin style={{ width: 14, height: 14 }} /> {[o.locality, o.city].filter(Boolean).join(', ')}</p>
        <p className="muted small">By {o.provider?.companyName || o.provider?.name}</p>
        <dl className="small" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 12px', margin: 0 }}>
          <div><dt className="muted">Project value</dt><dd style={{ margin: 0 }}><b>{paiseLabel(o.totalProjectValuePaise)}</b></dd></div>
          <div><dt className="muted">Investment sought</dt><dd style={{ margin: 0 }}><b>{paiseLabel(o.totalInvestmentPaise)}</b></dd></div>
          <div><dt className="muted">Minimum</dt><dd style={{ margin: 0 }}><b>{paiseLabel(o.minInvestmentPaise)}</b></dd></div>
          <div><dt className="muted">Duration</dt><dd style={{ margin: 0 }}><b>{o.durationMonths} months</b></dd></div>
        </dl>
        <p className="tiny muted" style={{ marginTop: 'auto' }}>{PROJECT_STATUS_LABEL[o.projectStatus]}{o.closingDate ? ` · closes ${shortDate(o.closingDate)}` : ''}</p>
      </div>
    </article>
  );
}

export default function InvestmentMarketplace() {
  useSeo({ title: 'Real estate investment opportunities | RNI Real Estates', description: 'Verified real estate investment opportunities from builders and property owners. Review the terms and risks, then enquire.' });
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [amount, setAmount] = useState(params.get('amount') || '');
  const [q, setQ] = useState(params.get('q') || '');
  const page = Math.max(1, Number(params.get('page')) || 1);
  const set = (patch) => setParams((p) => { const n = new URLSearchParams(p); for (const [k, v] of Object.entries({ page: '', ...patch })) { if (v) n.set(k, v); else n.delete(k); } return n; }, { replace: true });
  const get = (k) => params.get(k) || '';
  const amountPaise = rupeesToPaise(get('amount'));
  const filtered = ['q', 'city', 'category', 'model', 'projectStatus', 'maxDuration', 'amount'].some((k) => get(k));

  useEffect(() => {
    setRows(null); setFailed(false);
    const query = { page, limit: 12, sort: get('sort') || undefined, city: get('city') || undefined, category: get('category') || undefined, model: get('model') || undefined,
      projectStatus: get('projectStatus') || undefined, maxDuration: get('maxDuration') || undefined, q: get('q') || undefined, amountPaise: amountPaise || undefined };
    api.get('/investments/opportunities', { params: query }).then((r) => setRows(r.data)).catch(() => setFailed(true));
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const sel = (key, label, options) => (
    <select className="select" aria-label={label} value={get(key)} onChange={(e) => set({ [key]: e.target.value })}>
      <option value="">{label}</option>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );

  return (
    <div className="inv">
      <div className="pagehead">
        <div className="container">
          <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Investments' }]} />
          <h1>Real estate investment opportunities</h1>
          <p>Opportunities posted by builders and property owners and checked for documents by RNI. Read the terms and risks, do your own due diligence, then enquire.</p>
        </div>
      </div>
      <section className="section-sm">
        <div className="container stack" style={{ gap: 16 }}>
          <Notice type="info">{RISK_NOTE}</Notice>
          <form className="card card-p" role="search" onSubmit={(e) => { e.preventDefault(); set({ q: q.trim(), amount: amount.trim() }); }}>
            <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <input className="input" style={{ flex: '1 1 200px' }} placeholder="Search project or location" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
              <input className="input" style={{ flex: '0 1 180px' }} inputMode="decimal" placeholder="I can invest (₹)" aria-label="Amount I can invest in rupees" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <button className="btn btn-primary">Search</button>
            </div>
            <div className="inv-filters" style={{ marginTop: 10 }}>
              <input className="input" placeholder="City" aria-label="City" defaultValue={get('city')} onBlur={(e) => e.target.value.trim() !== get('city') && set({ city: e.target.value.trim() })} />
              {sel('category', 'Any category', Object.entries(CATEGORY_LABEL))}
              {sel('model', 'Any model', Object.entries(MODEL_LABEL))}
              {sel('projectStatus', 'Any project status', Object.entries(PROJECT_STATUS_LABEL))}
              {sel('maxDuration', 'Any duration', [['12', 'Up to 12 months'], ['24', 'Up to 24 months'], ['36', 'Up to 36 months'], ['60', 'Up to 60 months']])}
              <select className="select" aria-label="Sort by" value={get('sort')} onChange={(e) => set({ sort: e.target.value })}>
                <option value="">Recently added</option><option value="investment_required">Investment required</option>
                <option value="project_value">Project value</option><option value="closing_date">Closing date</option>
              </select>
            </div>
            {get('amount') && !amountPaise && <p className="err small mt-1">Enter the amount as a number, such as 500000.</p>}
          </form>
          {failed ? <LoadError message="Could not load opportunities." onRetry={() => setParams(new URLSearchParams(params))} />
            : rows === null ? <SkeletonGrid count={6} cols="g-3" />
              : rows.data.length === 0 ? (
                  filtered
                    ? <Empty title="No opportunities match" action={<button className="btn btn-outline btn-sm" onClick={() => { setQ(''); setAmount(''); setParams(new URLSearchParams()); }}>Clear filters</button>}>Try fewer filters or a different city.</Empty>
                    : <Empty title="No opportunities are live yet" action={['owner', 'builder'].includes(user?.role) ? <Link className="btn btn-primary btn-sm" to="/dashboard/provider/investments">Go to my listings</Link> : null}>
                      {['owner', 'builder'].includes(user?.role)
                        ? 'A listing appears here once RNI has approved it and you have pressed Publish. Your provider profile must also be approved. Check "My listings" for the next step.'
                        : 'New opportunities will appear here as soon as providers publish them. Please check back soon.'}
                    </Empty>)
                : (<>
                  <p className="muted small">{rows.total} {rows.total === 1 ? 'opportunity' : 'opportunities'}</p>
                  <div className="grid g-3">{rows.data.map((o) => <OpportunityCard key={o.id} o={o} />)}</div>
                  <Pagination page={rows.page} pages={rows.pages} onChange={(p) => set({ page: p > 1 ? String(p) : '' })} />
                </>)}
        </div>
      </section>
    </div>
  );
}
