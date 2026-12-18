import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Field, LoadError, Modal, Notice, PageLoader } from '../../../components/ui.jsx';
import { AUCTION_STATUS, AUCTION_TYPE_LABEL, CATEGORY_LABEL, DISCLOSURE_LABEL, DOC_KINDS, POSSESSION_LABEL, PUBLICATION_STATUS, VERIFICATION_STATUS, dateTime, dayOnly } from '../../../utils/bankAuction.js';
import { money } from '../../../utils/format.js';
import { Document, Eye, Shield, CheckCircle } from '../../../components/Icons.jsx';

const Badge = ({ set, value }) => { const [label, cls] = set[value] || [value, 'badge-outline']; return <span className={`badge ${cls}`}>{label}</span>; };
const NOTICE_KINDS = ['AUCTION_NOTICE', 'SALE_NOTICE'];
const val = (v) => (v === null || v === undefined || v === '' ? <span className="muted">—</span> : v);

/** Opens a private document: the file needs the reviewer's sign-in, so it is fetched, then shown. */
async function openPrivate(url, toast) {
  try {
    const { data } = await api.get(url, { responseType: 'blob' });
    const href = URL.createObjectURL(data);
    window.open(href, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
  } catch (e) { toast.error(errMsg(e, 'Could not open the document')); }
}

/** /dashboard/admin/bank-auctions/:id: everything a reviewer needs to decide, and the decisions. */
export default function AdminBankAuctionDetail() {
  const { id } = useParams();
  const toast = useToast();
  const [l, setL] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState(null);
  const [checks, setChecks] = useState({});
  const [approval, setApproval] = useState({ publish: true, showInspectionContact: false, notes: '', publicDocumentIds: [] });

  const load = useCallback(() => api.get(`/admin/bank-auctions/${id}`).then((r) => {
    setL(r.data.data);
    const notices = r.data.data.documents.filter((d) => NOTICE_KINDS.includes(d.kind));
    setApproval((a) => ({ ...a, publicDocumentIds: a.publicDocumentIds.length ? a.publicDocumentIds : notices.filter((d) => d.kind === 'AUCTION_NOTICE').map((d) => d.id) }));
  }).catch((e) => setError(errMsg(e))), [id]);
  useEffect(() => { load(); }, [load]);

  const official = l?.submitter?.type === 'BANK_OFFICIAL';
  const items = useMemo(() => (l?.checklistItems || []).filter((i) => i.key !== 'bankOfficialAuthorization' || official), [l, official]);
  const allChecked = items.length > 0 && items.every((i) => checks[i.key]);

  async function act(path, body, message) {
    setBusy(true);
    try {
      const { data } = await api.post(`/admin/bank-auctions/${id}${path}`, body || {});
      toast.success(data.message || message || 'Done');
      setModal(null); await load();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }

  if (error) return <LoadError message={error} />;
  if (!l) return <PageLoader label="Loading the listing…" />;
  const p = l.property || {}; const a = l.auction || {}; const f = l.financial || {}; const g = l.legal || {}; const b = l.bank || {}; const s = l.submitter || {};
  const reviewable = ['PENDING', 'UNDER_REVIEW'].includes(l.verificationStatus) && !!l.submittedAt;
  const approved = l.verificationStatus === 'APPROVED';

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between wrap" style={{ gap: 12 }}>
        <div>
          <Link to="/dashboard/admin/bank-auctions" className="small muted">← All bank auction listings</Link>
          <h2 className="mt-1">{p.title || 'Untitled listing'}</h2>
          <div className="row wrap mt-1" style={{ gap: 6 }}>
            <Badge set={VERIFICATION_STATUS} value={l.verificationStatus} /><Badge set={PUBLICATION_STATUS} value={l.publicationStatus} />
            {approved && <Badge set={AUCTION_STATUS} value={l.auctionStatus} />}
            {l.auctionStatusLocked && <span className="badge badge-amber">Status set by hand</span>}
          </div>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          {l.slug && l.publicationStatus === 'PUBLISHED' && <Link to={`/bank-auction-properties/${l.slug}`} className="btn btn-outline">View public page</Link>}
          {l.submitter && <span className="small muted">Submitted by <b>{l.submittedBy?.name}</b> ({l.submittedBy?.email})</span>}
        </div>
      </div>

      {l.possibleDuplicates?.length > 0 && !l.duplicateAllowed && (
        <Notice type="err">Another listing has the same bank and reference number: {l.possibleDuplicates.map((d) => `${d.title} (${d.verificationStatus})`).join('; ')}. <button className="link-btn strong" onClick={() => setModal('duplicate')}>Allow this as a separate lot</button></Notice>
      )}
      {l.approvedSnapshot && l.verificationStatus !== 'APPROVED' && (
        <Notice type="info">This listing was approved before and changed afterwards. The version approved earlier is kept: reserve price {l.approvedSnapshot.financial?.reservePrice ? money(l.approvedSnapshot.financial.reservePrice) : '—'}, EMD {l.approvedSnapshot.financial?.emdAmount ? money(l.approvedSnapshot.financial.emdAmount) : '—'}, auction {dayOnly(l.approvedSnapshot.auction?.startDate)}.</Notice>
      )}

      {l.imported && (
        <section className="card card-p">
          <h3>Bulk import</h3>
          <p className="small muted mt-1">Created from a spreadsheet, not typed in by hand. It still needs the normal verification; the notice documents and photos are usually missing, so request corrections if so.</p>
          <dl className="ba-rows mt-2">
            <div><dt>Batch</dt><dd><Link to={`/dashboard/admin/bank-auction-imports/${l.imported.batchId}`} className="strong" style={{ textDecoration: 'underline' }}>{l.imported.reference}</Link> · row {l.imported.row}</dd></div>
            <div><dt>Contact</dt><dd>{[l.imported.contactPerson, l.imported.contactNumber, l.imported.contactEmail].filter(Boolean).join(' · ') || val('')}</dd></div>
            <div><dt>Inspection time</dt><dd>{val(l.imported.inspectionTime)}</dd></div>
            <div><dt>Picture files</dt><dd>{l.imported.imageFiles.length ? l.imported.imageFiles.map((n) => <div key={n}>{n} <span className={`badge ${l.imported.imageFilesDone.some((d) => d.toLowerCase() === n.toLowerCase()) ? 'badge-green' : 'badge-amber'}`}>{l.imported.imageFilesDone.some((d) => d.toLowerCase() === n.toLowerCase()) ? 'attached' : 'not uploaded'}</span></div>) : val('')}</dd></div>
            <div><dt>Notes</dt><dd>{val(l.imported.notes)}</dd></div>
            <div><dt>Document links</dt><dd>{l.imported.documentUrls.length ? l.imported.documentUrls.map((u) => <div key={u}><a href={u} target="_blank" rel="noopener noreferrer nofollow" style={{ textDecoration: 'underline', overflowWrap: 'anywhere' }}>{u}</a></div>) : val('')}</dd></div>
          </dl>
          <p className="tiny muted mt-1">These links were typed by the submitter. Open them only if you trust the address; nothing was downloaded.</p>
        </section>
      )}

      <div className="grid g-2">
        <section className="card card-p">
          <h3>Submitter</h3>
          <dl className="ba-rows mt-2">
            <div><dt>Type</dt><dd>{(s.type || '').replace('_', ' ').toLowerCase()}</dd></div>
            <div><dt>Name</dt><dd>{val(s.contactName)}</dd></div><div><dt>Mobile</dt><dd>{val(s.mobileNumber)}</dd></div><div><dt>Email</dt><dd>{val(s.email)}</dd></div>
            <div><dt>Company</dt><dd>{val(s.companyName)}</dd></div><div><dt>Address</dt><dd>{val(s.contactAddress)}</dd></div>
          </dl>
          {l.bankOfficial && (
            <div className="ba-official">
              <h4><Shield /> Bank official verification: <span className={`badge ${l.bankOfficial.status === 'VERIFIED' ? 'badge-green' : l.bankOfficial.status === 'REJECTED' ? 'badge-red' : 'badge-amber'}`}>{l.bankOfficial.status.toLowerCase()}</span></h4>
              <dl className="ba-rows">
                <div><dt>Designation</dt><dd>{val(l.bankOfficial.designation)}</dd></div><div><dt>Official email</dt><dd>{val(l.bankOfficial.officialEmail)}</dd></div>
                <div><dt>Official mobile</dt><dd>{val(l.bankOfficial.officialMobile)}</dd></div><div><dt>Employee ID</dt><dd>{val(l.bankOfficial.employeeId)}</dd></div>
                {l.bankOfficial.note && <div><dt>Note</dt><dd>{l.bankOfficial.note}</dd></div>}
              </dl>
              <div className="row wrap" style={{ gap: 8 }}>
                <button className="btn btn-xs btn-primary" disabled={busy} onClick={() => act('/verify-bank-official', { decision: 'VERIFIED' }, 'Bank official verified')}>Verify identity and authorization</button>
                <button className="btn btn-xs btn-danger" disabled={busy} onClick={() => setModal('official-reject')}>Not verified</button>
              </div>
              <p className="tiny muted mt-1">Check the authorization letter below before verifying. The listing cannot be approved until this is verified.</p>
            </div>
          )}
        </section>

        <section className="card card-p">
          <h3>Bank and auction</h3>
          <dl className="ba-rows mt-2">
            <div><dt>Bank</dt><dd>{val(b.name)}</dd></div><div><dt>Branch</dt><dd>{val(b.branchName)}</dd></div><div><dt>Branch address</dt><dd>{val(b.branchAddress)}</dd></div>
            <div><dt>Secured creditor</dt><dd>{val(b.securedCreditor)}</dd></div><div><dt>Bank contact</dt><dd>{val(b.contactDetails)}</dd></div>
            <div><dt>Reference no.</dt><dd>{val(a.referenceNumber)}</dd></div><div><dt>Notice published</dt><dd>{dayOnly(a.noticeDate)}</dd></div>
            <div><dt>Type / platform</dt><dd>{AUCTION_TYPE_LABEL[a.type] || '—'} · {val(a.platform)}</dd></div>
            <div><dt>Official website</dt><dd>{a.url ? <a href={a.url} target="_blank" rel="noopener noreferrer" className="gold strong">{a.url}</a> : '—'}</dd></div>
            <div><dt>Auction starts</dt><dd>{dateTime(a.startAt)}</dd></div><div><dt>Auction ends</dt><dd>{a.endAt ? dateTime(a.endAt) : '—'}</dd></div>
            <div><dt>Inspection</dt><dd>{a.inspectionStart ? `${dayOnly(a.inspectionStart)} to ${dayOnly(a.inspectionEnd)}` : '—'}</dd></div>
            <div><dt>Inspection contact</dt><dd>{val(a.inspectionContact)}</dd></div>
            <div><dt>EMD deadline</dt><dd>{dayOnly(a.emdDeadline)}</dd></div><div><dt>Bid deadline</dt><dd>{dayOnly(a.bidDeadline)}</dd></div>
          </dl>
        </section>

        <section className="card card-p">
          <h3>Property</h3>
          <dl className="ba-rows mt-2">
            <div><dt>Category / type</dt><dd>{CATEGORY_LABEL[p.category] || '—'} · {val(p.type)}</dd></div>
            <div><dt>Location</dt><dd>{[p.locality, p.city, p.district, p.state, p.pincode].filter(Boolean).join(', ') || '—'}</dd></div>
            <div><dt>Address</dt><dd>{val(p.fullAddress)}</dd></div>
            <div><dt>Map</dt><dd>{p.latitude != null ? `${p.latitude}, ${p.longitude}` : '—'}</dd></div>
            <div><dt>Land area</dt><dd>{p.landArea != null ? `${p.landArea} ${p.landAreaUnit || ''}` : '—'}</dd></div>
            <div><dt>Built-up / age</dt><dd>{p.builtUpArea != null ? `${p.builtUpArea} sq ft` : '—'} · {p.buildingAge != null ? `${p.buildingAge} yrs` : '—'}</dd></div>
            <div><dt>Bedrooms / baths / parking</dt><dd>{[p.bedrooms, p.bathrooms, p.parking].map((x) => (x == null ? '—' : x)).join(' / ')}</dd></div>
            <div><dt>Description</dt><dd>{val(p.description)}</dd></div>
          </dl>
          {p.images?.length > 0 && <div className="row wrap mt-2" style={{ gap: 6 }}>{p.images.slice(0, 6).map((u) => <img key={u} src={u} alt="" style={{ width: 84, height: 62, objectFit: 'cover', borderRadius: 8 }} loading="lazy" />)}</div>}
        </section>

        <section className="card card-p">
          <h3>Price and legal</h3>
          <dl className="ba-rows mt-2">
            <div><dt>Reserve price</dt><dd>{f.reservePrice ? money(f.reservePrice) : '—'}</dd></div><div><dt>EMD</dt><dd>{f.emdAmount ? money(f.emdAmount) : '—'} {f.emdPercentage ? `(${f.emdPercentage}%)` : ''}</dd></div>
            <div><dt>Incremental bid</dt><dd>{f.incrementalBidAmount ? money(f.incrementalBidAmount) : '—'}</dd></div><div><dt>Valuation</dt><dd>{f.propertyValuation ? money(f.propertyValuation) : '—'}</dd></div>
            <div><dt>Outstanding dues</dt><dd>{f.outstandingDues ? money(f.outstandingDues) : '—'}</dd></div>
            <div><dt>Possession</dt><dd>{POSSESSION_LABEL[g.possessionStatus] || '—'}</dd></div><div><dt>Litigation</dt><dd>{DISCLOSURE_LABEL[g.pendingLitigation] || '—'} {g.litigationDetails || ''}</dd></div>
            <div><dt>Title documents</dt><dd>{DISCLOSURE_LABEL[g.titleDocumentAvailability] || '—'}</dd></div><div><dt>Occupancy</dt><dd>{val(g.occupancyStatus)}</dd></div>
            <div><dt>Encumbrance</dt><dd>{val(g.encumbranceDetails)}</dd></div>
            <div><dt>Borrower / guarantor</dt><dd>{val(g.borrowerName)} / {val(g.guarantorName)} <span className="tiny muted">(never public)</span></dd></div>
            <div><dt>Case reference</dt><dd>{val(g.caseReferenceNumber)} <span className="tiny muted">(never public)</span></dd></div>
          </dl>
        </section>
      </div>

      <section className="card card-p">
        <h3>Documents</h3>
        <p className="tiny muted">Opening a document is recorded. Only an official notice can be shown to visitors, and only the ones ticked on approval.</p>
        <ul className="ba-docs mt-2">
          {l.documents.map((d) => (
            <li key={d.id}>
              <Document /> <b>{(DOC_KINDS.find((k) => k.kind === d.kind) || {}).label || d.kind}</b>: {d.name} <span className="tiny muted">(version {d.version})</span>
              <button className="btn btn-xs btn-outline" onClick={() => openPrivate(`/admin/bank-auctions/${id}/documents/${d.id}/file`, toast)}><Eye /> Open</button>
              {reviewable && NOTICE_KINDS.includes(d.kind) && (
                <label className="checkline tiny"><input type="checkbox" checked={approval.publicDocumentIds.includes(d.id)} onChange={(e) => setApproval((x) => ({ ...x, publicDocumentIds: e.target.checked ? [...x.publicDocumentIds, d.id] : x.publicDocumentIds.filter((i) => i !== d.id) }))} /> Show to visitors</label>
              )}
              {d.publicApproved && <span className="badge badge-green">Public</span>}
            </li>
          ))}
          {l.documents.length === 0 && <li className="muted">No documents were uploaded.</li>}
        </ul>
        {l.allDocuments.length > l.documents.length && <p className="tiny muted mt-1">{l.allDocuments.length - l.documents.length} earlier version(s) are kept on record.</p>}
      </section>

      {reviewable && (
        <section className="card card-p">
          <h3>Verification checklist</h3>
          <p className="tiny muted">Tick each item once you have checked it against the official notice. Approval needs every item.</p>
          <div className="ba-checks mt-2">
            {items.map((i) => <label key={i.key} className="checkline"><input type="checkbox" checked={!!checks[i.key]} onChange={(e) => setChecks((c) => ({ ...c, [i.key]: e.target.checked }))} /> {i.label}</label>)}
          </div>
          <div className="row wrap mt-2" style={{ gap: 18 }}>
            <label className="checkline"><input type="checkbox" checked={approval.publish} onChange={(e) => setApproval((x) => ({ ...x, publish: e.target.checked }))} /> Publish on the public site when approved</label>
            <label className="checkline"><input type="checkbox" checked={approval.showInspectionContact} onChange={(e) => setApproval((x) => ({ ...x, showInspectionContact: e.target.checked }))} /> The bank allows showing the inspection contact</label>
          </div>
          <Field label="Notes (kept on record)" className="mt-2"><textarea className="textarea" rows={2} maxLength={1000} value={approval.notes} onChange={(e) => setApproval((x) => ({ ...x, notes: e.target.value }))} /></Field>
        </section>
      )}

      <section className="card card-p">
        <h3>Decisions</h3>
        <div className="row wrap mt-2" style={{ gap: 8 }}>
          {l.verificationStatus === 'PENDING' && l.submittedAt && <button className="btn btn-outline" disabled={busy} onClick={() => act('/start-review')}>Start review</button>}
          {reviewable && <button className="btn btn-primary" disabled={busy || !allChecked} onClick={() => act('/approve', { ...approval, checklist: checks }, 'Approved')}><CheckCircle /> Approve{approval.publish ? ' and publish' : ''}</button>}
          {(reviewable || approved) && <button className="btn btn-outline" disabled={busy} onClick={() => setModal('corrections')}>Request corrections</button>}
          {l.submittedAt && l.verificationStatus !== 'REJECTED' && <button className="btn btn-danger" disabled={busy} onClick={() => setModal('reject')}>Reject</button>}
          {approved && l.publicationStatus !== 'PUBLISHED' && <button className="btn btn-primary" disabled={busy} onClick={() => act('/publish')}>{l.publicationStatus === 'SUSPENDED' ? 'Lift suspension and publish' : 'Publish'}</button>}
          {l.publicationStatus === 'PUBLISHED' && <button className="btn btn-outline" disabled={busy} onClick={() => act('/unpublish')}>Take off the site</button>}
          {l.submittedAt && l.publicationStatus !== 'SUSPENDED' && <button className="btn btn-outline" disabled={busy} onClick={() => setModal('suspend')}>Suspend</button>}
          {l.submittedAt && <button className="btn btn-outline" disabled={busy} onClick={() => setModal('auction')}>Update auction status or dates</button>}
        </div>
        {reviewable && !allChecked && <p className="tiny muted mt-1">Tick every checklist item to enable Approve.</p>}
      </section>

      <section className="card card-p">
        <h3>Verification history</h3>
        <ol className="ba-history mt-2">
          {l.history.map((h) => <li key={h.id}><b>{h.action.replace(/_/g, ' ').toLowerCase()}</b> <span className="tiny muted">{dateTime(h.at)} · {h.actor ? `${h.actor.name} (${h.actor.role})` : 'system'}</span>{h.note ? <p className="small">{h.note}</p> : null}</li>)}
        </ol>
      </section>

      {modal === 'reject' && <ReasonModal title="Reject this listing" label="Reason (shown to the submitter)" action="Reject" busy={busy} onClose={() => setModal(null)} onSubmit={(reason) => act('/reject', { reason })} />}
      {modal === 'suspend' && <ReasonModal title="Suspend this listing" label="Reason" action="Suspend" busy={busy} onClose={() => setModal(null)} onSubmit={(reason) => act('/suspend', { reason })} />}
      {modal === 'duplicate' && <ReasonModal title="Allow a duplicate" label="Why is this a legitimate separate listing?" action="Allow" busy={busy} onClose={() => setModal(null)} onSubmit={(reason) => act('/allow-duplicate', { reason })} />}
      {modal === 'official-reject' && <ReasonModal title="Bank official not verified" label="Why?" action="Save" busy={busy} onClose={() => setModal(null)} onSubmit={(note) => act('/verify-bank-official', { decision: 'REJECTED', note })} />}
      {modal === 'corrections' && <CorrectionsModal busy={busy} onClose={() => setModal(null)} onSubmit={(comments) => act('/request-corrections', { comments })} />}
      {modal === 'auction' && <AuctionModal l={l} busy={busy} onClose={() => setModal(null)} onSubmit={(body) => act('/update-auction-status', body)} />}
    </div>
  );
}

function ReasonModal({ title, label, action, busy, onClose, onSubmit }) {
  const [text, setText] = useState('');
  return (
    <Modal title={title} onClose={onClose} footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-danger" disabled={busy || text.trim().length < 5} onClick={() => onSubmit(text.trim())}>{action}</button></>}>
      <Field label={label} required><textarea className="textarea" rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} autoFocus /></Field>
    </Modal>
  );
}

function CorrectionsModal({ busy, onClose, onSubmit }) {
  const [rows, setRows] = useState([{ field: '', comment: '' }]);
  const set = (i, k, v) => setRows((r) => r.map((x, n) => (n === i ? { ...x, [k]: v } : x)));
  const valid = rows.filter((r) => r.comment.trim().length >= 3);
  return (
    <Modal title="Request corrections" onClose={onClose} footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || !valid.length} onClick={() => onSubmit(valid.map((r) => ({ field: r.field.trim() || undefined, comment: r.comment.trim() })))}>Send to the submitter</button></>}>
      <p className="small muted">Say exactly what to fix. The listing goes back to the submitter and comes off the public site until they resubmit.</p>
      {rows.map((r, i) => (
        <div key={i} className="stack" style={{ gap: 6, marginTop: 10 }}>
          <input className="input" placeholder="Field (optional), e.g. financial.reservePrice" aria-label={`Field ${i + 1}`} value={r.field} onChange={(e) => set(i, 'field', e.target.value)} maxLength={80} />
          <textarea className="textarea" rows={2} placeholder="What needs to change" aria-label={`Comment ${i + 1}`} value={r.comment} onChange={(e) => set(i, 'comment', e.target.value)} maxLength={500} />
        </div>
      ))}
      <button type="button" className="btn btn-xs btn-outline mt-2" onClick={() => setRows((r) => [...r, { field: '', comment: '' }])}>Add another comment</button>
    </Modal>
  );
}

function AuctionModal({ l, busy, onClose, onSubmit }) {
  const [status, setStatus] = useState('');
  const [reason, setReason] = useState('');
  const [startDate, setStartDate] = useState(String(l.auction?.startDate || '').slice(0, 10));
  const [time, setTime] = useState(l.auction?.time || '');
  const [endDate, setEndDate] = useState(String(l.auction?.endDate || '').slice(0, 10));
  const body = () => {
    const out = {};
    if (status) out.status = status;
    if (reason.trim()) out.reason = reason.trim();
    if (startDate && startDate !== String(l.auction?.startDate || '').slice(0, 10)) out.startDate = startDate;
    if (time && time !== l.auction?.time) out.time = time;
    if (endDate !== String(l.auction?.endDate || '').slice(0, 10)) out.endDate = endDate || null;
    return out;
  };
  return (
    <Modal title="Update the auction" onClose={onClose} footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || !Object.keys(body()).length} onClick={() => onSubmit(body())}>Save</button></>}>
      <p className="small muted">Current status: <b>{l.auctionStatus.toLowerCase()}</b>{l.auctionStatusLocked ? ' (set by hand: dates do not change it)' : ' (follows the dates)'}.</p>
      <Field label="Set the status">
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Leave as it is</option>
          <option value="AUTO">Follow the dates again</option>
          {['UPCOMING', 'LIVE', 'COMPLETED', 'EXPIRED', 'CANCELLED'].map((s) => <option key={s} value={s}>{s.toLowerCase()}</option>)}
        </select>
      </Field>
      <div className="form-grid mt-2">
        <Field label="Auction date (postponed?)"><input className="input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></Field>
        <Field label="Start time"><input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        <Field label="End date"><input className="input" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></Field>
      </div>
      <Field label={status === 'CANCELLED' ? 'Reason (required)' : 'Reason'} className="mt-2"><textarea className="textarea" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </Modal>
  );
}
