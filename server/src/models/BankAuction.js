// Bank auction properties: a module of its own, never mixed into Property.
// Three status fields that move independently:
//   verificationStatus  what an administrator has decided about the submission
//   publicationStatus   whether visitors can see it (only ever PUBLISHED after APPROVED)
//   auctionStatus       where the bank's auction is in time
const mongoose = require('mongoose');

const { Schema } = mongoose;
const ref = (to, extra = {}) => ({ type: Schema.Types.ObjectId, ref: to, ...extra });
const text = (max, extra = {}) => ({ type: String, trim: true, maxlength: max, ...extra });

const SUBMITTER_TYPES = ['BANK_OFFICIAL', 'PROPERTY_OWNER', 'AGENT', 'BROKER'];
const VERIFICATION = ['PENDING', 'UNDER_REVIEW', 'CORRECTION_REQUIRED', 'APPROVED', 'REJECTED'];
const PUBLICATION = ['DRAFT', 'UNPUBLISHED', 'PUBLISHED', 'SUSPENDED'];
const AUCTION = ['UPCOMING', 'LIVE', 'COMPLETED', 'EXPIRED', 'CANCELLED'];
const POSSESSION = ['PHYSICAL', 'SYMBOLIC', 'CONSTRUCTIVE', 'NOT_SPECIFIED'];
const DISCLOSURE = ['YES', 'NO', 'UNKNOWN', 'NOT_DISCLOSED'];
const DOC_KINDS = ['AUCTION_NOTICE', 'SALE_NOTICE', 'AUTHORIZATION_LETTER', 'IDENTITY_PROOF', 'SUPPORTING', 'LOCATION', 'INSPECTION'];
const CATEGORIES = ['RESIDENTIAL', 'COMMERCIAL', 'INDUSTRIAL', 'LAND', 'AGRICULTURAL'];

const listingSchema = new Schema({
  slug: text(220, { unique: true, sparse: true }),
  submittedBy: ref('User', { required: true, index: true }),

  submitter: {
    type: { type: String, enum: SUBMITTER_TYPES },
    contactName: text(120), mobileNumber: text(15), email: text(160, { lowercase: true }),
    companyName: text(160), contactAddress: text(400),
    designation: text(120), officialEmail: text(160, { lowercase: true }), officialMobile: text(15), employeeId: text(60), // bank officials only
    bankOfficialVerification: ref('BankOfficialVerification'),
  },
  bank: {
    bank: ref('Bank'), name: text(160), branchName: text(160), branchAddress: text(400),
    securedCreditor: text(200), contactDetails: text(300), // contact details are never public
  },
  auction: {
    referenceNumber: text(120), noticeDate: Date, type: { type: String, enum: ['E_AUCTION', 'PUBLIC_AUCTION'] },
    platform: text(160), url: text(600),
    startDate: Date, endDate: Date, time: text(5), // dates as given; startAt/endAt are the exact moments, in IST
    startAt: Date, endAt: Date,
    inspectionStart: Date, inspectionEnd: Date, inspectionContact: text(300), inspectionContactPublic: { type: Boolean, default: false },
    emdDeadline: Date, bidDeadline: Date,
  },
  property: {
    title: text(200), category: { type: String, enum: CATEGORIES }, type: text(60), description: text(5000),
    images: { type: [text(500)], default: [] },
    state: text(80), district: text(80), city: text(80), locality: text(120), fullAddress: text(500), pincode: text(10),
    latitude: Number, longitude: Number,
    landArea: Number, landAreaUnit: { type: String, enum: ['sqft', 'sqyd', 'sqm', 'cent', 'acre', 'hectare'] },
    builtUpArea: Number, buildingAge: Number, bedrooms: Number, bathrooms: Number, parking: Number,
    additionalFeatures: { type: [text(80)], default: [] },
  },
  financial: {
    reservePrice: { type: Number, min: 0 }, emdAmount: { type: Number, min: 0 }, emdPercentage: { type: Number, min: 0, max: 100 },
    incrementalBidAmount: { type: Number, min: 0 }, propertyValuation: { type: Number, min: 0 }, outstandingDues: { type: Number, min: 0 },
    inspectionCharges: { type: Number, min: 0 }, otherCharges: { type: Number, min: 0 },
  },
  legal: {
    possessionStatus: { type: String, enum: POSSESSION, default: 'NOT_SPECIFIED' },
    borrowerName: text(160), guarantorName: text(160), caseReferenceNumber: text(120), // private: administrators only
    encumbranceDetails: text(1000), pendingLitigation: { type: String, enum: DISCLOSURE, default: 'NOT_DISCLOSED' },
    litigationDetails: text(1000), occupancyStatus: text(120), titleDocumentAvailability: { type: String, enum: DISCLOSURE, default: 'NOT_DISCLOSED' },
  },

  verificationStatus: { type: String, enum: VERIFICATION, default: 'PENDING', index: true },
  publicationStatus: { type: String, enum: PUBLICATION, default: 'DRAFT', index: true },
  auctionStatus: { type: String, enum: AUCTION, default: 'UPCOMING', index: true },
  // a status an administrator set by hand: automatic dates never overwrite it
  auctionStatusLocked: { type: Boolean, default: false },

  verificationNotes: text(1000), rejectionReason: text(1000),
  correctionRequests: {
    type: [{ field: text(80), comment: text(500), requestedBy: ref('User'), requestedAt: { type: Date, default: Date.now }, resolvedAt: Date }],
    default: [],
  },
  reviewedBy: ref('User'), reviewedAt: Date, publishedAt: Date, suspendedAt: Date, suspensionReason: text(500),
  submittedAt: Date, resubmittedAt: Date,
  checklist: { type: Schema.Types.Mixed },

  // normalised bank + reference: the same auction submitted twice is caught on it
  dedupeKey: { type: String, index: true },
  duplicateAllowed: { type: Boolean, default: false }, // an administrator accepted a legitimate repeat
  quota: { subscription: ref('UserSubscription'), reservedAt: Date, refundedAt: Date },
  // set only on a listing created by a bulk import: where it came from and what the file said beyond the schema
  importMeta: {
    batch: ref('BankAuctionImport'), reference: text(40), row: Number,
    documentUrls: { type: [text(600)], default: undefined },
    imageFiles: { type: [text(120)], default: undefined }, imageFilesDone: { type: [text(120)], default: undefined }, // picture files the sheet names, and which of them were uploaded
    notes: text(1000), inspectionTime: text(5),
    contactPerson: text(120), contactNumber: text(20), contactEmail: text(160),
  },
  // what the public saw when it was last approved; kept for audit while a re-verification is pending
  approvedSnapshot: { type: Schema.Types.Mixed, select: false },
  approvedVersion: { type: Number, default: 0 },
  views: { type: Number, default: 0 },
}, { timestamps: true });

listingSchema.index({ verificationStatus: 1, publicationStatus: 1, auctionStatus: 1 });
listingSchema.index({ 'bank.name': 1 });
listingSchema.index({ 'property.state': 1, 'property.district': 1, 'property.city': 1 });
listingSchema.index({ 'auction.startAt': 1 });
listingSchema.index({ 'financial.reservePrice': 1 });
listingSchema.index({ 'auction.referenceNumber': 1 });
// a row of an import makes at most one listing, however many times it is retried
listingSchema.index({ 'importMeta.batch': 1, 'importMeta.row': 1 }, { unique: true, partialFilterExpression: { 'importMeta.batch': { $exists: true } } });

const bankSchema = new Schema({
  name: text(160, { required: true }),
  key: text(200, { required: true, unique: true }), // lower-cased name without spaces
}, { timestamps: true });

const officialSchema = new Schema({
  user: ref('User', { required: true, index: true }),
  listing: ref('BankAuctionProperty', { index: true }),
  bankName: text(160), branchName: text(160), branchAddress: text(400),
  designation: text(120), officialEmail: text(160, { lowercase: true }), officialMobile: text(15), employeeId: text(60),
  status: { type: String, enum: ['PENDING', 'VERIFIED', 'REJECTED'], default: 'PENDING', index: true },
  verifiedBy: ref('User'), verifiedAt: Date, note: text(500),
}, { timestamps: true });

const docSchema = new Schema({
  listing: ref('BankAuctionProperty', { required: true, index: true }),
  kind: { type: String, enum: DOC_KINDS, required: true },
  version: { type: Number, default: 1 },
  current: { type: Boolean, default: true },
  // an administrator may show an official notice to visitors; nothing else can ever be public
  publicApproved: { type: Boolean, default: false },
  fileKey: text(200, { required: true }), iv: { type: String, required: true }, authTag: { type: String, required: true },
  originalName: text(200), mimeType: text(80), sizeBytes: Number,
  description: text(300), // private, like the file
  uploadedBy: ref('User'),
}, { timestamps: true });
docSchema.index({ listing: 1, kind: 1, current: 1 });

const logSchema = new Schema({
  listing: ref('BankAuctionProperty', { required: true, index: true }),
  actor: ref('User'),
  actorRole: text(20),
  action: text(60, { required: true }),
  fromStatus: text(40), toStatus: text(40),
  note: text(1000),
  changes: { type: Schema.Types.Mixed },
}, { timestamps: { createdAt: true, updatedAt: false } });
logSchema.index({ listing: 1, createdAt: -1 });

const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);

module.exports = {
  BankAuctionProperty: model('BankAuctionProperty', listingSchema),
  Bank: model('Bank', bankSchema),
  BankOfficialVerification: model('BankOfficialVerification', officialSchema),
  AuctionDocument: model('AuctionDocument', docSchema),
  AdminVerificationLog: model('AdminVerificationLog', logSchema),
  SUBMITTER_TYPES, VERIFICATION, PUBLICATION, AUCTION, POSSESSION, DISCLOSURE, DOC_KINDS, CATEGORIES,
};
