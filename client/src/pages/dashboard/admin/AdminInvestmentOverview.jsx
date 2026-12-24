import { useEffect, useState } from 'react';
import api from '../../../api/client.js';
import { LoadError, PageLoader } from '../../../components/ui.jsx';
import { Bars, Stat, StatGrid } from '../../../components/investment/Stat.jsx';
import { ENQUIRY_STATUS } from '../../../utils/investment.js';

const n = (o, k) => o?.[k] || 0;

export default function AdminInvestmentOverview({ go }) {
  const [d, setD] = useState(null);
  const [failed, setFailed] = useState(false);
  const load = () => { setFailed(false); api.get('/admin/investments/overview').then((r) => setD(r.data.data)).catch(() => setFailed(true)); };
  useEffect(load, []);
  if (failed) return <LoadError message="Could not load the overview." onRetry={load} />;
  if (!d) return <PageLoader label="Loading…" />;
  const o = d.opportunities || {};
  const enq = Object.entries(d.enquiries.byStatus).map(([k, v]) => ({ name: ENQUIRY_STATUS[k]?.[0] || k, value: v }));
  const total = Object.values(o).reduce((a, b) => a + b, 0);
  const waiting = n(o, 'submitted') + n(o, 'under_review');
  const pending = d.investor.pending + d.provider.pending + d.consultant.pending;
  const docs = d.documentsToReview.opportunity + d.documentsToReview.kyc + d.documentsToReview.agreement;
  const link = (tab, label) => <button className="btn btn-xs btn-outline" onClick={() => go(tab)}>{label}</button>;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <StatGrid>
        <Stat label="Opportunities" value={total} hint={`${n(o, 'published')} published · ${n(o, 'approved')} approved · ${n(o, 'rejected')} rejected`} />
        <Stat label="Awaiting review" value={waiting} tone={waiting ? 'warn' : undefined} hint={link('opportunities', 'Review')} />
        <Stat label="People awaiting approval" value={pending} tone={pending ? 'warn' : undefined} hint={<>{d.investor.pending} investors · {d.provider.pending} providers · {d.consultant.pending} consultants {link('approvals', 'Review')}</>} />
        <Stat label="Approved" value={d.investor.approved + d.provider.approved + d.consultant.approved} hint={`${d.investor.approved} investors · ${d.provider.approved} providers · ${d.consultant.approved} consultants`} />
        <Stat label="Enquiries" value={d.enquiries.total} />
        <Stat label="Agreements" value={Object.values(d.agreements || {}).reduce((a, b) => a + b, 0)} hint={<>{n(d.agreements, 'pending_review')} awaiting review · {n(d.agreements, 'signed')} signed {link('agreements', 'Review')}</>} />
        <Stat label="Payments awaiting verification" value={d.payments?.awaitingVerification || 0} hint={<>{d.payments?.verified || 0} verified in total {link('payments', 'Open')}</>} />
        <Stat label="Open complaints" value={d.complaints?.open || 0} tone={d.complaints?.open ? 'warn' : undefined} hint={link('complaints', 'Review')} />
        <Stat label="Documents to review" value={docs} tone={docs ? 'warn' : undefined} hint={`${d.documentsToReview.opportunity} opportunity · ${d.documentsToReview.kyc} verification · ${d.documentsToReview.agreement} agreement`} />
      </StatGrid>
      <section className="card card-p stack" style={{ gap: 8 }}><h3 style={{ margin: 0 }}>Enquiries by status</h3><Bars data={enq} label="Enquiries" /></section>
      <p className="tiny muted">Complaints and reports appear here once they are released. Listing approval is not a guarantee of any property, project or return.</p>
    </div>
  );
}
