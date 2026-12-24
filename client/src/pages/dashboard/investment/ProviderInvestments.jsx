import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { Empty, LoadError, Notice, PageLoader, Pagination } from '../../../components/ui.jsx';
import ProviderOverview from '../../../components/investment/ProviderOverview.jsx';
import { MODEL_LABEL, OPP_STATUS, paiseLabel } from '../../../utils/investment.js';
import { shortDate } from '../../../utils/format.js';

// what a provider should do next, in plain words
const NEXT = {
  draft: 'Finish the details and submit it for RNI review. It is not public yet.',
  submitted: 'Waiting for RNI to review it. It is not public yet.',
  under_review: 'RNI is reviewing it. It is not public yet.',
  approved: 'Approved by RNI. Press Publish to put it on the public page.',
  rejected: 'RNI asked for changes. Open it, fix them and submit again.',
  published: 'Live on the public Investments page.',
  paused: 'Paused. Resume it to make it public again.',
  closed: 'Closed. It is no longer public.',
};

export default function ProviderInvestments() {
  const [rows, setRows] = useState(null);
  const [page, setPage] = useState(1);
  const [state, setState] = useState('ok'); // ok | failed | notApproved
  const [msg, setMsg] = useState(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    setRows(null); setState('ok');
    api.get('/investments/opportunities/mine', { params: { page } }).then((r) => setRows(r.data))
      .catch((e) => setState(e.response?.data?.code === 'INVESTMENT_ROLE_REQUIRED' ? 'notApproved' : 'failed'));
  }, [page, tick]);

  const publish = async (o) => {
    if (!window.confirm('Publish this opportunity? It will appear on the public Investments page straight away.')) return;
    try { await api.post(`/investments/opportunities/mine/${o.id}/action`, { action: 'publish' }); setMsg(['ok', `“${o.title || o.projectName}” is now live on the public Investments page.`]); setTick((t) => t + 1); } catch (e) { setMsg(['err', errMsg(e)]); }
  };

  if (state === 'notApproved') {
    return <Empty title="Your provider profile is not approved yet" action={<Link className="btn btn-primary" to="/dashboard/investments">Go to Investments</Link>}>Apply as an investment provider and wait for RNI to approve it before listing an opportunity.</Empty>;
  }
  if (state === 'failed') return <LoadError message="Could not load your opportunities." onRetry={() => setPage((p) => p)} />;
  if (!rows) return <PageLoader label="Loading…" />;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <ProviderOverview />
      <div className="row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2>My investment opportunities</h2>
          <p className="muted small">A listing goes public in three steps: you submit it, RNI approves it, then you publish it.</p>
        </div>
        <Link className="btn btn-primary" to="/dashboard/provider/investments/create">New opportunity</Link>
      </div>
      {msg && <Notice type={msg[0]}>{msg[1]}</Notice>}
      {rows.data.length === 0 ? <Empty title="No opportunities yet" /> : (
        <>
          <div className="card table-wrap">
            <table className="tbl">
              <thead><tr><th>Opportunity</th><th>Model</th><th>Seeking</th><th>Status</th><th>Next step</th><th></th></tr></thead>
              <tbody>
                {rows.data.map((o) => {
                  const [label, cls] = OPP_STATUS[o.status];
                  return (
                    <tr key={o.id}>
                      <td><b>{o.title || o.projectName}</b><div className="muted small">{[o.locality, o.city].filter(Boolean).join(', ')}</div></td>
                      <td className="small">{MODEL_LABEL[o.terms?.model] || '–'}</td>
                      <td className="small">{paiseLabel(o.totalInvestmentPaise)}</td>
                      <td><span className={`badge ${cls}`}>{label}</span>{o.adminHold && <div className="tiny err">Paused by RNI</div>}</td>
                      <td className="small" style={{ maxWidth: 240 }}>{NEXT[o.status] ? (o.adminHold ? 'RNI has paused this listing. Contact RNI support.' : NEXT[o.status]) : null}</td>
                      <td><div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        {o.status === 'approved' && !o.adminHold && <button className="btn btn-xs btn-primary" onClick={() => publish(o)}>Publish</button>}
                        {o.status === 'published' && !o.adminHold && <Link className="btn btn-xs btn-outline" to={`/investments/${o.slug || o.id}`}>View public page</Link>}
                        <Link className="btn btn-xs btn-outline" to={`/dashboard/provider/investments/${o.id}/microsite`}>Customize page</Link>
                        <Link className="btn btn-xs btn-outline" to={`/dashboard/provider/investments/${o.id}`}>Open</Link>
                      </div></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination page={rows.page} pages={rows.pages} onChange={setPage} />
        </>
      )}
    </div>
  );
}
