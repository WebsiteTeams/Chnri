// The consultant's overview and referral list. A consultant sees where each
// referral stands, never an investor's amounts, messages or contact details.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../../api/client.js';
import { Empty, LoadError, PageLoader, Pagination } from '../../../components/ui.jsx';
import { Bars, Stat, StatGrid } from '../../../components/investment/Stat.jsx';
import { shortDate } from '../../../utils/format.js';

const STATUS = {
  referred: ['Referred', 'badge-outline'], accepted: ['Accepted', 'badge-navy'], contacted: ['Contacted', 'badge-navy'], meeting_scheduled: ['Meeting scheduled', 'badge-navy'],
  discussion: ['Discussion', 'badge-navy'], agreement_pending: ['Agreement pending', 'badge-gold'], completed: ['Completed', 'badge-green'], rejected: ['Rejected', 'badge-red'],
};

export default function ConsultantDashboard() {
  const [d, setD] = useState(null);
  const [rows, setRows] = useState(null);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [state, setState] = useState('ok');

  useEffect(() => {
    api.get('/investments/dashboard/consultant').then((r) => setD(r.data.data))
      .catch((e) => setState(e.response?.data?.code === 'INVESTMENT_ROLE_REQUIRED' ? 'notApproved' : 'failed'));
  }, []);
  useEffect(() => {
    if (state !== 'ok') return;
    setRows(null);
    api.get('/investments/referrals/mine', { params: { page, status: status || undefined } }).then((r) => setRows(r.data)).catch(() => setRows({ data: [], page: 1, pages: 1 }));
  }, [page, status, state]);

  if (state === 'notApproved') return <Empty title="Your consultant profile is not approved yet" action={<Link className="btn btn-primary" to="/dashboard/investments">Go to Investments</Link>}>Approved agents can refer opportunities to investors, with each investor’s consent.</Empty>;
  if (state === 'failed') return <LoadError message="Could not load your dashboard." />;
  if (!d) return <PageLoader label="Loading…" />;
  const c = d.cards;
  const chart = Object.entries(d.referralsByStatus).map(([k, v]) => ({ name: STATUS[k]?.[0] || k, value: v }));

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div><h2>Investment consultant</h2><p className="muted small mt-1">Refer opportunities to investors, with their consent. Never promise or guarantee a return.</p></div>
        <Link className="btn btn-primary" to="/investments">Browse opportunities to refer</Link>
      </div>
      <StatGrid>
        <Stat label="Referrals" value={c.totalReferrals} />
        <Stat label="Awaiting the investor" value={c.awaitingInvestor} hint="Nothing is shared until they accept" />
        <Stat label="Accepted" value={c.accepted} />
        <Stat label="In progress" value={c.inProgress} />
        <Stat label="Completed" value={c.completed} />
        <Stat label="Declined or ended" value={c.declined} />
      </StatGrid>
      <section className="card card-p stack" style={{ gap: 8 }}><h3 style={{ margin: 0 }}>Referrals by status</h3><Bars data={chart} label="Referrals" /></section>
      <section className="card card-p"><h3 style={{ marginTop: 0 }}>Commissions</h3><p className="small muted">{d.commission.note}</p></section>

      <section className="stack" style={{ gap: 10 }}>
        <div className="row" style={{ justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0 }}>Referral history</h3>
          <select className="select" style={{ maxWidth: 220 }} aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All statuses</option>{Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        {!rows ? <PageLoader label="Loading…" /> : rows.data.length === 0 ? <Empty title="No referrals yet" /> : (
          <>
            <div className="card table-wrap"><table className="tbl">
              <thead><tr><th>Opportunity</th><th>Investor</th><th>Status</th><th>Referred</th><th>Consent</th></tr></thead>
              <tbody>{rows.data.map((r) => (
                <tr key={r.id}>
                  <td className="small">{r.opportunity ? <Link to={`/investments/${r.opportunity.slug || r.opportunity.id}`}>{r.opportunity.title}</Link> : '–'}</td>
                  <td className="small">{r.investor?.name || r.invitedEmail}</td>
                  <td><span className={`badge ${STATUS[r.status][1]}`}>{STATUS[r.status][0]}</span></td>
                  <td className="small">{shortDate(r.createdAt)}</td>
                  <td className="small">{r.consentAt ? shortDate(r.consentAt) : 'Not yet'}</td>
                </tr>))}</tbody>
            </table></div>
            <Pagination page={rows.page} pages={rows.pages} onChange={setPage} />
          </>
        )}
      </section>
    </div>
  );
}
