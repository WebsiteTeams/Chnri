// The Community: posts and what members do with them. People are the existing
// User records; nothing here copies them.
const mongoose = require('mongoose');

const { Schema } = mongoose;
const ref = (model, required = false) => ({ type: Schema.Types.ObjectId, ref: model, required });

const CATEGORIES = ['discussion', 'news', 'opportunity', 'property-update', 'knowledge', 'announcement'];
const POST_STATUSES = ['draft', 'pending_approval', 'changes_requested', 'approved', 'rejected', 'archived', 'removed', 'deleted'];
const REPORT_CATEGORIES = ['spam', 'misleading', 'inappropriate', 'harassment', 'other'];
const CONNECTION_STATUSES = ['pending', 'accepted', 'rejected', 'cancelled'];
const POST_TYPES = ['post', 'article', 'video', 'poster'];

// Made the first time a person opens the Community. What they chose to show,
// and whether their posting has been suspended. Never changes the account.
const memberSchema = new Schema({
  user: { ...ref('User', true), unique: true },
  designation: { type: String, trim: true, maxlength: 80 },
  bio: { type: String, trim: true, maxlength: 600 },
  listed: { type: Boolean, default: true }, // shown in Explore Members
  showLocation: { type: Boolean, default: true },
  notifyLikes: { type: Boolean, default: true },
  suspendedAt: { type: Date },
  suspendedReason: { type: String, trim: true, maxlength: 500 },
  suspendedBy: ref('User'),
}, { timestamps: true });

const postSchema = new Schema({
  author: ref('User', true),
  category: { type: String, enum: CATEGORIES, required: true },
  type: { type: String, enum: POST_TYPES, default: 'post' },
  title: { type: String, trim: true, maxlength: 150 },
  content: { type: String, trim: true, maxlength: 20000, default: '' }, // optional on a video or poster
  video: { type: String }, // a CommunityMedia name, or
  embed: { type: String, maxlength: 600 }, // a YouTube / Vimeo player address
  tags: { type: [String], default: [] },
  link: { type: String, trim: true, maxlength: 500 },
  images: { type: [String], default: [] }, // CommunityMedia names
  status: { type: String, enum: POST_STATUSES, default: 'draft' },
  reviewNote: { type: String, trim: true, maxlength: 500 }, // why rejected, removed or sent back
  revision: { type: Number, default: 1 }, // so an admin only approves what they read
  submittedAt: { type: Date },
  publishedAt: { type: Date },
  likeCount: { type: Number, default: 0 },
  commentCount: { type: Number, default: 0 },
  // a hash of the text while it is recent, so a double submit makes one post
  dedupeKey: { type: String, select: false },
}, { timestamps: true });
postSchema.index({ status: 1, publishedAt: -1, _id: -1 });
postSchema.index({ status: 1, category: 1, publishedAt: -1 });
postSchema.index({ status: 1, tags: 1 });
postSchema.index({ status: 1, submittedAt: 1 });
postSchema.index({ author: 1, createdAt: -1 });
postSchema.index({ author: 1, dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });

const mediaSchema = new Schema({
  name: { type: String, required: true, unique: true },
  owner: ref('User', true),
  post: ref('CommunityPost'),
  kind: { type: String, enum: ['image', 'video'], default: 'image' },
}, { timestamps: true });
mediaSchema.index({ owner: 1, kind: 1, createdAt: -1 });

// kept when unliked, so liking again does not notify the author again
const likeSchema = new Schema({ post: ref('CommunityPost', true), user: ref('User', true), active: { type: Boolean, default: true } }, { timestamps: true });
likeSchema.index({ post: 1, user: 1 }, { unique: true });

const saveSchema = new Schema({ post: ref('CommunityPost', true), user: ref('User', true) }, { timestamps: true });
saveSchema.index({ post: 1, user: 1 }, { unique: true });
saveSchema.index({ user: 1, createdAt: -1 });

const commentSchema = new Schema({
  post: ref('CommunityPost', true),
  author: ref('User', true),
  parent: ref('CommunityComment'), // one level of replies
  text: { type: String, required: true, trim: true, maxlength: 1500 },
  editedAt: { type: Date },
  deletedAt: { type: Date },
  removedBy: ref('User'), // set when an admin took it down
}, { timestamps: true });
commentSchema.index({ post: 1, parent: 1, createdAt: 1 });

// one record for any two people; `pair` is both ids in order
const connectionSchema = new Schema({
  pair: { type: String, required: true, unique: true },
  from: ref('User', true),
  to: ref('User', true),
  status: { type: String, enum: CONNECTION_STATUSES, default: 'pending' },
}, { timestamps: true });
connectionSchema.index({ to: 1, status: 1 });
connectionSchema.index({ from: 1, status: 1 });

const reportSchema = new Schema({
  reporter: ref('User', true),
  targetType: { type: String, enum: ['post', 'comment'], required: true },
  target: { type: Schema.Types.ObjectId, required: true },
  post: ref('CommunityPost', true),
  targetAuthor: ref('User', true),
  category: { type: String, enum: REPORT_CATEGORIES, required: true },
  detail: { type: String, trim: true, maxlength: 500 },
  excerpt: { type: String, maxlength: 500 }, // what it said when reported
  status: { type: String, enum: ['open', 'dismissed', 'actioned'], default: 'open' },
  resolvedBy: ref('User'),
  resolvedAt: { type: Date },
}, { timestamps: true });
reportSchema.index({ reporter: 1, target: 1 }, { unique: true });
reportSchema.index({ status: 1, createdAt: -1 });

// Never edited or deleted.
const moderationSchema = new Schema({
  post: ref('CommunityPost'),
  member: ref('User'),
  actor: ref('User', true),
  action: { type: String, required: true },
  from: String,
  to: String,
  reason: { type: String, maxlength: 500 },
  snapshot: { type: String, maxlength: 21000 },
}, { timestamps: true });
moderationSchema.index({ post: 1, createdAt: -1 });

const model = (name, schema) => mongoose.model(name, schema);
module.exports = {
  CATEGORIES,
  POST_STATUSES,
  POST_TYPES,
  REPORT_CATEGORIES,
  CommunityMember: model('CommunityMember', memberSchema),
  Post: model('CommunityPost', postSchema),
  Media: model('CommunityMedia', mediaSchema),
  Like: model('CommunityLike', likeSchema),
  Save: model('CommunitySave', saveSchema),
  Comment: model('CommunityComment', commentSchema),
  Connection: model('CommunityConnection', connectionSchema),
  Report: model('CommunityReport', reportSchema),
  Moderation: model('CommunityModeration', moderationSchema),
};
