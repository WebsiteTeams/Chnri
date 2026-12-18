// The member side of the Community. Anyone may read published posts (/public) and
// follow a signed image link; everything else needs a verified RNI account.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const router = require('express').Router();
const multer = require('multer');
const { pipeline } = require('stream/promises');
const { z } = require('zod');
const User = require('../models/User');
const Notification = require('../models/Notification');
const C = require('../models/Community');
const community = require('../services/community');
const store = require('../utils/fileStore');
const { detectType } = require('../utils/fileSignature');
const { isSafeUrl } = require('../utils/safeUrl');
const { parseTourEmbed } = require('../utils/embed');
const { requireAuth } = require('../middleware/auth');
const { communityLimit } = require('../middleware/rateLimits');
const { asyncHandler, paginate, HttpError, objectId, escapeRegex } = require('../utils/helpers');

const MEDIA_BUCKET = 'community_media';
const MAX_IMAGES = 6;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const VIDEOS_PER_DAY = 5;
const RECONNECT_WAIT_MS = 7 * 24 * 60 * 60 * 1000;
const REPEAT_MS = 10 * 60 * 1000;
const id = objectId('Invalid id');
const text = (max) => z.string().trim().max(max);
const same = (a, b) => String(a) === String(b);
const paged = (data, total, { page, limit }) => ({ data, page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) });

/* ------------------------------------------------------------------ images */

// no sign-in header: an <img> cannot send one. The signature is the permission.
router.get('/media/:name', asyncHandler(async (req, res) => {
  const { name } = req.params;
  const ok = /^[\w.-]{1,80}$/.test(name) && community.mediaLinkValid(name, req.query.e, req.query.s);
  const file = ok && await store.find(MEDIA_BUCKET, name);
  if (!file) throw new HttpError(404, 'Image not found');
  res.set({
    'Content-Type': file.metadata.contentType, 'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff',
  });
  // a video player asks for pieces, to seek
  let range;
  const [part] = req.range(file.length) instanceof Array ? req.range(file.length) : [];
  if (part) {
    range = { start: part.start, end: part.end + 1 };
    res.status(206).set('Content-Range', `bytes ${part.start}-${part.end}/${file.length}`);
  }
  res.set('Content-Length', range ? range.end - range.start : file.length);
  try { await pipeline(store.openDownload(MEDIA_BUCKET, file, range), res); } catch { res.destroy(); }
}));

/* --------------------------------------------- reading without signing in */

router.get('/public/posts', asyncHandler(async (req, res) => {
  const filter = await feedFilter(req.query);
  const p = paginate(req.query);
  const [rows, total] = await Promise.all([
    C.Post.find(filter).sort({ publishedAt: -1, _id: -1 }).skip(p.offset).limit(p.limit).lean(),
    C.Post.countDocuments(filter),
  ]);
  res.json(paged(await community.publicPosts(rows), total, p));
}));

router.get('/public/posts/:id', asyncHandler(async (req, res) => {
  const post = await C.Post.findOne({ ...(await published()), _id: objectId('Post not found').parse(req.params.id) }).lean();
  if (!post) throw new HttpError(404, 'Post not found');
  res.json({ data: (await community.publicPosts([post]))[0] });
}));

// a lasting address for a published article's first image: search results and
// shared links keep it, so it cannot be one of the hour-long signed ones
router.get('/public/posts/:id/cover', asyncHandler(async (req, res) => {
  const post = await C.Post.findOne({ ...(await published()), type: 'article', _id: objectId('Image not found').parse(req.params.id) }).select('images').lean();
  const file = post?.images[0] && await store.find(MEDIA_BUCKET, post.images[0]);
  if (!file) throw new HttpError(404, 'Image not found');
  res.set({ 'Content-Type': file.metadata.contentType, 'Content-Length': file.length, 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
  try { await pipeline(store.openDownload(MEDIA_BUCKET, file), res); } catch { res.destroy(); }
}));

router.use(requireAuth, community.requireMember, (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: MAX_IMAGES } });
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };

router.post('/media', community.requirePosting, communityLimit.media, upload.array('images', MAX_IMAGES), asyncHandler(async (req, res) => {
  const files = req.files || [];
  if (!files.length) throw new HttpError(400, 'No image uploaded');
  // judged by the bytes, never by the name or the type the browser claims
  const types = files.map((f) => detectType(f.buffer));
  if (types.some((t) => !EXT[t])) throw new HttpError(400, 'Only JPG, PNG, WEBP or GIF images are allowed');
  const saved = [];
  for (const [i, f] of files.entries()) {
    const name = `${crypto.randomBytes(16).toString('hex')}${EXT[types[i]]}`;
    await store.put(MEDIA_BUCKET, name, f.buffer, types[i]);
    await C.Media.create({ name, owner: req.user._id });
    saved.push(community.mediaLink(name));
  }
  res.status(201).json({ data: saved });
}));

const videoUpload = multer({ dest: os.tmpdir(), limits: { fileSize: MAX_VIDEO_BYTES, files: 1 } });
const VIDEO_EXT = { 'video/mp4': '.mp4', 'video/webm': '.webm' };

router.post('/media/video', community.requirePosting, communityLimit.media, videoUpload.single('video'), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'No video uploaded');
  try {
    const head = Buffer.alloc(16);
    const handle = await fs.promises.open(req.file.path, 'r');
    try { await handle.read(head, 0, 16, 0); } finally { await handle.close(); }
    const type = community.detectVideo(head);
    if (!type) throw new HttpError(400, 'Only MP4 or WEBM videos are allowed');
    const today = await C.Media.countDocuments({ owner: req.user._id, kind: 'video', createdAt: { $gt: new Date(Date.now() - 24 * 60 * 60 * 1000) } });
    if (today >= VIDEOS_PER_DAY) throw new HttpError(429, `You can upload ${VIDEOS_PER_DAY} videos a day`);
    const name = `${crypto.randomBytes(16).toString('hex')}${VIDEO_EXT[type]}`;
    await store.put(MEDIA_BUCKET, name, req.file.path, type);
    await C.Media.create({ name, owner: req.user._id, kind: 'video' });
    res.status(201).json({ data: community.mediaLink(name) });
  } finally {
    fs.promises.rm(req.file.path, { force: true }).catch(() => {});
  }
}));

/* ------------------------------------------------------------------- me */

router.get('/me', asyncHandler(async (req, res) => {
  const profile = (await community.profiles([req.user._id])).get(String(req.user._id));
  const [pending, unread] = await Promise.all([
    C.Connection.countDocuments({ to: req.user._id, status: 'pending' }),
    Notification.countDocuments({ user: req.user._id, kind: 'community', readAt: null }),
  ]);
  const m = req.member;
  res.json({
    data: {
      profile,
      is_admin: req.user.role === 'admin',
      suspended: m.suspendedAt ? { reason: m.suspendedReason || null } : null,
      settings: { designation: m.designation || '', bio: m.bio || '', listed: m.listed, show_location: m.showLocation, notify_likes: m.notifyLikes },
      pending_requests: pending,
      unread,
    },
  });
}));

router.put('/me', asyncHandler(async (req, res) => {
  const d = z.object({
    designation: text(80), bio: text(600), listed: z.boolean(), show_location: z.boolean(), notify_likes: z.boolean(),
  }).partial().strict().parse(req.body);
  const set = {
    designation: d.designation, bio: d.bio, showLocation: d.show_location, notifyLikes: d.notify_likes,
    listed: req.user.role === 'admin' ? undefined : d.listed,
  };
  await C.CommunityMember.updateOne({ user: req.user._id }, Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined)));
  res.json({ data: { ok: true } });
}));

/* ------------------------------------------------------------------ posts */

const postBody = z.object({
  category: z.enum(C.CATEGORIES, { message: 'Choose a category' }),
  type: z.enum(C.POST_TYPES).default('post'),
  title: text(150).optional(),
  content: text(20000).default(''),
  video: z.string().max(80).optional(), // an uploaded file
  video_link: text(600).optional(), // or a YouTube / Vimeo address
  tags: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9_]{2,30}$/, 'Tags use letters, numbers and _ (2 to 30)')).max(8, 'Up to 8 tags').default([]),
  link: text(500).refine((v) => !v || (/^https?:\/\//i.test(v) && isSafeUrl(v)), 'Enter a web address starting with https://').optional(),
  images: z.array(z.string().max(80)).max(MAX_IMAGES).default([]),
  submit: z.boolean().default(true), // false keeps it as a draft
});

/** What each type cannot do without, and the fields it keeps. */
function fieldsOf(d) {
  const need = (ok, field, message) => { if (!ok) throw Object.assign(new HttpError(422, message), { fields: { [field]: message } }); };
  if (d.type !== 'post') need(d.title, 'title', 'Give it a title');
  if (d.type === 'post' || d.type === 'article') need(d.content, 'content', 'Write something first');
  if (d.type !== 'article') need(d.content.length <= 5000, 'content', 'Keep it under 5000 characters, or post it as an article');
  if (d.type === 'poster') need(d.images.length, 'images', 'Add the poster image');
  let video;
  let embed;
  if (d.type === 'video') {
    need(d.video || d.video_link, 'video', 'Upload a video or paste a YouTube or Vimeo link');
    if (d.video) video = d.video;
    else {
      const player = parseTourEmbed(d.video_link);
      need(['youtube', 'vimeo'].includes(player?.provider), 'video_link', 'Paste a YouTube or Vimeo link');
      embed = player.url;
    }
  }
  return {
    type: d.type, category: d.category, title: d.type === 'post' ? undefined : d.title, content: d.content,
    tags: [...new Set(d.tags)], link: d.link || undefined, images: d.type === 'video' ? [] : d.images, video, embed,
  };
}

const headline = (p) => p.title || p.content;

const notFound = () => new HttpError(404, 'Post not found');

/** A post the viewer may read: published, or their own (admins see all). */
async function readable(req) {
  const post = await C.Post.findById(id.parse(req.params.id)).lean();
  if (!post || post.status === 'deleted') throw notFound();
  if (same(post.author, req.user._id) || req.user.role === 'admin') return post;
  if (post.status !== 'approved' || (await community.hiddenUserIds()).some((u) => same(u, post.author))) throw notFound();
  return post;
}

/** A published post, for liking, saving, commenting and reporting. */
async function livePost(req) {
  const post = await readable(req);
  if (post.status !== 'approved') throw new HttpError(409, 'This post is not published');
  return post;
}

/** Only the author's own files, of the right kind, not already on another post. */
async function assertMedia(req, { images, video }, postId = null) {
  const mine = (names, kind) => C.Media.countDocuments({ name: { $in: names }, kind, owner: req.user._id, post: { $in: [null, postId] } });
  if (images.length && await mine(images, 'image') !== images.length) throw new HttpError(422, 'One of those images is not available. Upload it again.');
  if (video && !await mine([video], 'video')) throw new HttpError(422, 'That video is not available. Upload it again.');
}

const mediaOf = (p) => [...p.images, ...(p.video ? [p.video] : [])];

function assertCategory(req, category) {
  const admin = req.user.role === 'admin';
  if ((category === 'announcement') !== admin) {
    throw new HttpError(403, admin ? 'Administrators post announcements only' : 'Only administrators can post announcements');
  }
}

/** Where a save leaves a post. An announcement needs nobody's approval. */
function statusFor(req, submit) {
  if (!submit) return { status: 'draft' };
  if (req.user.role === 'admin') return { status: 'approved', publishedAt: new Date() };
  return { status: 'pending_approval', submittedAt: new Date() };
}

async function announceForReview(req, post) {
  if (post.status !== 'pending_approval') return;
  await community.notifyAdmins('New community post awaiting approval', `${req.user.name}: ${headline(post).slice(0, 120)}`);
}

router.post('/posts', community.requirePosting, communityLimit.post, asyncHandler(async (req, res) => {
  const d = postBody.parse(req.body);
  assertCategory(req, d.category);
  const fields = fieldsOf(d);
  await assertMedia(req, fields);
  const dedupeKey = crypto.createHash('sha256').update(JSON.stringify([fields.type, fields.title, fields.content, fields.images, fields.video, fields.embed])).digest('hex');
  await C.Post.updateMany({ author: req.user._id, dedupeKey, createdAt: { $lt: new Date(Date.now() - REPEAT_MS) } }, { $unset: { dedupeKey: 1 } });
  let post;
  try {
    post = await C.Post.create({ author: req.user._id, ...fields, dedupeKey, ...statusFor(req, d.submit) });
  } catch (e) {
    if (e.code === 11000) throw new HttpError(409, 'You have just posted this');
    throw e;
  }
  await C.Media.updateMany({ name: { $in: mediaOf(post) } }, { post: post._id });
  await announceForReview(req, post);
  res.status(201).json({ data: { id: String(post._id), status: post.status } });
}));

/** Editing a published post takes it out of the feed until it is approved again. */
router.put('/posts/:id', community.requirePosting, communityLimit.post, asyncHandler(async (req, res) => {
  const d = postBody.parse(req.body);
  const post = await C.Post.findOne({ _id: id.parse(req.params.id), author: req.user._id, status: { $ne: 'deleted' } }).lean();
  if (!post) throw notFound();
  if (['rejected', 'removed', 'archived'].includes(post.status)) throw new HttpError(409, `A ${post.status} post cannot be edited`);
  assertCategory(req, d.category);
  const fields = fieldsOf(d);
  await assertMedia(req, fields, post._id);
  // only a draft can be saved without going back to review
  const next = statusFor(req, d.submit || post.status !== 'draft');
  const unset = { reviewNote: 1, dedupeKey: 1 };
  const set = { ...next };
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) unset[key] = 1; else set[key] = value;
  }
  const updated = await C.Post.findOneAndUpdate(
    { _id: post._id, status: post.status, revision: post.revision },
    { $set: set, $unset: unset, $inc: { revision: 1 } },
    { new: true }
  ).lean();
  if (!updated) throw new HttpError(409, 'This post changed while you were editing it. Refresh and try again.');
  await C.Media.updateMany({ post: post._id, name: { $nin: mediaOf(updated) } }, { $unset: { post: 1 } });
  await C.Media.updateMany({ name: { $in: mediaOf(updated) } }, { post: post._id });
  await announceForReview(req, updated);
  res.json({ data: { id: String(updated._id), status: updated.status } });
}));

// kept for moderation history; gone from everyone's view
router.delete('/posts/:id', asyncHandler(async (req, res) => {
  const r = await C.Post.updateOne(
    { _id: id.parse(req.params.id), author: req.user._id, status: { $ne: 'deleted' } },
    { status: 'deleted', $unset: { dedupeKey: 1 } }
  );
  if (!r.modifiedCount) throw notFound();
  res.json({ data: { ok: true } });
}));

async function feedPage(req, res, filter, sort = { publishedAt: -1, _id: -1 }) {
  const p = paginate(req.query);
  const [rows, total] = await Promise.all([
    C.Post.find(filter).sort(sort).skip(p.offset).limit(p.limit).lean(),
    C.Post.countDocuments(filter),
  ]);
  res.json(paged(await community.shapePosts(rows, req.user), total, p));
}

/** What the feed may show: approved, from accounts still in good standing. */
async function published() {
  return { status: 'approved', author: { $nin: await community.hiddenUserIds() } };
}

/** The feed narrowed by category, tag or words. Members and visitors alike. */
async function feedFilter(query) {
  const filter = await published();
  if (query.category) {
    if (!C.CATEGORIES.includes(query.category)) throw new HttpError(400, 'Invalid category');
    filter.category = query.category;
  }
  if (query.type) {
    if (!C.POST_TYPES.includes(query.type)) throw new HttpError(400, 'Invalid type');
    // posts written before there were types count as plain posts
    filter.type = query.type === 'post' ? { $in: ['post', null] } : query.type;
  }
  if (query.tag) filter.tags = String(query.tag).toLowerCase();
  if (query.q) {
    const q = new RegExp(escapeRegex(String(query.q).trim().slice(0, 80)), 'i');
    filter.$or = [{ title: q }, { content: q }];
  }
  return filter;
}

router.get('/posts', asyncHandler(async (req, res) => {
  const filter = await feedFilter(req.query);
  if (req.query.author) filter.$and = [{ author: id.parse(req.query.author) }];
  await feedPage(req, res, filter);
}));

router.get('/my-posts', asyncHandler(async (req, res) => {
  const filter = { author: req.user._id, status: { $ne: 'deleted' } };
  if (req.query.status) {
    if (!C.POST_STATUSES.includes(req.query.status) || req.query.status === 'deleted') throw new HttpError(400, 'Invalid status');
    filter.status = req.query.status;
  }
  await feedPage(req, res, filter, { createdAt: -1 });
}));

router.get('/saved', asyncHandler(async (req, res) => {
  const ids = await C.Save.find({ user: req.user._id }).distinct('post');
  await feedPage(req, res, { ...(await published()), _id: { $in: ids } });
}));

router.get('/posts/:id', asyncHandler(async (req, res) => {
  const [data] = await community.shapePosts([await readable(req)], req.user);
  res.json({ data });
}));

router.put('/posts/:id/like', communityLimit.react, asyncHandler(async (req, res) => {
  const { liked } = z.object({ liked: z.boolean() }).parse(req.body);
  const post = await livePost(req);
  const key = { post: post._id, user: req.user._id };
  // the count moves only when this call is the one that changed the like
  let changed = false;
  let first = false;
  if (liked) {
    try {
      const before = await C.Like.findOneAndUpdate({ ...key, active: false }, { active: true }, { upsert: true }).lean();
      changed = true;
      first = !before;
    } catch (e) { if (e.code !== 11000) throw e; } // already liked
  } else {
    changed = (await C.Like.updateOne({ ...key, active: true }, { active: false })).modifiedCount > 0;
  }
  if (changed) await C.Post.updateOne({ _id: post._id }, { $inc: { likeCount: liked ? 1 : -1 } }, { timestamps: false });
  if (first && !same(post.author, req.user._id)) {
    const author = await C.CommunityMember.findOne({ user: post.author }).lean();
    if (author?.notifyLikes !== false) await community.notify(post.author, `${req.user.name} liked your post`, { link: `/community/post/${post._id}` });
  }
  res.json({ data: { liked, like_count: (await C.Post.findById(post._id).select('likeCount').lean()).likeCount } });
}));

router.put('/posts/:id/save', communityLimit.react, asyncHandler(async (req, res) => {
  const { saved } = z.object({ saved: z.boolean() }).parse(req.body);
  // un-saving must work even after the post has left the feed
  const key = { post: saved ? (await livePost(req))._id : id.parse(req.params.id), user: req.user._id };
  if (saved) await C.Save.updateOne(key, { $setOnInsert: key }, { upsert: true }).catch((e) => { if (e.code !== 11000) throw e; });
  else await C.Save.deleteOne(key);
  res.json({ data: { saved } });
}));

/* --------------------------------------------------------------- comments */

const commentText = z.object({ text: text(1500).min(1, 'Write a comment first') });

router.get('/posts/:id/comments', asyncHandler(async (req, res) => {
  const post = await readable(req);
  const rows = await C.Comment.find({ post: post._id }).sort({ createdAt: 1 }).limit(500).lean();
  const hidden = new Set((await community.hiddenUserIds()).map(String));
  const people = await community.profiles(rows.map((r) => r.author));
  // a removed comment stays only while it holds up replies
  const replied = new Set(rows.filter((c) => c.parent && !c.deletedAt).map((c) => String(c.parent)));
  res.json({
    data: rows.filter((c) => !c.deletedAt || replied.has(String(c._id))).map((c) => {
      const gone = Boolean(c.deletedAt) || hidden.has(String(c.author));
      return {
        id: String(c._id),
        parent_id: c.parent ? String(c.parent) : null,
        author: gone ? null : people.get(String(c.author)) || null,
        text: gone ? null : c.text,
        removed: gone,
        removed_by_admin: Boolean(c.removedBy),
        edited: Boolean(c.editedAt),
        created_at: c.createdAt,
        mine: !gone && same(c.author, req.user._id),
      };
    }),
  });
}));

router.post('/posts/:id/comments', community.requirePosting, communityLimit.comment, asyncHandler(async (req, res) => {
  const d = commentText.extend({ parent_id: id.optional() }).parse(req.body);
  const post = await livePost(req);
  let parent = null;
  if (d.parent_id) {
    parent = await C.Comment.findOne({ _id: d.parent_id, post: post._id, deletedAt: null }).lean();
    if (!parent) throw new HttpError(404, 'That comment is no longer there');
  }
  if (await C.Comment.exists({ post: post._id, author: req.user._id, text: d.text, deletedAt: null, createdAt: { $gt: new Date(Date.now() - 60 * 1000) } })) {
    throw new HttpError(409, 'You have just said that');
  }
  const comment = await C.Comment.create({ post: post._id, author: req.user._id, parent: parent ? parent.parent || parent._id : undefined, text: d.text });
  await C.Post.updateOne({ _id: post._id }, { $inc: { commentCount: 1 } }, { timestamps: false });
  const link = `/community/post/${post._id}`;
  const told = new Set([String(req.user._id)]);
  if (parent && !told.has(String(parent.author))) {
    told.add(String(parent.author));
    await community.notify(parent.author, `${req.user.name} replied to your comment`, { body: d.text, link });
  }
  if (!told.has(String(post.author))) await community.notify(post.author, `${req.user.name} commented on your post`, { body: d.text, link });
  res.status(201).json({ data: { id: String(comment._id) } });
}));

router.put('/comments/:id', community.requirePosting, asyncHandler(async (req, res) => {
  const d = commentText.parse(req.body);
  const r = await C.Comment.updateOne({ _id: id.parse(req.params.id), author: req.user._id, deletedAt: null }, { text: d.text, editedAt: new Date() });
  if (!r.matchedCount) throw new HttpError(404, 'Comment not found');
  res.json({ data: { ok: true } });
}));

router.delete('/comments/:id', asyncHandler(async (req, res) => {
  const gone = await C.Comment.findOneAndUpdate({ _id: id.parse(req.params.id), author: req.user._id, deletedAt: null }, { deletedAt: new Date() }).lean();
  if (!gone) throw new HttpError(404, 'Comment not found');
  await C.Post.updateOne({ _id: gone.post }, { $inc: { commentCount: -1 } }, { timestamps: false });
  res.json({ data: { ok: true } });
}));

/* ---------------------------------------------------------------- reports */

router.post('/reports', communityLimit.report, asyncHandler(async (req, res) => {
  const d = z.object({
    target_type: z.enum(['post', 'comment']), target_id: id,
    category: z.enum(C.REPORT_CATEGORIES, { message: 'Choose a reason' }), detail: text(500).optional(),
  }).parse(req.body);
  let target;
  let postId;
  if (d.target_type === 'post') {
    target = await C.Post.findOne({ _id: d.target_id, status: 'approved' }).lean();
    postId = target?._id;
  } else {
    target = await C.Comment.findOne({ _id: d.target_id, deletedAt: null }).lean();
    postId = target && (await C.Post.exists({ _id: target.post, status: 'approved' }))?._id;
  }
  if (!postId) throw new HttpError(404, 'That content is no longer there');
  if (same(target.author, req.user._id)) throw new HttpError(422, 'You cannot report your own content');
  try {
    await C.Report.create({
      reporter: req.user._id, targetType: d.target_type, target: target._id, post: postId, targetAuthor: target.author,
      category: d.category, detail: d.detail, excerpt: String(target.title || target.content || target.text).slice(0, 500),
    });
  } catch (e) {
    if (e.code === 11000) throw new HttpError(409, 'You have already reported this');
    throw e;
  }
  await community.notifyAdmins('New community report', `${req.user.name} reported a ${d.target_type} (${d.category})`);
  res.status(201).json({ data: { ok: true } });
}));

/* ---------------------------------------------------------------- members */

/** Verified accounts, other than the viewer, who have joined and are listed. */
async function listedMemberIds(req) {
  const users = await User.find(community.eligibleFilter()).distinct('_id');
  return C.CommunityMember.find({ listed: true, user: { $in: users, $ne: req.user._id } }).distinct('user');
}

const matches = (value, fields) => ({ $or: fields.map((f) => ({ [f]: new RegExp(escapeRegex(String(value).trim().slice(0, 80)), 'i') })) });
const withDesignation = (value) => C.CommunityMember.find(matches(value, ['designation'])).distinct('user');

async function cards(req, ids) {
  const [people, links] = await Promise.all([community.profiles(ids), community.relations(req.user, ids)]);
  return ids.map((u) => people.get(String(u))).filter(Boolean).map((p) => ({ ...p, connection: links.get(p.id) || { state: 'none' } }));
}

router.get('/members', asyncHandler(async (req, res) => {
  const p = paginate(req.query);
  const { q, role, location, category, faira } = req.query;
  const and = [{ _id: { $in: await listedMemberIds(req) } }];
  if (role) {
    if (!community.MEMBER_ROLES.includes(role)) throw new HttpError(400, 'Invalid role');
    and.push({ role });
  }
  if (location) {
    // someone who hides their location is not findable by it
    const hidden = await C.CommunityMember.find({ showLocation: false }).distinct('user');
    and.push(matches(location, ['city', 'locality']), { _id: { $nin: hidden } });
  }
  if (faira === '1') and.push({ 'fairaMembership.status': 'verified' });
  if (category) and.push({ $or: [...matches(category, ['serviceCategory']).$or, { _id: { $in: await withDesignation(category) } }] });
  if (q) and.push({ $or: [...matches(q, ['name', 'companyName', 'serviceCategory']).$or, { _id: { $in: await withDesignation(q) } }] });
  const filter = { $and: and };
  const [rows, total] = await Promise.all([
    User.find(filter).sort({ name: 1, _id: 1 }).skip(p.offset).limit(p.limit).select('_id').lean(),
    User.countDocuments(filter),
  ]);
  res.json(paged(await cards(req, rows.map((r) => r._id)), total, p));
}));

router.get('/members/:id', asyncHandler(async (req, res) => {
  const userId = id.parse(req.params.id);
  const own = same(userId, req.user._id);
  const [user, member] = await Promise.all([
    User.findById(userId).select('role status approvalStatus').lean(),
    C.CommunityMember.findOne({ user: userId }).lean(),
  ]);
  if (!member || !(own || community.eligible(user))) throw new HttpError(404, 'Member not found');
  const links = await C.Connection.find({ status: 'accepted', $or: [{ from: userId }, { to: userId }] }).limit(200).lean();
  const listed = new Set((await listedMemberIds(req)).map(String));
  const others = links.map((c) => (same(c.from, userId) ? c.to : c.from)).filter((u) => listed.has(String(u)));
  const [card] = await cards(req, [userId]);
  res.json({
    data: {
      ...card,
      mine: own,
      connectable: !own && community.eligible(user) && req.user.role !== 'admin',
      connection_count: links.length,
      connections: await cards(req, others.slice(0, 12)),
    },
  });
}));

/* ------------------------------------------------------------ connections */

const pairOf = (a, b) => [String(a), String(b)].sort().join(':');

router.post('/connections', communityLimit.connect, asyncHandler(async (req, res) => {
  const { user_id } = z.object({ user_id: id }).parse(req.body);
  if (req.user.role === 'admin') throw new HttpError(403, 'Administrators do not make connections');
  if (same(user_id, req.user._id)) throw new HttpError(422, 'You cannot connect with yourself');
  const [user, member] = await Promise.all([
    User.findById(user_id).select('role status approvalStatus').lean(), C.CommunityMember.findOne({ user: user_id }).lean(),
  ]);
  if (!member || !community.eligible(user)) throw new HttpError(404, 'Member not found');
  const pair = pairOf(req.user._id, user_id);
  const existing = await C.Connection.findOne({ pair }).lean();
  if (existing?.status === 'accepted') throw new HttpError(409, 'You are already connected');
  if (existing?.status === 'pending') {
    throw new HttpError(409, same(existing.from, req.user._id) ? 'Request already sent' : 'They have already sent you a request');
  }
  if (existing?.status === 'rejected' && same(existing.from, req.user._id) && Date.now() - existing.updatedAt < RECONNECT_WAIT_MS) {
    throw new HttpError(409, 'Please wait a few days before asking again');
  }
  let connection = null;
  try {
    connection = existing
      ? await C.Connection.findOneAndUpdate({ _id: existing._id, status: existing.status }, { from: req.user._id, to: user_id, status: 'pending' }, { new: true })
      : await C.Connection.create({ pair, from: req.user._id, to: user_id });
  } catch (e) {
    if (e.code !== 11000) throw e;
  }
  if (!connection) throw new HttpError(409, 'Request already sent');
  await community.notify(user_id, `${req.user.name} wants to connect with you`, { link: '/community/connections' });
  res.status(201).json({ data: { id: String(connection._id), state: 'sent' } });
}));

// who may do what, and from which state
const ACTIONS = {
  accept: { from: 'pending', to: 'accepted', by: (me) => ({ to: me }) },
  reject: { from: 'pending', to: 'rejected', by: (me) => ({ to: me }) },
  cancel: { from: 'pending', to: 'cancelled', by: (me) => ({ from: me }) },
  remove: { from: 'accepted', to: 'cancelled', by: (me) => ({ $or: [{ from: me }, { to: me }] }) },
};

router.post('/connections/:id/:action', asyncHandler(async (req, res) => {
  const action = Object.hasOwn(ACTIONS, req.params.action) && ACTIONS[req.params.action];
  if (!action) throw new HttpError(404, 'Route not found');
  const c = await C.Connection.findOneAndUpdate(
    { _id: id.parse(req.params.id), status: action.from, ...action.by(req.user._id) }, { status: action.to }, { new: true }
  ).lean();
  if (!c) throw new HttpError(404, 'Connection request not found');
  if (req.params.action === 'accept') {
    await community.notify(c.from, `${req.user.name} accepted your connection request`, { link: `/community/members/${req.user._id}` });
  }
  res.json({ data: { state: action.to } });
}));

const VIEWS = {
  connected: (me) => ({ status: 'accepted', $or: [{ from: me }, { to: me }] }),
  received: (me) => ({ status: 'pending', to: me }),
  sent: (me) => ({ status: 'pending', from: me }),
};

router.get('/connections', asyncHandler(async (req, res) => {
  const view = req.query.view || 'connected';
  if (!Object.hasOwn(VIEWS, view)) throw new HttpError(400, 'Invalid view');
  const p = paginate(req.query);
  const filter = VIEWS[view](req.user._id);
  const [rows, total] = await Promise.all([
    C.Connection.find(filter).sort({ updatedAt: -1 }).skip(p.offset).limit(p.limit).lean(),
    C.Connection.countDocuments(filter),
  ]);
  res.json(paged(await cards(req, rows.map((c) => (same(c.from, req.user._id) ? c.to : c.from))), total, p));
}));

/* ------------------------------------------------------------ side panels */

router.get('/highlights', asyncHandler(async (req, res) => {
  const live = await published();
  const month = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [trending, announcements, opportunities, topics] = await Promise.all([
    C.Post.find({ ...live, category: 'discussion', publishedAt: { $gte: month } }).sort({ commentCount: -1, likeCount: -1, publishedAt: -1 }).limit(5).lean(),
    C.Post.find({ ...live, category: 'announcement' }).sort({ publishedAt: -1 }).limit(3).lean(),
    C.Post.find({ ...live, category: 'opportunity' }).sort({ publishedAt: -1 }).limit(3).lean(),
    C.Post.aggregate([
      { $match: { ...live, publishedAt: { $gte: month } } }, { $unwind: '$tags' },
      { $group: { _id: '$tags', n: { $sum: 1 } } }, { $sort: { n: -1, _id: 1 } }, { $limit: 10 },
    ]),
  ]);
  const people = await community.profiles([...trending, ...announcements, ...opportunities].map((r) => r.author));
  const teaser = (rows) => rows.map((r) => ({
    id: String(r._id), title: headline(r).slice(0, 90), author: people.get(String(r.author))?.name || null,
    comments: r.commentCount, likes: r.likeCount,
  }));

  const listed = await listedMemberIds(req);
  const known = await C.Connection.find({ $or: [{ from: req.user._id }, { to: req.user._id }], status: { $in: ['pending', 'accepted'] } }).lean();
  const skip = new Set(known.map((c) => String(same(c.from, req.user._id) ? c.to : c.from)));
  const fresh = listed.filter((u) => !skip.has(String(u)));
  // people in the same city first
  const nearby = req.user.city ? await User.find({ _id: { $in: fresh }, city: req.user.city }).limit(5).distinct('_id') : [];
  const suggested = [...nearby, ...fresh.filter((f) => !nearby.some((n) => same(n, f)))].slice(0, 5);
  const professionals = await User.find({ _id: { $in: listed }, 'fairaMembership.status': 'verified' }).limit(5).distinct('_id');

  res.json({
    data: {
      trending: teaser(trending),
      announcements: teaser(announcements),
      opportunities: teaser(opportunities),
      topics: topics.map((t) => ({ tag: t._id, count: t.n })),
      suggested: await cards(req, suggested),
      professionals: await cards(req, professionals),
    },
  });
}));

/* ---------------------------------------------------------- notifications */

router.get('/notifications', asyncHandler(async (req, res) => {
  const p = paginate(req.query);
  const filter = { user: req.user._id, kind: 'community' };
  const [rows, total] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(p.offset).limit(p.limit).lean(),
    Notification.countDocuments(filter),
  ]);
  res.json(paged(rows.map((n) => ({
    id: String(n._id), title: n.title, body: n.body || null, link: n.link || null, read: Boolean(n.readAt), created_at: n.createdAt,
  })), total, p));
}));

router.post('/notifications/read', asyncHandler(async (req, res) => {
  const d = z.object({ id: id.optional() }).parse(req.body || {});
  await Notification.updateMany({ user: req.user._id, kind: 'community', readAt: null, ...(d.id ? { _id: d.id } : {}) }, { readAt: new Date() });
  res.json({ data: { ok: true } });
}));

module.exports = router;
