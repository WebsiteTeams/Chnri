// The investor's overview: what they have agreed, where their enquiries stand,
// referrals waiting for an answer, and recent activity. Returns that nobody has
// recorded are not shown as numbers.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { Empty, LoadError, Notice, PageLoader } from '../../../components/ui.jsx';
import { Bars, Stat, StatGrid } from '../../../components/investment/Stat.jsx';
import { AGREEMENT_STATUS, ENQUIRY_STATUS, paiseLabel } from '../../../utils/investment.js';
import { timeAgo } from '../../../utils/format.js';

function Referrals({ onChange }) {
  const [rows, setRows] = useState(null);
  const [msg, setMsg] = useState('');
  const load = () => api.get('/investments/referrals/incoming').then((r) => setRows(r.data.data.filter((x) => x.status === 'pending'))).catch(() => setRows([]));
  useEffect(() => { load(); }, []);
  if (!rows?.length) return null;
  const answer = async (r, what) => {
    setMsg('');
    try { await api.post(`/investments/referrals/incoming/${r.id}/${what}`, what === 'accept' ? { understood: true } : {}); await load(); onChange(); } catch (e) { setMsg(errMsg(e)); }
  };
  return (
    <section className="card card-p stack" style={{ gap: 10 }}>
      <h3 style={{ margin: 0 }}>Referrals waiting for your answer</h3>
      <p className="muted small">A consultant suggested these. Nothing is shared with anyone until you accept, and accepting does not commit you to invest.</p>
      <Notice type="err">{msg}</Notice>
      {rows.map((r) => (
        <div key={r.id} className="row" style={{ justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', borderTop: '1px solid var(--line, #e7e8ee)', paddingTop: 8 }}>
          <div className="small"><b>{r.opportunity?.title}</b><div className="muted">From {r.consultant?.name}{r.note ? ` — “${r.note}”` : ''}</div>
            {r.opportunity?.slug && <Link to={`/investments/${r.opportunity.slug}`}>View the opportunity</Link>}</div>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn btn-xs btn-primary" onClick={() => answer(r, 'accept')}>Accept</button>
            <button className="btn btn-xs btn-outline" onClick={() => answer(r, 'decline')}>Decline</button>
          </div>
        </div>
      ))}
    </section>
  );
}

export default function InvestorDashboard() {
  const [d, setD] = useState(null);
  const [state, setState] = useState('ok');
  const load = () => { setState('ok'); api.get('/investments/dashboard/investor').then((r) => setD(r.data.data)).catch((e) => setState(e.response?.data?.code === 'INVESTMENT_ROLE_REQUIRED' ? 'notApproved' : 'failed')); };
  useEffect(load, []);

  if (state === 'notApproved') return <Empty title="Your investor profile is not approved yet" action={<Link className="btn btn-primary" to="/dashboard/investments">Set up investor profile</Link>}>Once RNI approves it you can explore opportunities and track your enquiries here.</Empty>;
  if (state === 'failed') return <LoadError message="Could not load your dashboard." onRetry={load} />;
  if (!d) return <PageLoader label="Loading…" />;
  const { cards, returns } = d;
  const chart = Object.entries(d.enquiriesByStatus).map(([k, v]) => ({ name: ENQUIRY_STATUS[k]?.[0] || k, value: v }));

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div><h2>Investor dashboard</h2><p className="muted small">Your enquiries, agreements and returns</p></div>
        <Link className="btn btn-primary btn-sm" to="/investments">Explore opportunities</Link>
      </div>

      <Referrals onChange={load} />

      <StatGrid>
        <Stat label="Active investments" value={cards.activeInvestments} hint={`${paiseLabel(cards.agreedAmountPaise)} agreed`} />
        <Stat label="Invested (verified)" value={paiseLabel(returns.investedPaise)} hint={returns.investmentPendingPaise ? `${paiseLabel(returns.investmentPendingPaise)} awaiting provider` : 'Confirmed by the provider'} />
        <Stat label="Returns received" value={paiseLabel(returns.returnsReceivedPaise)} hint={returns.returnsPendingPaise ? `${paiseLabel(returns.returnsPendingPaise)} awaiting you to verify` : 'Verified by you'} tone={returns.returnsPendingPaise ? 'warn' : undefined} />
        <Stat label="Returns outstanding" value={paiseLabel(returns.returnsOutstandingPaise)} hint={`${paiseLabel(returns.returnsDuePaise)} due in total`} />
        <Stat label="Open enquiries" value={cards.openEnquiries} />
        {cards.agreementsAwaitingSignature > 0 && <Stat label="To sign" value={cards.agreementsAwaitingSignature} tone="warn" hint="Agreements waiting for you" />}
      </StatGrid>
      <p className="tiny muted">{returns.counted ? `Contractual estimate from ${returns.counted} fixed-return agreement${returns.counted > 1 ? 's' : ''}: ${paiseLabel(returns.expectedPaise)}. ` : ''}{returns.note} Agreed, expected and received amounts are always shown separately. Nothing here is a promise of return.</p>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
        <section className="card card-p stack" style={{ gap: 10 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}><h3 style={{ margin: 0 }}>Enquiries by status</h3><Link className="small" to="/dashboard/investor/enquiries">All</Link></div>
          <Bars data={chart} label="Enquiries" />
        </section>
        <section className="card card-p stack" style={{ gap: 10 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}><h3 style={{ margin: 0 }}>Agreements</h3><Link className="small" to="/dashboard/investor/agreements">All</Link></div>
          {d.recentAgreements.length === 0 ? <p className="muted small">None sent to you yet.</p> : d.recentAgreements.map((a) => (
            <div key={a.id} className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
              <Link to={`/dashboard/investor/agreements/${a.id}`} className="small"><b>{a.agreementNo}</b> · {a.opportunity?.title}</Link>
              <span className={`badge ${AGREEMENT_STATUS[a.status][1]}`}>{AGREEMENT_STATUS[a.status][0]}</span>
            </div>
          ))}
        </section>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
        <section className="card card-p stack" style={{ gap: 8 }}>
          <h3 style={{ margin: 0 }}>Recent enquiries</h3>
          {d.recentEnquiries.length === 0 ? <p className="muted small">You have not enquired about anything yet.</p> : d.recentEnquiries.map((e) => (
            <div key={e.id} className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
              <Link to={`/dashboard/investor/enquiries/${e.id}`} className="small"><b>{e.enquiryId}</b> · {e.opportunity?.title} · {paiseLabel(e.amountPaise)}</Link>
              <span className={`badge ${ENQUIRY_STATUS[e.status][1]}`}>{ENQUIRY_STATUS[e.status][0]}</span>
            </div>
          ))}
        </section>
        <section className="card card-p stack" style={{ gap: 8 }}>
          <h3 style={{ margin: 0 }}>Recent updates</h3>
          {d.notifications.length === 0 ? <p className="muted small">Nothing yet.</p> : d.notifications.map((n) => (
            <div key={n.id} className="small">{n.link ? <Link to={n.link}><b>{n.title}</b></Link> : <b>{n.title}</b>}<div className="muted tiny">{timeAgo(n.at)}{n.body ? ` · ${n.body}` : ''}</div></div>
          ))}
        </section>
      </div>
    </div>
  );
}
