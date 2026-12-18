import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Empty, LoadError, Modal, Notice, Pagination, PageLoader } from '../../components/ui.jsx';
import { AUCTION_STATUS, PUBLICATION_STATUS, VERIFICATION_STATUS, dayOnly } from '../../utils/bankAuction.js';
import { money } from '../../utils/format.js';
import { Building, Plus, Edit, Eye, Trash, Upload } from '../../components/Icons.jsx';

const TABS = [['', 'All'], ['draft', 'Drafts'], ['pending', 'Pending verification'], ['under_review', 'Under review'], ['correction', 'Correction required'], ['approved', 'Approved'], ['published', 'Published'], ['rejected', 'Rejected'], ['completed', 'Completed'], ['expired', 'Expired']];

const Badge = ({ set, value }) => { const [label, cls] = set[value] || [value, 'badge-outline']; return <span className={`badge ${cls}`}>{label}</span>; };

/** /dashboard/bank-auctions: this person's listings and where each stands. */
export default function BankAuctions() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tab = params.get('status') || '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [data, setData] = useState(null);
  const [entitlement, setEntitlement] = useState(null);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(null);

  const load = useCallback(() => {
    setError('');
    api.get('/bank-auctions/my-listings', { params: { status: tab || undefined, page, limit: 10 } }).then((r) => setData(r.data)).catch((e) => setError(errMsg(e)));
  }, [tab, page]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { api.get('/bank-auctions/entitlement').then((r) => setEntitlement(r.data.data)).catch(() => setEntitlement(null)); }, []);

  async function remove() {
    try { await api.delete(`/bank-auctions/${confirm.id}`); toast.success('Draft deleted'); setConfirm(null); load(); } catch (e) { toast.error(errMsg(e)); }
  }

  if (error) return <LoadError title="We could not load your auction listings" message={error} onRetry={load} />;
  if (!data) return <PageLoader label="Loading your auction listings…" />;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row-between wrap" style={{ gap: 12 }}>
        <div>
          <h2>Bank auction listings</h2>
          <p className="muted small mt-1">{data.counts.all} listing{data.counts.all === 1 ? '' : 's'}</p>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <Link to="/dashboard/bank-auction-imports/new" className="btn btn-outline"><Upload /> Bulk Import</Link>
          <Link to="/dashboard/bank-auction/new" className="btn btn-primary"><Plus /> Submit a new auction property</Link>
        </div>
      </div>

      {entitlement && (entitlement.eligible
        ? <Notice type="ok">Your plan allows <b>{entitlement.remaining}</b> more bank auction listing{entitlement.remaining === 1 ? '' : 's'}. A draft costs nothing; one is used when you submit.</Notice>
        : <Notice type="info">{entitlement.reason} Plans are set up by the RNI team. <Link to="/contact" className="strong" style={{ textDecoration: 'underline' }}>Contact us</Link>.</Notice>)}

      <div className="pills" role="tablist" aria-label="Listing status">
        {TABS.map(([k, label]) => (
          <button key={k || 'all'} role="tab" aria-selected={tab === k} className={`pill ${tab === k ? 'on' : ''}`} onClick={() => setParams(k ? { status: k } : {})}>
            {label} <span className="tiny muted">({k ? data.counts[k] ?? 0 : data.counts.all})</span>
          </button>
        ))}
      </div>

      {data.data.length === 0 ? (
        <Empty icon={Building} title={tab ? 'No listings here' : 'You have not submitted a bank auction property yet'}
               action={!tab && <Link to="/dashboard/bank-auction/new" className="btn btn-primary"><Plus /> Submit your first</Link>}>
          {tab ? 'Try another tab.' : 'Each listing is verified by our team before it appears on the public Bank Auction Properties page.'}
        </Empty>
      ) : data.data.map((l) => {
        const isDraft = l.publicationStatus === 'DRAFT';
        const editable = isDraft || ['CORRECTION_REQUIRED', 'APPROVED'].includes(l.verificationStatus);
        return (
          <article key={l.id} className="card owner-card">
            <div className="owner-card-media">{l.coverImage ? <img src={l.coverImage} alt="" loading="lazy" /> : <Building />}</div>
            <div className="owner-card-body">
              <div className="row-between wrap" style={{ gap: 8 }}>
                <div style={{ minWidth: 0 }}>
                  <h4 className="clamp-1">{l.title}</h4>
                  <div className="tiny muted">{[l.bankName, l.city, l.referenceNumber && `Ref ${l.referenceNumber}`, l.auctionDate && `Auction ${dayOnly(l.auctionDate)}`].filter(Boolean).join(' · ')}</div>
                </div>
                <div className="strong nowrap">{l.reservePrice ? money(l.reservePrice) : ''}</div>
              </div>
              <div className="row wrap" style={{ gap: 6 }}>
                {isDraft ? <span className="badge badge-outline">Draft</span> : <Badge set={VERIFICATION_STATUS} value={l.verificationStatus} />}
                {!isDraft && <Badge set={PUBLICATION_STATUS} value={l.publicationStatus} />}
                {!isDraft && l.verificationStatus === 'APPROVED' && <Badge set={AUCTION_STATUS} value={l.auctionStatus} />}
              </div>
              {l.openCorrections > 0 && <p className="tiny err-text">The reviewer asked for {l.openCorrections} change{l.openCorrections === 1 ? '' : 's'}.</p>}
              <div className="row wrap" style={{ gap: 6 }}>
                <Link to={`/dashboard/bank-auctions/${l.id}`} className="btn btn-xs btn-dark"><Eye /> Status and comments</Link>
                {editable && <Link to={`/dashboard/bank-auction/${l.id}/edit`} className="btn btn-xs btn-outline"><Edit /> {isDraft ? 'Continue' : l.verificationStatus === 'CORRECTION_REQUIRED' ? 'Edit and resubmit' : 'Edit'}</Link>}
                {l.publicationStatus === 'PUBLISHED' && l.slug && <Link to={`/bank-auction-properties/${l.slug}`} className="btn btn-xs btn-outline">View live page</Link>}
                {isDraft && <button type="button" className="btn btn-xs btn-danger" onClick={() => setConfirm(l)} aria-label={`Delete draft ${l.title}`}><Trash /></button>}
              </div>
            </div>
          </article>
        );
      })}
      <Pagination page={data.page} pages={data.pages} onChange={(n) => setParams({ ...(tab ? { status: tab } : {}), page: String(n) })} />

      {confirm && (
        <Modal title="Delete this draft?" onClose={() => setConfirm(null)}
               footer={<><button className="btn btn-outline" onClick={() => setConfirm(null)}>Cancel</button><button className="btn btn-danger" onClick={remove}>Delete draft</button></>}>
          <p><b>{confirm.title}</b> and its uploaded documents will be removed. Nothing has been used from your plan.</p>
        </Modal>
      )}
    </div>
  );
}
