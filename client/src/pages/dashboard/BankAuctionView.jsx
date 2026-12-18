import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api, { errMsg } from '../../api/client.js';
import { LoadError, Notice, PageLoader } from '../../components/ui.jsx';
import { AUCTION_STATUS, DOC_KINDS, PUBLICATION_STATUS, VERIFICATION_STATUS, dateTime } from '../../utils/bankAuction.js';
import { money } from '../../utils/format.js';
import { Document, Edit, Play } from '../../components/Icons.jsx';

const ACTIONS = {
  DRAFT_CREATED: 'Draft started', SUBMITTED: 'Submitted for verification', RESUBMITTED: 'Resubmitted after corrections', REVIEW_STARTED: 'Review started',
  APPROVED: 'Approved', REJECTED: 'Rejected', CORRECTION_REQUESTED: 'Corrections requested', SUSPENDED: 'Suspended', PUBLISHED: 'Published', UNPUBLISHED: 'Taken off the site',
  MATERIAL_EDIT: 'Important details changed: sent back for verification', DOCUMENT_UPLOADED: 'Document uploaded', DOCUMENT_REPLACED: 'Document replaced',
  AUCTION_STATUS_CHANGED: 'Auction status changed', AUCTION_DATES_CHANGED: 'Auction dates changed', BANK_OFFICIAL_VERIFIED: 'Bank official verified', BANK_OFFICIAL_REJECTED: 'Bank official not verified',
};

/** /dashboard/bank-auctions/:id: where one listing stands, what the reviewer said, and what to do next. */
export default function BankAuctionView() {
  const { id } = useParams();
  const [l, setL] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { setL(null); api.get(`/bank-auctions/${id}`).then((r) => setL(r.data.data)).catch((e) => setError(errMsg(e))); }, [id]);

  if (error) return <LoadError message={error} />;
  if (!l) return <PageLoader label="Loading the listing…" />;
  const [vLabel, vClass] = VERIFICATION_STATUS[l.verificationStatus] || [l.verificationStatus, 'badge-outline'];
  const draft = l.publicationStatus === 'DRAFT' && !l.submittedAt;
  const open = l.correctionRequests.filter((c) => !c.resolvedAt);
  const editable = draft || ['CORRECTION_REQUIRED', 'APPROVED'].includes(l.verificationStatus);
  const [aLabel, aClass] = AUCTION_STATUS[l.auctionStatus] || [l.auctionStatus, 'badge-outline'];

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between wrap" style={{ gap: 12 }}>
        <div>
          <Link to="/dashboard/bank-auctions" className="small muted">← All auction listings</Link>
          <h2 className="mt-1">{l.property?.title || 'Untitled listing'}</h2>
          <div className="row wrap mt-1" style={{ gap: 6 }}>
            {draft ? <span className="badge badge-outline">Draft</span> : <span className={`badge ${vClass}`}>{vLabel}</span>}
            {!draft && <span className={`badge ${(PUBLICATION_STATUS[l.publicationStatus] || [])[1] || 'badge-outline'}`}>{(PUBLICATION_STATUS[l.publicationStatus] || [l.publicationStatus])[0]}</span>}
            {l.verificationStatus === 'APPROVED' && <span className={`badge ${aClass}`}>Auction: {aLabel}</span>}
          </div>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          {editable && <Link to={`/dashboard/bank-auction/${l.id}/edit`} className="btn btn-primary"><Edit /> {draft ? 'Continue' : l.verificationStatus === 'CORRECTION_REQUIRED' ? 'Edit and resubmit' : 'Edit'}</Link>}
          <Link to={`/dashboard/video-studio/new?kind=bankAuction&id=${l.id}`} className="btn btn-outline"><Play /> Create Promotional Video</Link>
          {l.publicationStatus === 'PUBLISHED' && l.slug && <Link to={`/bank-auction-properties/${l.slug}`} className="btn btn-outline">View live page</Link>}
        </div>
      </div>

      {l.verificationStatus === 'REJECTED' && <Notice type="err"><b>Not approved.</b> {l.rejectionReason || 'No reason was recorded.'}</Notice>}
      {l.publicationStatus === 'SUSPENDED' && <Notice type="err"><b>Suspended.</b> {l.suspensionReason || ''}</Notice>}
      {open.length > 0 && (
        <Notice type="err">
          <b>The reviewer asked for changes:</b>
          <ul style={{ margin: '6px 0 0 18px' }}>{open.map((c) => <li key={c.id}>{c.field ? <code>{c.field}</code> : null} {c.comment}</li>)}</ul>
        </Notice>
      )}
      {['PENDING', 'UNDER_REVIEW'].includes(l.verificationStatus) && !draft && <Notice type="info">Your listing is waiting for an administrator. You will be notified when there is a decision. It is not on the public site yet.</Notice>}
      {l.verificationStatus === 'APPROVED' && l.publicationStatus !== 'PUBLISHED' && l.publicationStatus !== 'SUSPENDED' && <Notice type="info">Approved, but not published. Contact support if it should be on the site.</Notice>}

      <div className="grid g-2">
        <section className="card card-p">
          <h3>Summary</h3>
          <dl className="ba-rows mt-2">
            <div><dt>Bank</dt><dd>{l.bank?.name || '—'}</dd></div>
            <div><dt>Reference</dt><dd>{l.auction?.referenceNumber || '—'}</dd></div>
            <div><dt>Auction</dt><dd>{dateTime(l.auction?.startAt || l.auction?.startDate)}</dd></div>
            <div><dt>Reserve price</dt><dd>{l.financial?.reservePrice ? money(l.financial.reservePrice) : '—'}</dd></div>
            <div><dt>EMD</dt><dd>{l.financial?.emdAmount ? money(l.financial.emdAmount) : '—'}</dd></div>
            <div><dt>Submitted</dt><dd>{l.submittedAt ? dateTime(l.submittedAt) : 'Not yet'}</dd></div>
          </dl>
        </section>
        <section className="card card-p">
          <h3>Documents</h3>
          <ul className="ba-docs mt-2">
            {l.documents.length === 0 && <li className="muted">No documents yet.</li>}
            {l.documents.map((d) => (
              <li key={d.id}><Document /> {(DOC_KINDS.find((k) => k.kind === d.kind) || {}).label || d.kind}: {d.name} <span className="tiny muted">(version {d.version})</span></li>
            ))}
          </ul>
        </section>
      </div>

      <section className="card card-p">
        <h3>History</h3>
        <ol className="ba-history mt-2">
          {l.history.map((h, i) => (
            <li key={i}><b>{ACTIONS[h.action] || h.action}</b> <span className="tiny muted">{dateTime(h.at)}</span>{h.note ? <p className="small">{h.note}</p> : null}</li>
          ))}
        </ol>
      </section>
    </div>
  );
}
