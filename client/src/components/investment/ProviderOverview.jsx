import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api/client.js';
import { Bars, Stat, StatGrid } from './Stat.jsx';
import { ENQUIRY_STATUS, OPP_STATUS, paiseLabel } from '../../utils/investment.js';

/** The provider's headline figures, enquiry trend and a row per opportunity. Quietly absent if it cannot load. */
export default function ProviderOverview() {
  const [d, setD] = useState(null);
  useEffect(() => { api.get('/investments/dashboard/provider').then((r) => setD(r.data.data)).catch(() => setD(null)); }, []);
  if (!d) return null;
  const c = d.cards;
  const weekly = d.weekly.map((w) => ({ name: new Date(w.weekStart).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), value: w.enquiries }));
  const byStatus = Object.entries(d.enquiriesByStatus).map(([k, v]) => ({ name: ENQUIRY_STATUS[k]?.[0] || k, value: v }));

  return (
    <div className="stack" style={{ gap: 18 }}>
      <StatGrid>
        <Stat label="Opportunities" value={c.totalOpportunities} hint={`${c.published} published · ${c.pendingApproval} awaiting RNI approval`} />
        <Stat label="Investor enquiries" value={c.totalEnquiries} hint={c.newEnquiries ? `${c.newEnquiries} new` : 'None waiting'} tone={c.newEnquiries ? 'warn' : undefined} />
        <Stat label="Active discussions" value={c.activeDiscussions} />
        <Stat label="Agreements signed" value={c.agreementsSigned} hint={`${c.agreementsInProgress} in progress`} />
        <Stat label="Interest expressed" value={paiseLabel(c.totalInterestPaise)} hint="Sum of open enquiries. Not commitments or payments." />
        <Stat label="Documents under review" value={c.documentsUnderReview} />
      </StatGrid>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
        <section className="card card-p stack" style={{ gap: 8 }}><h3 style={{ margin: 0 }}>New enquiries per week</h3><Bars data={weekly} label="Enquiries" /></section>
        <section className="card card-p stack" style={{ gap: 8 }}><h3 style={{ margin: 0 }}>Enquiries by status</h3><Bars data={byStatus} label="Enquiries" /></section>
      </div>
      {d.perOpportunity.length > 0 && (
        <section className="stack" style={{ gap: 8 }}>
          <h3 style={{ margin: 0 }}>Performance by opportunity</h3>
          <div className="card table-wrap"><table className="tbl">
            <thead><tr><th>Opportunity</th><th>Status</th><th>Seeking</th><th>Enquiries</th><th>Interest</th><th>Signed</th></tr></thead>
            <tbody>{d.perOpportunity.map((o) => (
              <tr key={o.id}><td className="small"><Link to={`/dashboard/provider/investments/${o.id}`}>{o.title}</Link></td>
                <td><span className={`badge ${OPP_STATUS[o.status][1]}`}>{OPP_STATUS[o.status][0]}</span></td>
                <td className="small">{paiseLabel(o.seekingPaise)}</td><td className="small">{o.enquiries}</td><td className="small">{paiseLabel(o.interestPaise)}</td>
                <td className="small">{o.agreementsSigned}{o.agreedPaise ? ` (${paiseLabel(o.agreedPaise)})` : ''}</td></tr>))}</tbody>
          </table></div>
        </section>
      )}
    </div>
  );
}
