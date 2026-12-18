const router = require('express').Router();
const { publicProfile } = require('../middleware/rateLimits');
const User = require('../models/User');
const Property = require('../models/Property');
const Project = require('../models/Project');
const ServiceOffering = require('../models/ServiceOffering');
const provider = require('../services/serviceProvider');
const faira = require('../services/faira');
const { asyncHandler, paginate, HttpError, toSnakeCase, escapeRegex } = require('../utils/helpers');

// The public directory is for listers only. Admin, employee and buyer accounts
// are never listed or opened here, and neither is a lister who is still under
// verification or was rejected.
const PUBLIC_ROLES = ['owner', 'agent', 'builder', 'service'];
const NOT_PUBLIC_APPROVAL = ['pending', 'rejected'];

function shapePublicUser(doc) {
  if (!doc) return null;
  const obj = doc.toObject ? doc.toObject() : doc;
  obj.id = String(obj._id || doc._id || '');
  return toSnakeCase(obj);
}

router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const filter = { status: 'active', role: { $in: PUBLIC_ROLES }, approvalStatus: { $nin: NOT_PUBLIC_APPROVAL } };
  if (req.query.role) {
    if (!PUBLIC_ROLES.includes(req.query.role)) return res.json({ data: [], page, limit, total: 0, pages: 0 });
    filter.role = req.query.role;
  }
  if (req.query.city) filter.city = req.query.city;
  if (req.query.verified === 'true') filter.isVerified = true;
  if (req.query.q) {
    const q = escapeRegex(req.query.q);
    filter.$or = [
      { name: { $regex: q, $options: 'i' } },
      { companyName: { $regex: q, $options: 'i' } },
      { city: { $regex: q, $options: 'i' } },
    ];
  }

  const [items, total] = await Promise.all([
    User.find(filter)
      .select('name role companyName reraId serviceCategory experienceYears city locality about avatarUrl website isVerified createdAt')
      .sort({ isVerified: -1, createdAt: -1 })
      .skip(offset)
      .limit(limit)
      .lean(),
    User.countDocuments(filter),
  ]);

  const userIds = items.map((u) => u._id);
  const badges = await faira.badgesFor(userIds);
  const [propCounts, projectCounts] = await Promise.all([
    Property.aggregate([
      { $match: { user: { $in: userIds }, status: 'active' } },
      { $group: { _id: '$user', count: { $sum: 1 } } },
    ]),
    Project.aggregate([
      { $match: { builder: { $in: userIds }, verificationStatus: 'verified' } },
      { $group: { _id: '$builder', count: { $sum: 1 } } },
    ]),
  ]);
  const propMap = Object.fromEntries(propCounts.map((c) => [String(c._id), c.count]));
  const projMap = Object.fromEntries(projectCounts.map((c) => [String(c._id), c.count]));

  res.json({
    data: items.map((u) => ({
      ...shapePublicUser(u),
      faira_member: badges[String(u._id)] || null,
      property_count: propMap[String(u._id)] || 0,
      project_count: projMap[String(u._id)] || 0,
    })),
    page, limit, total, pages: Math.ceil(total / limit),
  });
}));

router.get('/:id', publicProfile, asyncHandler(async (req, res) => {
  const id = req.params.id;
  if (!/^[0-9a-fA-F]{24}$/.test(id)) throw new HttpError(404, 'Profile not found');
  const user = await User.findById(id)
    .select('name role companyName reraId serviceCategory experienceYears city locality about avatarUrl website isVerified status approvalStatus phone email createdAt')
    .lean();
  if (!user || user.status !== 'active' || !PUBLIC_ROLES.includes(user.role) || NOT_PUBLIC_APPROVAL.includes(user.approvalStatus)) {
    throw new HttpError(404, 'Profile not found');
  }
  delete user.approvalStatus;

  const properties = await Property.find({ user: id, status: 'active' })
    .select('title slug purpose propertyType bhk builtUpArea areaUnit price locality city coverImage isVerified createdAt')
    .sort({ createdAt: -1 })
    .limit(12)
    .lean();

  const projects = user.role === 'builder'
    ? await Project.find({ builder: id, verificationStatus: 'verified' })
        .select('name slug tagline configuration minPrice maxPrice locality city coverImage status possessionOn')
        .sort({ createdAt: -1 })
        .limit(12)
        .lean()
    : [];

  const services = user.role === 'service'
    ? await ServiceOffering.find(await provider.publicListingFilter({ user: id }))
        .select('title slug category priceFrom priceUnit city coverImage')
        .limit(12)
        .lean()
    : [];

  res.json({
    data: {
      ...shapePublicUser(user),
      faira_member: (await faira.badgesFor([user._id]))[String(user._id)] || null,
      properties: properties.map(shapePublicUser),
      projects: projects.map(shapePublicUser),
      services: services.map(shapePublicUser),
    },
  });
}));

module.exports = router;
