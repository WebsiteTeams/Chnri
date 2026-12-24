import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../../api/client.js';
import { Empty, LoadError, PageLoader, Pagination } from '../../../components/ui.jsx';
import { AGREEMENT_STATUS, MODEL_LABEL, paiseLabel } from '../../../utils/investment.js';
import { shortDate } from '../../../utils/format.js';

export default function AgreementList({ side }) {
  const investor = side === 'investor';
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState(null);
  const [state, setState] = useState('ok');
  const base = investor ? '/dashboard/investor/agreements' : '/dashboard/provider/investments/agreements';
  useEffect(() => {
    setRows(null); setState('ok');
    api.get(`/investments/agreements/${side}`, { params: { page } }).then((r) => setRows(r.data))
      .catch((e) => setState(e.response?.data?.code === 'INVESTMENT_ROLE_REQUIRED' ? 'notApproved' : 'failed'));
  }, [page, side]);
  if (state === 'notApproved') return <Empty title="Your profile is not approved yet" action={<Link className="btn btn-primary" to="/dashboard/investments">Go to Investments</Link>} />;
  if (state === 'failed') return <LoadError message="Could not load agreements." onRetry={() => setPage((p) => p)} />;
  if (!rows) return <PageLoader label="Loading…" />;
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div>
        <h2>Agreements</h2>
        <p className="muted small mt-1">{investor ? 'Agreements sent to you for signature, and signed ones.' : 'Start an agreement from an enquiry once you are in contact with the investor.'} RNI records the terms and files; it does not verify an agreement’s legal validity.</p>
      </div>
      {rows.data.length === 0 ? <Empty title="No agreements yet" /> : (
        <>
          <div className="card table-wrap"><table className="tbl">
            <thead><tr><th>Agreement</th><th>Opportunity</th><th>{investor ? 'Provider' : 'Investor'}</th><th>Amount</th><th>Model</th><th>Status</th><th>Updated</th><th></th></tr></thead>
            <tbody>{rows.data.map((a) => { const [l, c] = AGREEMENT_STATUS[a.status]; return (
              <tr key={a.id}><td className="small"><b>{a.agreementNo}</b> <span className="muted">v{a.version}</span></td><td className="small">{a.opportunity?.title}</td>
                <td className="small">{investor ? (a.provider?.companyName || a.provider?.name) : a.investor?.name}</td><td className="small">{paiseLabel(a.terms.amountPaise)}</td>
                <td className="small">{MODEL_LABEL[a.terms.model]}</td><td><span className={`badge ${c}`}>{l}</span></td><td className="small">{shortDate(a.signedAt || a.history.at(-1)?.at)}</td>
                <td><Link className="btn btn-xs btn-outline" to={`${base}/${a.id}`}>Open</Link></td></tr>); })}</tbody>
          </table></div>
          <Pagination page={rows.page} pages={rows.pages} onChange={setPage} />
        </>
      )}
    </div>
  );
}
