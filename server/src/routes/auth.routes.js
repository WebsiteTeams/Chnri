const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const User = require('../models/User');
const { revokeToken, readToken, signToken, requireAuth, requireAuthAllowTemporary, passwordChangeMoment } = require('../middleware/auth');
const { temporaryPasswordLapsed, staffPasswordProblem } = require('../utils/passwords');
const { writeAudit } = require('../services/audit');
const projectReview = require('../services/projectReview');
const { isSafeUrl, UNSAFE_URL_MESSAGE } = require('../utils/safeUrl');
const { asyncHandler, makeSlug, nn, parseJson, paginate, HttpError, toSnakeCase } = require('../utils/helpers');
const Notification = require('../models/Notification');
const { scopePortals, reviewersFor, isStaff } = require('../services/staffScope');
const loginThrottle = require('../services/loginThrottle');
const { passwordProblem, registrationPasswordProblem } = require('../utils/passwordPolicy');
const { registration, passwordChange, recovery, resetAttempt } = require('../middleware/rateLimits');
const accountRecovery = require('../services/accountRecovery');
const TelecallingEmployee = require('../models/TelecallingEmployee');

/** The logged-in user as the client gets it. Employees also get
 *  `scope_portals`: the user types they have anyone assigned in. */
async function sessionUser(doc) {
  const safe = shapeUser(doc);
  if (safe.role === 'employee') safe.scope_portals = await scopePortals(doc.toObject ? doc.toObject() : doc);
  return safe;
}

const ROLES = ['owner', 'buyer', 'agent', 'builder', 'service'];

const BAD_CREDENTIALS = 'Incorrect email / mobile number or password';
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

const registerSchema = z.object({
  name: z.string().min(2, 'Name is too short').max(120),
  email: z.string().email('Enter a valid email'),
  phone: z.string().regex(/^[0-9]{10}$/, 'Enter a valid 10 digit mobile number'),
  password: z.string().min(1, 'Choose a password'),
  role: z.enum(ROLES),
  company_name: z.string().max(160).optional(),
  rera_id: z.string().max(60).optional(),
  service_category: z.string().max(80).optional(),
  experience_years: z.coerce.number().int().min(0).max(70).optional(),
  city: z.string().max(80).optional(),
}).superRefine((d, ctx) => {
  const problem = registrationPasswordProblem(d.password);
  if (problem) ctx.addIssue({ code: 'custom', path: ['password'], message: problem });
});

// One answer for "that email is taken" and "that number is taken", so the form
// does not say which of the two (or whether either) belongs to an existing account.
const CANNOT_REGISTER = 'We could not create an account with those details. If you already have an account, sign in instead, or contact support.';

const PUBLIC_FIELDS = 'name email phone role companyName reraId serviceCategory experienceYears city locality about avatarUrl website isVerified status createdAt';

function shapeUser(doc) {
  const obj = doc.toObject ? doc.toObject() : { ...doc };
  obj.id = String(obj._id);
  delete obj.passwordHash;
  return toSnakeCase(obj);
}

router.post('/register', registration, asyncHandler(async (req, res) => {
  const data = registerSchema.parse(req.body);

  const exists = await User.findOne({ $or: [{ email: data.email }, { phone: data.phone }] }).select('_id').lean();
  if (exists) throw new HttpError(409, CANNOT_REGISTER);

  // Builders and service providers now supply their entity/category details
  // via their own verification wizard (builder.routes.js /
  // service-provider.routes.js), not at account creation.

  const user = await User.create({
    name: data.name,
    email: data.email,
    phone: data.phone,
    password: data.password,
    role: data.role,
    companyName: nn(data.company_name),
    reraId: nn(data.rera_id),
    serviceCategory: nn(data.service_category),
    experienceYears: nn(data.experience_years),
    city: nn(data.city),
    // Every lister account — owner, agent, builder, service — starts under
    // verification and cannot post until the employee assigned to them (or an
    // admin) approves it. Buyers have nothing to post, so nothing to verify.
    approvalStatus: data.role === 'buyer' ? 'approved' : 'pending',
  }).catch((e) => {
    // two sign-ups with the same details at the same moment: the unique index decides
    if (e.code === 11000) throw new HttpError(409, CANNOT_REGISTER);
    throw e;
  });

  if (user.approvalStatus === 'pending') {
    const reviewers = await reviewersFor(user);
    await Notification.insertMany(reviewers.map((r) => ({
      user: r._id, kind: 'system',
      title: `New ${user.role} registration: ${user.name}`,
      body: 'Waiting for verification.',
      link: `/dashboard/admin/users/${user._id}`,
    })));
  }

  const safe = await sessionUser(user);
  res.status(201).json({ token: signToken(user), user: safe });
}));

router.post('/login', asyncHandler(async (req, res) => {
  const { email, password, role } = z.object({
    email: z.string().min(3, 'Enter your email or mobile number'),
    password: z.string().min(1, 'Enter your password'),
    role: z.enum([...ROLES, 'admin', 'employee', 'telecaller']).optional(),
  }).parse(req.body);

  // Counted against this address and this account before the password is
  // looked at; throws 429 when either is over its limit (services/loginThrottle.js).
  const identifier = loginThrottle.normalizeIdentifier(email);
  const attempt = await loginThrottle.begin(req.ip, identifier);

  const user = await User.findOne({ $or: [{ email: identifier }, { phone: identifier }] }).select('+passwordHash').lean();
  // One answer for "no such account" and "wrong password", and the same
  // amount of hashing work either way, so a sign-in attempt cannot be used to
  // find out which emails or mobile numbers are registered.
  const ok = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
  if (!user || !ok) {
    await loginThrottle.failed(attempt);
    throw new HttpError(401, BAD_CREDENTIALS);
  }
  // the credentials were right — whatever happens next, this was not a failed guess
  await loginThrottle.succeeded(attempt);
  if (user.status !== 'active') throw new HttpError(403, 'Your account has been suspended');
  if (temporaryPasswordLapsed(user)) {
    throw new HttpError(403, 'Your temporary password has expired. Ask an administrator to reset it.');
  }

  if (role && role !== user.role) {
    if (user.role === 'telecaller') throw new HttpError(403, 'Telecalling staff sign in from the staff sign-in page.');
    throw new HttpError(403, `This account is registered as ${user.role}. Please use the ${user.role} tab.`);
  }

  await User.findByIdAndUpdate(user._id, { lastLoginAt: new Date() });
  const fresh = await User.findById(user._id).select('-passwordHash').lean();
  const safe = await sessionUser(fresh || user);
  res.json({ token: signToken(user), user: safe });
}));

/* ---- forgotten password -------------------------------------------------- */

// Same answer whether or not the account exists (and the work is done in the
// background), so this cannot be used to find out who has an account.
router.post('/forgot-password', recovery, asyncHandler(async (req, res) => {
  const { identifier } = z.object({ identifier: z.string().trim().min(3, 'Enter your email or mobile number').max(160) }).parse(req.body);
  await accountRecovery.request(identifier);
  res.json({ message: accountRecovery.GENERIC });
}));

// Lets the reset page say "expired" before the person types a password.
router.post('/reset-password/check', resetAttempt, asyncHandler(async (req, res) => {
  const { token } = z.object({ token: z.string().max(200) }).parse(req.body);
  const { state } = await accountRecovery.lookup(token);
  res.json({ state, ...(state !== 'valid' ? { message: accountRecovery.MESSAGES[state] } : {}) });
}));

router.post('/reset-password', resetAttempt, asyncHandler(async (req, res) => {
  const { token, new_password } = z.object({ token: z.string().max(200), new_password: z.string().min(1, 'Choose a new password').max(200) }).parse(req.body);
  let user;
  try { user = await accountRecovery.reset(token, new_password); } catch (e) {
    if (e.code) return res.status(400).json({ message: e.message, state: e.code });
    throw e;
  }
  await writeAudit({ user: { _id: user._id } }, { targetUser: user._id, action: 'password_reset' }); // the person themselves is the actor
  res.json({ message: 'Your password has been changed. Sign in with the new password.' });
}));

router.get('/me', requireAuthAllowTemporary, asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('-passwordHash').lean();
  res.json({ user: await sessionUser(user) });
}));

router.put('/profile', requireAuth, asyncHandler(async (req, res) => {
  const data = z.object({
    name: z.string().min(2).max(120).optional(),
    phone: z.string().regex(/^[0-9]{10}$/).optional(),
    company_name: z.string().max(160).nullable().optional(),
    rera_id: z.string().max(60).nullable().optional(),
    service_category: z.string().max(80).nullable().optional(),
    experience_years: z.coerce.number().int().min(0).max(70).nullable().optional(),
    city: z.string().max(80).nullable().optional(),
    locality: z.string().max(120).nullable().optional(),
    about: z.string().max(2000).nullable().optional(),
    avatar_url: z.string().max(400).refine(isSafeUrl, UNSAFE_URL_MESSAGE).nullable().optional(),
    website: z.string().max(200).refine(isSafeUrl, UNSAFE_URL_MESSAGE).nullable().optional(),
  }).parse(req.body);

  const update = {};
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    const mongoKey = k.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
    update[mongoKey] = nn(v);
  }

  if (Object.keys(update).length) {
    await User.findByIdAndUpdate(req.user._id, { $set: update });
    // the name a builder trades under is part of what each project was verified with
    if (req.user.role === 'builder') await projectReview.builderRenamed(req, { ...req.user, ...update });
  }
  const user = await User.findById(req.user._id).select('-passwordHash').lean();
  res.json({ user: shapeUser(user) });
}));

// Ends this session on the server: the token stops working even if someone copied it.
router.post('/logout', asyncHandler(async (req, res) => {
  const token = readToken(req);
  if (token) await revokeToken(token);
  res.json({ message: 'Signed out' });
}));

router.put('/password', requireAuthAllowTemporary, passwordChange, asyncHandler(async (req, res) => {
  const { current_password, new_password } = z.object({
    current_password: z.string().min(1),
    new_password: z.string().min(1, 'Choose a new password'),
  }).parse(req.body);

  const user = await User.findById(req.user._id).select('passwordHash email phone role').lean();
  if (!user) throw new HttpError(404, 'User not found');
  const ok = await bcrypt.compare(current_password, user.passwordHash);
  if (!ok) throw new HttpError(400, 'Current password is incorrect');

  if (current_password === new_password) throw new HttpError(400, 'Choose a password different from the current one');
  const weak = passwordProblem(new_password, user);
  if (weak) throw new HttpError(422, weak);
  if (isStaff(user) || user.role === 'telecaller') {
    const problem = staffPasswordProblem(new_password, user);
    if (problem) throw new HttpError(422, problem);
  }
  // Stamping the change time signs out every session opened with the old
  // password; this device carries on with the fresh token returned here.
  const updated = await User.findByIdAndUpdate(
    req.user._id,
    {
      $set: { passwordHash: bcrypt.hashSync(new_password, 10), mustChangePassword: false, passwordChangedAt: passwordChangeMoment() },
      $unset: { tempPasswordExpiresAt: 1 },
    },
    { new: true }
  );
  await writeAudit(req, { targetUser: req.user._id, action: 'password_change' });
  // replacing the temporary password is what accepts a telecaller's invitation
  if (user.role === 'telecaller') {
    await TelecallingEmployee.updateOne({ user: req.user._id, employmentStatus: 'invited' }, { employmentStatus: 'active' });
  }
  res.json({ message: 'Password updated', token: signToken(updated) });
}));

module.exports = router;
