const mongoose = require('mongoose');

const DOC_TYPES = [
  'sale_deed', 'parent_document', 'patta', 'encumbrance_certificate', 'fmb_sketch',
  'approved_layout', 'building_approval', 'rera_certificate', 'authorisation_letter', 'other',
];

// A legal document of a listing. The file is encrypted and kept in private
// storage (utils/fileCrypto.js); there is no public address for it.
const propertyDocumentSchema = new mongoose.Schema(
  {
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true, index: true },
    type: { type: String, enum: DOC_TYPES, required: true },
    fileKey: { type: String, required: true },
    iv: { type: String, required: true },
    authTag: { type: String, required: true },
    originalName: { type: String, trim: true, maxlength: 200 },
    mimeType: { type: String, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 300 }, // private, like the file itself
    sizeBytes: { type: Number },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // "not uploaded" is the absence of a record
    status: { type: String, enum: ['uploaded', 'under_review', 'verified', 'rejected'], default: 'uploaded' },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    verifiedAt: { type: Date },
    remarks: { type: String, trim: true, maxlength: 500 }, // staff only
    ownerNote: { type: String, trim: true, maxlength: 500 }, // why it was rejected, shown to the lister
    expiresOn: { type: Date },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PropertyDocument', propertyDocumentSchema);
module.exports.DOC_TYPES = DOC_TYPES;
