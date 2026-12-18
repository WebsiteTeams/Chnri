import { useRef, useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Field, Notice } from '../ui.jsx';
import { Upload } from '../Icons.jsx';
import Stepper from './Stepper.jsx';
import { emptyApplication, validateApplication, toApplicationData, fileSize } from '../../utils/jobs.js';

const STEPS = ['Your details', 'Experience', 'Resume & send'];
// which fields belong to which step, so a step only checks its own
const STEP_FIELDS = [
  ['applicantName', 'mobile', 'email', 'location'],
  ['experienceType', 'totalExperience', 'currentJobTitle', 'expectedSalary', 'education', 'skills', 'availability'],
  ['resume', 'documents', 'coverMessage', 'consent'],
];

/** Three short steps. A fresher is never asked about work experience. */
export default function ApplyForm({ job, onDone, onCancel }) {
  const { user } = useAuth();
  const [step, setStep] = useState(0);
  const [f, setF] = useState(() => ({ ...emptyApplication(), applicantName: user?.name || '', mobile: user?.phone || '', email: user?.email || '' }));
  const [resume, setResume] = useState(null);
  const [docs, setDocs] = useState([]);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState('');
  const top = useRef(null);
  const fresher = f.experienceType === 'fresher';

  const set = (k) => (e) => { setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })); setErrors((x) => ({ ...x, [k]: undefined })); };
  const pick = (type) => { setF((s) => ({ ...s, experienceType: type })); setErrors((x) => ({ ...x, experienceType: undefined })); };

  const check = (i) => {
    const all = validateApplication(f, resume, docs);
    const mine = Object.fromEntries(Object.entries(all).filter(([k]) => STEP_FIELDS[i].includes(k)));
    setErrors(mine);
    return Object.keys(mine).length === 0;
  };
  const next = () => { setServerError(''); if (check(step)) { setStep(step + 1); top.current?.scrollIntoView?.({ block: 'nearest' }); } };
  const back = () => { setErrors({}); setStep(step - 1); };

  async function submit(e) {
    e.preventDefault();
    if (step < STEPS.length - 1) { next(); return; }
    setServerError('');
    for (let i = 0; i < STEPS.length; i += 1) if (!check(i)) { setStep(i); return; }
    setBusy(true);
    try {
      const { data } = await api.post(`/jobs/${job.id}/apply`, toApplicationData(f, resume, docs), { headers: { 'Content-Type': 'multipart/form-data' } });
      onDone(data);
    } catch (err) {
      const fields = err.response?.data?.fields;
      if (fields) { setErrors(fields); const at = STEP_FIELDS.findIndex((s) => Object.keys(fields).some((k) => s.includes(k))); if (at >= 0) setStep(at); }
      setServerError(errMsg(err, 'Your application could not be sent. Please try again.'));
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} noValidate className="job-apply job-wizard">
      <div ref={top} />
      <Stepper steps={STEPS} current={step} />
      {serverError && <Notice type="err">{serverError}</Notice>}

      {step === 0 && (
        <div className="job-step-body">
          <Field label="Full name" required error={errors.applicantName}><input className="input" value={f.applicantName} onChange={set('applicantName')} autoComplete="name" maxLength={120} /></Field>
          <Field label="Mobile number" required error={errors.mobile} hint="The employer calls or WhatsApps this number."><input className="input" inputMode="tel" value={f.mobile} onChange={set('mobile')} autoComplete="tel" maxLength={16} /></Field>
          <Field label="Email" error={errors.email}><input className="input" type="email" value={f.email} onChange={set('email')} autoComplete="email" maxLength={160} /></Field>
          <Field label="Current city" error={errors.location}><input className="input" value={f.location} onChange={set('location')} placeholder="e.g. Chennai" maxLength={120} /></Field>
        </div>
      )}

      {step === 1 && (
        <div className="job-step-body">
          <div className="field">
            <label id="exp-type">Are you a fresher or experienced?<span className="req" aria-hidden="true"> *</span></label>
            <div className="job-choice" role="radiogroup" aria-labelledby="exp-type">
              {[['fresher', 'Fresher', 'No work experience yet'], ['experienced', 'Experienced', 'I have worked before']].map(([v, t, d]) => (
                <button key={v} type="button" role="radio" aria-checked={f.experienceType === v} className={f.experienceType === v ? 'on' : ''} onClick={() => pick(v)}>
                  <b>{t}</b><span>{d}</span>
                </button>
              ))}
            </div>
            {errors.experienceType && <span className="err">{errors.experienceType}</span>}
          </div>

          {f.experienceType && (
            <>
              {!fresher && (
                <>
                  <Field label="Total experience (years)" error={errors.totalExperience}><input className="input" inputMode="decimal" value={f.totalExperience} onChange={set('totalExperience')} placeholder="e.g. 2.5" /></Field>
                  <Field label="Current or last job title" error={errors.currentJobTitle}><input className="input" value={f.currentJobTitle} onChange={set('currentJobTitle')} maxLength={120} /></Field>
                </>
              )}
              <Field label="Education" error={errors.education}><input className="input" value={f.education} onChange={set('education')} maxLength={200} placeholder="e.g. B.Com, 2025" /></Field>
              <Field label="Skills" error={errors.skills} hint="Separate with commas"><input className="input" value={f.skills} onChange={set('skills')} placeholder="Sales, Communication, MS Excel" /></Field>
              <div className="job-two">
                <Field label="Expected monthly salary (₹)" error={errors.expectedSalary}><input className="input" inputMode="numeric" value={f.expectedSalary} onChange={set('expectedSalary')} /></Field>
                <Field label="Can join" error={errors.availability}><input className="input" value={f.availability} onChange={set('availability')} placeholder="e.g. Immediately" maxLength={120} /></Field>
              </div>
            </>
          )}
        </div>
      )}

      {step === 2 && (
        <div className="job-step-body">
          <Field label="Resume (PDF, up to 5 MB)" error={errors.resume}>
            <label className="job-file">
              <Upload /> <span>{resume ? `${resume.name} · ${fileSize(resume.size)}` : 'Choose your resume'}</span>
              <input type="file" accept="application/pdf,.pdf" onChange={(e) => { setResume(e.target.files?.[0] || null); setErrors((x) => ({ ...x, resume: undefined })); }} />
            </label>
          </Field>
          <Field label="Certificates or ID (optional)" error={errors.documents} hint="Up to 3 files — PDF or image, 5 MB each">
            <label className="job-file">
              <Upload /> <span>{docs.length ? docs.map((d) => d.name).join(', ') : 'Add files'}</span>
              <input type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => { setDocs([...(e.target.files || [])].slice(0, 3)); setErrors((x) => ({ ...x, documents: undefined })); }} />
            </label>
          </Field>
          <Field label="Message to the employer (optional)" error={errors.coverMessage}><textarea className="textarea" rows={3} value={f.coverMessage} onChange={set('coverMessage')} maxLength={2000} placeholder="Why are you a good fit?" /></Field>

          {/* a real person never sees or fills this; bots do */}
          <div aria-hidden="true" className="job-hp"><label>Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={set('website')} /></label></div>

          <div className="field">
            <label className="checkline" style={{ alignItems: 'flex-start' }}>
              <input type="checkbox" checked={f.consent} onChange={set('consent')} aria-invalid={errors.consent ? true : undefined} />
              <span className="small">I agree to share these details and my resume with the employer for this role.</span>
            </label>
            {errors.consent && <span className="err">{errors.consent}</span>}
          </div>
        </div>
      )}

      <div className="job-wizard-actions">
        {step === 0 ? (onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button>) : <button type="button" className="btn btn-outline" onClick={back} disabled={busy}>Back</button>}
        {step < STEPS.length - 1
          ? <button type="submit" className="btn btn-primary">Continue</button>
          : <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? <><span className="spinner" /> Sending…</> : 'Submit application'}</button>}
      </div>
    </form>
  );
}
