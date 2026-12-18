// Community management for administrators: moderation, reports and members.
const router = require('express').Router();
const { z } = require('zod');
const User = require('../models/User');
const C = require('../models/Community');
const community = require('../services/community');
const { requireAuth, requireRole } = require('../middleware/auth');
const { writeAudit } = require('../services/audit');
const { asyncHandler, paginate, HttpError, objectId, escapeRegex } = require('../utils/helpers');

const id = objectId('Invalid id');
const reasonText = z.string().trim().max(500);
const paged = (data, total, { page, limit }) => ({ data, page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) });

router.use(requireAuth, requireRole('admin'), (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

router.get('/overview', asyncHandler(async (_req, res) => {
  const verified = community.eligibleFilter();
  const memberIds = await C.CommunityMember.find().distinct('user');
  const posts = (status) => C.Post.countDocuments({ status: status || { $ne: 'deleted' } });
  const [members, verifiedUsers, fairaVerified, total, pending, approved, rejected, reportedPosts, reports, connections] = await Promise.all([
    User.countDocuments({ _id: { $in: memberIds }, role: { $ne: 'admin' } }),
    User.countDocuments(verified),
    User.countDocuments({ ...verified, 'fairaMembership.status': 'verified' }),
    posts(), posts('pending_approval'), posts('approved'), posts('rejected'),
    C.Report.distinct('post', { status: 'open' }).then((r) => r.length),
    C.Report.countDocuments({ status: 'open' }),
    C.Connection.countDocuments({ status: 'accepted' }),
  ]);
  res.json({
    data: {
      members, verified_users: verifiedUsers, faira_verified: fairaVerified, posts: total, pending_posts: pending,
      approved_posts: approved, rejected_posts: rejected, reported_posts: reportedPosts, pending_reports: reports, connections,
    },
  });
}));

router.get('/posts', asyncHandler(async (req, res) => {
  const status = req.query.status || 'pending_approval';
  if (!C.POST_STATUSES.includes(status)) throw new HttpError(400, 'Invalid status');
  const p = paginate(req.query);
  const [rows, total] = await Promise.all([
    // the review queue is worked oldest first
    C.Post.find({ status }).sort(status === 'pending_approval' ? { submittedAt: 1 } : { updatedAt: -1 }).skip(p.offset).limit(p.limit).lean(),
    C.Post.countDocuments({ status }),
  ]);
  res.json(paged(await community.shapePosts(rows, req.user), total, p));
}));

router.get('/posts/:id/history', asyncHandler(async (req, res) => {
  const rows = await C.Moderation.find({ post: id.parse(req.params.id) }).sort({ createdAt: -1 }).limit(100).populate('actor', 'name').lean();
  res.json({
    data: rows.map((r) => ({
      id: String(r._id), action: r.action, from: r.from || null, to: r.to || null, reason: r.reason || null,
      by: r.actor?.name || null, at: r.createdAt, text: r.snapshot || null,
    })),
  });
}));

const DECISIONS = {
  approve: { from: ['pending_approval', 'archived'], to: 'approved', told: 'Your post was approved' },
  reject: { from: ['pending_approval'], to: 'rejected', reason: true, told: 'Your post was rejected' },
  changes: { from: ['pending_approval'], to: 'changes_requested', reason: true, told: 'Changes were requested on your post' },
  archive: { from: ['approved'], to: 'archived', told: 'Your post was archived' },
  remove: { from: ['approved', 'archived'], to: 'removed', reason: true, told: 'Your post was removed' },
};

/** Moves one post, only if it is still as the administrator saw it. */
async function decide(req, postId, action, { reason, revision } = {}) {
  const rule = DECISIONS[action];
  if (rule.reason && (reason || '').length < 3) throw new HttpError(422, 'Give a reason');
  const post = await C.Post.findById(postId).lean();
  if (!post) throw new HttpError(404, 'Post not found');
  if (!rule.from.includes(post.status)) throw new HttpError(409, `This post is ${post.status.replace('_', ' ')}`);
  if (revision !== undefined && revision !== post.revision) throw new HttpError(409, 'The author changed this post. Read it again.');
  const r = await C.Post.updateOne(
    { _id: post._id, status: post.status, revision: post.revision },
    { status: rule.to, reviewNote: reason || '', ...(rule.to === 'approved' && !post.publishedAt ? { publishedAt: new Date() } : {}) }
  );
  if (!r.modifiedCount) throw new HttpError(409, 'This post just changed. Refresh and try again.');
  await C.Moderation.create({ post: post._id, actor: req.user._id, action, from: post.status, to: rule.to, reason, snapshot: [post.title, post.content].filter(Boolean).join('\n') });
  await writeAudit(req, { targetUser: post.author, action: `community_post_${action}`, previousStatus: post.status, newStatus: rule.to, reason });
  await community.notify(post.author, rule.told, { body: reason, link: rule.to === 'approved' ? `/community/post/${post._id}` : '/community/my-posts' });
  return rule.to;
}

router.post('/posts/:id/:action', asyncHandler(async (req, res) => {
  if (!Object.hasOwn(DECISIONS, req.params.action)) throw new HttpError(404, 'Route not found');
  const d = z.object({ reason: reasonText.optional(), revision: z.number().int().optional() }).parse(req.body || {});
  res.json({ data: { status: await decide(req, id.parse(req.params.id), req.params.action, d) } });
}));

router.get('/reports', asyncHandler(async (req, res) => {
  const status = req.query.status || 'open';
  if (!['open', 'dismissed', 'actioned'].includes(status)) throw new HttpError(400, 'Invalid status');
  const p = paginate(req.query);
  const [rows, total] = await Promise.all([
    C.Report.find({ status }).sort({ createdAt: -1 }).skip(p.offset).limit(p.limit)
      .populate('reporter', 'name').populate('targetAuthor', 'name').lean(),
    C.Report.countDocuments({ status }),
  ]);
  res.json(paged(rows.map((r) => ({
    id: String(r._id), type: r.targetType, post_id: String(r.post), category: r.category, detail: r.detail || null,
    excerpt: r.excerpt, reporter: r.reporter?.name || null,
    author: r.targetAuthor ? { id: String(r.targetAuthor._id), name: r.targetAuthor.name } : null,
    status: r.status, at: r.createdAt,
  })), total, p));
}));

router.post('/reports/:id', asyncHandler(async (req, res) => {
  const d = z.object({ action: z.enum(['dismiss', 'remove']), reason: reasonText.optional() }).parse(req.body);
  const report = await C.Report.findOne({ _id: id.parse(req.params.id), status: 'open' }).lean();
  if (!report) throw new HttpError(404, 'Report not found, or already dealt with');
  const status = d.action === 'remove' ? 'actioned' : 'dismissed';
  if (d.action === 'remove') {
    if ((d.reason || '').length < 3) throw new HttpError(422, 'Give a reason');
    if (report.targetType === 'post') {
      const post = await C.Post.findById(report.target).select('status').lean();
      if (['approved', 'archived'].includes(post?.status)) await decide(req, report.target, 'remove', { reason: d.reason });
    } else {
      const comment = await C.Comment.findOneAndUpdate({ _id: report.target, deletedAt: null }, { deletedAt: new Date(), removedBy: req.user._id }).lean();
      if (comment) {
        await C.Post.updateOne({ _id: comment.post }, { $inc: { commentCount: -1 } }, { timestamps: false });
        await C.Moderation.create({ post: comment.post, actor: req.user._id, action: 'remove_comment', reason: d.reason, snapshot: comment.text });
        await community.notify(comment.author, 'Your comment was removed', { body: d.reason, link: `/community/post/${comment.post}` });
        await writeAudit(req, { targetUser: comment.author, action: 'community_comment_remove', reason: d.reason });
      }
    }
  }
  // every open report about the same thing is answered by this decision
  const reporters = await C.Report.find({ target: report.target, status: 'open' }).distinct('reporter');
  await C.Report.updateMany({ target: report.target, status: 'open' }, { status, resolvedBy: req.user._id, resolvedAt: new Date() });
  await Promise.all(reporters.map((u) => community.notify(u, 'We reviewed your report', {
    body: status === 'actioned' ? 'The content was removed.' : 'It does not break the Community guidelines.',
  })));
  await writeAudit(req, { targetUser: report.targetAuthor, action: `community_report_${d.action}`, reason: d.reason });
  res.json({ data: { status } });
}));

router.get('/members', asyncHandler(async (req, res) => {
  const p = paginate(req.query);
  const users = { role: { $ne: 'admin' } };
  if (req.query.role) {
    if (!community.MEMBER_ROLES.includes(req.query.role)) throw new HttpError(400, 'Invalid role');
    users.role = req.query.role;
  }
  if (req.query.q) {
    const q = new RegExp(escapeRegex(String(req.query.q).trim()), 'i');
    users.$or = [{ name: q }, { email: q }, { companyName: q }];
  }
  const filter = { user: { $in: await User.find(users).distinct('_id') } };
  if (req.query.suspended === '1') filter.suspendedAt = { $ne: null };
  const [rows, total] = await Promise.all([
    C.CommunityMember.find(filter).sort({ createdAt: -1 }).skip(p.offset).limit(p.limit).populate('user', 'name email role status approvalStatus').lean(),
    C.CommunityMember.countDocuments(filter),
  ]);
  const ids = rows.map((r) => r.user._id);
  const count = async (Model, field, match) => new Map((await Model.aggregate([
    { $match: { ...match, [field]: { $in: ids } } }, { $group: { _id: `$${field}`, n: { $sum: 1 } } },
  ])).map((x) => [String(x._id), x.n]));
  const [posts, reports] = await Promise.all([count(C.Post, 'author', { status: { $ne: 'deleted' } }), count(C.Report, 'targetAuthor', {})]);
  res.json(paged(rows.map((r) => ({
    id: String(r.user._id), name: r.user.name, email: r.user.email, role: r.user.role, verified: community.eligible(r.user),
    posts: posts.get(String(r.user._id)) || 0, reports: reports.get(String(r.user._id)) || 0,
    suspended: r.suspendedAt ? { at: r.suspendedAt, reason: r.suspendedReason || null } : null,
    joined_at: r.createdAt,
  })), total, p));
}));

// Posting in the Community only: the RNI account is left exactly as it is.
router.post('/members/:id/:action', asyncHandler(async (req, res) => {
  const { action } = req.params;
  if (!['suspend', 'restore'].includes(action)) throw new HttpError(404, 'Route not found');
  const userId = id.parse(req.params.id);
  const { reason = '' } = z.object({ reason: reasonText.optional() }).parse(req.body || {});
  if (action === 'suspend' && reason.length < 3) throw new HttpError(422, 'Give a reason');
  const r = await C.CommunityMember.updateOne({ user: userId }, action === 'suspend'
    ? { suspendedAt: new Date(), suspendedReason: reason, suspendedBy: req.user._id }
    : { $unset: { suspendedAt: 1, suspendedReason: 1, suspendedBy: 1 } });
  if (!r.matchedCount) throw new HttpError(404, 'Member not found');
  await C.Moderation.create({ member: userId, actor: req.user._id, action: `${action}_posting`, reason: reason || undefined });
  await writeAudit(req, { targetUser: userId, action: `community_posting_${action}`, reason });
  await community.notify(userId, action === 'suspend' ? 'Your Community posting is suspended' : 'Your Community posting is restored', { body: reason, link: '/community' });
  res.json({ data: { ok: true } });
}));

module.exports = router;
