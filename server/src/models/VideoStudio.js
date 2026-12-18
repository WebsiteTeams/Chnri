// Video Studio: a project is one promotional video being made for a property or
// a bank auction listing; each render of it is a version. Properties are never
// copied here: a project only points at one, and the facts are read fresh.
const mongoose = require('mongoose');

const { Schema } = mongoose;
const ref = (to, extra = {}) => ({ type: Schema.Types.ObjectId, ref: to, ...extra });
const text = (max, extra = {}) => ({ type: String, trim: true, maxlength: max, ...extra });

const sceneSchema = new Schema({
  id: text(40, { required: true }),
  kind: text(30),                       // opening, intro, highlights, gallery, price, details, contact, closing, ...
  title: text(120),
  duration: { type: Number, min: 1.5, max: 30, default: 4 }, // seconds
  image: text(500),                     // a URL already on the listing
  displayText: text(400),
  narration: text(1200),
  voiceAsset: ref('StudioAsset'),       // own recording or generated narration for this scene
  transition: { type: String, enum: ['cut', 'fade', 'slide', 'zoom', 'wipe', 'dissolve'], default: 'fade' },
  textAnim: { type: String, enum: ['none', 'fade', 'rise', 'typewriter', 'slide', 'pop'], default: 'fade' },
  imageAnim: { type: String, enum: ['none', 'zoom-in', 'zoom-out', 'pan-left', 'pan-right', 'pan-up'], default: 'zoom-in' },
}, { _id: false });

const projectSchema = new Schema({
  owner: ref('User', { required: true, index: true }),
  subject: { kind: { type: String, enum: ['property', 'bankAuction'], required: true }, id: { type: Schema.Types.ObjectId, required: true } },
  title: text(160),
  template: { type: String, required: true },
  language: { type: String, enum: ['ta', 'en', 'ta-en'], default: 'en' },
  aspect: { type: String, enum: ['9:16', '16:9', '1:1'], default: '16:9' },
  voice: {
    mode: { type: String, enum: ['none', 'ai', 'own'], default: 'none' },
    gender: { type: String, enum: ['male', 'female'] },
    speed: { type: Number, min: 0.7, max: 1.3, default: 1 },
    volume: { type: Number, min: 0, max: 1, default: 1 },
    asset: ref('StudioAsset'),          // the uploaded recording, when mode is own
    consent: { type: Boolean, default: false },
  },
  music: { track: ref('StudioMusic'), volume: { type: Number, min: 0, max: 1, default: 0.25 }, muted: { type: Boolean, default: false } },
  script: { source: { type: String, enum: ['draft', 'uploaded', 'edited'], default: 'draft' }, text: text(8000) },
  scenes: { type: [sceneSchema], default: [] },
  factsHash: text(64),                  // facts the scenes were made from: a change later marks the video outdated
  status: { type: String, enum: ['draft', 'queued', 'processing', 'preview_ready', 'completed', 'failed', 'cancelled', 'outdated'], default: 'draft', index: true },
  latestVersion: { type: Number, default: 0 },
}, { timestamps: true });
projectSchema.index({ owner: 1, updatedAt: -1 });

const versionSchema = new Schema({
  project: ref('StudioProject', { required: true, index: true }),
  owner: ref('User', { required: true, index: true }),
  number: { type: Number, required: true },
  key: text(80, { required: true, unique: true }),   // one job per (project, content hash): a repeat finds this row
  aspect: String, template: String, language: String, voiceMode: String,
  snapshot: { type: Schema.Types.Mixed },            // scenes + settings exactly as rendered
  status: { type: String, enum: ['queued', 'processing', 'completed', 'failed', 'cancelled', 'removed'], default: 'queued', index: true },
  progress: { type: Number, min: 0, max: 100, default: 0 },
  attempts: { type: Number, default: 0 },
  heartbeat: Date,
  file: text(200), thumb: text(200), bytes: Number, duration: Number,
  error: text(500),
  provider: { tts: text(40), characters: Number },
  factsHash: text(64),                                // the listing facts it was made from
  published: { type: Boolean, default: false },      // public embedding is a separate, later decision
  outdated: { type: Boolean, default: false },
}, { timestamps: true });
versionSchema.index({ project: 1, number: -1 });

const assetSchema = new Schema({
  owner: ref('User', { required: true, index: true }),
  kind: { type: String, enum: ['voice', 'narration', 'thumb'], required: true },
  file: text(200, { required: true }), mime: text(60), bytes: Number, duration: Number,
  consent: { type: Boolean, default: false },
  provider: text(40),
  hash: text(64, { index: true }),                   // narration: same voice, speed and words make the same file
}, { timestamps: true });

const musicSchema = new Schema({
  title: text(120, { required: true }),
  category: { type: String, enum: ['luxury-cinematic', 'corporate', 'modern-lifestyle', 'elegant-piano', 'ambient', 'energetic', 'minimal'], required: true },
  file: text(200, { required: true }), mime: text(60), bytes: Number, duration: Number,
  licence: text(300, { required: true }),            // where the right to use it comes from
  active: { type: Boolean, default: true },
  addedBy: ref('User'),
}, { timestamps: true });

const settingsSchema = new Schema({
  key: { type: String, unique: true, default: 'studio' },
  disabledTemplates: { type: [String], default: [] },
  maxVoiceBytes: { type: Number, default: 10 * 1024 * 1024 },
  maxVoiceSeconds: { type: Number, default: 180 },
  rendersPerDay: Number,
  concurrency: { type: Number, default: 1 },
  // limits an administrator sets; anything unset uses the default in services/videoStudio/usage.js
  premiumTemplates: { type: [String], default: undefined },
  allowedFormats: { type: [String], default: undefined },
  requirePlan: Boolean, freeVideosPerMonth: Number, regenerationsPerProject: Number, maxStoredVideos: Number,
  retentionDays: Number, aiVoice: Boolean, ownVoice: Boolean, aiCharactersPerMonth: Number, costPerMillionChars: Number,
}, { timestamps: true });

// one row per version that was charged, so it is charged and given back only once
const usageSchema = new Schema({
  key: { type: String, required: true, unique: true },
  user: ref('User', { required: true, index: true }),
  subscription: ref('UserSubscription'),
  counter: String,
  refunded: { type: Boolean, default: false },
}, { timestamps: true });
const counterSchema = new Schema({ key: { type: String, required: true, unique: true }, used: { type: Number, default: 0 } }, { timestamps: true });

const m = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);
module.exports = {
  StudioProject: m('StudioProject', projectSchema),
  StudioVersion: m('StudioVersion', versionSchema),
  StudioAsset: m('StudioAsset', assetSchema),
  StudioMusic: m('StudioMusic', musicSchema),
  StudioSettings: m('StudioSettings', settingsSchema),
  StudioUsage: m('StudioUsage', usageSchema),
  StudioCounter: m('StudioCounter', counterSchema),
};
