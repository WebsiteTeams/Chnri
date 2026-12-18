import { useEffect, useMemo, useRef, useState } from 'react';
import api, { errMsg, errFields } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Field, Notice } from '../ui.jsx';
import { Award, Document, Upload, Check, Eye } from '../Icons.jsx';
import { DESIGNATIONS, BOARDS, STATES, FILE_LABEL, openPrivateFile } from '../../utils/faira.js';

const MAX_MB = 8;
const KINDS = [
  { key: 'certificate', hint: 'PDF, JPG or PNG', accept: 'application/pdf,image/jpeg,image/png', pdf: true },
  { key: 'id_card', hint: 'PDF, JPG or PNG', accept: 'application/pdf,image/jpeg,image/png', pdf: true },
  { key: 'photo', hint: 'JPG, PNG or WebP', accept: 'image/jpeg,image/png,image/webp,image/avif', pdf: false },
];

const blank = (d) => ({
  membership_id: d?.membership_id || '',
  designation: d?.designation || '',
  custom_designation: d?.custom_designation || '',
  board_affiliation: d?.board_affiliation || '',
  custom_board_affiliation: d?.custom_board_affiliation || '',
  state: d?.state || '',
  district: d?.district || '',
  show_publicly: !!d?.show_publicly,
});

/**
 * The FAIRA membership question and details. Used in the Agent / Builder
 * registration wizards and on the member's own FAIRA page. It only submits to
 * the API (PUT /faira/me); nothing is verified until an admin reviews it.
 *   data      the member's current record (GET /faira/me)
 *   onSaved   called with the new record after "Yes" is submitted or "No" is recorded
 */
export default function FairaForm({ data, onSaved, submitLabel }) {
  const toast = useToast();
  const answered = data?.is_member;
  const [member, setMember] = useState(answered === true ? 'yes' : answered === false ? 'no' : null);
  const [f, setF] = useState(() => blank(data));
  const [files, setFiles] = useState({});
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const status = data?.status || 'not_member';
  const live = status !== 'not_member';

  useEffect(() => { setF(blank(data)); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const board = f.board_affiliation;
  const needsState = board === 'State Board' || board === 'District Board';
  const showState = board && board !== 'National Board';

  function pick(kind, file) {
    setErrors((e) => ({ ...e, [kind]: undefined }));
    if (!file) return;
    const spec = KINDS.find((k) => k.key === kind);
    const okType = spec.accept.split(',').includes(file.type);
    if (!okType) return setErrors((e) => ({ ...e, [kind]: `Choose a ${spec.hint} file` }));
    if (file.size > MAX_MB * 1024 * 1024) return setErrors((e) => ({ ...e, [kind]: `Keep the file under ${MAX_MB} MB` }));
    setFiles((x) => ({ ...x, [kind]: file }));
  }

  function validate() {
    const e = {};
    if (f.membership_id.trim().length < 3) e.membership_id = 'Enter your FAIRA membership ID';
    for (const k of KINDS) if (!files[k.key] && !data?.[k.key]) e[k.key] = `${FILE_LABEL[k.key]} is required`;
    if (!f.designation) e.designation = 'Choose your designation';
    if (f.designation === 'Other' && !f.custom_designation.trim()) e.custom_designation = 'Enter your designation';
    if (!board) e.board_affiliation = 'Choose your board affiliation';
    if (board === 'Other' && !f.custom_board_affiliation.trim()) e.custom_board_affiliation = 'Enter your board affiliation';
    if (needsState && !f.state) e.state = 'Choose the state';
    if (board === 'District Board' && !f.district.trim()) e.district = 'Enter the district';
    return e;
  }

  async function submitYes(ev) {
    ev?.preventDefault();
    const e = validate();
    setErrors(e); setError('');
    if (Object.keys(e).length) { setError('Please fix the highlighted fields.'); return; }
    const fd = new FormData();
    for (const [k, v] of Object.entries(f)) if (v !== '' && v !== undefined) fd.append(k, v);
    for (const [k, file] of Object.entries(files)) fd.append(k, file);
    setBusy(true);
    try {
      const r = await api.put('/faira/me', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      setFiles({});
      toast.success('FAIRA membership submitted for verification');
      onSaved?.(r.data.data);
    } catch (err) {
      setError(errMsg(err));
      setErrors((x) => ({ ...x, ...errFields(err) }));
    } finally { setBusy(false); }
  }

  async function submitNo() {
    setBusy(true); setError('');
    try {
      const r = data?.is_member === false ? { data: { data } } : await api.post('/faira/me/not-member');
      onSaved?.(r.data.data);
    } catch (err) { setError(errMsg(err)); } finally { setBusy(false); }
  }

  return (
    <div className="faira-form">
      <div>
        <p className="strong" id="faira-q">Are you a member of FAIRA (Federation of All India Real Estate Association)?</p>
        <div className="pills mt-1" role="radiogroup" aria-labelledby="faira-q">
          {[['yes', 'Yes'], ['no', 'No']].map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={member === k}
                    className={`pill ${member === k ? 'on' : ''}`}
                    disabled={live && k === 'no'}
                    onClick={() => { setMember(k); setError(''); }}>
              {member === k && <Check />} {l}
            </button>
          ))}
        </div>
        {live && <p className="tiny muted mt-1">Your membership is on file — update the details below instead.</p>}
      </div>

      {member === 'no' && (
        <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
          <p className="small muted" style={{ margin: 0 }}>No extra details are needed. You can add your FAIRA membership later from your dashboard.</p>
          {submitLabel !== null && (
            <button type="button" className="btn btn-dark btn-xs" onClick={submitNo} disabled={busy}>
              {busy ? <span className="spinner" /> : <Check />} Save answer
            </button>
          )}
        </div>
      )}

      {member === 'yes' && (
        <form className="faira-form" onSubmit={submitYes} noValidate>
          <Notice type="info">
            FAIRA membership is verified manually by the RNI team using the documents you upload — there is no automatic check.
            Your badge appears only after approval. This is separate from your RNI account verification.
          </Notice>
          {status === 'verified' && (
            <Notice type="err">This membership is verified. Changing any detail or document removes your FAIRA Verified badge until the RNI team approves it again.</Notice>
          )}

          <section className="faira-sec">
            <h4>Membership information</h4>
            <p className="small muted">Exactly as shown on your FAIRA records.</p>
            <div className="form-grid">
              <Field label="FAIRA membership ID" required error={errors.membership_id} className="full">
                <input className="input" value={f.membership_id} onChange={set('membership_id')} maxLength={60} autoComplete="off" />
              </Field>
            </div>
            <div className="faira-uploads mt-2">
              {KINDS.map((k) => (
                <UploadSlot key={k.key} spec={k} file={files[k.key]} existing={data?.[k.key]}
                            error={errors[k.key]} onPick={(file) => pick(k.key, file)}
                            onViewExisting={() => openPrivateFile(`/faira/me/files/${k.key}`).catch((e) => toast.error(errMsg(e)))} />
              ))}
            </div>
          </section>

          <section className="faira-sec">
            <h4>Board &amp; designation</h4>
            <p className="small muted">The RNI team checks these against your documents; picking one does not make it official.</p>
            <div className="form-grid">
              <Field label="Designation" required error={errors.designation}>
                <select className="select" value={f.designation} onChange={set('designation')}>
                  <option value="">Select designation</option>
                  {DESIGNATIONS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </Field>
              {f.designation === 'Other' && (
                <Field label="Your designation" required error={errors.custom_designation}>
                  <input className="input" value={f.custom_designation} onChange={set('custom_designation')} maxLength={80} />
                </Field>
              )}
              <Field label="Board affiliation" required error={errors.board_affiliation}>
                <select className="select" value={f.board_affiliation} onChange={set('board_affiliation')}>
                  <option value="">Select board</option>
                  {BOARDS.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              </Field>
              {board === 'Other' && (
                <Field label="Your board affiliation" required error={errors.custom_board_affiliation}>
                  <input className="input" value={f.custom_board_affiliation} onChange={set('custom_board_affiliation')} maxLength={80} />
                </Field>
              )}
              {showState && (
                <Field label="State" required={needsState} error={errors.state}>
                  <select className="select" value={f.state} onChange={set('state')}>
                    <option value="">Select state</option>
                    {STATES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </Field>
              )}
              {(board === 'State Board' || board === 'District Board') && (
                <Field label="District" required={board === 'District Board'} error={errors.district}
                       hint={board === 'State Board' ? 'Optional' : undefined}>
                  <input className="input" value={f.district} onChange={set('district')} maxLength={80} />
                </Field>
              )}
            </div>
          </section>

          <label className="faira-consent">
            <input type="checkbox" checked={f.show_publicly} onChange={(e) => setF((x) => ({ ...x, show_publicly: e.target.checked }))} />
            <span>Show my designation and board on my public profile once I am verified. (Your documents and membership ID are never shown publicly.)</span>
          </label>

          {error && <Notice type="err">{error}</Notice>}
          {submitLabel !== null && (
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn btn-primary" disabled={busy}>
                {busy ? <><span className="spinner" /> Submitting…</> : <><Award /> {submitLabel || (live ? 'Save & resubmit for verification' : 'Submit for verification')}</>}
              </button>
            </div>
          )}
        </form>
      )}
      {member !== 'yes' && error && <Notice type="err">{error}</Notice>}
    </div>
  );
}

function UploadSlot({ spec, file, existing, error, onPick, onViewExisting }) {
  const input = useRef(null);
  const isImage = file?.type?.startsWith('image/');
  const preview = useMemo(() => (isImage ? URL.createObjectURL(file) : null), [file, isImage]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const has = !!file || !!existing;

  return (
    <div className={`faira-up ${has ? 'has' : ''} ${error ? 'bad' : ''}`}>
      <div className="faira-up-head">
        <b>{FILE_LABEL[spec.key]} <span className="req" aria-hidden="true">*</span></b>
        <span className="tiny muted">{spec.hint}</span>
      </div>
      <div className="faira-up-prev">
        {preview ? <img src={preview} alt={`Preview of ${FILE_LABEL[spec.key]}`} />
          : file ? <div><Document /><div>PDF selected</div></div>
            : existing ? <div><Check style={{ color: 'var(--green, #027a48)' }} /><div>On file</div></div>
              : <div><Upload /><div>No file chosen</div></div>}
      </div>
      <div className="faira-up-name">{file ? file.name : existing ? existing.original_name : ' '}</div>
      <div className="faira-up-actions">
        <input ref={input} type="file" accept={spec.accept} tabIndex={-1}
               aria-label={`Choose ${FILE_LABEL[spec.key]}`} onChange={(e) => { onPick(e.target.files?.[0]); e.target.value = ''; }} />
        <button type="button" className="btn btn-outline btn-xs" onClick={() => input.current?.click()}>
          <Upload /> {has ? 'Replace' : 'Choose file'}
        </button>
        {existing && !file && (
          <button type="button" className="btn btn-outline btn-xs" onClick={onViewExisting}><Eye /> View</button>
        )}
      </div>
      {error && <span className="err" role="alert">{error}</span>}
    </div>
  );
}
