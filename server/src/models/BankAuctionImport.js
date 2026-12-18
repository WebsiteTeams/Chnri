// A bulk import of bank auction listings from an Excel or CSV file: the batch,
// and one row per spreadsheet row with its own status, so a retry can pick up
// exactly where an interrupted import stopped and never imports a row twice.
// Only the account that uploaded a batch (and administrators) can read it.
const mongoose = require('mongoose');

const { Schema } = mongoose;
const BATCH_STATUSES = ['uploaded', 'validated', 'processing', 'completed', 'partial', 'failed', 'cancelled'];
const ROW_STATUSES = ['valid', 'invalid', 'duplicate', 'importing', 'imported', 'failed'];

const batchSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  reference: { type: String, required: true, unique: true },
  fileName: { type: String, required: true, maxlength: 200 },
  fileHash: { type: String, required: true },
  fileType: { type: String, enum: ['xlsx', 'csv'], required: true },
  headers: { type: [String], default: [] }, // the file's own column headings, in order
  mapping: { type: Schema.Types.Mixed, default: {} }, // { fieldKey: column index }
  status: { type: String, enum: BATCH_STATUSES, default: 'uploaded', index: true },
  totals: { type: Schema.Types.Mixed, default: {} }, // { rows, valid, invalid, duplicate, imported, failed }
  // the uploaded sheet and ZIP, kept encrypted: { file, zip } (services/importArchive/originals)
  originals: { type: Schema.Types.Mixed },
  manifest: { type: [Schema.Types.Mixed], default: undefined }, // what the ZIP held: path, size, type, problem
  refs: { type: [Schema.Types.Mixed], default: undefined }, // the Media and Documents sheet lines
  refProblems: { type: [Schema.Types.Mixed], default: undefined }, // lines that belong to no row
  zip: { type: Schema.Types.Mixed }, // counts and names for the validation summary
  processed: { type: Number, default: 0 },
  toProcess: { type: Number, default: 0 },
  attempts: { type: Number, default: 0 },
  heartbeatAt: Date,
  confirmedAt: Date,
  completedAt: Date,
}, { timestamps: true });
batchSchema.index({ user: 1, createdAt: -1 });

const rowSchema = new Schema({
  batch: { type: Schema.Types.ObjectId, ref: 'BankAuctionImport', required: true },
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  row: { type: Number, required: true }, // the row number in the file
  original: { type: [String], default: [] }, // the cells exactly as uploaded, in the file's column order
  values: { type: Schema.Types.Mixed, default: {} }, // { fieldKey: text } after mapping and any correction
  status: { type: String, enum: ROW_STATUSES, default: 'invalid' },
  problems: { type: [new Schema({ field: String, message: String }, { _id: false })], default: [] },
  dedupeKey: String,
  files: { type: [Schema.Types.Mixed], default: undefined }, // the ZIP's files this row gets
  fileProblems: { type: [new Schema({ field: String, message: String }, { _id: false })], default: undefined },
  duplicate: { type: new Schema({ kind: { type: String, enum: ['file', 'existing'] }, row: Number, listing: Schema.Types.ObjectId, title: String }, { _id: false }) },
  listingId: Schema.Types.ObjectId, // chosen when the row is first claimed, so a retry reuses it
  listing: { type: Schema.Types.ObjectId, ref: 'BankAuctionProperty' },
  message: String,
  importedAt: Date,
}, { timestamps: true });
rowSchema.index({ batch: 1, row: 1 }, { unique: true });
rowSchema.index({ batch: 1, status: 1 });
rowSchema.index({ dedupeKey: 1 });

const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);
module.exports = {
  BankAuctionImport: model('BankAuctionImport', batchSchema),
  BankAuctionImportRow: model('BankAuctionImportRow', rowSchema),
  BATCH_STATUSES, ROW_STATUSES,
};
