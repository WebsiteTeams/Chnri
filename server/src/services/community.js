// Who may use the Community, what one person may see of another, and the
// notices it sends. Both routers go through here.
const crypto = require('crypto');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { CommunityMember, Like, Save, Connection } = require('../models/Community');
const faira = require('./faira');
const { getJwtSecret } = require('../config/secrets');
const { HttpError } = require('../utils/helpers');

const MEMBER_ROLES = ['buyer', 'owner', 'agent', 'builder', 'service'];
const LINK_MS = 60 * 60 * 1000;

/** A verified RNI account. FAIRA membership plays no part. */
const eligible = (user) => !!user && MEMBER_ROLES.includes(user.role) && user.status !== 'suspended' && !['pending', 'rejected'].includes(user.approvalStatus);

/** The same rule as a database filter. */
const eligibleFilter = () => ({ role: { $in: MEMBER_ROLES }, status: { $ne: 'suspended' }, approvalStatus: { $nin: ['pending', 'rejected'] } });

/** Accounts whose content and profile are hidden from members. */
const hiddenUserIds = () => User.find({ $or: [{ status: 'suspended' }, { approvalStatus: { $in: ['pending', 'rejected'] } }] }).distinct('_id');

/** After requireAuth. Creates the member record on the first visit. */
async function requireMember(req, _res, next) {
  try {
    const admin = req.user.role === 'admin';
    if (!admin && !eligible(req.user)) {
      const e = new HttpError(403, 'The Community is open to verified RNI users. Your account has not been verified yet.');
      e.code = 'COMMUNITY_UNVERIFIED';
      throw e;
    }
    req.member = await CommunityMember.findOneAndUpdate(
      { user: req.user._id },
      { $setOnInsert: { user: req.user._id, ...(admin ? { listed: false } : {}) } },
      { upsert: true, new: true }
    ).lean();
    next();
  } catch (e) { next(e); }
}

/** For writing posts and comments. */
function requirePosting(req, _res, next) {
  if (!req.member.suspendedAt) return next();
  return next(new HttpError(403, `Your Community posting has been suspended: ${req.member.suspendedReason || 'contact RNI'}`));
}

/**
 * What members see of each other, for a set of user ids. Phone numbers, email
 * addresses and documents are never read here.
 * @returns Map of id → profile
 */
async function profiles(ids) {
  const unique = [...new Set(ids.filter(Boolean).map(String))];
  if (!unique.length) return new Map();
  const [users, members] = await Promise.all([
    User.find({ _id: { $in: unique } })
      .select('name role companyName city locality about avatarUrl coverUrl serviceCategory +fairaMembership').lean(),
    CommunityMember.find({ user: { $in: unique } }).lean(),
  ]);
  const memberOf = new Map(members.map((m) => [String(m.user), m]));
  return new Map(users.map((u) => {
    const m = memberOf.get(String(u._id)) || {};
    const badge = faira.publicBadge(u.fairaMembership);
    return [String(u._id), {
      id: String(u._id),
      name: u.name,
      role: u.role,
      company: u.companyName || null,
      designation: m.designation || badge?.designation || u.serviceCategory || null,
      location: m.showLocation === false ? null : [u.locality, u.city].filter(Boolean).join(', ') || null,
      bio: m.bio || u.about || null,
      avatar_url: u.avatarUrl || null,
      cover_url: u.coverUrl || null,
      faira: badge,
    }];
  }));
}

const signature = (name, expires) => crypto.createHmac('sha256', getJwtSecret()).update(`community-media:${name}:${expires}`).digest('hex');

/** A link to an image that works for about an hour. Handed out only with
 *  content the viewer is allowed to see. Steady within the hour, so the
 *  browser can cache it. */
function mediaLink(name) {
  const expires = (Math.floor(Date.now() / LINK_MS) + 2) * LINK_MS;
  return { id: name, url: `/community/media/${name}?e=${expires}&s=${signature(name, expires)}` };
}

function mediaLinkValid(name, expires, given) {
  if (!(Number(expires) > Date.now()) || !/^[0-9a-f]{64}$/.test(String(given))) return false;
  return crypto.timingSafeEqual(Buffer.from(String(given), 'hex'), Buffer.from(signature(name, Number(expires)), 'hex'));
}

/** What a video really is, from its first bytes: MP4 or WEBM, else null. */
function detectVideo(head) {
  if (head.length < 12) return null;
  if (head.readUInt32BE(0) === 0x1a45dfa3) return 'video/webm';
  const brand = head.toString('latin1', 8, 12);
  return head.toString('latin1', 4, 8) === 'ftyp' && /^(isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV|dash)$/.test(brand) ? 'video/mp4' : null;
}

/** The readable part of an article's address. The client builds the same one
 *  (client/src/utils/community.js). Letters of any script are kept. */
const slugify = (title) => String(title || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').slice(0, 70).replace(/^-+|-+$/g, '') || 'article';
const articlePath = (post) => `/community/article/${encodeURIComponent(slugify(post.title))}-${post._id}`;

/** What a post shows, the same for members and visitors. */
const body = (p) => ({
  type: p.type || 'post',
  title: p.title || null,
  content: p.content || '',
  video: p.video ? { kind: 'file', ...mediaLink(p.video) } : p.embed ? { kind: 'embed', url: p.embed } : null,
});

/** Posts as `viewer` sees them. The review note is for the author and admins. */
async function shapePosts(posts, viewer) {
  const ids = posts.map((p) => p._id);
  const [people, liked, saved] = await Promise.all([
    profiles(posts.map((p) => p.author)),
    Like.find({ user: viewer._id, post: { $in: ids }, active: true }).distinct('post'),
    Save.find({ user: viewer._id, post: { $in: ids } }).distinct('post'),
  ]);
  const likes = new Set(liked.map(String));
  const saves = new Set(saved.map(String));
  return posts.map((p) => {
    const mine = String(p.author) === String(viewer._id);
    return {
      id: String(p._id),
      author: people.get(String(p.author)) || null,
      category: p.category,
      ...body(p),
      tags: p.tags,
      link: p.link || null,
      images: p.images.map(mediaLink),
      status: p.status,
      review_note: mine || viewer.role === 'admin' ? p.reviewNote || null : null,
      revision: p.revision,
      created_at: p.createdAt,
      published_at: p.publishedAt || null,
      like_count: p.likeCount,
      comment_count: p.commentCount,
      liked: likes.has(String(p._id)),
      saved: saves.has(String(p._id)),
      mine,
    };
  });
}

/**
 * Approved posts as someone who is not a member sees them: who wrote each one in
 * a line, never their location, bio or anything about review.
 */
async function publicPosts(posts) {
  const people = await profiles(posts.map((p) => p.author));
  return posts.map((p) => {
    const a = people.get(String(p.author));
    return {
      id: String(p._id),
      author: a ? { id: a.id, name: a.name, role: a.role, company: a.company, designation: a.designation, avatar_url: a.avatar_url, faira: a.faira } : null,
      category: p.category,
      ...body(p),
      tags: p.tags,
      link: p.link || null,
      images: p.images.map(mediaLink),
      status: 'approved',
      published_at: p.publishedAt,
      updated_at: p.updatedAt,
      like_count: p.likeCount,
      comment_count: p.commentCount,
    };
  });
}

/** How `viewer` stands with each of `ids`: sent, received or connected. */
async function relations(viewer, ids) {
  const rows = await Connection.find({
    status: { $in: ['pending', 'accepted'] },
    $or: [{ from: viewer._id, to: { $in: ids } }, { to: viewer._id, from: { $in: ids } }],
  }).lean();
  return new Map(rows.map((c) => {
    const sent = String(c.from) === String(viewer._id);
    return [String(sent ? c.to : c.from), { state: c.status === 'accepted' ? 'connected' : sent ? 'sent' : 'received', id: String(c._id) }];
  }));
}

const notify = (user, title, { body, link } = {}) => Notification.create({
  user, kind: 'community', title: title.slice(0, 200), body: body?.slice(0, 600), link,
});

async function notifyAdmins(title, body) {
  const admins = await User.find({ role: 'admin', status: 'active' }).distinct('_id');
  await Promise.all(admins.map((id) => notify(id, title, { body, link: '/dashboard/admin/community' })));
}

module.exports = {
  MEMBER_ROLES, eligible, eligibleFilter, hiddenUserIds, requireMember, requirePosting, profiles, shapePosts, publicPosts, relations,
  mediaLink, mediaLinkValid, detectVideo, articlePath, notify, notifyAdmins,
};
