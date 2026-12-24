// The Investment module's people and records. Investors, providers and
// consultants are the existing User accounts: nothing here copies a person, a
// profile only points at one and holds what is specific to investing.
const mongoose = require('mongoose');

const { Schema } = mongoose;
const ref = (model, required = false) => ({ type: Schema.Types.ObjectId, ref: model, required });

const ROLES = ['investor', 'provider', 'consultant'];
const ROLE_STATUSES = ['none', 'pending', 'approved', 'changes_requested', 'rejected', 'suspended'];
const MODELS = ['revenue_sharing', 'net_profit_sharing', 'fixed_return'];
const PROPERTY_CATEGORIES = ['residential', 'commercial', 'plots', 'villas', 'apartments', 'mixed_use', 'industrial', 'agricultural'];

// One per role a person has applied for. `status` is the only thing the rest of
// the module trusts; it is changed by admin decisions only.
const roleSchema = new Schema({
  status: { type: String, enum: ROLE_STATUSES, default: 'none' },
  appliedAt: Date,
  decidedAt: Date,
  decidedBy: ref('User'),
  reason: { type: String, trim: true, maxlength: 500 }, // why rejected, sent back or suspended
  consentVersion: Number, // the disclaimer text they accepted (InvestmentSettings.consentVersion)
  consentAt: Date,
}, { _id: false });

const profileSchema = new Schema({
  user: { ...ref('User', true), unique: true },
  roles: {
    investor: { type: roleSchema, default: () => ({}) },
    provider: { type: roleSchema, default: () => ({}) },
    consultant: { type: roleSchema, default: () => ({}) },
  },
  investor: {
    investorType: { type: String, enum: ['individual', 'company', 'trust', 'other'] },
    city: { type: String, trim: true, maxlength: 80 },
    occupation: { type: String, trim: true, maxlength: 120 },
    // what they are looking for; amounts are integer paise
    preferences: {
      models: { type: [{ type: String, enum: MODELS }], default: [] },
      categories: { type: [{ type: String, enum: PROPERTY_CATEGORIES }], default: [] },
      cities: { type: [{ type: String, trim: true, maxlength: 80 }], default: [] },
      minAmountPaise: Number,
      maxAmountPaise: Number,
      maxDurationMonths: Number,
    },
  },
  provider: {
    providerType: { type: String, enum: ['builder', 'owner', 'developer'] },
    organisation: { type: String, trim: true, maxlength: 160 },
    reraId: { type: String, trim: true, maxlength: 60 },
    about: { type: String, trim: true, maxlength: 1500 },
  },
  consultant: {
    firmName: { type: String, trim: true, maxlength: 160 },
    reraId: { type: String, trim: true, maxlength: 60 },
    experienceYears: { type: Number, min: 0, max: 70 },
    about: { type: String, trim: true, maxlength: 1500 },
  },
}, { timestamps: true });

for (const r of ROLES) profileSchema.index({ [`roles.${r}.status`]: 1, [`roles.${r}.appliedAt`]: 1 });

// A single document: what an admin may switch on, and the wording people consent to.
const settingsSchema = new Schema({
  key: { type: String, default: 'default', unique: true },
  disclaimer: { type: String, maxlength: 8000 },
  // raised whenever the disclaimer text changes, so people can be asked again
  consentVersion: { type: Number, default: 1 },
  // Legal gates. All off until an India-specific legal assessment says otherwise.
  flags: {
    fixedReturnListings: { type: Boolean, default: false },
    consultantCommissions: { type: Boolean, default: false },
    handlesInvestorMoney: { type: Boolean, default: false }, // informational: RNI never holds funds in this release
    newApplications: { type: Boolean, default: true },
  },
  updatedBy: ref('User'),
}, { timestamps: true });

// Append-only record of every sensitive change in the module.
const auditSchema = new Schema({
  actor: ref('User'),
  actorRole: String,
  action: { type: String, required: true, maxlength: 80 },
  entityType: { type: String, maxlength: 40 },
  entityId: Schema.Types.ObjectId,
  subject: ref('User'), // the person the change is about
  from: { type: String, maxlength: 80 },
  to: { type: String, maxlength: 80 },
  reason: { type: String, maxlength: 500 },
  changes: Schema.Types.Mixed,
}, { timestamps: { createdAt: true, updatedAt: false } });
auditSchema.index({ createdAt: -1 });
auditSchema.index({ subject: 1, createdAt: -1 });
auditSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });

/* ------------------------------------------------------- opportunities */
const OPPORTUNITY_STATUSES = ['draft', 'submitted', 'under_review', 'approved', 'rejected', 'published', 'paused', 'closed'];
const PROJECT_STATUSES = ['planning', 'approvals_pending', 'under_construction', 'near_completion', 'completed'];
const RETURN_FREQUENCIES = ['one_time', 'monthly', 'quarterly', 'half_yearly', 'annual', 'on_completion'];

// The agreed-in-principle terms of the chosen model. Only the fields of that
// model are kept (the route strips the rest), so methods are never mixed.
const termsSchema = new Schema({
  model: { type: String, enum: MODELS, required: true },
  sharePercent: String,   // revenue_sharing, net_profit_sharing: "10" or "12.5"
  ratePercent: String,    // fixed_return
  period: { type: String, enum: ['one_time', 'monthly', 'quarterly', 'annual'] }, // fixed_return
  returnFrequency: { type: String, enum: RETURN_FREQUENCIES },
  revenueDefinition: { type: String, trim: true, maxlength: 1500 },  // which revenue counts
  costDefinition: { type: String, trim: true, maxlength: 1500 },     // which costs count (net profit)
  repaymentConditions: { type: String, trim: true, maxlength: 2000 },
  exitConditions: { type: String, trim: true, maxlength: 2000 },
}, { _id: false });

const opportunitySchema = new Schema({
  provider: ref('User', true),
  slug: { type: String, unique: true, sparse: true },
  status: { type: String, enum: OPPORTUNITY_STATUSES, default: 'draft' },
  // set by an admin to take a listing offline; the provider cannot lift it
  adminHold: { type: Boolean, default: false },

  // basic information
  projectName: { type: String, trim: true, maxlength: 160 },
  title: { type: String, trim: true, maxlength: 160 },
  description: { type: String, trim: true, maxlength: 5000 },
  category: { type: String, enum: PROPERTY_CATEGORIES },
  city: { type: String, trim: true, maxlength: 80 },
  locality: { type: String, trim: true, maxlength: 120 },
  address: { type: String, trim: true, maxlength: 400 },
  mapUrl: { type: String, trim: true, maxlength: 500 },
  images: { type: [String], default: [] },                       // public image names
  videos: { type: [{ _id: false, url: String, provider: String }], default: [] }, // allow-listed embeds only
  totalProjectValuePaise: Number,
  projectStatus: { type: String, enum: PROJECT_STATUSES },
  expectedCompletion: Date,
  providerDetails: { type: String, trim: true, maxlength: 1500 }, // builder / owner details shown with the listing

  // investment information
  totalInvestmentPaise: Number,
  minInvestmentPaise: Number,
  maxInvestmentPaise: Number,
  durationMonths: Number,
  startDate: Date,
  closingDate: Date,
  terms: termsSchema,
  termsVersion: { type: Number, default: 1 },
  termsHistory: { type: [{ _id: false, version: Number, terms: Schema.Types.Mixed, by: ref('User'), at: Date }], default: [] },
  riskDisclosure: { type: String, trim: true, maxlength: 3000 },

  // review
  submittedAt: Date,
  reviewedAt: Date,
  reviewedBy: ref('User'),
  reviewNote: { type: String, trim: true, maxlength: 500 },
  publishedAt: Date,
  history: { type: [{ _id: false, from: String, to: String, by: ref('User'), at: Date, note: String }], default: [] },
}, { timestamps: true });

opportunitySchema.index({ status: 1, publishedAt: -1 });
opportunitySchema.index({ provider: 1, updatedAt: -1 });
opportunitySchema.index({ status: 1, city: 1, category: 1 });

/* ------------------------------------------------------------ documents */
const DOC_KINDS = ['ownership', 'land', 'building_approval', 'planning_permission', 'financial', 'valuation', 'agreement', 'other'];
const KYC_KINDS = ['kyc_identity', 'kyc_address', 'kyc_business', 'kyc_other'];
const AGREEMENT_KINDS = ['agreement_draft', 'agreement_signed', 'agreement_other'];
const PAYMENT_KINDS = ['payment_proof'];
const DOC_STATUSES = ['submitted', 'verified', 'rejected'];

// Encrypted at rest (utils/fileCrypto). `scope: 'opportunity'` documents belong to
// a listing; `scope: 'kyc'` documents belong to a person and are only ever opened
// by that person and an admin — never by a provider or consultant.
const documentSchema = new Schema({
  scope: { type: String, enum: ['opportunity', 'kyc', 'agreement', 'payment'], required: true },
  opportunity: ref('InvestmentOpportunity'),
  agreement: ref('InvestmentAgreement'),
  transaction: ref('InvestmentTransaction'),
  owner: ref('User', true), // who uploaded it
  kind: { type: String, enum: [...DOC_KINDS, ...KYC_KINDS, ...AGREEMENT_KINDS, ...PAYMENT_KINDS], required: true },
  // opportunity documents: provider+admin only, or also approved investors
  visibility: { type: String, enum: ['private', 'investors'], default: 'private' },
  label: { type: String, trim: true, maxlength: 120 },
  fileKey: { type: String, required: true },
  iv: { type: String, required: true },
  authTag: { type: String, required: true },
  originalName: { type: String, maxlength: 200 },
  mimeType: String,
  sizeBytes: Number,
  status: { type: String, enum: DOC_STATUSES, default: 'submitted' },
  reviewedBy: ref('User'),
  reviewedAt: Date,
  reviewNote: { type: String, trim: true, maxlength: 500 },
}, { timestamps: true });
documentSchema.index({ opportunity: 1, createdAt: -1 });
documentSchema.index({ owner: 1, scope: 1 });
documentSchema.index({ agreement: 1, createdAt: -1 });

/* ------------------------------------------------------------ enquiries */
const ENQUIRY_STATUSES = ['new', 'viewed', 'contacted', 'meeting_scheduled', 'discussion', 'negotiation', 'agreement_pending', 'agreement_signed', 'investment_confirmed', 'closed', 'rejected', 'cancelled'];
const ENQUIRY_ENDED = ['closed', 'rejected', 'cancelled'];
const ENQUIRY_PREFERENCES = ['lump_sum', 'installments', 'flexible'];

const meetingSchema = new Schema({
  requestedBy: ref('User', true),
  requestedByRole: { type: String, enum: ['investor', 'provider'] },
  status: { type: String, enum: ['requested', 'scheduled', 'cancelled'], default: 'requested' },
  at: { type: Date, required: true },
  mode: { type: String, enum: ['in_person', 'video', 'phone'], required: true },
  where: { type: String, trim: true, maxlength: 300 }, // address, or a safe https meeting link
  note: { type: String, trim: true, maxlength: 500 },
}, { timestamps: true });

// An investor's interest in one opportunity. It is not an investment, an
// agreement or a payment commitment, and nothing here moves money.
const enquirySchema = new Schema({
  enquiryId: { type: String, required: true, unique: true }, // what people quote: ENQ-XXXXXXXX
  opportunity: ref('InvestmentOpportunity', true),
  investor: ref('User', true),
  provider: ref('User', true), // copied from the opportunity when the enquiry is made
  amountPaise: { type: Number, required: true },
  preference: { type: String, enum: ENQUIRY_PREFERENCES, default: 'flexible' },
  durationMonths: Number,
  message: { type: String, trim: true, maxlength: 1500 },
  // the investor's choice at the time: only if true does the provider see phone and email
  shareContact: { type: Boolean, default: false },
  consentVersion: Number,
  consentAt: Date,
  status: { type: String, enum: ENQUIRY_STATUSES, default: 'new' },
  // true while the enquiry can still progress; the partial unique index below keeps one live enquiry per investor and opportunity
  active: { type: Boolean, default: true },
  viewedAt: Date,
  history: { type: [{ _id: false, from: String, to: String, by: ref('User'), byRole: String, at: Date, note: String }], default: [] },
  // the provider's private notes; never sent to the investor
  notes: { type: [{ by: ref('User'), text: { type: String, maxlength: 1000 }, at: Date }], default: [] },
  // the approved way for the two sides to talk: in the platform, with no contact details exchanged
  messages: { type: [{ by: ref('User'), from: { type: String, enum: ['investor', 'provider'] }, text: { type: String, maxlength: 2000 }, at: Date }], default: [] },
  meetings: { type: [meetingSchema], default: [] },
}, { timestamps: true });
enquirySchema.index({ investor: 1, opportunity: 1 }, { unique: true, partialFilterExpression: { active: true } });
enquirySchema.index({ provider: 1, status: 1, createdAt: -1 });
enquirySchema.index({ investor: 1, createdAt: -1 });
enquirySchema.index({ opportunity: 1, createdAt: -1 });

/* ----------------------------------------------------------- agreements */
const AGREEMENT_STATUSES = ['draft', 'pending_review', 'sent_for_signature', 'signed', 'active', 'completed', 'terminated'];
const SCHEDULE_KINDS = ['investment', 'return', 'repayment'];

// The agreed numbers, frozen in the agreement. Every change makes a new version.
const agreementTermsSchema = new Schema({
  amountPaise: Number,
  startDate: Date,
  maturityDate: Date,
  durationMonths: Number,
  terms: termsSchema,
  schedule: { type: [{ _id: false, label: { type: String, maxlength: 120 }, kind: { type: String, enum: SCHEDULE_KINDS }, dueDate: Date, amountPaise: Number }], default: [] },
}, { _id: false });

const agreementSchema = new Schema({
  agreementNo: { type: String, required: true, unique: true }, // AGR-XXXXXXXXXX
  opportunity: ref('InvestmentOpportunity', true),
  enquiry: ref('InvestmentEnquiry', true),
  investor: ref('User', true),
  provider: ref('User', true),
  currency: { type: String, default: 'INR', enum: ['INR'] },
  status: { type: String, enum: AGREEMENT_STATUSES, default: 'draft' },
  // one live agreement per enquiry; false once terminated or completed
  live: { type: Boolean, default: true },
  current: agreementTermsSchema,
  version: { type: Number, default: 1 },
  versions: { type: [{ _id: false, version: Number, snapshot: Schema.Types.Mixed, by: ref('User'), at: Date, reason: String }], default: [] },
  // each party says, separately, that they have signed the uploaded copy
  confirmations: {
    provider: { at: Date, by: ref('User') },
    investor: { at: Date, by: ref('User') },
  },
  signedAt: Date,
  activatedAt: Date,
  completedAt: Date,
  reviewNote: { type: String, trim: true, maxlength: 500 },
  history: { type: [{ _id: false, from: String, to: String, by: ref('User'), byRole: String, at: Date, note: String }], default: [] },
}, { timestamps: true });
agreementSchema.index({ enquiry: 1 }, { unique: true, partialFilterExpression: { live: true } });
agreementSchema.index({ provider: 1, status: 1, updatedAt: -1 });
agreementSchema.index({ investor: 1, status: 1, updatedAt: -1 });
agreementSchema.index({ opportunity: 1, status: 1 });

/* ------------------------------------------------------------- referrals */
// A consultant points an investor at an opportunity. Nothing about the investor
// reaches the provider, and the consultant learns nothing about the investor's
// activity, until the investor accepts (their consent).
const REFERRAL_STORED = ['pending', 'accepted', 'declined'];
const referralSchema = new Schema({
  consultant: ref('User', true),
  opportunity: ref('InvestmentOpportunity', true),
  invitedEmail: { type: String, required: true, lowercase: true, trim: true, maxlength: 160 },
  // set only if the email belongs to an approved investor when the referral is made;
  // otherwise the referral simply stays "referred", so it cannot be used to find out who invests
  investor: ref('User'),
  note: { type: String, trim: true, maxlength: 500 },
  status: { type: String, enum: REFERRAL_STORED, default: 'pending' },
  open: { type: Boolean, default: true },
  consentAt: Date,
  consentVersion: Number,
  enquiry: ref('InvestmentEnquiry'), // set when the investor goes on to enquire
  history: { type: [{ _id: false, event: String, by: ref('User'), byRole: String, at: Date }], default: [] },
}, { timestamps: true });
referralSchema.index({ consultant: 1, invitedEmail: 1, opportunity: 1 }, { unique: true, partialFilterExpression: { open: true } });
referralSchema.index({ investor: 1, status: 1, createdAt: -1 });
referralSchema.index({ consultant: 1, createdAt: -1 });

/* -------------------------------------------- payments, returns and updates */
// RNI records and tracks; it never receives, holds, pools or pays out money. A
// transaction is one party's record that money moved directly between investor and
// provider, and it counts only once the other party (or RNI, on a dispute) verifies it.
const TX_KINDS = ['investment', 'return', 'repayment'];
const TX_MODES = ['bank_transfer', 'upi', 'cheque', 'cash', 'other'];
const TX_STATUSES = ['recorded', 'verified', 'rejected', 'void'];
const TX_OPEN = ['recorded', 'verified'];

const returnRecordSchema = new Schema({
  agreement: ref('InvestmentAgreement', true),
  opportunity: ref('InvestmentOpportunity', true),
  investor: ref('User', true),
  provider: ref('User', true),
  kind: { type: String, enum: ['return', 'repayment'], required: true },
  periodKey: { type: String, required: true, trim: true, maxlength: 40 }, // e.g. 2027-Q1: one record per agreement, kind and period
  label: { type: String, trim: true, maxlength: 120 },
  dueDate: Date,
  agreementVersion: Number,
  model: String,
  inputs: Schema.Types.Mixed, // what the provider entered
  steps: Schema.Types.Mixed, // the engine's working, kept as calculated
  duePaise: { type: Number, required: true },
  status: { type: String, enum: ['open', 'cancelled'], default: 'open' },
  createdBy: ref('User', true),
  cancelledAt: Date,
}, { timestamps: true });
returnRecordSchema.index({ agreement: 1, kind: 1, periodKey: 1 }, { unique: true, partialFilterExpression: { status: 'open' } });
returnRecordSchema.index({ investor: 1, status: 1, dueDate: 1 });
returnRecordSchema.index({ provider: 1, status: 1, dueDate: 1 });

const transactionSchema = new Schema({
  txnId: { type: String, required: true, unique: true }, // TXN-XXXXXXXXXX
  agreement: ref('InvestmentAgreement', true),
  opportunity: ref('InvestmentOpportunity', true),
  investor: ref('User', true),
  provider: ref('User', true),
  kind: { type: String, enum: TX_KINDS, required: true },
  returnRecord: ref('InvestmentReturnRecord'),
  amountPaise: { type: Number, required: true },
  paidOn: { type: Date, required: true },
  mode: { type: String, enum: TX_MODES, required: true },
  reference: { type: String, trim: true, maxlength: 80 },
  refKey: String, // lower-cased reference: the same bank reference cannot be recorded twice
  note: { type: String, trim: true, maxlength: 300 },
  recordedBy: ref('User', true),
  recordedByRole: { type: String, enum: ['investor', 'provider'], required: true },
  status: { type: String, enum: TX_STATUSES, default: 'recorded' },
  open: { type: Boolean, default: true },
  decidedBy: ref('User'),
  decidedByRole: { type: String, enum: ['investor', 'provider', 'admin'] },
  decidedAt: Date,
  decisionNote: { type: String, trim: true, maxlength: 500 },
  proof: ref('InvestmentDocument'),
}, { timestamps: true });
transactionSchema.index({ agreement: 1, refKey: 1 }, { unique: true, partialFilterExpression: { open: true, refKey: { $type: 'string' } } });
transactionSchema.index({ agreement: 1, createdAt: -1 });
transactionSchema.index({ returnRecord: 1, status: 1 });
transactionSchema.index({ investor: 1, status: 1 });
transactionSchema.index({ provider: 1, status: 1 });

// Progress notes the provider posts for the investors in an opportunity.
const projectUpdateSchema = new Schema({
  opportunity: ref('InvestmentOpportunity', true),
  provider: ref('User', true),
  title: { type: String, required: true, trim: true, maxlength: 140 },
  body: { type: String, required: true, trim: true, maxlength: 4000 },
  milestone: { type: String, trim: true, maxlength: 120 },
  progressPercent: { type: Number, min: 0, max: 100 },
  status: { type: String, enum: ['published', 'removed'], default: 'published' },
  editedAt: Date,
  removedAt: Date,
}, { timestamps: true });
projectUpdateSchema.index({ opportunity: 1, status: 1, createdAt: -1 });
projectUpdateSchema.index({ provider: 1, createdAt: -1 });

/* ------------------------------------------------------------- complaints */
const COMPLAINT_CATEGORIES = ['misleading_listing', 'payment_issue', 'provider_conduct', 'investor_conduct', 'document_concern', 'other'];
const COMPLAINT_STATUSES = ['open', 'in_review', 'resolved', 'dismissed'];
const complaintSchema = new Schema({
  complaintNo: { type: String, required: true, unique: true }, // CMP-XXXXXXXX
  reporter: ref('User', true),
  reporterRole: { type: String, enum: ['investor', 'provider', 'consultant'], required: true },
  opportunity: ref('InvestmentOpportunity'),
  agreement: ref('InvestmentAgreement'),
  against: ref('User'), // the other party, when the complaint is about a person
  category: { type: String, enum: COMPLAINT_CATEGORIES, required: true },
  details: { type: String, required: true, trim: true, maxlength: 2000 },
  status: { type: String, enum: COMPLAINT_STATUSES, default: 'open' },
  adminNote: { type: String, trim: true, maxlength: 1000 }, // shown to the reporter as RNI's response
  decidedBy: ref('User'),
  decidedAt: Date,
}, { timestamps: true });
complaintSchema.index({ status: 1, createdAt: -1 });
complaintSchema.index({ reporter: 1, createdAt: -1 });
complaintSchema.index({ against: 1, status: 1 });

module.exports = {
  COMPLAINT_CATEGORIES, COMPLAINT_STATUSES,
  InvestmentComplaint: mongoose.model('InvestmentComplaint', complaintSchema),
  TX_KINDS, TX_MODES, TX_STATUSES, TX_OPEN,
  InvestmentReturnRecord: mongoose.model('InvestmentReturnRecord', returnRecordSchema),
  InvestmentTransaction: mongoose.model('InvestmentTransaction', transactionSchema),
  InvestmentProjectUpdate: mongoose.model('InvestmentProjectUpdate', projectUpdateSchema),
  REFERRAL_STORED,
  InvestmentReferral: mongoose.model('InvestmentReferral', referralSchema),
  AGREEMENT_STATUSES, AGREEMENT_KINDS, SCHEDULE_KINDS,
  InvestmentAgreement: mongoose.model('InvestmentAgreement', agreementSchema),
  ENQUIRY_STATUSES, ENQUIRY_ENDED, ENQUIRY_PREFERENCES,
  InvestmentEnquiry: mongoose.model('InvestmentEnquiry', enquirySchema),
  OPPORTUNITY_STATUSES, PROJECT_STATUSES, RETURN_FREQUENCIES, DOC_KINDS, KYC_KINDS, DOC_STATUSES,
  InvestmentOpportunity: mongoose.model('InvestmentOpportunity', opportunitySchema),
  InvestmentDocument: mongoose.model('InvestmentDocument', documentSchema),
  ROLES, ROLE_STATUSES, MODELS, PROPERTY_CATEGORIES,
  InvestmentProfile: mongoose.model('InvestmentProfile', profileSchema),
  InvestmentSettings: mongoose.model('InvestmentSettings', settingsSchema),
  InvestmentAuditLog: mongoose.model('InvestmentAuditLog', auditSchema),
};
