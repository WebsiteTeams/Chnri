// One uploaded workbook: what was found in it, what was created from it, and
// the files still to be attached. Only the account that uploaded it can read it.
const mongoose = require('mongoose');

const { Schema } = mongoose;
const STATUSES = ['validated', 'processing', 'completed', 'partial', 'failed', 'cancelled'];

const result = new Schema(
  {
    key: String,
    row: Number,
    title: String,
    status: { type: String, enum: ['imported', 'failed', 'skipped'] },
    property: { type: Schema.Types.ObjectId, ref: 'Property' },
    units: { type: Number, default: 0 },
    message: String,
  },
  { _id: false }
);

// a photo or document the workbook names; the file itself is uploaded afterwards
const fileItem = new Schema({
  kind: { type: String, enum: ['image', 'document'], required: true },
  key: { type: String, required: true },
  property: { type: Schema.Types.ObjectId, ref: 'Property', required: true },
  unit: { type: Schema.Types.ObjectId, ref: 'PropertyUnit' },
  unitNumber: String,
  category: String, // image category, or document type
  label: String,
  fileName: { type: String, required: true, maxlength: 200 },
  caption: { type: String, maxlength: 160 },
  reference: { type: String, maxlength: 120 },
  status: { type: String, enum: ['awaiting', 'attached'], default: 'awaiting' },
  attachedAt: Date,
});

const propertyImportSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    reference: { type: String, required: true, unique: true },
    fileName: { type: String, required: true, maxlength: 200 },
    fileHash: { type: String, required: true },
    // the uploaded workbook and ZIP, kept encrypted: { file, zip } (services/importArchive/originals)
    originals: { type: Schema.Types.Mixed },
    zip: { type: Schema.Types.Mixed }, // what the ZIP held: counts and names (no file contents)
    status: { type: String, enum: STATUSES, default: 'validated' },
    totals: { type: Schema.Types.Mixed, default: {} },
    // the preview and the error report: [{ sheet, row, field, level, message }]
    preview: { type: [Schema.Types.Mixed], default: [] },
    issues: { type: [Schema.Types.Mixed], default: [] },
    // the checked rows awaiting confirmation. Encrypted: it holds door numbers,
    // owner details and minimum prices. Removed once everything is imported.
    payload: { type: new Schema({ data: String, iv: String, authTag: String }, { _id: false }) },
    results: { type: [result], default: [] },
    files: { type: [fileItem], default: [] },
    processed: { type: Number, default: 0 },
    toProcess: { type: Number, default: 0 },
    attempts: { type: Number, default: 0 },
    heartbeatAt: Date,
    confirmedAt: Date,
    completedAt: Date,
  },
  { timestamps: true }
);

propertyImportSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('PropertyImport', propertyImportSchema);
module.exports.STATUSES = STATUSES;
