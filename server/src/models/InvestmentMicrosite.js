// Investment microsites: one per opportunity, with a history of versions.
// Kept apart from the property Microsite model on purpose, so nothing here can
// touch property microsites or their public routes.
const mongoose = require('mongoose');

const { Schema } = mongoose;
const ref = (name) => ({ type: Schema.Types.ObjectId, ref: name });

const VERSION_STATUSES = ['draft', 'submitted', 'approved', 'rejected', 'published', 'previous', 'withdrawn'];

const micrositeSchema = new Schema({
  opportunity: { ...ref('InvestmentOpportunity'), required: true, unique: true },
  provider: { ...ref('User'), required: true, index: true },
  // the one editable version, and the one visitors see
  draft: ref('InvestmentMicrositeVersion'),
  live: ref('InvestmentMicrositeVersion'),
  // the version sent for review (submitted, approved or rejected) that the provider has not yet acted on
  pending: ref('InvestmentMicrositeVersion'),
  // set by an admin to take the microsite off the public page; the provider cannot lift it
  suspended: { type: new Schema({ reason: String, at: Date, by: ref('User') }, { _id: false }) },
  nextNumber: { type: Number, default: 1 },
}, { timestamps: true });

const versionSchema = new Schema({
  microsite: { ...ref('InvestmentMicrosite'), required: true },
  opportunity: { ...ref('InvestmentOpportunity'), required: true },
  number: { type: Number, required: true },
  status: { type: String, enum: VERSION_STATUSES, default: 'draft' },
  source: { type: String, enum: ['created', 'edited', 'restored', 'template'], default: 'created' },
  basedOn: ref('InvestmentMicrositeVersion'),
  // validated and normalised by services/investment/microsite/service.js
  sections: { type: Schema.Types.Mixed, default: [] },
  design: { type: Schema.Types.Mixed, default: {} },
  // goes up on every save; an editor must quote the one it loaded
  revision: { type: Number, default: 0 },
  createdBy: ref('User'),
  note: { type: String, maxlength: 300 },
  submittedAt: Date,
  approvedAt: Date, // set when an admin approves; only versions that were approved can ever be published
  reviewedAt: Date,
  reviewedBy: ref('User'),
  reviewNote: { type: String, maxlength: 500 },
  publishedAt: Date,
}, { timestamps: true });

versionSchema.index({ microsite: 1, number: -1 });
versionSchema.index({ microsite: 1, number: 1 }, { unique: true });
// only one editable draft per microsite, enforced by the database
versionSchema.index({ microsite: 1 }, { unique: true, partialFilterExpression: { status: 'draft' }, name: 'one_draft_per_microsite' });

module.exports = {
  VERSION_STATUSES,
  InvestmentMicrosite: mongoose.models.InvestmentMicrosite || mongoose.model('InvestmentMicrosite', micrositeSchema),
  InvestmentMicrositeVersion: mongoose.models.InvestmentMicrositeVersion || mongoose.model('InvestmentMicrositeVersion', versionSchema),
};
