// The enquiries list for either side: the investor's own, or those a provider has received.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../../api/client.js';
import { Empty, LoadError, PageLoader, Pagination } from '../../../components/ui.jsx';
import { ENQUIRY_STATUS, paiseLabel } from '../../../utils/investment.js';
import { timeAgo } from '../../../utils/format.js';

export default function EnquiryList({ side }) {
  const investor = side === 'investor';
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState(null);
  const [state, setState] = useState('ok');
  const base = investor ? '/dashboard/investor/enquiries' : '/dashboard/provider/investments/enquiries';

  useEffect(() => {
    setRows(null); setState('ok');
    api.get(`/investments/enquiries/${investor ? 'mine' : 'received'}`, { params: { page, status: status || undefined } }).then((r) => setRows(r.data))
      .catch((e) => setState(e.response?.data?.code === 'INVESTMENT_ROLE_REQUIRED' ? 'notApproved' : 'failed'));
  }, [page, status, investor]);

  if (state === 'notApproved') return <Empty title={`Your ${investor ? 'investor' : 'provider'} profile is not approved yet`} action={<Link className="btn btn-primary" to="/dashboard/investments">Go to Investments</Link>} />;
  if (state === 'failed') return <LoadError message="Could not load enquiries." onRetry={() => setPage((p) => p)} />;

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2>{investor ? 'My enquiries' : 'Investor enquiries'}</h2>
          <p className="muted small mt-1">{investor ? 'Interest you have expressed. An enquiry is not an investment or a commitment.' : 'Investors interested in your opportunities.'}</p>
        </div>
        <select className="select" style={{ maxWidth: 220 }} aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          {Object.entries(ENQUIRY_STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      {!rows ? <PageLoader label="Loading…" /> : rows.data.length === 0 ? <Empty title="No enquiries yet" /> : (
        <>
          <div className="card table-wrap">
            <table className="tbl">
              <thead><tr><th>Enquiry</th><th>Opportunity</th><th>{investor ? 'Provider' : 'Investor'}</th><th>Amount</th><th>Status</th><th>Updated</th><th></th></tr></thead>
              <tbody>
                {rows.data.map((e) => {
                  const [label, cls] = ENQUIRY_STATUS[e.status];
                  return (
                    <tr key={e.id}>
                      <td className="small"><b>{e.enquiryId}</b></td>
                      <td className="small">{e.opportunity?.title || e.opportunity?.projectName}</td>
                      <td className="small">{investor ? (e.provider?.companyName || e.provider?.name) : e.investor?.name}</td>
                      <td className="small">{paiseLabel(e.amountPaise)}</td>
                      <td><span className={`badge ${cls}`}>{label}</span></td>
                      <td className="small">{timeAgo(e.updatedAt)}</td>
                      <td><Link className="btn btn-xs btn-outline" to={`${base}/${e.id}`}>Open</Link></td>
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
