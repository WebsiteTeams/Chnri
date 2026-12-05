import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { LoadError, Modal, Notice, PageLoader } from '../../../components/ui.jsx';
import UnitsManager from '../../../components/units/UnitsManager.jsx';
import DocumentsPanel from '../../../components/property/DocumentsPanel.jsx';
import { AVAILABILITY_LABEL, HISTORY_LABEL, MICROSITE_LABEL, VERIFICATION_LABEL, reference } from '../../../components/property/lifecycle.js';
import { rupees, shortDate, titleCase, PURPOSE_LABEL, TYPE_LABEL } from '../../../utils/format.js';
import { useStaffBase } from '../../../staff/staffBase.js';
import { Check, X, ChevronLeft } from '../../../components/Icons.jsx';

const SECTIONS = ['Basic information', 'Location', 'Specifications', 'Pricing', 'Images and media', 'Legal documents', 'Owner information', 'Verification history', 'Microsite preview', 'Internal notes'];
const anchor = (s) => s.toLowerCase().replace(/\s+/g, '-');

function Facts({ rows }) {
  const shown = rows.filter(([, v]) => v !== undefined && v !== null && v !== '');
  if (!shown.length) return <p className="muted small">Nothing recorded.</p>;
  return <dl className="facts-list">{shown.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)}</dd></div>)}</dl>;
}
const entries = (group) => Object.entries(group || {}).map(([k, v]) => [titleCase(k), v]);
const Section = ({ title, children }) => <section className="card card-p" id={anchor(title)}><h3 className="mb-2">{title}</h3>{children}</section>;

/** Everything about one listing, and every verification decision on it. */
export default function AdminPropertyReview() {
  const { id } = useParams();
  const base = useStaffBase();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(null); // { kind, doc? }
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [documentsVersion, setDocumentsVersion] = useState(0);

  const load = useCallback(() => api.get(`/admin/properties/${id}`)
    .then((r) => { setData(r.data.data); setError(''); })
    .catch((e) => setError(errMsg(e))), [id]);
  useEffect(() => { setData(null); load(); }, [load]);

  async function run(work) {
    setBusy(true);
    try {
      const r = await work();
      toast.success(r.data.message);
      setDialog(null); setText('');
      await load();
      setDocumentsVersion((v) => v + 1);
    } catch (e) { toast.error(errMsg(e)); await load(); } finally { setBusy(false); }
  }

  if (error && !data) return <LoadError title="We could not load this listing" message={error} onRetry={load} />;
  if (!data) return <PageLoader label="Loading the review…" />;

  const { property: p, owner, checklist, documents } = data;
  const v = p.verification;
  const open = checklist.filter((i) => !i.done);
  const canOverride = data.can_override && open.length > 0 && open.every((i) => i.override);
  const url = `/admin/properties/${id}`;
  const decide = (decision, extra = {}) => run(() => api.put(`${url}/review`, { decision, revision: v.content_revision, ...extra }));
  const unlisted = ['pending', 'rejected'].includes(p.status);

  const DIALOGS = {
    reject: { title: 'Reject this listing', label: 'Reason the lister will see', min: 1, go: () => decide('rejected', { reason: text }) },
    override: { title: 'Approve with checks incomplete', label: 'Why is this safe to approve? This is recorded.', min: 10, go: () => decide('approved', { override_reason: text }) },
    info: { title: 'Request additional information', label: 'What do you need from the lister?', min: 5, go: () => run(() => api.put(`${url}/request-info`, { message: text })) },
    reopen: { title: 'Reopen the review', label: 'Reason. The listing leaves the public site.', min: 5, go: () => run(() => api.put(`${url}/reopen`, { reason: text })) },
    doc: { title: `Reject ${dialog?.doc?.label}`, label: 'Why? The lister sees this.', min: 1, go: () => run(() => api.put(`${url}/documents/${dialog.doc.id}`, { status: 'rejected', note: text })) },
  };

  return (
    <div className="stack" style={{ gap: 18 }}>
      <Link to={`${base}/properties`} className="small strong row" style={{ gap: 6 }}><ChevronLeft style={{ width: 14, height: 14 }} /> All properties</Link>
      <div>
        <h2>{p.title}</h2>
        <p className="muted small mt-1">{reference(p.id)} · {owner.name} ({titleCase(owner.role)}) · submitted {shortDate(v.submitted_at)}</p>
        <div className="row wrap mt-2" style={{ gap: 6 }}>
          {[[VERIFICATION_LABEL, p.lifecycle.verification], [AVAILABILITY_LABEL, p.lifecycle.availability], [MICROSITE_LABEL, data.microsite_state]].map(([set, value]) => (
            <span key={value} className={`badge ${set[value]?.[1]}`}>{set[value]?.[0] || value}</span>
          ))}
        </div>
      </div>

      <section className="card card-p">
        <h3 className="mb-2">Verification checklist</h3>
        <ul className="check-list">
          {checklist.map((i) => <li key={i.key} className={i.done ? 'ok' : ''}>{i.done ? <Check /> : <X />} {i.label}</li>)}
        </ul>
        {!v.checklist && <p className="tiny muted">This listing was submitted before document and location checks were required.</p>}

        <div className="form-grid mt-2">
          {[['location_status', 'Location'], ['ownership_status', 'Ownership'], ['legal_status', 'Legal review']].map(([key, label]) => (
            <label className="field" key={key}>
              <span className="small strong">{label}</span>
              <select className="select" value={v[key]} disabled={busy} onChange={(e) => run(() => api.put(`${url}/checks`, { [key]: e.target.value }))}>
                <option value="pending">Pending</option><option value="verified">Checked</option><option value="failed">Problem found</option>
              </select>
            </label>
          ))}
          <label className="field">
            <span className="small strong">Assigned reviewer</span>
            <select className="select" value={p.staff.reviewer?.id || ''} disabled={busy} onChange={(e) => run(() => api.put(`${url}/assign`, { reviewer_id: e.target.value || null }))}>
              <option value="">Nobody</option>
              {data.reviewers.map((r) => <option key={r.id} value={r.id}>{r.name} ({titleCase(r.role)})</option>)}
            </select>
          </label>
        </div>

        {p.status === 'approved' && <div className="mt-2"><Notice type="info">Approved. The listing is private until its lister publishes it.</Notice></div>}
        {v.info_request && <div className="mt-2"><Notice type="info">Waiting for the lister: {v.info_request.message}</Notice></div>}
        {p.staff.override_reason && <div className="mt-2"><Notice type="info">Approved with checks incomplete: {p.staff.override_reason}</Notice></div>}

        <div className="row wrap mt-3" style={{ gap: 8 }}>
          {unlisted && <button className="btn btn-primary" disabled={busy || open.length > 0} onClick={() => decide('approved')}>Approve</button>}
          {unlisted && canOverride && <button className="btn btn-outline" disabled={busy} onClick={() => setDialog({ kind: 'override' })}>Approve with override</button>}
          {p.status !== 'rejected' && <button className="btn btn-danger" disabled={busy} onClick={() => setDialog({ kind: 'reject' })}>Reject</button>}
          {p.status === 'pending' && <button className="btn btn-outline" disabled={busy} onClick={() => setDialog({ kind: 'info' })}>Request additional information</button>}
          {p.status !== 'pending' && <button className="btn btn-outline" disabled={busy} onClick={() => setDialog({ kind: 'reopen' })}>Reopen review</button>}
        </div>
      </section>

      <nav className="chips" aria-label="Review sections">{SECTIONS.map((s) => <a key={s} className="pill" href={`#${anchor(s)}`}>{s}</a>)}</nav>

      <Section title="Basic information">
        <Facts rows={[['Purpose', PURPOSE_LABEL[p.purpose]], ['Type', TYPE_LABEL[p.property_type]], ['Condition', p.condition && titleCase(p.condition)], ['Construction', p.possession && titleCase(p.possession)], ['Available from', p.availability_date && shortDate(p.availability_date)], ['RERA number', p.rera_number]]} />
        <p className="small mt-2" style={{ whiteSpace: 'pre-line' }}>{p.description || 'No description.'}</p>
      </Section>
      <Section title="Location">
        <Facts rows={[['Locality', p.locality], ['City', p.city], ['State', p.state], ['Pincode', p.pincode], ['Full address (private)', p.address], ['Exact coordinates (private)', p.latitude !== undefined && p.latitude !== null ? `${p.latitude}, ${p.longitude}` : ''], ...entries(p.location)]} />
        {p.latitude !== undefined && p.latitude !== null && <a className="small strong" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${p.latitude},${p.longitude}`}>Open the exact point in Google Maps →</a>}
      </Section>
      <Section title="Specifications">
        <Facts rows={[['BHK', p.bhk], ['Bathrooms', p.bathrooms], ['Balconies', p.balconies], ['Built-up area', p.built_up_area && `${p.built_up_area} ${p.area_unit}`], ['Carpet area', p.carpet_area && `${p.carpet_area} ${p.area_unit}`], ['Furnishing', p.furnishing && titleCase(p.furnishing)], ['Facing', p.facing], ['Floor', p.floor_no], ['Total floors', p.total_floors], ['Age (years)', p.age_years], ...entries(p.specs), ...entries(p.residential), ...entries(p.land), ...entries(p.commercial), ...entries(p.warehouse), ...entries(p.pg), ['Amenities', p.amenities.join(', ')]]} />
      </Section>
      {p.property_type === 'apartment' && (
        <Section title="Units">
          <UnitsManager propertyId={p.id} />
        </Section>
      )}
      <Section title="Pricing">
        <Facts rows={[['Price', rupees(p.price)], ['Negotiable', !!p.price_negotiable], ['Owner minimum price (private)', p.pricing.owner_min_price && rupees(p.pricing.owner_min_price)], ['Rate per unit area', p.pricing.rate_per_unit && `${rupees(p.pricing.rate_per_unit)} (${p.pricing.area_basis || 'default'})`], ['Maintenance', p.maintenance && rupees(p.maintenance)], ['Advance', p.pricing.advance && rupees(p.pricing.advance)], ['Security deposit', p.pricing.security_deposit && rupees(p.pricing.security_deposit)], ['Brokerage', p.pricing.brokerage], ['Payment terms', p.pricing.payment_terms]]} />
      </Section>
      <Section title="Images and media">
        {data.images.length === 0 ? <p className="muted small">No images.</p> : (
          <div className="review-images">{data.images.map((i) => <a key={i.id} href={i.url} target="_blank" rel="noopener noreferrer"><img src={i.url} alt={i.caption || i.category} loading="lazy" /><span>{titleCase(i.category)}</span></a>)}</div>
        )}
        {[['Video', p.video_url], ['Floor plan', p.floor_plan_url], ['3D tour', p.tour_url]].filter(([, u]) => u).map(([label, u]) => <p key={label} className="small mt-1"><a className="strong" href={u} target="_blank" rel="noopener noreferrer">{label} →</a></p>)}
      </Section>
      <Section title="Legal documents">
        <DocumentsPanel propertyId={p.id} version={documentsVersion} onChange={load} canRemove={data.can_override}
          actions={(doc) => (
            <>
              {doc.status === 'uploaded' && <button type="button" className="btn btn-xs btn-outline" disabled={busy} onClick={() => run(() => api.put(`${url}/documents/${doc.id}`, { status: 'under_review' }))}>Start review</button>}
              {doc.status !== 'verified' && <button type="button" className="btn btn-xs btn-primary" disabled={busy} onClick={() => run(() => api.put(`${url}/documents/${doc.id}`, { status: 'verified' }))}>Mark verified</button>}
              {doc.status !== 'rejected' && <button type="button" className="btn btn-xs btn-danger" disabled={busy} onClick={() => setDialog({ kind: 'doc', doc })}>Reject</button>}
            </>
          )} />
        <p className="tiny muted mt-1">{documents.length} document(s). Opening one is recorded in the audit log.</p>
      </Section>
      <Section title="Owner information">
        <Facts rows={[['Account', `${owner.name} · ${owner.email}`], ['Account phone', owner.phone], ['KYC status', titleCase(owner.kyc_status || 'unknown')], ['Owner name (private)', p.owner_info?.name], ['Owner mobile (private)', p.owner_info?.mobile], ['Owner email (private)', p.owner_info?.email], ['Owner address (private)', p.owner_info?.address], ['Ownership', p.owner_info?.ownership_type && titleCase(p.owner_info.ownership_type)], ['Joint owners (private)', p.owner_info?.joint_owners], ['Declaration', p.owner_info?.declared_at && `Confirmed ${shortDate(p.owner_info.declared_at)}`]]} />
        <Link className="small strong" to={`${base}/users/${owner.id}`}>Open the account →</Link>
      </Section>
      <Section title="Verification history">
        {p.staff.history.length === 0 ? <p className="muted small">Nothing recorded yet.</p> : (
          <ul className="history">{[...p.staff.history].reverse().map((h, i) => <li key={`${h.at}-${i}`}><span>{shortDate(h.at)}</span> <b>{HISTORY_LABEL[h.action] || h.action}</b> <small>{h.by_name}</small>{h.note ? <em> {h.note}</em> : null}</li>)}</ul>
        )}
      </Section>
      <Section title="Microsite preview">
        {data.microsite
          ? <a className="btn btn-outline btn-sm" target="_blank" rel="noopener noreferrer" href={`/site/${data.microsite.slug}?preview=1`}>Open the draft preview</a>
          : <p className="muted small">The lister has not started a microsite.</p>}
      </Section>
      <Section title="Internal notes">
        <p className="tiny muted mb-1">Never shown to the lister or the public.</p>
        <ul className="history">{p.staff.internal_notes.map((n, i) => <li key={`${n.at}-${i}`}><span>{shortDate(n.at)}</span> <small>{n.by_name}</small> <em>{n.text}</em></li>)}</ul>
        <form className="row mt-2" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (note.trim()) run(() => api.post(`${url}/notes`, { text: note })).then(() => setNote('')); }}>
          <input className="input" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="Add a note" aria-label="Internal note" />
          <button className="btn btn-dark btn-sm" disabled={busy || !note.trim()}>Add</button>
        </form>
      </Section>

      {dialog && (
        <Modal title={DIALOGS[dialog.kind].title} onClose={() => { setDialog(null); setText(''); }}
               footer={(
                 <>
                   <button className="btn btn-outline" onClick={() => { setDialog(null); setText(''); }}>Cancel</button>
                   <button className="btn btn-dark" disabled={busy || text.trim().length < DIALOGS[dialog.kind].min} onClick={DIALOGS[dialog.kind].go}>Confirm</button>
                 </>
               )}>
          <label className="field">
            <span className="small strong">{DIALOGS[dialog.kind].label}</span>
            <textarea className="textarea" rows={4} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
          </label>
        </Modal>
      )}
    </div>
  );
}
