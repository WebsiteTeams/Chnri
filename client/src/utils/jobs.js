// Shared vocabulary, formatting and validation for the Jobs & Requirements module.
// Validation here mirrors server/src/services/jobs.js so people see the problem before they submit;
// the server still checks everything again.

export const CATEGORIES = [
  'Real Estate Sales', 'Telecalling', 'Marketing', 'Customer Support', 'Construction', 'Civil Engineering',
  'Architecture', 'Interior Design', 'Electrical', 'Plumbing', 'Property Management', 'Administration',
  'Digital Marketing', 'Photography', 'Other',
];
export const JOB_TYPE = {
  'full-time': 'Full Time', 'part-time': 'Part Time', contract: 'Contract', freelance: 'Freelance', internship: 'Internship', temporary: 'Temporary',
};
export const WORK_MODE = { 'on-site': 'On-site', remote: 'Remote', hybrid: 'Hybrid' };
export const EXPERIENCE = { fresher: 'Fresher', junior: 'Junior (1–3 yrs)', mid: 'Mid-level (3–6 yrs)', senior: 'Senior (6–10 yrs)', lead: 'Lead (10+ yrs)' };
export const SALARY_TYPE = {
  fixed: 'Fixed salary', range: 'Salary range', commission: 'Commission only', 'salary-commission': 'Salary + commission', negotiable: 'Negotiable',
};
export const PAY_FREQUENCY = { hourly: 'per hour', daily: 'per day', weekly: 'per week', monthly: 'per month', yearly: 'per year', 'per-project': 'per project' };
export const CONTACT_PREFERENCE = { any: 'Any way', call: 'Phone call', whatsapp: 'WhatsApp', email: 'Email' };

/** state shown on the owner's dashboard → [label, badge class] */
export const JOB_STATE = {
  published: ['Published', 'badge-green'], draft: ['Draft', 'badge-outline'], paused: ['Paused', 'badge-amber'],
  closed: ['Closed', 'badge-navy'], expired: ['Expired', 'badge-red'], suspended: ['Suspended', 'badge-red'],
};
export const APPLICATION_STATUS = {
  new: ['New', 'badge-blue'], viewed: ['Viewed', 'badge-outline'], contacted: ['Contacted', 'badge-amber'],
  shortlisted: ['Shortlisted', 'badge-brand'], interview_scheduled: ['Interview scheduled', 'badge-gold'],
  hired: ['Hired', 'badge-green'], rejected: ['Rejected', 'badge-red'],
};
export const APPLICATION_STATUS_ORDER = ['new', 'viewed', 'contacted', 'shortlisted', 'interview_scheduled', 'hired', 'rejected'];

const inr = (n) => `₹${Number(n).toLocaleString('en-IN')}`;

/** "₹20,000 – ₹35,000 per month", "Negotiable", "Commission only" … */
export function salaryText(job) {
  const s = job?.salary || {};
  const per = PAY_FREQUENCY[s.frequency] || 'per month';
  const has = (v) => v !== null && v !== undefined && v !== '';
  let base = '';
  if (s.type === 'range' && has(s.min) && has(s.max)) base = `${inr(s.min)} – ${inr(s.max)} ${per}`;
  else if ((s.type === 'fixed' || s.type === 'salary-commission') && has(s.min)) base = `${inr(s.min)}${has(s.max) && s.type === 'salary-commission' ? ` – ${inr(s.max)}` : ''} ${per}`;
  if (s.type === 'commission') return 'Commission based';
  if (s.type === 'salary-commission') return base ? `${base} + commission` : 'Salary + commission';
  return base || 'Negotiable';
}

export const experienceText = (job) => {
  const e = job?.experience || {};
  if (e.maxYears !== null && e.maxYears !== undefined && e.maxYears !== '') return `${e.minYears ?? 0}–${e.maxYears} yrs`;
  if (e.minYears) return `${e.minYears}+ yrs`;
  return EXPERIENCE[e.level]?.split(' ')[0] || 'Any experience';
};

export const locationText = (job) => [job?.location?.area, job?.location?.city, job?.location?.state].filter(Boolean).join(', ');

/** Days left to the deadline, or null when there is none. */
export function daysLeft(job, now = Date.now()) {
  const at = job?.applicationDeadline || null;
  if (!at) return null;
  return Math.ceil((new Date(at).getTime() - now) / 86400000);
}

export const deadlineText = (job, now = Date.now()) => {
  const d = daysLeft(job, now);
  if (d === null) return '';
  if (d < 0) return 'Applications closed';
  if (d === 0) return 'Last day to apply';
  return d === 1 ? '1 day left' : `${d} days left`;
};

/* ------------------------------------------------------------ the posting form */

export const emptyJob = () => ({
  title: '', category: '', companyName: '', description: '', responsibilities: '', qualifications: '', skills: '', benefits: '',
  vacancies: '1', jobType: 'full-time', workMode: 'on-site', experienceLevel: 'fresher', minExperience: '0', maxExperience: '',
  education: '', salaryType: 'range', minSalary: '', maxSalary: '', payFrequency: 'monthly', commission: '',
  state: 'Tamil Nadu', city: '', area: '', address: '', applicationDeadline: '', contactPreference: 'any', instructions: '',
});

const lines = (v) => String(v || '').split('\n').map((x) => x.trim()).filter(Boolean);
const csv = (v) => String(v || '').split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
const numOrUndef = (v) => (v === '' || v === null || v === undefined ? undefined : Number(v));

/** Form state → the request body the API expects. Empty optional values are left out. */
export function toBody(f, { saveAsDraft = false } = {}) {
  const body = {
    title: f.title.trim(), category: f.category, companyName: f.companyName.trim() || undefined,
    description: f.description.trim(), responsibilities: lines(f.responsibilities), qualifications: f.qualifications.trim() || undefined,
    skills: csv(f.skills), benefits: lines(f.benefits), vacancies: Number(f.vacancies), jobType: f.jobType, workMode: f.workMode,
    experienceLevel: f.experienceLevel || undefined, minExperience: numOrUndef(f.minExperience), maxExperience: numOrUndef(f.maxExperience),
    education: f.education.trim() || undefined, salaryType: f.salaryType,
    minSalary: ['negotiable', 'commission'].includes(f.salaryType) ? undefined : numOrUndef(f.minSalary),
    maxSalary: ['range', 'salary-commission'].includes(f.salaryType) ? numOrUndef(f.maxSalary) : undefined,
    payFrequency: f.payFrequency, commission: ['commission', 'salary-commission'].includes(f.salaryType) ? (f.commission.trim() || undefined) : undefined,
    state: f.state.trim() || undefined, city: f.city.trim(), area: f.area.trim() || undefined, address: f.address.trim() || undefined,
    applicationDeadline: f.applicationDeadline || undefined, contactPreference: f.contactPreference, instructions: f.instructions.trim() || undefined,
  };
  if (saveAsDraft) body.saveAsDraft = true;
  return body;
}

/** An owner-view job from the API → form state. */
export function toForm(j) {
  const n = (v) => (v === null || v === undefined ? '' : String(v));
  return {
    title: j.title || '', category: j.category || '', companyName: j.companyName || '', description: j.description || '',
    responsibilities: (j.responsibilities || []).join('\n'), qualifications: j.qualifications || '', skills: (j.skills || []).join(', '),
    benefits: (j.benefits || []).join('\n'), vacancies: n(j.vacancies), jobType: j.jobType, workMode: j.workMode,
    experienceLevel: j.experience?.level || 'fresher', minExperience: n(j.form?.minExperience), maxExperience: n(j.form?.maxExperience),
    education: j.education || '', salaryType: j.salary?.type || 'negotiable', minSalary: n(j.form?.minSalary), maxSalary: n(j.form?.maxSalary),
    payFrequency: j.salary?.frequency || 'monthly', commission: j.commission || '', state: j.location?.state || '', city: j.location?.city || '',
    area: j.location?.area || '', address: j.location?.address || '', applicationDeadline: j.applicationDeadline ? String(j.applicationDeadline).slice(0, 10) : '',
    contactPreference: j.contactPreference || 'any', instructions: j.instructions || '',
  };
}

/** Same rules as the server's cross checks. Returns { field: message }. */
export function validateJob(f, now = new Date()) {
  const e = {};
  if (f.title.trim().length < 3) e.title = 'Enter a job title (at least 3 characters)';
  if (!f.category) e.category = 'Choose a job category';
  if (f.description.trim().length < 30) e.description = 'Describe the role in at least 30 characters';
  if (f.city.trim().length < 2) e.city = 'Enter the city';
  const v = Number(f.vacancies);
  if (!Number.isInteger(v) || v < 1) e.vacancies = 'Vacancies must be a whole number, 1 or more';
  const lo = numOrUndef(f.minSalary); const hi = numOrUndef(f.maxSalary);
  if ((lo !== undefined && !(lo >= 0)) || (hi !== undefined && !(hi >= 0))) e.minSalary = 'Salary cannot be negative';
  if (!e.minSalary) {
    if (f.salaryType === 'range') {
      if (lo === undefined || hi === undefined) e.minSalary = 'Enter both the minimum and the maximum salary';
      else if (hi < lo) e.maxSalary = 'Maximum salary cannot be less than minimum salary';
    }
    if ((f.salaryType === 'fixed' || f.salaryType === 'salary-commission') && lo === undefined) e.minSalary = 'Enter the salary amount';
    if (f.salaryType === 'salary-commission' && lo !== undefined && hi !== undefined && hi < lo) e.maxSalary = 'Maximum salary cannot be less than minimum salary';
  }
  if (['commission', 'salary-commission'].includes(f.salaryType) && !f.commission.trim()) e.commission = 'Describe the commission';
  const a = numOrUndef(f.minExperience); const b = numOrUndef(f.maxExperience);
  if (a !== undefined && b !== undefined && b < a) e.maxExperience = 'Maximum experience cannot be less than minimum experience';
  if (f.applicationDeadline) {
    const end = new Date(`${f.applicationDeadline}T23:59:59+05:30`);
    if (Number.isNaN(end.getTime()) || end <= now) e.applicationDeadline = 'The application deadline must be in the future';
  }
  return e;
}

/* --------------------------------------------------------- the application form */

export const emptyApplication = () => ({
  applicantName: '', mobile: '', email: '', location: '', experienceType: '', totalExperience: '', currentJobTitle: '', expectedSalary: '',
  skills: '', education: '', availability: '', coverMessage: '', consent: false, website: '',
});

export const RESUME_MAX = 5 * 1024 * 1024;

export function validateApplication(f, resume, docs = []) {
  const e = {};
  if (f.applicantName.trim().length < 2) e.applicantName = 'Enter your full name';
  const digits = f.mobile.replace(/\D/g, '').slice(-10);
  if (!/^[6-9]\d{9}$/.test(digits)) e.mobile = 'Enter a valid 10-digit mobile number';
  if (f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) e.email = 'Enter a valid email address';
  if (!['fresher', 'experienced'].includes(f.experienceType)) e.experienceType = 'Choose fresher or experienced';
  // a fresher is not asked about work experience, so it is not checked
  if (f.experienceType === 'experienced' && f.totalExperience !== '' && !(Number(f.totalExperience) >= 0 && Number(f.totalExperience) <= 60)) e.totalExperience = 'Enter your experience in years (0–60)';
  if (f.expectedSalary !== '' && !(Number(f.expectedSalary) >= 0)) e.expectedSalary = 'Salary cannot be negative';
  if (resume) {
    if (resume.size > RESUME_MAX) e.resume = 'The resume must be 5 MB or smaller';
    else if (!/\.pdf$/i.test(resume.name) && resume.type !== 'application/pdf') e.resume = 'The resume must be a PDF file';
  }
  for (const d of docs) {
    if (d.size > RESUME_MAX) { e.documents = `${d.name} is larger than 5 MB`; break; }
    if (!/\.(pdf|jpe?g|png|webp)$/i.test(d.name)) { e.documents = `${d.name} must be a PDF or an image`; break; }
  }
  if (!f.consent) e.consent = 'Please agree to share your details with the employer';
  return e;
}

/** Applicant form + files → multipart body. */
export function toApplicationData(f, resume, docs = []) {
  const fd = new FormData();
  const put = (k, v) => { if (v !== '' && v !== undefined && v !== null) fd.append(k, v); };
  put('applicantName', f.applicantName.trim()); put('mobile', f.mobile.trim()); put('email', f.email.trim());
  put('location', f.location.trim());
  if (f.experienceType === 'fresher') { put('experienceLevel', 'fresher'); put('totalExperience', '0'); } // nothing else about work history is sent
  else { put('totalExperience', f.totalExperience); put('currentJobTitle', f.currentJobTitle.trim()); }
  put('expectedSalary', f.expectedSalary); put('skills', f.skills.trim()); put('education', f.education.trim());
  put('availability', f.availability.trim()); put('coverMessage', f.coverMessage.trim());
  fd.append('consent', f.consent ? 'true' : 'false');
  put('website', f.website);
  if (resume) fd.append('resume', resume);
  docs.slice(0, 3).forEach((d) => fd.append('documents', d));
  return fd;
}

export const fileSize = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** A wa.me link for the candidate's mobile number (Indian numbers). */
export const whatsappLink = (mobile, text = '') => `https://wa.me/91${String(mobile).replace(/\D/g, '').slice(-10)}${text ? `?text=${encodeURIComponent(text)}` : ''}`;

export const dateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
