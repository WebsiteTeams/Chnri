import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api, { apiBase, TOKEN_KEY } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useSeo } from '../service-site/useSeo.js';
import { safeUrl } from '../utils/safeUrl.js';
import { Crumbs, LoadError, Notice, PageLoader } from '../components/ui.jsx';
import ExpressInterest from '../components/investment/ExpressInterest.jsx';
import { ReportBox } from '../components/investment/Complaints.jsx';
import ReferBox from '../components/investment/ReferBox.jsx';
import InvestmentMicrosite, { isRenderable } from '../microsite/investment/InvestmentMicrosite.jsx';
import { MapPin } from '../components/Icons.jsx';
import { CATEGORY_LABEL, DOC_KIND_LABEL, FREQUENCY_LABEL, MODEL_LABEL, PERIOD_LABEL, PROJECT_STATUS_LABEL, RISK_NOTE, paiseLabel, termsLine } from '../utils/investment.js';
import { shortDate } from '../utils/format.js';

const Row = ({ k, children }) => children ? <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '2px 16px', padding: '7px 0', borderBottom: '1px solid var(--line, #e7e8ee)' }}><span className="muted">{k}</span><b style={{ textAlign: 'right' }}>{children}</b></div> : null;
const Block = ({ title, children }) => <section className="card card-p stack" style={{ gap: 8 }}><h3>{title}</h3>{children}</section>;

export default function InvestmentDetail() {
  const { idOrSlug } = useParams();
  const { isAuthed } = useAuth();
  const [o, setO] = useState(null);
  const [failed, setFailed] = useState(null);
  const [shot, setShot] = useState(0);
  useSeo({ title: o ? `${o.title} | Investment opportunity | RNI Real Estates` : 'Investment opportunity | RNI Real Estates', description: o?.description?.slice(0, 150) });

  useEffect(() => {
    setO(null); setFailed(null);
    api.get(`/investments/opportunities/${idOrSlug}`).then((r) => setO(r.data.data)).catch((e) => setFailed(e.response?.status === 404 ? 'missing' : 'error'));
  }, [idOrSlug, isAuthed]);

  // documents open through the authorised route; the token travels in the header, so fetch then open the bytes
  const openDoc = async (d) => {
    const r = await fetch(`${apiBase}/investments/opportunities/${o.id}/documents/${d.id}/file`, { headers: { Authorization: `Bearer ${localStorage.getItem(TOKEN_KEY)}` } });
    if (!r.ok) return window.alert('That document could not be opened.');
    window.open(URL.createObjectURL(await r.blob()), '_blank', 'noopener');
  };

  if (failed === 'missing') return <div className="container section"><LoadError title="Opportunity not found" message="It may have been closed or taken offline." /></div>;
  if (failed) return <div className="container section"><LoadError message="Could not load this opportunity." /></div>;
  if (!o) return <PageLoader label="Loading…" />;
  // a published microsite changes the look only; every figure and term still comes from `o`
  if (isRenderable(o.microsite)) {
    return (
      <div>
        <InvestmentMicrosite o={o} microsite={o.microsite} ctx={{ openDoc, isAuthed }} />
        <div className="inv"><div className="container stack" style={{ gap: 14, padding: '20px 0 32px', maxWidth: 1080 }}>
          <ReferBox opportunityId={o.id} />
          {isAuthed && <ReportBox opportunityId={o.id} />}
        </div></div>
      </div>
    );
  }
  const t = o.terms || {};
  const map = safeUrl(o.mapUrl);

  return (
    <div className="inv">
      <div className="pagehead">
        <div className="container">
          <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Investments', to: '/investments' }, { label: o.projectName || o.title }]} />
          <h1>{o.title}</h1>
          <p className="row" style={{ gap: 6 }}><MapPin style={{ width: 16, height: 16 }} /> {[o.address, o.city].filter(Boolean).join(', ')}</p>
        </div>
      </div>
      <section className="section-sm">
        <div className="container stack" style={{ gap: 14 }}>
          <Notice type="info">{RISK_NOTE}</Notice>
          <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', alignItems: 'start' }}>
            <div className="stack" style={{ gap: 14 }}>
              {o.images.length > 0 && (
                <div className="card" style={{ overflow: 'hidden' }}>
                  <img src={o.images[shot]} alt={`${o.projectName} photo ${shot + 1}`} style={{ width: '100%', aspectRatio: '16/9', objectFit: 'cover', display: 'block' }} />
                  {o.images.length > 1 && (
                    <div className="row" style={{ gap: 6, padding: 8, overflowX: 'auto' }}>
                      {o.images.map((u, i) => <button key={u} type="button" onClick={() => setShot(i)} aria-label={`Photo ${i + 1}`} style={{ border: i === shot ? '2px solid var(--primary, #5b3fd1)' : '2px solid transparent', padding: 0, background: 'none', borderRadius: 6, flex: '0 0 auto' }}><img src={u} alt="" style={{ width: 84, height: 56, objectFit: 'cover', borderRadius: 4, display: 'block' }} /></button>)}
                    </div>
                  )}
                </div>
              )}
              <Block title="Project overview">
                <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                  <span className="badge badge-navy">{CATEGORY_LABEL[o.category]}</span>{PROJECT_STATUS_LABEL[o.projectStatus] && <span className="badge badge-outline">{PROJECT_STATUS_LABEL[o.projectStatus]}</span>}
                </div>
                <p style={{ whiteSpace: 'pre-line' }}>{o.description}</p>
                {o.videos.map((v) => <iframe key={v.url} src={v.url} title="Project video" sandbox="allow-scripts allow-same-origin allow-presentation" allowFullScreen loading="lazy" style={{ width: '100%', aspectRatio: '16/9', border: 0, borderRadius: 8, marginTop: 8 }} />)}
              </Block>
              <Block title="Location">
                <p>{[o.address, o.locality, o.city].filter(Boolean).join(', ')}</p>
                {map && <a className="btn btn-outline btn-sm" href={map} target="_blank" rel="noopener noreferrer">Open in maps</a>}
              </Block>
              <Block title="Investment model">
                <p><b>{MODEL_LABEL[t.model]}</b></p>
                <p>{o.modelExplanation}</p>
                <p className="small muted">The terms below are proposed by the provider. How much an investor actually receives depends on the signed agreement and on how the project performs.</p>
                <Row k="Proposed terms">{termsLine(t)}</Row>
                <Row k="Payout timing">{FREQUENCY_LABEL[t.returnFrequency]}</Row>
                <Row k="Which revenue counts">{t.revenueDefinition}</Row>
                <Row k="Which costs are deducted">{t.costDefinition}</Row>
                <Row k="Repayment conditions">{t.repaymentConditions}</Row>
                <Row k="Exit conditions">{t.exitConditions}</Row>
              </Block>
              <Block title="Risk disclosure"><p style={{ whiteSpace: 'pre-line' }}>{o.riskDisclosure}</p></Block>
              <Block title="Documents">
                {o.documents.length > 0 ? (
                  <ul className="stack" style={{ gap: 6, paddingLeft: 18 }}>
                    {o.documents.map((d) => <li key={d.id}>{DOC_KIND_LABEL[d.kind]}{d.label ? ` – ${d.label}` : ''} <button className="btn btn-xs btn-outline" onClick={() => openDoc(d)}>View</button></li>)}
                  </ul>
                ) : (
                  <p className="muted small">The provider has submitted {Object.entries(o.documentCounts).map(([k, n]) => `${n} ${DOC_KIND_LABEL[k].toLowerCase()}`).join(', ') || 'no'} document(s) to RNI. Documents the provider chooses to share are shown to approved investors only.</p>
                )}
                {!isAuthed && <p className="small"><Link to="/login">Sign in</Link> to see documents shared with investors.</p>}
              </Block>
            </div>
            <aside className="stack" style={{ gap: 14, position: 'sticky', top: 88 }}>
              <Block title="Investment at a glance">
                <Row k="Total project value">{paiseLabel(o.totalProjectValuePaise)}</Row>
                <Row k="Investment sought">{paiseLabel(o.totalInvestmentPaise)}</Row>
                <Row k="Minimum investment">{paiseLabel(o.minInvestmentPaise)}</Row>
                <Row k="Maximum investment">{paiseLabel(o.maxInvestmentPaise)}</Row>
                <Row k="Duration">{`${o.durationMonths} months`}</Row>
                <Row k="Investment starts">{o.startDate && shortDate(o.startDate)}</Row>
                <Row k="Closing date">{o.closingDate && shortDate(o.closingDate)}</Row>
                <Row k="Expected completion">{o.expectedCompletion && shortDate(o.expectedCompletion)}</Row>
                <div style={{ marginTop: 14 }}>
                  <ExpressInterest opportunity={o} />
                </div>
              </Block>
              <ReferBox opportunityId={o.id} />
              {isAuthed && <ReportBox opportunityId={o.id} />}
              <Block title="Offered by">
                <p><b>{o.provider?.companyName || o.provider?.name}</b>{o.provider?.verified ? <span className="badge badge-green" style={{ marginLeft: 8 }}>RNI verified account</span> : null}</p>
                {o.providerDetails && <p className="small" style={{ whiteSpace: 'pre-line' }}>{o.providerDetails}</p>}
                <p className="tiny muted">RNI checks that the provider submitted the listed documents. It does not guarantee title, approvals or returns.</p>
              </Block>
            </aside>
          </div>
        </div>
      </section>
    </div>
  );
}
