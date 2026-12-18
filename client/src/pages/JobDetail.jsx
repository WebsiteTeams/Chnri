import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useSeo } from '../service-site/useSeo.js';
import { Empty, Field, LoadError, Modal, Notice, PageLoader } from '../components/ui.jsx';
import ApplyForm from '../components/jobs/ApplyForm.jsx';
import { Briefcase, CheckCircle, Clock, MapPin, Users, Alert } from '../components/Icons.jsx';
import { shortDate, timeAgo } from '../utils/format.js';
import {
  JOB_TYPE, WORK_MODE, EXPERIENCE, CONTACT_PREFERENCE, salaryText, experienceText, locationText, deadlineText,
} from '../utils/jobs.js';

const SITE = 'https://www.rnirealestate.com';

const REPORT_REASONS = [['spam', 'Spam'], ['misleading', 'Misleading or false'], ['fraud', 'Asks for money / fraud'], ['discriminatory', 'Discriminatory'], ['inappropriate', 'Inappropriate'], ['other', 'Something else']];

function jsonLd(job) {
  const base = {
    '@context': 'https://schema.org', '@type': 'JobPosting', title: job.title, description: job.description,
    datePosted: job.publishedAt, validThrough: job.expiresAt,
    employmentType: { 'full-time': 'FULL_TIME', 'part-time': 'PART_TIME', contract: 'CONTRACTOR', internship: 'INTERN', temporary: 'TEMPORARY', freelance: 'OTHER' }[job.jobType],
    hiringOrganization: { '@type': 'Organization', name: job.companyName || job.owner?.name || 'RNI Real Estates' },
    jobLocation: { '@type': 'Place', address: { '@type': 'PostalAddress', addressLocality: job.location?.city, addressRegion: job.location?.state || undefined, addressCountry: 'IN' } },
  };
  if (job.workMode === 'remote') base.jobLocationType = 'TELECOMMUTE';
  if (job.salary?.type === 'range' && job.salary.min != null && job.salary.max != null) {
    base.baseSalary = { '@type': 'MonetaryAmount', currency: 'INR', value: { '@type': 'QuantitativeValue', minValue: job.salary.min, maxValue: job.salary.max, unitText: { hourly: 'HOUR', daily: 'DAY', weekly: 'WEEK', monthly: 'MONTH', yearly: 'YEAR' }[job.salary.frequency] || 'MONTH' } };
  }
  return base;
}

function initials(name) {
  return String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
}

function Section({ title, children }) {
  return <section className="job-section"><h2>{title}</h2>{children}</section>;
}

function ReportButton({ job }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('spam');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    try {
      await api.post(`/jobs/${job.slug}/report`, { reason, details: details.trim() || undefined });
      toast.success('Thank you. Our team will review this listing.');
      setOpen(false); setDetails('');
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <>
      <button type="button" className="linklike small" onClick={() => setOpen(true)}><Alert style={{ width: 14, height: 14 }} /> Report this listing</button>
      {open && (
        <Modal title="Report this listing" onClose={() => setOpen(false)}
               footer={(<><button type="button" className="btn btn-outline" onClick={() => setOpen(false)}>Cancel</button>
                 <button type="button" className="btn btn-dark" onClick={send} disabled={busy}>{busy ? <span className="spinner" /> : 'Send report'}</button></>)}>
          <div className="stack" style={{ gap: 12 }}>
            <Field label="What is wrong?"><select className="select" value={reason} onChange={(e) => setReason(e.target.value)}>{REPORT_REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
            <Field label="Details (optional)"><textarea className="textarea" rows={3} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} /></Field>
          </div>
        </Modal>
      )}
    </>
  );
}

export default function JobDetail() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const { user, isAuthed } = useAuth();
  const nav = useNavigate();
  const [job, setJob] = useState(null);
  const [state, setState] = useState('loading'); // loading | ok | missing | failed
  const [attempt, setAttempt] = useState(0);
  const [applying, setApplying] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let live = true;
    setState('loading');
    api.get(`/jobs/${slug}`, { params: params.get('preview') ? { preview: 'true' } : {} })
      .then((r) => { if (live) { setJob(r.data.data); setState('ok'); } })
      .catch((e) => { if (live) setState(e.response?.status === 404 ? 'missing' : 'failed'); });
    return () => { live = false; };
  }, [slug, attempt, params]);

  const open = job?.accepting && !job?.preview;
  useSeo(job && state === 'ok' ? {
    title: `${job.title}${job.companyName ? ` at ${job.companyName}` : ''} — ${job.location.city} | RNI Real Estates`,
    description: `${job.title} (${JOB_TYPE[job.jobType]}, ${WORK_MODE[job.workMode]}) in ${locationText(job)}. ${salaryText(job)}. ${job.description.replace(/\s+/g, ' ').slice(0, 110)}…`,
    canonical: `${SITE}/jobs/${job.slug}`,
    jsonLd: job.accepting ? jsonLd(job) : undefined,
  } : null, { noindex: state !== 'ok' || !job?.accepting });

  if (state === 'loading') return <PageLoader label="Loading the role…" />;
  if (state === 'failed') return <div className="container section"><LoadError title="This role could not be loaded" onRetry={() => setAttempt((n) => n + 1)} /></div>;
  if (state === 'missing') {
    return (
      <div className="container section">
        <Empty icon={Briefcase} title="This role is no longer available" action={<Link to="/jobs" className="btn btn-primary">Browse open roles</Link>}>
          It may have been filled, closed or removed by the employer.
        </Empty>
      </div>
    );
  }

  const company = job.companyName || job.owner?.name || 'Employer';
  const isOwner = isAuthed && user?.id === job.owner?.id;
  const left = deadlineText(job);
  const stateNote = job.state === 'paused' ? 'The employer has paused hiring for this role.'
    : job.state === 'closed' ? 'This role is closed.' : job.state === 'expired' ? 'The application deadline has passed.' : '';

  // only signed-in users can apply: everyone else is sent to the login page, and comes straight back here
  const apply = () => {
    if (isOwner) return;
    if (!isAuthed) { nav(`/login?next=${encodeURIComponent(`/jobs/${job.slug}`)}`); return; }
    setApplying(true);
  };

  return (
    <>
      <header className="job-header jd-hero">
        <div className="container">
          <nav className="job-crumbs" aria-label="Breadcrumb"><Link to="/">Home</Link><span aria-hidden="true">/</span><Link to="/jobs">Jobs</Link></nav>
          <div className="card jd-top">
            <div className="jd-top-main">
              <span className="jd-avatar" aria-hidden="true">{initials(company)}</span>
              <div style={{ minWidth: 0 }}>
                <h1>{job.title}</h1>
                <p className="jd-company">{company}</p>
                <ul className="jd-facts">
                  <li><MapPin /> {locationText(job)}</li>
                  <li><Briefcase /> {experienceText(job)}</li>
                  <li><span className="jd-rs" aria-hidden="true">₹</span> {salaryText(job)}</li>
                </ul>
              </div>
            </div>
            <div className="jd-top-foot">
              <div className="job-tags">
                <span className="badge badge-brand">{JOB_TYPE[job.jobType]}</span>
                <span className="badge badge-outline">{WORK_MODE[job.workMode]}</span>
                <span className="badge badge-outline">{job.category}</span>
                {left && <span className="badge badge-amber">{left}</span>}
              </div>
              <p className="jd-stats"><span>Posted: <b>{timeAgo(job.publishedAt)}</b></span><span>Openings: <b>{job.vacancies}</b></span></p>
            </div>
          </div>
        </div>
      </header>

      <section className="section-sm">
        <div className="container job-detail">
          <div className="job-main">
            {job.preview && <Notice type="info">Preview — this is how the role looks to candidates{job.state !== 'published' ? `, but it is ${job.state} so it is not public` : ''}.</Notice>}
            {!job.accepting && !job.preview && <Notice type="err">{stateNote || 'This role is not accepting applications.'}</Notice>}

            <div className="card card-p job-body">
              <Section title="About the role"><p className="job-pre">{job.description}</p></Section>
              {job.responsibilities.length > 0 && <Section title="Responsibilities"><ul className="job-list">{job.responsibilities.map((r) => <li key={r}>{r}</li>)}</ul></Section>}
              {job.qualifications && <Section title="Qualifications"><p className="job-pre">{job.qualifications}</p></Section>}
              {job.skills.length > 0 && <Section title="Skills"><div className="job-tags">{job.skills.map((s) => <span key={s} className="badge badge-outline">{s}</span>)}</div></Section>}
              {job.benefits.length > 0 && <Section title="Benefits"><ul className="job-list">{job.benefits.map((r) => <li key={r}>{r}</li>)}</ul></Section>}
              {job.instructions && <Section title="How to apply"><p className="job-pre">{job.instructions}</p></Section>}
              <p className="tiny muted mt-3">The employer prefers contact by: {CONTACT_PREFERENCE[job.contactPreference] || 'any way'}. Never pay to apply for a job — if someone asks, report the listing.</p>
            </div>
            <div><ReportButton job={job} /></div>
          </div>

          <aside className="job-side">
            <div className="card card-p job-apply-card">
              <p className="muted small row" style={{ gap: 6 }}><MapPin style={{ width: 14, height: 14 }} /> {locationText(job)}</p>
              <p className="strong" style={{ fontSize: '1.1rem', margin: '6px 0 12px' }}>{salaryText(job)}</p>
              {done ? (
                <Notice type="ok">Application sent. The employer has been notified.</Notice>
              ) : isOwner ? (
                <Link to={`/dashboard/jobs/${job.id}/applications`} className="btn btn-dark btn-block"><Users /> View applicants</Link>
              ) : open ? (
                <button type="button" className="btn btn-primary btn-block btn-lg" onClick={apply}>Apply now</button>
              ) : (
                <button type="button" className="btn btn-outline btn-block" disabled>{job.preview ? 'Preview only' : 'Not accepting applications'}</button>
              )}
              {open && !done && <p className="tiny muted mt-3 row" style={{ gap: 6 }}><Clock style={{ width: 13, height: 13 }} /> {isAuthed ? 'Takes about a minute.' : 'Sign in to apply.'}</p>}
              {job.owner && <p className="tiny muted mt-3">Posted by <b>{job.owner.name}</b></p>}
            </div>
            <div className="card card-p">
              <h2 className="job-card-title">Job overview</h2>
              <dl className="jd-details">
                <div><dt>Salary</dt><dd className="strong">{salaryText(job)}</dd></div>
                <div><dt>Experience</dt><dd>{experienceText(job)}{job.experience?.level ? ` · ${EXPERIENCE[job.experience.level]?.split(' ')[0]}` : ''}</dd></div>
                <div><dt>Education</dt><dd>{job.education || 'Not specified'}</dd></div>
                <div><dt>Category</dt><dd>{job.category}</dd></div>
                <div><dt>Openings</dt><dd>{job.vacancies}</dd></div>
                <div><dt>Apply by</dt><dd>{job.applicationDeadline ? `${shortDate(job.applicationDeadline)}${left ? ` · ${left}` : ''}` : 'Open until filled'}</dd></div>
              </dl>
              {job.commission && <p className="small mt-3"><b>Commission:</b> {job.commission}</p>}
            </div>
            <div className="card card-p">
              <h2 className="job-card-title">About the employer</h2>
              <div className="jd-employer"><span className="jd-avatar jd-avatar-sm" aria-hidden="true">{initials(company)}</span><div><b>{company}</b><p className="tiny muted">{locationText(job)}</p></div></div>
            </div>
            <Link to="/jobs" className="btn btn-outline btn-block">← All jobs</Link>
          </aside>
        </div>
      </section>

      {open && !done && <div className="job-sticky"><button type="button" className="btn btn-primary btn-block" onClick={apply}>Apply now</button></div>}

      {applying && (
        <Modal title={`Apply — ${job.title}`} onClose={() => setApplying(false)}>
          <ApplyForm job={job} onCancel={() => setApplying(false)} onDone={() => { setApplying(false); setDone(true); }} />
        </Modal>
      )}
      {done && (
        <div className="visually-live" role="status" aria-live="polite" style={{ position: 'absolute', left: -9999 }}>Your application was sent.</div>
      )}
      {done && <SuccessCard job={job} />}
    </>
  );
}

function SuccessCard({ job }) {
  const [shown, setShown] = useState(true);
  if (!shown) return null;
  return (
    <Modal title="Application sent" onClose={() => setShown(false)}
           footer={<><Link to="/jobs" className="btn btn-outline">More jobs</Link><button type="button" className="btn btn-primary" onClick={() => setShown(false)}>Done</button></>}>
      <div className="stack" style={{ gap: 10, alignItems: 'center', textAlign: 'center' }}>
        <span className="job-ok"><CheckCircle /></span>
        <h3>You have applied for {job.title}</h3>
        <p className="muted small">{job.companyName || job.owner?.name} has been notified and will contact you directly by phone, WhatsApp or email if you are shortlisted.</p>
      </div>
    </Modal>
  );
}
