import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api, { errMsg, errFields } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Field, LoadError, Modal, Notice, PageLoader } from '../../components/ui.jsx';
import ImagePicker from '../../components/ImagePicker.jsx';
import {
  CATEGORIES, DISCLOSURE, DISCLAIMER, DOC_KINDS, POSSESSION, SPECS_BY_CATEGORY, SPEC_LABEL, STEPS, SUBMITTER_TYPES, TYPES_BY_CATEGORY,
  blankForm, dayOnly, stepOf, toForm, toPayload,
} from '../../utils/bankAuction.js';
import { money } from '../../utils/format.js';
import { Check, ArrowRight, ChevronLeft, Upload, Shield, CheckCircle, Alert } from '../../components/Icons.jsx';

const MATERIAL = ['financial.reservePrice', 'financial.emdAmount', 'financial.emdPercentage', 'financial.incrementalBidAmount', 'auction.referenceNumber', 'auction.url', 'auction.type', 'auction.platform', 'auction.startDate', 'auction.endDate', 'auction.time', 'auction.emdDeadline', 'auction.bidDeadline', 'bank.name', 'bank.branchName', 'bank.securedCreditor', 'legal.possessionStatus'];
const at = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);
const NEW_KEY = 'ba-new-draft';

/**
 * The submission form: eight steps, saved as you go. A new listing lives in this
 * browser until its first step is done, then on the server as a draft, which
 * costs no quota; only submitting uses a unit of the plan.
 */
export default function BankAuctionForm() {
  const { id: routeId } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const [id, setId] = useState(routeId || null);
  const [form, setForm] = useState(() => {
    if (routeId) return blankForm();
    try { return { ...blankForm(), ...JSON.parse(sessionStorage.getItem(NEW_KEY) || '{}') }; } catch { return blankForm(); }
  });
  const [listing, setListing] = useState(null);
  const [entitlement, setEntitlement] = useState(null);
  const [step, setStep] = useState(() => (routeId ? Number(sessionStorage.getItem(`ba-step-${routeId}`)) || 1 : 1));
  const [loading, setLoading] = useState(!!routeId);
  const [loadError, setLoadError] = useState('');
  const [errors, setErrors] = useState({});
  const [save, setSave] = useState({ state: 'idle', message: '' });
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [problem, setProblem] = useState(null);
  const [confirmSave, setConfirmSave] = useState(null);
  const original = useRef(null);
  const dirty = useRef(false);
  const loadedId = useRef(null); // the draft this page already holds, so a fresh draft is not fetched again over what is being typed

  const approved = listing?.verificationStatus === 'APPROVED';
  const locked = listing && !['CORRECTION_REQUIRED', 'APPROVED'].includes(listing.verificationStatus) && !(listing.publicationStatus === 'DRAFT' && !listing.submittedAt);
  const official = form.submitter.type === 'BANK_OFFICIAL';
  const category = form.property.category;

  const apply = useCallback((data) => {
    setListing(data);
    loadedId.current = data?.id || null;
    original.current = toForm(data);
    return data;
  }, []);

  useEffect(() => {
    if (!routeId) { api.get('/bank-auctions/entitlement').then((r) => setEntitlement(r.data.data)).catch((e) => setLoadError(errMsg(e))); return; }
    if (loadedId.current === routeId) return;
    api.get(`/bank-auctions/${routeId}`).then((r) => {
      const data = apply(r.data.data);
      setForm(toForm(data));
      const first = data.missing?.[0] ? stepOf(data.missing[0].field) : 8;
      setStep((s) => (Number(sessionStorage.getItem(`ba-step-${routeId}`)) ? s : first));
    }).catch((e) => setLoadError(errMsg(e))).finally(() => setLoading(false));
  }, [routeId, apply]);

  useEffect(() => { if (id) sessionStorage.setItem(`ba-step-${id}`, String(step)); }, [id, step]);
  useEffect(() => { if (!id) sessionStorage.setItem(NEW_KEY, JSON.stringify(form)); }, [form, id]);

  const put = useCallback(async (payload) => {
    setSave({ state: 'saving', message: '' });
    try {
      const { data } = await api.put(`/bank-auctions/${id}`, payload);
      setErrors({}); setSave({ state: 'saved', message: '' });
      return data;
    } catch (err) {
      setErrors(errFields(err)); setSave({ state: 'error', message: errMsg(err) });
      throw err;
    }
  }, [id]);

  // autosave: a draft, or a listing sent back for corrections. An approved listing is saved by hand, after a warning.
  useEffect(() => {
    if (!id || !dirty.current || locked || approved || loading) return undefined;
    const timer = setTimeout(() => { put(toPayload(form)).then((d) => { dirty.current = false; setListing((l) => ({ ...l, ...d.data, missing: l?.missing, history: l?.history })); }).catch(() => {}); }, 1100);
    return () => clearTimeout(timer);
  }, [form, id, locked, approved, loading, put]);

  const set = (group, key) => (e) => { dirty.current = true; setForm((f) => ({ ...f, [group]: { ...f[group], [key]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e } })); };
  const num = (group, key) => (e) => set(group, key)(e.target.value.replace(/[^\d.]/g, ''));

  const input = (group, key, label, extra = {}) => {
    const { hint, required, full, numeric, ...rest } = extra;
    return (
      <Field label={label} hint={hint} required={required} error={errors[`${group}.${key}`]} className={full ? 'full' : ''}>
        <input className={`input ${errors[`${group}.${key}`] ? 'invalid' : ''}`} value={form[group][key] ?? ''} onChange={numeric ? num(group, key) : set(group, key)} {...rest} />
      </Field>
    );
  };
  const choice = (group, key, label, options, extra = {}) => (
    <Field label={label} error={errors[`${group}.${key}`]} required={extra.required} hint={extra.hint}>
      <select className="select" value={form[group][key] ?? ''} onChange={set(group, key)}>
        <option value="">{extra.placeholder || 'Choose…'}</option>
        {options.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
    </Field>
  );

  async function createDraft() {
    setBusy(true);
    try {
      const { data } = await api.post('/bank-auctions', toPayload(form));
      sessionStorage.removeItem(NEW_KEY);
      setId(data.data.id); apply(data.data); dirty.current = false;
      nav(`/dashboard/bank-auction/${data.data.id}/edit`, { replace: true });
      setStep(2);
    } catch (err) {
      setErrors(errFields(err)); toast.error(errMsg(err));
      if (err?.response?.data?.code) setEntitlement({ eligible: false, reason: errMsg(err), code: err.response.data.code });
    } finally { setBusy(false); }
  }

  const refresh = useCallback(async () => {
    if (!id) return null;
    const { data } = await api.get(`/bank-auctions/${id}`);
    apply(data.data);
    return data.data;
  }, [id, apply]);

  // the review always asks the server what is still missing, whichever way it was reached
  useEffect(() => {
    if (step !== 8 || !id || loading) return;
    (async () => {
      if (dirty.current && !approved && !locked) { try { await put(toPayload(form)); dirty.current = false; } catch { return; } }
      await refresh().catch(() => {});
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, id, loading]);

  async function next() {
    if (step === 1) {
      if (!form.submitter.type) { setErrors({ 'submitter.type': 'Choose who is submitting' }); return; }
      if (!id) { await createDraft(); return; }
    }
    if (id && dirty.current && !approved) { try { await put(toPayload(form)); dirty.current = false; } catch { return; } }
    if (step === 7) await refresh();
    setStep((s) => Math.min(8, s + 1));
    window.scrollTo({ top: 0 });
  }
  const back = () => { setStep((s) => Math.max(1, s - 1)); window.scrollTo({ top: 0 }); };

  async function saveApproved() {
    const changed = MATERIAL.filter((p) => String(at(form, p) ?? '') !== String(at(original.current, p) ?? ''));
    if (changed.length && !confirmSave) { setConfirmSave(changed); return; }
    setBusy(true); setConfirmSave(null);
    try {
      const d = await put(toPayload(form));
      dirty.current = false; apply(d.data);
      if (d.reverification) { toast.info('Saved. Because important details changed, the listing is off the site until it is verified again.'); nav(`/dashboard/bank-auctions/${id}`); } else toast.success('Changes saved');
    } catch { /* shown inline */ } finally { setBusy(false); }
  }

  async function finish() {
    setBusy(true); setProblem(null);
    try {
      if (dirty.current) { await put(toPayload(form)); dirty.current = false; }
      const path = listing?.verificationStatus === 'CORRECTION_REQUIRED' ? 'resubmit' : 'submit';
      await api.post(`/bank-auctions/${id}/${path}`);
      sessionStorage.removeItem(`ba-step-${id}`);
      toast.success('Submitted for verification');
      nav(`/dashboard/bank-auctions/${id}`);
    } catch (err) {
      const body = err?.response?.data || {};
      setProblem({ message: errMsg(err), missing: body.missing || [], code: body.code });
      if (body.missing) await refresh().catch(() => {});
    } finally { setBusy(false); }
  }

  if (loadError) return <LoadError message={loadError} onRetry={() => window.location.reload()} />;
  if (loading) return <PageLoader label="Opening your listing…" />;
  if (!routeId && !id && entitlement && !entitlement.eligible) return <NoAccess entitlement={entitlement} />;
  if (locked) {
    return (
      <div className="card card-p center" style={{ maxWidth: 560, margin: '40px auto' }}>
        <h3>This listing cannot be changed right now</h3>
        <p className="muted small mt-2">{listing.verificationStatus === 'REJECTED' ? 'It was rejected.' : listing.publicationStatus === 'SUSPENDED' ? 'It is suspended. Contact support.' : 'It is being reviewed. You can edit it again if the reviewer asks for corrections.'}</p>
        <Link to={`/dashboard/bank-auctions/${id}`} className="btn btn-dark mt-3">See its status</Link>
      </div>
    );
  }

  const open = (listing?.correctionRequests || []).filter((c) => !c.resolvedAt);
  const docs = listing?.documents || [];
  const slots = DOC_KINDS.filter((d) => !d.official || official);

  return (
    <div className="stack ba-form" style={{ gap: 18 }}>
      <div className="row-between wrap">
        <div>
          <h2>{routeId ? 'Edit auction property' : 'Submit an auction property'}</h2>
          <p className="muted small mt-1">Step {step} of {STEPS.length}: {STEPS[step - 1]}</p>
        </div>
        <span className={`ba-saved ba-saved-${save.state}`} role="status" aria-live="polite">
          {approved ? 'Changes are saved when you press Save changes' : save.state === 'saving' ? 'Saving…' : save.state === 'saved' ? 'All changes saved' : save.state === 'error' ? `Not saved: ${save.message}` : id ? 'Saved as a draft' : 'Not saved yet'}
        </span>
      </div>

      <nav aria-label="Form steps"><ol className="ba-steps">
        {STEPS.map((name, i) => {
          const n = i + 1;
          const reachable = id ? true : n <= 1;
          return (
            <li key={name} className={n === step ? 'on' : n < step ? 'done' : ''}>
              <button type="button" disabled={!reachable} onClick={() => setStep(n)} aria-current={n === step ? 'step' : undefined}>
                <span>{n < step ? <Check /> : n}</span><b>{name}</b>
              </button>
            </li>
          );
        })}
      </ol></nav>
      <progress className="form-progress" max={STEPS.length} value={step} aria-label="Form progress" />

      {open.length > 0 && (
        <Notice type="err">
          <b>The reviewer asked for changes:</b>
          <ul style={{ margin: '6px 0 0 18px' }}>{open.map((c) => <li key={c.id}>{c.field ? <code>{c.field}</code> : null} {c.comment}</li>)}</ul>
        </Notice>
      )}
      {approved && <Notice type="info">This listing is approved{listing.publicationStatus === 'PUBLISHED' ? ' and live' : ''}. Changing the price, EMD, auction dates, bank, reference or possession takes it off the site until it is verified again.</Notice>}

      <section className="form-sec card">
        {step === 1 && (
          <>
            <h3>Who is submitting this property?</h3>
            <p className="muted">This decides which details we ask for. A bank official is verified by an administrator before anything is published.</p>
            <div className="choice-grid" role="radiogroup" aria-label="Submitter type">
              {SUBMITTER_TYPES.map(([k, title, note]) => (
                <button key={k} type="button" role="radio" aria-checked={form.submitter.type === k} className={`choice ${form.submitter.type === k ? 'on' : ''}`} onClick={() => set('submitter', 'type')(k)}>
                  <b>{title}</b><small>{note}</small>
                </button>
              ))}
            </div>
            {errors['submitter.type'] && <p className="err-text small">{errors['submitter.type']}</p>}
          </>
        )}

        {step === 2 && (
          <>
            <h3>Your details</h3>
            <div className="form-grid">
              {input('submitter', 'contactName', 'Full name', { required: true, maxLength: 120 })}
              {input('submitter', 'mobileNumber', 'Mobile number', { required: true, inputMode: 'numeric', maxLength: 10 })}
              {input('submitter', 'email', 'Email', { required: true, type: 'email' })}
              {input('submitter', 'companyName', official ? 'Bank name (as on your ID)' : 'Company or agency name', { hint: official ? undefined : 'If you have one' })}
              {input('submitter', 'contactAddress', 'Contact address', { full: true, maxLength: 400 })}
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <h3>Bank information</h3>
            <div className="form-grid">
              {input('bank', 'name', 'Bank name', { required: true, maxLength: 160 })}
              {input('bank', 'branchName', 'Branch name', { required: true, maxLength: 160 })}
              {input('bank', 'branchAddress', 'Branch address', { full: true, maxLength: 400 })}
              {input('bank', 'securedCreditor', 'Secured creditor', { hint: 'As named in the notice', maxLength: 200 })}
              {input('bank', 'contactDetails', 'Bank contact details', { hint: 'Only our reviewers see this', maxLength: 300 })}
            </div>
            {official && (
              <div className="ba-official">
                <h4><Shield /> Bank official details</h4>
                <p className="tiny muted">An administrator checks these and your authorization letter (step 7) before your listing can be approved.</p>
                <div className="form-grid">
                  {input('submitter', 'designation', 'Designation', { required: true, maxLength: 120 })}
                  {input('submitter', 'officialEmail', 'Official bank email', { required: true, type: 'email' })}
                  {input('submitter', 'officialMobile', 'Official mobile number', { required: true, inputMode: 'numeric', maxLength: 10 })}
                  {input('submitter', 'employeeId', 'Employee ID', { hint: 'Optional', maxLength: 60 })}
                </div>
              </div>
            )}
          </>
        )}

        {step === 4 && (
          <>
            <h3>Auction information</h3>
            <p className="muted">Everything here should match the official auction notice.</p>
            <div className="form-grid">
              {input('auction', 'referenceNumber', 'Auction reference number', { required: true, maxLength: 120 })}
              {input('auction', 'noticeDate', 'Notice publication date', { required: true, type: 'date' })}
              {choice('auction', 'type', 'Auction type', [['E_AUCTION', 'E-auction'], ['PUBLIC_AUCTION', 'Public auction']], { required: true })}
              {input('auction', 'platform', 'Official auction platform', { required: true, maxLength: 160, placeholder: 'e.g. the bank\'s e-auction portal' })}
              {input('auction', 'url', 'Official auction website address', { required: true, full: true, maxLength: 600, placeholder: 'https://', hint: 'The page where bidding happens. Visitors are sent here.' })}
              {input('auction', 'startDate', 'Auction date', { required: true, type: 'date' })}
              {input('auction', 'time', 'Auction start time', { type: 'time', hint: 'Indian time' })}
              {input('auction', 'endDate', 'Auction end date', { type: 'date', hint: 'If the auction runs over several days' })}
              {input('auction', 'inspectionStart', 'Inspection from', { type: 'date' })}
              {input('auction', 'inspectionEnd', 'Inspection until', { type: 'date' })}
              {input('auction', 'inspectionContact', 'Inspection contact', { hint: 'Shown to visitors only if an administrator approves it', maxLength: 300 })}
              {input('auction', 'emdDeadline', 'EMD payment deadline', { type: 'date' })}
              {input('auction', 'bidDeadline', 'Bid submission deadline', { type: 'date' })}
            </div>
          </>
        )}

        {step === 5 && (
          <>
            <h3>Property information</h3>
            <div className="form-grid">
              {input('property', 'title', 'Property title', { required: true, full: true, maxLength: 200, hint: 'At least 8 characters' })}
              <Field label="Category" required error={errors['property.category']}>
                <select className="select" value={category} onChange={(e) => { set('property', 'category')(e.target.value); set('property', 'type')(''); }}>
                  <option value="">Choose…</option>
                  {CATEGORIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </Field>
              <Field label="Property type" required error={errors['property.type']}>
                <select className="select" value={form.property.type} onChange={set('property', 'type')} disabled={!category}>
                  <option value="">{category ? 'Choose…' : 'Choose a category first'}</option>
                  {(TYPES_BY_CATEGORY[category] || []).map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </Field>
              <Field label="Description" className="full" error={errors['property.description']}>
                <textarea className="textarea" rows={4} maxLength={5000} value={form.property.description} onChange={set('property', 'description')} />
              </Field>
              {input('property', 'state', 'State', { required: true })}
              {input('property', 'district', 'District', { required: true })}
              {input('property', 'city', 'City', { required: true })}
              {input('property', 'locality', 'Locality')}
              {input('property', 'pincode', 'Pincode', { required: true, inputMode: 'numeric', maxLength: 6 })}
              {input('property', 'fullAddress', 'Full address', { required: true, full: true, maxLength: 500 })}
              {input('property', 'latitude', 'Latitude', { numeric: true, hint: 'Optional, for the map link' })}
              {input('property', 'longitude', 'Longitude', { numeric: true })}
              {category && (SPECS_BY_CATEGORY[category] || []).map((k) => (k === 'landArea' ? (
                <Field key={k} label="Land area" error={errors['property.landArea']}>
                  <div className="row" style={{ gap: 8 }}>
                    <input className="input" value={form.property.landArea} onChange={num('property', 'landArea')} inputMode="decimal" aria-label="Land area" />
                    <select className="select" value={form.property.landAreaUnit} onChange={set('property', 'landAreaUnit')} aria-label="Land area unit" style={{ maxWidth: 110 }}>
                      {['sqft', 'sqyd', 'sqm', 'cent', 'acre', 'hectare'].map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </div>
                </Field>
              ) : input('property', k, SPEC_LABEL[k], { numeric: true, inputMode: 'decimal' })))}
              <div className="full"><Field label="Property photos" required error={errors['property.images']} hint="The first photo is the cover. Add at least one."><ImagePicker value={form.property.images} onChange={set('property', 'images')} max={20} /></Field></div>
            </div>
          </>
        )}

        {step === 6 && (
          <>
            <h3>Price and legal information</h3>
            <p className="muted">Price details must be supported by the official auction notice. Leave a field as Unknown or Not disclosed when you do not know: never guess.</p>
            <div className="form-grid">
              {input('financial', 'reservePrice', 'Reserve price (₹)', { required: true, numeric: true, inputMode: 'numeric', hint: form.financial.reservePrice ? money(Number(form.financial.reservePrice)) : undefined })}
              {input('financial', 'emdAmount', 'EMD amount (₹)', { required: true, numeric: true, inputMode: 'numeric', hint: form.financial.emdAmount ? money(Number(form.financial.emdAmount)) : undefined })}
              {input('financial', 'emdPercentage', 'EMD percentage', { numeric: true, inputMode: 'decimal' })}
              {input('financial', 'incrementalBidAmount', 'Incremental bid amount (₹)', { numeric: true, inputMode: 'numeric' })}
              {input('financial', 'propertyValuation', 'Property valuation (₹)', { numeric: true, inputMode: 'numeric' })}
              {input('financial', 'outstandingDues', 'Outstanding dues (₹)', { numeric: true, inputMode: 'numeric', hint: 'Only our reviewers see this' })}
              {input('financial', 'inspectionCharges', 'Inspection charges (₹)', { numeric: true, inputMode: 'numeric' })}
              {input('financial', 'otherCharges', 'Other charges (₹)', { numeric: true, inputMode: 'numeric' })}
              {choice('legal', 'possessionStatus', 'Possession status', POSSESSION)}
              {choice('legal', 'titleDocumentAvailability', 'Title documents available', DISCLOSURE)}
              {choice('legal', 'pendingLitigation', 'Pending litigation', DISCLOSURE)}
              {input('legal', 'occupancyStatus', 'Occupancy status', { maxLength: 120, placeholder: 'e.g. vacant, occupied by borrower' })}
              {input('legal', 'litigationDetails', 'Litigation details', { full: true, maxLength: 1000 })}
              {input('legal', 'encumbranceDetails', 'Encumbrance details', { full: true, maxLength: 1000 })}
              {input('legal', 'borrowerName', 'Borrower name', { hint: 'Optional. Never shown to visitors.', maxLength: 160 })}
              {input('legal', 'guarantorName', 'Guarantor name', { hint: 'Optional. Never shown to visitors.', maxLength: 160 })}
              {input('legal', 'caseReferenceNumber', 'Case reference number', { hint: 'Optional. Never shown to visitors.', maxLength: 120 })}
            </div>
          </>
        )}

        {step === 7 && (
          <>
            <h3>Documents</h3>
            <p className="muted">PDF, JPG, PNG or WEBP, up to 8 MB. Documents are stored privately; only reviewers can open them. Only an official notice can be shown to visitors, and only if a reviewer chooses to.</p>
            <div className="stack" style={{ gap: 12 }}>
              {slots.map((slot) => <DocumentSlot key={slot.kind} slot={slot} current={docs.find((d) => d.kind === slot.kind)} id={id} locked={false} onChanged={refresh} warnApproved={approved} />)}
            </div>
          </>
        )}

        {step === 8 && (
          <Review form={form} listing={listing} problem={problem} onJump={setStep} confirmed={confirmed} setConfirmed={setConfirmed} />
        )}
      </section>

      <div className="form-actions">
        <button type="button" className="btn btn-outline" onClick={back} disabled={step === 1}><ChevronLeft /> Previous</button>
        <div className="row" style={{ gap: 10 }}>
          {approved && <button type="button" className="btn btn-dark" onClick={saveApproved} disabled={busy || !dirty.current}>{busy ? 'Saving…' : 'Save changes'}</button>}
          {step < 8 && <button type="button" className="btn btn-primary" onClick={next} disabled={busy}>{busy ? <span className="spinner" /> : null} {step === 1 && !id ? 'Save and continue' : 'Next'} <ArrowRight /></button>}
          {step === 8 && !approved && <button type="button" className="btn btn-primary btn-lg" onClick={finish} disabled={busy || !confirmed}>{busy ? <><span className="spinner" /> Submitting…</> : listing?.verificationStatus === 'CORRECTION_REQUIRED' ? 'Resubmit for verification' : 'Submit for verification'}</button>}
        </div>
      </div>

      {confirmSave && (
        <Modal title="Send this listing back for verification?" onClose={() => setConfirmSave(null)}
               footer={<><button className="btn btn-outline" onClick={() => setConfirmSave(null)}>Keep editing</button><button className="btn btn-primary" onClick={saveApproved}>Save and send for verification</button></>}>
          <p>You changed important details: <b>{confirmSave.join(', ')}</b>.</p>
          <p className="small muted mt-1">The listing comes off the public site until an administrator approves the new details. The approved version is kept on record.</p>
        </Modal>
      )}
    </div>
  );
}

function NoAccess({ entitlement }) {
  const why = { NO_SUBSCRIPTION: 'You need an active plan that includes Bank Auction listings.', QUOTA_EXHAUSTED: 'Your plan has no Bank Auction listings left.', ROLE_NOT_ALLOWED: 'This account type cannot submit bank auction listings.', ACCOUNT_NOT_APPROVED: 'Your account must be approved before you can submit listings.' };
  return (
    <div className="card card-p center" style={{ maxWidth: 560, margin: '40px auto' }}>
      <Alert style={{ width: 34, height: 34, color: 'var(--amber)' }} />
      <h3 className="mt-2">You cannot submit a bank auction listing yet</h3>
      <p className="muted small mt-2">{why[entitlement.code] || entitlement.reason}</p>
      <p className="tiny muted mt-2">Plans are set up by the RNI team. <Link to="/contact" className="gold strong">Contact us</Link> to get one.</p>
      <Link to="/dashboard/bank-auctions" className="btn btn-outline mt-3">Back to my auction listings</Link>
    </div>
  );
}

function DocumentSlot({ slot, current, id, onChanged, warnApproved }) {
  const toast = useToast();
  const [file, setFile] = useState(null);
  const [progress, setProgress] = useState(null);
  const inputRef = useRef(null);

  async function upload() {
    const body = new FormData();
    body.append('kind', slot.kind); body.append('file', file);
    setProgress(0);
    try {
      const { data } = await api.post(`/bank-auctions/${id}/documents`, body, { headers: { 'Content-Type': 'multipart/form-data' }, onUploadProgress: (e) => setProgress(Math.round((e.loaded / (e.total || 1)) * 100)) });
      toast.success(data.reverification ? `${slot.label} replaced. The listing goes back for verification.` : `${slot.label} uploaded`);
      setFile(null); if (inputRef.current) inputRef.current.value = '';
      await onChanged();
    } catch (err) { toast.error(errMsg(err, 'Upload failed')); } finally { setProgress(null); }
  }

  return (
    <div className="card card-p" style={{ background: 'var(--line-2)' }}>
      <div className="row-between wrap" style={{ gap: 8 }}>
        <div>
          <b className="small">{slot.label}</b>{slot.optional ? <span className="tiny muted"> (optional)</span> : <span className="req"> *</span>}
          <div className="tiny muted">{slot.hint}</div>
        </div>
        {current ? <span className="badge badge-green"><CheckCircle style={{ width: 12, height: 12 }} /> Uploaded (version {current.version})</span> : <span className={`badge ${slot.optional ? 'badge-outline' : 'badge-amber'}`}>{slot.optional ? 'Not added' : 'Needed'}</span>}
      </div>
      {current && <p className="tiny muted mt-1">{current.name}</p>}
      <div className="row mt-2" style={{ gap: 10, flexWrap: 'wrap' }}>
        <input ref={inputRef} type="file" aria-label={`Choose a file for ${slot.label}`} accept={slot.pdf ? 'application/pdf' : 'application/pdf,image/jpeg,image/png,image/webp'} onChange={(e) => setFile(e.target.files?.[0] || null)} />
        <button type="button" className="btn btn-xs btn-dark" disabled={!file || progress !== null} onClick={upload}>{progress !== null ? `Uploading ${progress}%` : <><Upload style={{ width: 14, height: 14 }} /> {current ? 'Replace' : 'Upload'}</>}</button>
      </div>
      {progress !== null && <progress max="100" value={progress} aria-label={`Uploading ${slot.label}`} style={{ width: '100%', marginTop: 8 }} />}
      {current && warnApproved && ['AUCTION_NOTICE', 'SALE_NOTICE', 'AUTHORIZATION_LETTER'].includes(slot.kind) && <p className="tiny" style={{ color: 'var(--amber)' }}>Replacing this sends the listing back for verification.</p>}
    </div>
  );
}

function Review({ form, listing, problem, onJump, confirmed, setConfirmed }) {
  const missing = problem?.missing?.length ? problem.missing : listing?.missing || [];
  const row = (k, v, step) => <div key={k}><dt>{k}</dt><dd>{v || <span className="muted">—</span>} <button type="button" className="link-btn tiny" onClick={() => onJump(step)}>Edit</button></dd></div>;
  const p = form.property; const a = form.auction;
  return (
    <>
      <h3>Review and submit</h3>
      {missing.length > 0 ? (
        <Notice type="err">
          <b>{missing.length} item{missing.length === 1 ? ' still needs' : 's still need'} your attention:</b>
          <ul style={{ margin: '6px 0 0 18px' }}>{missing.map((m) => <li key={m.field}>{m.message} <button type="button" className="link-btn tiny" onClick={() => onJump(m.step)}>Go to step {m.step}</button></li>)}</ul>
        </Notice>
      ) : <Notice type="ok">Everything required is filled in.</Notice>}
      {problem?.code === 'DUPLICATE_AUCTION' && <Notice type="err">{problem.message}</Notice>}
      {problem && !problem.missing?.length && problem.code !== 'DUPLICATE_AUCTION' && <Notice type="err">{problem.message}</Notice>}
      <dl className="ba-rows mt-2">
        {row('Submitting as', form.submitter.type?.replace('_', ' ').toLowerCase(), 1)}
        {row('Contact', [form.submitter.contactName, form.submitter.mobileNumber, form.submitter.email].filter(Boolean).join(' · '), 2)}
        {row('Bank', [form.bank.name, form.bank.branchName].filter(Boolean).join(', '), 3)}
        {row('Auction reference', a.referenceNumber, 4)}
        {row('Auction', [a.type?.replace('_', ' ').toLowerCase(), a.startDate && dayOnly(a.startDate), a.time].filter(Boolean).join(' · '), 4)}
        {row('Official website', a.url, 4)}
        {row('Property', [p.title, p.category?.toLowerCase(), p.type].filter(Boolean).join(' · '), 5)}
        {row('Location', [p.locality, p.city, p.district, p.state, p.pincode].filter(Boolean).join(', '), 5)}
        {row('Photos', p.images?.length ? `${p.images.length} added` : '', 5)}
        {row('Reserve price', form.financial.reservePrice && money(Number(form.financial.reservePrice)), 6)}
        {row('EMD', form.financial.emdAmount && money(Number(form.financial.emdAmount)), 6)}
        {row('Possession', form.legal.possessionStatus?.replace('_', ' ').toLowerCase(), 6)}
      </dl>
      <h4 className="mt-3">Documents</h4>
      <ul className="ba-docs">
        {DOC_KINDS.filter((d) => !d.official || form.submitter.type === 'BANK_OFFICIAL').map((d) => {
          const have = listing?.documents?.some((x) => x.kind === d.kind);
          return <li key={d.kind}>{have ? <CheckCircle style={{ color: 'var(--green)' }} /> : <Alert style={{ color: d.optional ? 'var(--muted)' : 'var(--amber)' }} />} {d.label}: {have ? 'uploaded' : d.optional ? 'not added' : 'missing'}</li>;
        })}
      </ul>
      <label className="checkline mt-3">
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        I confirm these details match the bank's official auction notice, and that I am allowed to submit this property.
      </label>
      <p className="tiny muted mt-2">{DISCLAIMER}</p>
    </>
  );
}

