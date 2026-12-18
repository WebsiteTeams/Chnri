import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Field, LoadError, Notice, PageLoader } from '../../../components/ui.jsx';
import Stepper from '../../../components/jobs/Stepper.jsx';
import {
  CATEGORIES, JOB_TYPE, WORK_MODE, EXPERIENCE, SALARY_TYPE, PAY_FREQUENCY, CONTACT_PREFERENCE,
  emptyJob, toBody, toForm, validateJob, salaryText, locationText,
} from '../../../utils/jobs.js';

const STEPS = ['Basics', 'Role details', 'Pay & location', 'Review & publish'];
// which fields belong to which step: a step only checks its own, and a server error opens the right step
const STEP_FIELDS = [
  ['title', 'category', 'companyName', 'description'],
  ['jobType', 'workMode', 'vacancies', 'experienceLevel', 'minExperience', 'maxExperience', 'education', 'skills', 'responsibilities', 'qualifications', 'benefits'],
  ['salaryType', 'payFrequency', 'minSalary', 'maxSalary', 'commission', 'city', 'state', 'area', 'address'],
  ['applicationDeadline', 'contactPreference', 'instructions'],
];

const Row = ({ label, children }) => (children ? <div><dt>{label}</dt><dd>{children}</dd></div> : null);

export default function JobForm() {
  const { id } = useParams();
  const editing = !!id;
  const nav = useNavigate();
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [f, setF] = useState(emptyJob);
  const [errors, setErrors] = useState({});
  const [loaded, setLoaded] = useState(!editing);
  const [loadError, setLoadError] = useState('');
  const [status, setStatus] = useState('draft');
  const [busy, setBusy] = useState('');
  const [serverError, setServerError] = useState('');
  const top = useRef(null);
  const last = STEPS.length - 1;
  const live = editing && status !== 'draft'; // an already-published role is saved, not published again

  useEffect(() => {
    if (!editing) return undefined;
    let alive = true;
    api.get(`/jobs/my-requirements/${id}`)
      .then((r) => { if (alive) { setF(toForm(r.data.data)); setStatus(r.data.data.status); setLoaded(true); } })
      .catch((e) => alive && setLoadError(errMsg(e, 'This requirement could not be loaded')));
    return () => { alive = false; };
  }, [id, editing]);

  const set = (k) => (e) => { setF((s) => ({ ...s, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: undefined })); };
  const needsSalary = ['fixed', 'range', 'salary-commission'].includes(f.salaryType);
  const needsMax = ['range', 'salary-commission'].includes(f.salaryType);
  const needsCommission = ['commission', 'salary-commission'].includes(f.salaryType);
  const scrollTop = () => top.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });

  const check = (i) => {
    const all = validateJob(f);
    const mine = Object.fromEntries(Object.entries(all).filter(([k]) => STEP_FIELDS[i].includes(k)));
    setErrors(mine);
    return Object.keys(mine).length === 0;
  };
  const next = () => { setServerError(''); if (check(step)) { setStep(step + 1); scrollTop(); } };
  const back = () => { setErrors({}); setStep(step - 1); scrollTop(); };

  async function save(mode) { // 'publish' | 'draft'
    setServerError('');
    const draft = mode === 'draft';
    if (draft) {
      if (f.title.trim().length < 3) { setStep(0); setErrors({ title: 'Give it a title before saving a draft' }); return; }
    } else {
      for (let i = 0; i < STEPS.length; i += 1) if (!check(i)) { setStep(i); setServerError('Please complete the highlighted fields.'); scrollTop(); return; }
    }
    setBusy(mode);
    try {
      const body = toBody(f, { saveAsDraft: draft });
      const { data } = editing ? await api.put(`/jobs/${id}`, body) : await api.post('/jobs', body);
      if (editing && status === 'draft' && !draft) await api.patch(`/jobs/${id}/status`, { status: 'published' });
      toast.success(draft ? 'Draft saved' : live ? 'Changes saved' : 'Published — your requirement is live');
      nav(draft || live ? '/dashboard/jobs' : `/dashboard/jobs/${data.data.id}/applications`, { replace: true });
    } catch (e) {
      const fields = e.response?.data?.fields;
      if (fields) {
        setErrors(fields);
        const at = STEP_FIELDS.findIndex((s) => Object.keys(fields).some((k) => s.includes(k)));
        if (at >= 0) setStep(at);
      }
      setServerError(errMsg(e));
      scrollTop();
    } finally { setBusy(''); }
  }

  if (loadError) return <LoadError message={loadError} onRetry={() => window.location.reload()} />;
  if (!loaded) return <PageLoader label="Loading the requirement…" />;

  const preview = { salary: { type: f.salaryType, min: f.minSalary === '' ? null : Number(f.minSalary), max: f.maxSalary === '' ? null : Number(f.maxSalary), frequency: f.payFrequency } };

  return (
    <form className="job-form job-wizard job-wizard-page" noValidate onSubmit={(e) => { e.preventDefault(); if (step < last) next(); else save('publish'); }}>
      <div ref={top} className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 className="job-h">{editing ? 'Edit requirement' : 'Post a requirement'}</h2>
          <p className="muted small mt-1">{live ? 'Changes show to candidates as soon as you save.' : 'Goes live the moment you publish. No approval needed.'}</p>
        </div>
        <Link to="/dashboard/jobs" className="btn btn-ghost">Cancel</Link>
      </div>

      <Stepper steps={STEPS} current={step} onJump={(i) => { setErrors({}); setStep(i); }} />
      {serverError && <Notice type="err">{serverError}</Notice>}

      <section className="card card-p job-step-body">
        {step === 0 && (
          <>
            <h3 className="job-step-title">What are you hiring for?</h3>
            <Field label="Job title" required error={errors.title}><input className="input" value={f.title} onChange={set('title')} maxLength={160} placeholder="e.g. Senior Sales Executive" /></Field>
            <div className="job-two">
              <Field label="Category" required error={errors.category}>
                <select className="select" value={f.category} onChange={set('category')}><option value="">Choose a category</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
              </Field>
              <Field label="Company name" error={errors.companyName} hint="Shown to candidates"><input className="input" value={f.companyName} onChange={set('companyName')} maxLength={160} /></Field>
            </div>
            <Field label="Job description" required error={errors.description} hint={`${f.description.length}/8000 · at least 30 characters`}>
              <textarea className="textarea" rows={6} value={f.description} onChange={set('description')} maxLength={8000} />
            </Field>
          </>
        )}

        {step === 1 && (
          <>
            <h3 className="job-step-title">About the role</h3>
            <div className="job-two">
              <Field label="Job type" required error={errors.jobType}><select className="select" value={f.jobType} onChange={set('jobType')}>{Object.entries(JOB_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="Work mode" required error={errors.workMode}><select className="select" value={f.workMode} onChange={set('workMode')}>{Object.entries(WORK_MODE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="Openings" required error={errors.vacancies} hint="How many you plan to hire. It does not limit applications."><input className="input" inputMode="numeric" value={f.vacancies} onChange={set('vacancies')} /></Field>
              <Field label="Experience level" error={errors.experienceLevel}><select className="select" value={f.experienceLevel} onChange={set('experienceLevel')}>{Object.entries(EXPERIENCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="Minimum experience (years)" error={errors.minExperience}><input className="input" inputMode="decimal" value={f.minExperience} onChange={set('minExperience')} /></Field>
              <Field label="Maximum experience (years)" error={errors.maxExperience}><input className="input" inputMode="decimal" value={f.maxExperience} onChange={set('maxExperience')} placeholder="Optional" /></Field>
            </div>
            <Field label="Skills" error={errors.skills} hint="Separate with commas"><input className="input" value={f.skills} onChange={set('skills')} placeholder="Sales, Negotiation, CRM" /></Field>
            <Field label="Education" error={errors.education}><input className="input" value={f.education} onChange={set('education')} maxLength={200} placeholder="e.g. Any graduate" /></Field>
            <details className="job-more" open={!!(f.responsibilities || f.qualifications || f.benefits)}>
              <summary>More details (optional)</summary>
              <div className="stack" style={{ gap: 14, marginTop: 14 }}>
                <Field label="Responsibilities" error={errors.responsibilities} hint="One per line"><textarea className="textarea" rows={4} value={f.responsibilities} onChange={set('responsibilities')} /></Field>
                <Field label="Qualifications" error={errors.qualifications}><textarea className="textarea" rows={3} value={f.qualifications} onChange={set('qualifications')} maxLength={1000} /></Field>
                <Field label="Benefits" error={errors.benefits} hint="One per line"><textarea className="textarea" rows={3} value={f.benefits} onChange={set('benefits')} /></Field>
              </div>
            </details>
          </>
        )}

        {step === 2 && (
          <>
            <h3 className="job-step-title">Pay</h3>
            <div className="job-two">
              <Field label="Pay type" required error={errors.salaryType}><select className="select" value={f.salaryType} onChange={set('salaryType')}>{Object.entries(SALARY_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              {f.salaryType !== 'negotiable' && f.salaryType !== 'commission' && (
                <Field label="Pay period" error={errors.payFrequency}><select className="select" value={f.payFrequency} onChange={set('payFrequency')}>{Object.entries(PAY_FREQUENCY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              )}
              {needsSalary && <Field label={f.salaryType === 'fixed' ? 'Salary (₹)' : 'Minimum (₹)'} required error={errors.minSalary}><input className="input" inputMode="numeric" value={f.minSalary} onChange={set('minSalary')} /></Field>}
              {needsMax && <Field label="Maximum (₹)" required={f.salaryType === 'range'} error={errors.maxSalary}><input className="input" inputMode="numeric" value={f.maxSalary} onChange={set('maxSalary')} /></Field>}
            </div>
            {needsCommission && <Field label="Commission details" required error={errors.commission} hint="e.g. 1% of every sale closed"><input className="input" value={f.commission} onChange={set('commission')} maxLength={500} /></Field>}

            <h3 className="job-step-title" style={{ marginTop: 8 }}>Location</h3>
            <div className="job-two">
              <Field label="City" required error={errors.city}><input className="input" value={f.city} onChange={set('city')} maxLength={80} /></Field>
              <Field label="State" error={errors.state}><input className="input" value={f.state} onChange={set('state')} maxLength={80} /></Field>
              <Field label="Area" error={errors.area}><input className="input" value={f.area} onChange={set('area')} maxLength={120} /></Field>
              <Field label="Office address" error={errors.address}><input className="input" value={f.address} onChange={set('address')} maxLength={300} /></Field>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <h3 className="job-step-title">How candidates apply</h3>
            <div className="job-two">
              <Field label="Application deadline" error={errors.applicationDeadline} hint="Leave empty to stay open for 60 days"><input className="input" type="date" value={f.applicationDeadline} onChange={set('applicationDeadline')} min={new Date().toISOString().slice(0, 10)} /></Field>
              <Field label="Preferred contact" error={errors.contactPreference}><select className="select" value={f.contactPreference} onChange={set('contactPreference')}>{Object.entries(CONTACT_PREFERENCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            </div>
            <Field label="Note for candidates (optional)" error={errors.instructions}><textarea className="textarea" rows={3} value={f.instructions} onChange={set('instructions')} maxLength={1000} placeholder="Anything they should know before applying" /></Field>

            <h3 className="job-step-title" style={{ marginTop: 8 }}>Review</h3>
            <dl className="job-summary job-review">
              <Row label="Title">{f.title}</Row>
              <Row label="Category">{f.category}</Row>
              <Row label="Type">{`${JOB_TYPE[f.jobType]} · ${WORK_MODE[f.workMode]}`}</Row>
              <Row label="Openings">{f.vacancies}</Row>
              <Row label="Pay">{salaryText(preview)}</Row>
              <Row label="Location">{locationText({ location: { area: f.area, city: f.city, state: f.state } })}</Row>
            </dl>
          </>
        )}
      </section>

      <div className="job-wizard-actions">
        <div className="row" style={{ gap: 8 }}>
          {step > 0 && <button type="button" className="btn btn-outline" onClick={back} disabled={!!busy}>Back</button>}
          {(!editing || status === 'draft') && <button type="button" className="btn btn-ghost" disabled={!!busy} onClick={() => save('draft')}>{busy === 'draft' ? <span className="spinner" /> : 'Save draft'}</button>}
        </div>
        {step < last
          ? <button type="submit" className="btn btn-primary">Continue</button>
          : <button type="submit" className="btn btn-primary btn-lg" disabled={!!busy}>{busy === 'publish' ? <span className="spinner" /> : live ? 'Save changes' : 'Publish requirement'}</button>}
      </div>
    </form>
  );
}
