// FAIRA membership verification (Federation of All India Real Estate
// Association). Entirely manual: a member declares and uploads, an admin
// reviews. Nothing here calls FAIRA, and nothing is verified automatically.
const { z } = require('zod');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { HttpError } = require('../utils/helpers');

const ROLES = ['agent', 'builder'];
const STATUSES = ['not_member', 'pending', 'verified', 'rejected', 'expired', 'correction_required'];
// statuses in which the membership id is claimed by this account
const HOLDING = ['pending', 'verified', 'correction_required'];

const DESIGNATIONS = [
  'Founder / President', 'National President', 'National Vice President', 'National Secretary',
  'National Joint Secretary', 'National Treasurer', 'State President', 'State Vice President',
  'State Secretary', 'State Joint Secretary', 'State Treasurer', 'District President',
  'District Secretary', 'District Coordinator', 'Executive Member', 'Board Member', 'Member', 'Other',
];
const BOARDS = ['National Board', 'State Board', 'District Board', 'General Member', 'Other'];

const FILE_KINDS = {
  certificate: { field: 'certificate', label: 'Membership certificate' },
  id_card: { field: 'memberIdCard', label: 'Member ID card' },
  photo: { field: 'profilePhoto', label: 'Profile photo' },
};
// what each upload may be (checked against the file's real bytes)
const ALLOWED_TYPES = {
  certificate: ['application/pdf', 'image/jpeg', 'image/png'],
  id_card: ['application/pdf', 'image/jpeg', 'image/png'],
  photo: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'],
};

const text = (max) => z.string().trim().max(max).optional().transform((v) => v || undefined);
const bool = z.preprocess((v) => v === true || v === 'true' || v === '1' || v === 'on', z.boolean());

const detailsSchema = z.object({
  membership_id: z.string().trim().min(3, 'Enter your FAIRA membership ID').max(60, 'That membership ID is too long')
    .regex(/^[A-Za-z0-9][A-Za-z0-9 \-\/._]*$/, 'Membership ID may use letters, numbers, spaces and - / . _ only'),
  designation: z.enum(DESIGNATIONS, { message: 'Choose your designation' }),
  custom_designation: text(80),
  board_affiliation: z.enum(BOARDS, { message: 'Choose your board affiliation' }),
  custom_board_affiliation: text(80),
  state: text(80),
  district: text(80),
  show_publicly: bool.optional(),
}).superRefine((d, ctx) => {
  const need = (cond, path, message) => { if (cond) ctx.addIssue({ code: 'custom', path: [path], message }); };
  need(d.designation === 'Other' && !d.custom_designation, 'custom_designation', 'Enter your designation');
  need(d.board_affiliation === 'Other' && !d.custom_board_affiliation, 'custom_board_affiliation', 'Enter your board affiliation');
  need(d.board_affiliation === 'State Board' && !d.state, 'state', 'Choose the state');
  need(d.board_affiliation === 'District Board' && !d.state, 'state', 'Choose the state');
  need(d.board_affiliation === 'District Board' && !d.district, 'district', 'Enter the district');
});

const keyOf = (id) => String(id).trim().replace(/\s+/g, ' ').toUpperCase();

/** Fields the board choice makes meaningless are dropped, never stored. */
function normalise(d) {
  const out = {
    membershipId: d.membership_id.trim(),
    designation: d.designation,
    customDesignation: d.designation === 'Other' ? d.custom_designation : undefined,
    boardAffiliation: d.board_affiliation,
    customBoardAffiliation: d.board_affiliation === 'Other' ? d.custom_board_affiliation : undefined,
    state: d.board_affiliation === 'National Board' ? undefined : d.state,
    district: ['State Board', 'District Board'].includes(d.board_affiliation) ? d.district : undefined,
  };
  return out;
}

const designationLabel = (f) => (f.designation === 'Other' ? f.customDesignation : f.designation);
const boardLabel = (f) => (f.boardAffiliation === 'Other' ? f.customBoardAffiliation : f.boardAffiliation);

const fileInfo = (f) => (f && f.fileKey ? { original_name: f.originalName, mime_type: f.mimeType, size_bytes: f.sizeBytes, uploaded_at: f.uploadedAt } : null);

/** The member's (or an admin's) view. Document keys / IVs never leave the server. */
function shapePrivate(f) {
  const x = f || {};
  return {
    status: x.status || 'not_member',
    is_member: typeof x.isMember === 'boolean' ? x.isMember : null,
    membership_id: x.membershipId || null,
    designation: x.designation || null,
    custom_designation: x.customDesignation || null,
    board_affiliation: x.boardAffiliation || null,
    custom_board_affiliation: x.customBoardAffiliation || null,
    state: x.state || null,
    district: x.district || null,
    show_publicly: !!x.showPublicly,
    certificate: fileInfo(x.certificate),
    id_card: fileInfo(x.memberIdCard),
    photo: fileInfo(x.profilePhoto),
    rejection_reason: x.rejectionReason || null,
    correction_instructions: x.correctionInstructions || null,
    submitted_at: x.submittedAt || null,
    verified_at: x.verifiedAt || null,
    reviewed_at: x.reviewedAt || null,
    updated_at: x.updatedAt || null,
  };
}

/** What anyone may see: a verified member's badge, and — only with their consent — role details. */
function publicBadge(f) {
  if (!f || f.status !== 'verified') return null;
  const out = { verified: true };
  if (f.showPublicly) {
    out.designation = designationLabel(f) || null;
    out.board_affiliation = boardLabel(f) || null;
    out.state = f.state || null;
  }
  return out;
}

/** Badge info for a set of users, keyed by user id (one query). */
async function badgesFor(userIds) {
  if (!userIds.length) return {};
  const rows = await User.find({ _id: { $in: userIds }, 'fairaMembership.status': 'verified' }).select('+fairaMembership').lean();
  return Object.fromEntries(rows.map((u) => [String(u._id), publicBadge(u.fairaMembership)]));
}

async function notifyAdmins(user, title, body) {
  const admins = await User.find({ role: 'admin', status: 'active' }).select('_id').lean();
  if (!admins.length) return;
  await Notification.insertMany(admins.map((a) => ({ user: a._id, kind: 'system', title, body, link: `/dashboard/admin/faira/${user._id}` })));
}

const tell = (userId, title, body) => Notification.create({ user: userId, kind: 'system', title, body, link: '/dashboard/faira' });

module.exports = {
  ROLES, STATUSES, HOLDING, DESIGNATIONS, BOARDS, FILE_KINDS, ALLOWED_TYPES,
  detailsSchema, normalise, keyOf, shapePrivate, publicBadge, badgesFor, notifyAdmins, tell, designationLabel, boardLabel, HttpError,
};
