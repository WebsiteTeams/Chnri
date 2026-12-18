const mongoose = require('mongoose');

const navItemSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    label: { type: String, required: true, trim: true, maxlength: 60 },
    visible: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
  },
  { _id: false }
);

const micrositeSchema = new mongoose.Schema(
  {
    // Exactly one of these is set, enforced at the route layer (not here) —
    // a microsite is built for either a single property listing or a
    // builder project, never both. `sparse` so multiple docs can have the
    // other field null without tripping the unique index.
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', unique: true, sparse: true, index: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', unique: true, sparse: true, index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    templateId: { type: String, enum: ['property-showcase', 'premium-luxury', 'modern-real-estate', 'lead-generation', 'editorial', 'custom'], default: 'custom' },
    status: { type: String, enum: ['draft', 'published'], default: 'draft' },
    slug: { type: String, required: true, unique: true, trim: true, maxlength: 240 },
    theme: {
      primaryColor: { type: String, default: '#0e2a4e' },
      secondaryColor: { type: String, default: '#e4a11b' },
      backgroundColor: { type: String, default: '#ffffff' },
      textColor: { type: String, default: '#111827' },
      buttonStyle: { type: String, enum: ['solid', 'outline', 'pill'], default: 'solid' },
      borderRadius: { type: String, enum: ['none', 'sm', 'md', 'lg', 'full'], default: 'md' },
      fontStyle: { type: String, enum: ['classic', 'modern', 'editorial'], default: 'modern' },
      sectionSpacing: { type: String, enum: ['compact', 'normal', 'spacious'], default: 'normal' },
      textSize: { type: String, enum: ['small', 'normal', 'large', 'xlarge'], default: 'normal' },
    },
    navbar: {
      showLogo: { type: Boolean, default: true },
      logoUrl: { type: String, default: '' },
      ctaLabel: { type: String, default: '', trim: true, maxlength: 40 },
      ctaLink: { type: String, default: '', trim: true, maxlength: 400 },
      background: { type: String, default: '#ffffff' },
      sticky: { type: Boolean, default: true },
      items: { type: [navItemSchema], default: [] },
    },
    publishedAt: { type: Date },
    // Goes up on every content save; an editor must quote the one it loaded.
    revision: { type: Number, default: 0 },
    // The current draft's sections (services/microsites.js). Absent on older
    // documents, whose sections carry no batch either.
    sectionBatch: { type: mongoose.Schema.Types.ObjectId },
    // What visitors see: a snapshot taken at publish.
    published: {
      type: new mongoose.Schema(
        { batch: mongoose.Schema.Types.ObjectId, theme: mongoose.Schema.Types.Mixed, navbar: mongoose.Schema.Types.Mixed, revision: Number, at: Date },
        { _id: false }
      ),
    },
    // How taking the listing's plot map live went, last time it was tried.
    mapSync: {
      type: new mongoose.Schema(
        { status: { type: String, enum: ['published', 'up_to_date', 'not_applicable', 'incomplete', 'unpublished', 'failed'] }, message: String, attemptedAt: Date },
        { _id: false }
      ),
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Microsite', micrositeSchema);
