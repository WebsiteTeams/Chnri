// The public components of an investment microsite. Each one reads its
// numbers and terms from `o` (the live listing) and takes only wording and
// layout from the provider's section content. React renders every string as
// text, so nothing a provider types can become markup.
import { useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { Link } from 'react-router-dom';
import { safeUrl } from '../../utils/safeUrl.js';
import { shortDate } from '../../utils/format.js';
import ExpressInterest from '../../components/investment/ExpressInterest.jsx';
import { CATEGORY_LABEL, DOC_KIND_LABEL, FREQUENCY_LABEL, MODEL_LABEL, PROJECT_STATUS_LABEL, RISK_NOTE, paiseLabel, rupeesToPaise, termsLine } from '../../utils/investment.js';

export const LABELS = {
  hero: 'Home', overview: 'Overview', gallery: 'Gallery', projectOverview: 'Project', structure: 'Terms', calculator: 'Calculator',
  financials: 'Financials', timeline: 'Timeline', location: 'Location', provider: 'Provider', documents: 'Documents',
  repayment: 'Repayment & exit', risk: 'Risks', faq: 'FAQ', disclaimers: 'Disclaimers', cta: 'Invest',
};

const Row = ({ k, children }) => (children ? <div className="imx-row"><span>{k}</span><b>{children}</b></div> : null);
const Head = ({ children, sub }) => <header className="imx-head"><h2>{children}</h2>{sub ? <p>{sub}</p> : null}</header>;
const picture = (o, name) => (name ? o.images.find((u) => u.endsWith(`/${name}`)) || null : null);

function KeyFacts({ o }) {
  const facts = [
    ['Investment sought', paiseLabel(o.totalInvestmentPaise)], ['Minimum', paiseLabel(o.minInvestmentPaise)], ['Maximum', paiseLabel(o.maxInvestmentPaise)],
    ['Duration', o.durationMonths ? `${o.durationMonths} months` : null], ['Closing date', o.closingDate && shortDate(o.closingDate)], ['Model', MODEL_LABEL[o.terms?.model]],
  ].filter(([, v]) => v);
  return <div className="imx-facts">{facts.map(([k, v]) => <div key={k} className="imx-fact"><span>{k}</span><b>{v}</b></div>)}</div>;
}

/* ----------------------------------------------------------------- A hero */
function Hero({ s, o }) {
  const c = s.content; const img = picture(o, c.image) || o.images[0] || null;
  return (
    <div className={`imx-hero imx-hero-${s.settings.layout}`} style={s.settings.layout === 'full' && img ? { backgroundImage: `linear-gradient(180deg, rgba(0,0,0,.35), rgba(0,0,0,.65)), url("${encodeURI(img).replace(/[()"']/g, encodeURIComponent)}")` } : undefined}>
      <div className="imx-wrap imx-hero-in">
        <div className="imx-hero-text">
          {c.showBadges && <div className="imx-badges"><span>{CATEGORY_LABEL[o.category]}</span>{o.terms?.model && <span>{MODEL_LABEL[o.terms.model]}</span>}{o.provider?.verified && <span>RNI verified account</span>}</div>}
          <h1>{c.headline || o.title}</h1>
          {(c.subheadline || o.city) && <p>{c.subheadline || [o.locality, o.city].filter(Boolean).join(', ')}</p>}
          <a className="imx-btn" href="#express">{c.ctaLabel || 'Express interest'}</a>
        </div>
        {s.settings.layout === 'split' && img && <img className="imx-hero-img" src={img} alt={o.projectName || o.title} />}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ B overview */
function Overview({ s, o }) {
  const c = s.content;
  return (
    <div className="imx-wrap">
      <Head sub={c.intro}>{c.heading}</Head>
      <KeyFacts o={o} />
      {c.highlights.length > 0 && <ul className="imx-cards">{c.highlights.map((h, i) => <li key={i}><b>{h.label}</b><span>{h.text}</span></li>)}</ul>}
    </div>
  );
}

/* ------------------------------------------------------------- C gallery */
function Gallery({ s, o }) {
  const c = s.content;
  const urls = ((c.images || []).length ? c.images.map((n) => picture(o, n)) : o.images).filter(Boolean);
  const caption = (u) => (c.captions || {})[u.split('/').pop()];
  const [open, setOpen] = useState(null);
  return (
    <div className="imx-wrap">
      <Head>{c.heading}</Head>
      {urls.length === 0 && !(c.showVideos && (o.videos || []).length) && <p className="imx-muted">The provider has not added pictures yet.</p>}
      <div className={`imx-gallery imx-gallery-${s.settings.layout}`}>
        {urls.map((u) => <figure key={u}><button type="button" onClick={() => setOpen(u)} aria-label="Enlarge picture"><img src={u} alt={caption(u) || o.projectName || ''} loading="lazy" /></button>{caption(u) && <figcaption>{caption(u)}</figcaption>}</figure>)}
      </div>
      {c.showVideos && (o.videos || []).map((v) => <iframe key={v.url} className="imx-video" src={v.url} title="Project video" sandbox="allow-scripts allow-same-origin allow-presentation" allowFullScreen loading="lazy" />)}
      {open && <div className="imx-lightbox" role="dialog" aria-modal="true" onClick={() => setOpen(null)}><img src={open} alt="" /><button type="button" aria-label="Close">×</button></div>}
    </div>
  );
}

/* ---------------------------------------------------- D project overview */
function ProjectOverview({ s, o }) {
  const c = s.content;
  return (
    <div className="imx-wrap">
      <Head>{c.heading}</Head>
      <div className="imx-badges imx-badges-dark">{CATEGORY_LABEL[o.category] && <span>{CATEGORY_LABEL[o.category]}</span>}{PROJECT_STATUS_LABEL[o.projectStatus] && <span>{PROJECT_STATUS_LABEL[o.projectStatus]}</span>}{o.totalProjectValuePaise ? <span>Project value {paiseLabel(o.totalProjectValuePaise)}</span> : null}</div>
      <div className={`imx-prose imx-cols-${s.settings.layout === 'two-column' ? 2 : 1}`}>
        {c.blocks.length === 0 ? <p style={{ whiteSpace: 'pre-line' }}>{o.description}</p> : c.blocks.map((b, i) => {
          if (b.kind === 'heading') return <h3 key={i}>{b.text}</h3>;
          if (b.kind === 'list') return <ul key={i}>{b.items.map((x, j) => <li key={j}>{x}</li>)}</ul>;
          return <p key={i} style={{ whiteSpace: 'pre-line' }}>{b.text}</p>;
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- E structure */
function Structure({ s, o }) {
  const c = s.content; const t = o.terms || {};
  return (
    <div className="imx-wrap">
      <Head sub={c.intro}>{c.heading}</Head>
      <div className="imx-panel">
        <p className="imx-model">{MODEL_LABEL[t.model]}</p>
        <p>{o.modelExplanation}</p>
        {c.explainer && <p className="imx-note">{c.explainer}</p>}
        <p className="imx-muted">The terms below are proposed by the provider. What an investor actually receives depends on the signed agreement and on how the project performs.</p>
        <Row k="Proposed terms">{termsLine(t)}</Row>
        <Row k="Payout timing">{FREQUENCY_LABEL[t.returnFrequency]}</Row>
        <Row k="Which revenue counts">{t.revenueDefinition}</Row>
        <Row k="Which costs are deducted">{t.costDefinition}</Row>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- F calculator */
function Calculator({ s, o }) {
  const c = s.content; const model = o.terms?.model;
  const [f, setF] = useState({ amount: '', revenue: '', costs: '' });
  const [res, setRes] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const run = async (e) => {
    e.preventDefault(); setErr(''); setRes(null);
    const body = {};
    for (const [k, key] of [['amount', 'amountPaise'], ['revenue', 'revenuePaise'], ['costs', 'costsPaise']]) {
      if (!f[k].trim()) continue;
      const p = f[k].trim() === '0' ? 0 : rupeesToPaise(f[k]);
      if (p === null) return setErr('Enter amounts as plain numbers');
      body[key] = p;
    }
    setBusy(true);
    try { setRes((await api.post(`/investments/opportunities/${o.id}/calculate`, body)).data.data); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  return (
    <div className="imx-wrap">
      <Head sub={c.intro}>{c.heading}</Head>
      <form className={`imx-panel imx-calc imx-calc-${s.settings.layout}`} onSubmit={run}>
        {o.preview ? <p className="imx-muted">The calculator works on the live page. It uses this listing's own proposed terms and is worked out by RNI's server.</p> : <>
          {model === 'fixed_return'
            ? <label>Amount you are considering (₹)<input inputMode="decimal" value={f.amount} onChange={set('amount')} /></label>
            : <>
              <label>Eligible project revenue to illustrate with (₹)<input inputMode="decimal" value={f.revenue} onChange={set('revenue')} /></label>
              {model === 'net_profit_sharing' && <label>Eligible project costs (₹)<input inputMode="decimal" value={f.costs} onChange={set('costs')} /></label>}
            </>}
          {err && <p className="imx-err" role="alert">{err}</p>}
          <button className="imx-btn" disabled={busy}>{busy ? 'Calculating…' : 'Calculate'}</button>
          {res && (
            <div className="imx-result">
              <table><tbody>
                {res.steps.map((st, i) => <tr key={i}><td>{st.label}<small>{st.formula}</small></td><td>{paiseLabel(st.amountPaise)}</td></tr>)}
                <tr className="imx-total"><td>Illustrative return</td><td>{paiseLabel(res.returnPaise)}</td></tr>
              </tbody></table>
              {res.noDistributableProfit && <p className="imx-err">No distributable profit on these figures, so no profit share would be payable.</p>}
              <p className="imx-muted">{res.notice}</p>
            </div>
          )}
        </>}
      </form>
    </div>
  );
}

/* ---------------------------------------------------------- G financials */
function Bar({ label, value, of, text }) {
  const pct = of ? Math.max(2, Math.min(100, Math.round((Number(value) / Number(of)) * 100))) : null;
  if (pct === null || !Number.isFinite(pct)) return null;
  return (
    <div className="imx-hbar"><div className="imx-hbar-top"><span>{label}</span><b>{text}</b></div>
      <div className="imx-hbar-track" role="img" aria-label={`${label}: ${pct}%`}><div style={{ width: `${pct}%` }} /></div></div>
  );
}

function Financials({ s, o }) {
  const c = s.content;
  const pct = o.totalProjectValuePaise && o.totalInvestmentPaise ? Math.min(100, Math.round((Number(o.totalInvestmentPaise) / Number(o.totalProjectValuePaise)) * 100)) : null;
  return (
    <div className="imx-wrap">
      <Head sub={c.intro}>{c.heading}</Head>
      <div className="imx-panel">
        {s.settings.layout === 'cards' && <>
          <Row k="Total project value">{paiseLabel(o.totalProjectValuePaise)}</Row>
          <Row k="Investment sought">{paiseLabel(o.totalInvestmentPaise)}</Row>
          <Row k="Minimum investment">{paiseLabel(o.minInvestmentPaise)}</Row>
          <Row k="Maximum investment">{paiseLabel(o.maxInvestmentPaise)}</Row>
        </>}
        {s.settings.layout === 'chart' && <>
          <Row k="Total project value">{paiseLabel(o.totalProjectValuePaise)}</Row>
          <Row k="Investment sought">{paiseLabel(o.totalInvestmentPaise)}</Row>
          {pct !== null && <div className="imx-bar"><div className="imx-bar-track" role="img" aria-label={`Investment sought is ${pct}% of the project value`}><div style={{ width: `${pct}%` }} /></div><span>Investment sought is {pct}% of the project value</span></div>}
        </>}
        {s.settings.layout === 'breakdown' && <div className="imx-hbars">
          <Bar label="Investment sought, of the whole project" value={o.totalInvestmentPaise} of={o.totalProjectValuePaise} text={`${paiseLabel(o.totalInvestmentPaise)} of ${paiseLabel(o.totalProjectValuePaise)}`} />
          <Bar label="Smallest investment accepted, of the amount sought" value={o.minInvestmentPaise} of={o.totalInvestmentPaise} text={paiseLabel(o.minInvestmentPaise)} />
          <Bar label="Largest investment accepted, of the amount sought" value={o.maxInvestmentPaise} of={o.totalInvestmentPaise} text={paiseLabel(o.maxInvestmentPaise)} />
          <p className="imx-muted">Bars show each amount as a share of the figure it is compared with. These are the listing's figures, not a forecast.</p>
        </div>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ H timeline */
function Timeline({ s, o }) {
  const c = s.content;
  const bound = [PROJECT_STATUS_LABEL[o.projectStatus] && { label: `Project status: ${PROJECT_STATUS_LABEL[o.projectStatus]}`, state: 'current' }, o.expectedCompletion && { label: 'Expected completion', date: o.expectedCompletion, state: 'upcoming' }].filter(Boolean);
  const items = [...c.items, ...bound];
  const done = c.items.filter((i) => i.state === 'done').length;
  const pct = c.items.length ? Math.round((done / c.items.length) * 100) : 0;
  return (
    <div className="imx-wrap">
      <Head sub="Dates and milestones are reported by the provider and are not verified by RNI.">{c.heading}</Head>
      {c.showProgress && c.items.length > 0 && (
        <div className="imx-progress"><div className="imx-progress-track" role="img" aria-label={`${done} of ${c.items.length} milestones reported as done`}><div style={{ width: `${pct}%` }} /></div><span>{done} of {c.items.length} milestones reported as done</span></div>
      )}
      <ol className={`imx-timeline imx-timeline-${s.settings.layout}`}>
        {items.map((it, i) => <li key={i} className={`is-${it.state}`}><i aria-hidden="true" /><div><b>{it.label}</b>{it.date && <small>{shortDate(it.date)}</small>}{it.description && <p>{it.description}</p>}</div></li>)}
      </ol>
    </div>
  );
}

/* ------------------------------------------------------------ I location */
function Location({ s, o }) {
  const c = s.content; const map = safeUrl(o.mapUrl);
  return (
    <div className="imx-wrap">
      <Head>{c.heading}</Head>
      <div className="imx-panel">
        <p><b>{[o.address, o.locality, o.city].filter(Boolean).join(', ')}</b></p>
        {c.description && <p>{c.description}</p>}
        {c.nearby.length > 0 && <ul className="imx-nearby">{c.nearby.map((n, i) => <li key={i}><span>{n.name}</span><b>{n.distance}</b></li>)}</ul>}
        {map && <a className="imx-btn imx-btn-ghost" href={map} target="_blank" rel="noopener noreferrer">Open in maps</a>}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- J provider */
function Provider({ s, o }) {
  const c = s.content;
  return (
    <div className="imx-wrap">
      <Head>{c.heading}</Head>
      <div className="imx-panel">
        <p><b>{o.provider?.companyName || o.provider?.name}</b>{o.provider?.verified && <span className="imx-pill">RNI verified account</span>}</p>
        {(c.bio || o.providerDetails) && <p style={{ whiteSpace: 'pre-line' }}>{c.bio || o.providerDetails}</p>}
        {c.highlights.length > 0 && <ul className="imx-ticks">{c.highlights.map((h, i) => <li key={i}>{h}</li>)}</ul>}
        <p className="imx-muted">RNI checks that the provider submitted the listed documents. It does not guarantee title, approvals or returns.</p>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- K documents */
function Documents({ s, o, ctx }) {
  const c = s.content; const docs = o.documents || [];
  const byId = Object.fromEntries(docs.map((d) => [d.id, d]));
  const used = new Set();
  const groups = c.groups.map((g) => ({ title: g.title, list: g.docs.map((d) => byId[d]).filter(Boolean) })).filter((g) => g.list.length);
  groups.forEach((g) => g.list.forEach((d) => used.add(d.id)));
  const rest = docs.filter((d) => !used.has(d.id));
  if (rest.length) groups.push({ title: groups.length ? 'Other documents' : '', list: rest });
  const counts = Object.entries(o.documentCounts || {}).map(([k, n]) => `${n} ${(DOC_KIND_LABEL[k] || k).toLowerCase()}`).join(', ');
  return (
    <div className="imx-wrap">
      <Head sub={c.intro}>{c.heading}</Head>
      <div className="imx-panel">
        {groups.length > 0 ? groups.map((g, i) => (
          <div key={i}>{g.title && <h3>{g.title}</h3>}
            <ul className={`imx-docs imx-docs-${s.settings.layout}`}>{g.list.map((d) => <li key={d.id}><span>{DOC_KIND_LABEL[d.kind]}{d.label ? ` – ${d.label}` : ''}</span><button type="button" className="imx-btn imx-btn-ghost" onClick={() => ctx.openDoc(d)}>View</button></li>)}</ul>
          </div>
        )) : <p>The provider has submitted {counts || 'no'} document(s) to RNI. Documents the provider chooses to share are shown to approved investors only.</p>}
        {!ctx.isAuthed && <p className="imx-muted"><Link to={`/login?next=${encodeURIComponent(window.location.pathname)}`}>Sign in</Link> to see documents shared with investors.</p>}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- L repayment */
function Repayment({ s, o }) {
  const c = s.content; const t = o.terms || {};
  return (
    <div className="imx-wrap">
      <Head sub={c.intro}>{c.heading}</Head>
      <div className="imx-panel">
        <Row k="Repayment conditions">{t.repaymentConditions}</Row>
        <Row k="Exit conditions">{t.exitConditions}</Row>
        <Row k="Duration">{o.durationMonths ? `${o.durationMonths} months` : null}</Row>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- M risk */
function Risk({ s, o }) {
  const c = s.content;
  return (
    <div className="imx-wrap">
      <Head>{c.heading}</Head>
      <div className={`imx-panel imx-risk imx-risk-${s.settings.layout}`}>
        <p style={{ whiteSpace: 'pre-line' }}>{o.riskDisclosure}</p>
        {c.extraNote && <p className="imx-note"><b>The provider adds: </b>{c.extraNote}</p>}
        <p className="imx-muted">{RISK_NOTE}</p>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- N faq */
function Faq({ s }) {
  const c = s.content;
  return (
    <div className="imx-wrap">
      <Head>{c.heading}</Head>
      {c.groups.map((g, i) => (
        <div key={i} className="imx-faq">{g.title && <h3>{g.title}</h3>}
          {g.items.map((it, j) => s.settings.layout === 'list'
            ? <div key={j} className="imx-qa"><b>{it.question}</b><p>{it.answer}</p></div>
            : <details key={j} className="imx-qa"><summary>{it.question}</summary><p>{it.answer}</p></details>)}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------- legal disclaimers */
function Disclaimers() {
  return (
    <div className="imx-wrap">
      <div className="imx-legal">
        <b>Important</b>
        <p>{RISK_NOTE}</p>
        <p>RNI is a listing and record-keeping platform. It does not hold investors' money, does not manage investments and does not guarantee any return. Expressing interest is not an investment or a commitment. Any investment is made only under a written agreement between the investor and the provider.</p>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- O cta */
function Cta({ s, o }) {
  const c = s.content;
  return (
    <div className="imx-wrap" id="express">
      <div className={`imx-cta imx-cta-${s.settings.layout}`}>
        <div><h2>{c.heading}</h2>{c.text && <p>{c.text}</p>}</div>
        <div className="imx-cta-act"><ExpressInterest opportunity={o} /></div>
      </div>
    </div>
  );
}

export const SECTION_VIEWS = {
  hero: Hero, overview: Overview, gallery: Gallery, projectOverview: ProjectOverview, structure: Structure, calculator: Calculator,
  financials: Financials, timeline: Timeline, location: Location, provider: Provider, documents: Documents, repayment: Repayment,
  risk: Risk, faq: Faq, disclaimers: Disclaimers, cta: Cta,
};
export const MANDATORY = ['overview', 'structure', 'risk', 'disclaimers', 'cta'];
