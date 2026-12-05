// /api/rentals — rental management. Every route resolves the caller's standing
// in the organization first (services/rental/access.js). Nothing here is public.
const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const m = require('../models/rental');
const User = require('../models/User');
const Property = require('../models/Property');
const PropertyImage = require('../models/PropertyImage');
const { requireAuth, requireRole, requireApproved } = require('../middleware/auth');
const { asyncHandler, HttpError, paginate, escapeRegex } = require('../utils/helpers');
const { notify } = require('../services/notify');
const { writeAudit } = require('../services/audit');
const access = require('../services/rental/access');
const input = require('../services/rental/input');
const structure = require('../services/rental/structure');
const { Booking, Stay } = require('../models/rentalTenancy');
const { ymd } = require('../services/rental/crmInput');

const { Organization, OrganizationMember, RentalProperty, Floor, Room, Bed, RentalActivity, HELD_BED_STATUSES, MANUAL_BED_STATUSES } = m;

router.use(requireAuth, (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.use(rateLimit({
  windowMs: 10 * 60 * 1000, max: 600, standardHeaders: true, legacyHeaders: false,
  skip: (req) => req.method === 'GET', keyGenerator: (req) => String(req.user._id),
  message: { message: 'Too many changes at once. Please continue in a few minutes.' },
}));

/* ------------------------------------------------------------ resolution */

const inOrganization = (permission) => asyncHandler(async (req, _res, next) => {
  req.ctx = await access.organizationContext(req.user, req.params.orgId);
  if (permission) req.ctx.assert(permission);
  next();
});

const inProperty = (permission, { writes = false } = {}) => asyncHandler(async (req, _res, next) => {
  const { ctx, property } = await access.propertyContext(req.user, req.params.pid);
  if (permission) ctx.assert(permission);
  if (writes && property.archivedAt) throw new HttpError(409, 'This property is archived. Restore it to make changes.');
  Object.assign(req, { ctx, property });
  next();
});

const record = (req, action, summary, changes) => access.log(req, req.ctx, { property: req.property?._id, action, summary, changes });

const plain = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
/** The edited fields of a document, before saving, as [{ field, from, to }]. */
function edits(doc, set) {
  const before = new Map(Object.keys(set).map((k) => [k, plain(doc.get(k))]));
  doc.set(set);
  return [...before].map(([field, from]) => ({ field, from, to: plain(doc.get(field)) }))
    .filter((c) => JSON.stringify(c.from) !== JSON.stringify(c.to));
}

const shapedCounts = async (propertyIds) => {
  const match = { $match: { property: { $in: propertyIds } } };
  const [floors, rooms, beds] = await Promise.all([
    Floor.aggregate([match, { $group: { _id: '$property', n: { $sum: 1 } } }]),
    Room.aggregate([match, { $group: { _id: '$property', n: { $sum: 1 } } }]),
    Bed.aggregate([match, { $group: { _id: { property: '$property', status: '$status' }, n: { $sum: 1 } } }]),
  ]);
  const out = new Map(propertyIds.map((id) => [String(id), { floors: 0, rooms: 0, beds: 0, ...Object.fromEntries(m.BED_STATUSES.map((s) => [s, 0])) }]));
  for (const row of floors) out.get(String(row._id)).floors = row.n;
  for (const row of rooms) out.get(String(row._id)).rooms = row.n;
  for (const row of beds) {
    const counts = out.get(String(row._id.property));
    counts[row._id.status] = row.n;
    counts.beds += row.n;
  }
  return out;
};

const myOrganization = (ctx) => ({
  ...input.shapeOrganization(ctx.organization), role: ctx.role, permissions: ctx.permissions, all_properties: ctx.allProperties,
});

/* ------------------------------------------------------- organizations */

const canOwn = (user) => ['owner', 'agent', 'builder', 'admin'].includes(user.role);

router.get('/me', asyncHandler(async (req, res) => {
  const [owned, memberships, invites] = await Promise.all([
    Organization.findOne({ owner: req.user._id }).lean(),
    OrganizationMember.find({ user: req.user._id, status: 'active' }).populate('organization').lean(),
    OrganizationMember.find({ email: req.user.email, status: 'invited' }).populate('organization').populate('invitedBy', 'name').lean(),
  ]);
  const organizations = [];
  for (const org of [owned, ...memberships.map((row) => row.organization)]) {
    if (!org) continue;
    const ctx = await access.standing(req.user, org);
    if (ctx) organizations.push(myOrganization(ctx));
  }
  const staff = req.user.role === 'employee';
  res.json({
    organizations,
    invitations: staff ? [] : invites.filter((i) => i.organization?.status === 'active')
      .map((i) => ({ id: String(i._id), organization: i.organization.name, role: i.role, invited_by: i.invitedBy?.name || '' })),
    can_create: !owned && canOwn(req.user) && req.user.approvalStatus === 'approved',
    is_platform_admin: req.user.role === 'admin',
  });
}));

router.post('/organizations', requireRole('owner', 'agent', 'builder', 'admin'), requireApproved, asyncHandler(async (req, res) => {
  const data = input.organization.parse(req.body);
  const organization = await Organization.create({ ...data, owner: req.user._id }).catch((e) => {
    throw e.code === 11000 ? new HttpError(409, 'You already have an organization') : e;
  });
  const ctx = await access.standing(req.user, organization.toObject());
  await access.log(req, ctx, { action: 'organization_created', summary: `Organization "${organization.name}" created` });
  res.status(201).json({ data: myOrganization(ctx) });
}));

// the platform's view of every organization
router.get('/organizations', requireRole('admin'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const filter = req.query.q ? { name: new RegExp(escapeRegex(req.query.q.slice(0, 80)), 'i') } : {};
  const [rows, total] = await Promise.all([
    Organization.find(filter).sort({ createdAt: -1 }).skip(offset).limit(limit).populate('owner', 'name email').lean(),
    Organization.countDocuments(filter),
  ]);
  const counts = await RentalProperty.aggregate([{ $match: { organization: { $in: rows.map((o) => o._id) } } }, { $group: { _id: '$organization', n: { $sum: 1 } } }]);
  res.json({
    data: rows.map((o) => ({
      ...input.shapeOrganization(o), owner: { name: o.owner?.name || '', email: o.owner?.email || '' },
      properties: counts.find((c) => String(c._id) === String(o._id))?.n || 0,
    })),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  });
}));

router.put('/organizations/:orgId', inOrganization('org.manage'), asyncHandler(async (req, res) => {
  const data = input.organization.partial().parse(req.body);
  const organization = await Organization.findById(req.ctx.organization._id);
  const changes = edits(organization, data);
  await organization.save();
  if (changes.length) await record(req, 'organization_updated', 'Organization details updated', changes);
  res.json({ data: input.shapeOrganization(organization) });
}));

router.put('/organizations/:orgId/status', requireRole('admin'), inOrganization(), asyncHandler(async (req, res) => {
  const { status, reason } = z.object({ status: z.enum(['active', 'suspended']), reason: z.string().trim().min(3, 'Give a reason').max(300) }).parse(req.body);
  await Organization.updateOne({ _id: req.ctx.organization._id }, { status });
  await writeAudit(req, { targetUser: req.ctx.organization.owner, action: 'rental_organization_status', previousStatus: req.ctx.organization.status, newStatus: status, reason });
  await RentalActivity.create({ organization: req.ctx.organization._id, actor: req.user._id, action: 'organization_status', summary: `Organization ${status === 'active' ? 'reactivated' : 'suspended'} by RNI: ${reason}`.slice(0, 300) });
  res.json({ data: { ...input.shapeOrganization(req.ctx.organization), status } });
}));

/* ----------------------------------------------------------------- team */

const shapeMember = (row) => ({
  id: String(row._id), email: row.email, name: row.user?.name || '', role: row.role, status: row.status,
  all_properties: row.allProperties, property_ids: row.properties.map(String), accepted_at: row.acceptedAt || null,
});

async function ownProperties(organization, ids = []) {
  if (!ids.length) return [];
  const found = await RentalProperty.countDocuments({ _id: { $in: ids }, organization: organization._id });
  if (found !== new Set(ids).size) throw new HttpError(422, 'Choose properties of this organization');
  return [...new Set(ids)];
}

router.get('/organizations/:orgId/members', inOrganization('members.manage'), asyncHandler(async (req, res) => {
  const [rows, owner] = await Promise.all([
    OrganizationMember.find({ organization: req.ctx.organization._id }).sort({ createdAt: 1 }).populate('user', 'name').lean(),
    User.findById(req.ctx.organization.owner).select('name email').lean(),
  ]);
  res.json({ data: rows.map(shapeMember), owner: { name: owner?.name || '', email: owner?.email || '' }, role_permissions: access.ROLE_PERMISSIONS });
}));

router.post('/organizations/:orgId/members', inOrganization('members.manage'), asyncHandler(async (req, res) => {
  const data = input.invite.parse(req.body);
  const { organization } = req.ctx;
  const owner = await User.findById(organization.owner).select('email').lean();
  if (owner?.email === data.email) throw new HttpError(422, 'That is the owner of this organization');
  const properties = data.all_properties ? [] : await ownProperties(organization, data.property_ids);
  const row = await OrganizationMember.create({
    organization: organization._id, email: data.email, role: data.role, allProperties: !!data.all_properties, properties, invitedBy: req.user._id,
  }).catch((e) => { throw e.code === 11000 ? new HttpError(409, 'That person is already on the team or invited') : e; });
  // the answer is the same whether or not an account exists for the address
  const account = await User.findOne({ email: data.email }).select('_id').lean();
  if (account) await notify({ user_id: account._id, kind: 'system', title: `${organization.name} invited you to their team`.slice(0, 200), body: 'Open Rental Management to accept.', link: '/rentals' });
  await record(req, 'member_invited', `Invited ${data.email} as ${data.role}`);
  res.status(201).json({ data: shapeMember(row.toObject()) });
}));

const findMember = async (req) => {
  const row = /^[0-9a-fA-F]{24}$/.test(req.params.memberId)
    ? await OrganizationMember.findOne({ _id: req.params.memberId, organization: req.ctx.organization._id }) : null;
  if (!row) throw new HttpError(404, 'Team member not found');
  return row;
};

router.put('/organizations/:orgId/members/:memberId', inOrganization('members.manage'), asyncHandler(async (req, res) => {
  const data = input.memberChange.parse(req.body);
  const row = await findMember(req);
  const set = {};
  if (data.role) set.role = data.role;
  if (data.all_properties !== undefined) set.allProperties = data.all_properties;
  if (data.property_ids) set.properties = await ownProperties(req.ctx.organization, data.property_ids);
  if (set.allProperties) set.properties = [];
  if (data.disabled !== undefined) set.status = data.disabled ? 'disabled' : (row.user ? 'active' : 'invited');
  const changes = edits(row, set);
  await row.save();
  if (changes.length) await record(req, 'member_updated', `Access changed for ${row.email}`, changes);
  res.json({ data: shapeMember(row.toObject()) });
}));

router.delete('/organizations/:orgId/members/:memberId', inOrganization('members.manage'), asyncHandler(async (req, res) => {
  const row = await findMember(req);
  await row.deleteOne();
  await record(req, 'member_removed', `Removed ${row.email} from the team`);
  res.json({ message: 'Removed from the team' });
}));

const invitation = asyncHandler(async (req, _res, next) => {
  const row = /^[0-9a-fA-F]{24}$/.test(req.params.memberId)
    ? await OrganizationMember.findOne({ _id: req.params.memberId, email: req.user.email, status: 'invited' }) : null;
  const organization = row && await Organization.findById(row.organization).lean();
  if (!organization) throw new HttpError(404, 'Invitation not found');
  Object.assign(req, { invite: row, organization });
  next();
});

router.post('/invitations/:memberId/accept', invitation, asyncHandler(async (req, res) => {
  if (req.user.role === 'employee') throw new HttpError(403, 'RNI staff accounts cannot join a customer team');
  if (req.organization.status !== 'active') throw new HttpError(403, 'This organization is suspended');
  const joined = await OrganizationMember.findOneAndUpdate(
    { _id: req.invite._id, status: 'invited', email: req.user.email },
    { user: req.user._id, status: 'active', acceptedAt: new Date() }, { new: true },
  );
  if (!joined) throw new HttpError(409, 'This invitation was already answered');
  await RentalActivity.create({ organization: joined.organization, actor: req.user._id, action: 'member_joined', summary: `${joined.email} joined as ${joined.role}` });
  res.json({ data: myOrganization(await access.standing(req.user, req.organization)) });
}));

router.post('/invitations/:memberId/decline', invitation, asyncHandler(async (req, res) => {
  await req.invite.deleteOne();
  res.json({ message: 'Invitation declined' });
}));

/* ----------------------------------------------------------- properties */

router.get('/organizations/:orgId/summary', inOrganization(), asyncHandler(async (req, res) => {
  const properties = await RentalProperty.find({ ...req.ctx.scope(), archivedAt: null }).sort({ name: 1 }).lean();
  const counts = await shapedCounts(properties.map((p) => p._id));
  const totals = { properties: properties.length, floors: 0, rooms: 0, beds: 0, ...Object.fromEntries(m.BED_STATUSES.map((s) => [s, 0])) };
  for (const c of counts.values()) for (const [k, v] of Object.entries(c)) totals[k] += v;
  res.json({ totals, properties: properties.map((p) => input.shapeProperty(p, counts.get(String(p._id)))) });
}));

const listQuery = z.object({
  q: z.string().trim().max(80).optional(), type: z.enum(m.PROPERTY_TYPES).optional(), status: z.enum(m.PROPERTY_STATUSES).optional(),
  archived: z.enum(['true', 'false']).optional(), sort: z.enum(['name', 'newest']).optional(),
}).passthrough();

router.get('/organizations/:orgId/properties', inOrganization(), asyncHandler(async (req, res) => {
  const f = listQuery.parse(Object.fromEntries(Object.entries(req.query).filter(([, v]) => v !== '')));
  const { page, limit, offset } = paginate(req.query);
  const filter = { ...req.ctx.scope(), archivedAt: f.archived === 'true' ? { $ne: null } : null };
  if (f.type) filter.type = f.type;
  if (f.status) filter.status = f.status;
  if (f.q) {
    const like = new RegExp(escapeRegex(f.q), 'i');
    filter.$or = [{ name: like }, { 'address.locality': like }, { 'address.city': like }];
  }
  const [rows, total] = await Promise.all([
    RentalProperty.find(filter).sort(f.sort === 'newest' ? { createdAt: -1 } : { name: 1, _id: 1 }).skip(offset).limit(limit).lean(),
    RentalProperty.countDocuments(filter),
  ]);
  const counts = await shapedCounts(rows.map((p) => p._id));
  res.json({ data: rows.map((p) => input.shapeProperty(p, counts.get(String(p._id)))), pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
}));

// the owner's own marketplace listings, to start a rental property from
router.get('/organizations/:orgId/listings', inOrganization('property.create'), asyncHandler(async (req, res) => {
  const rows = await Property.find({ user: req.ctx.organization.owner }).sort({ createdAt: -1 }).limit(100)
    .select('title description address locality city state pincode latitude longitude amenities coverImage').lean();
  const pictures = await PropertyImage.find({ property: { $in: rows.map((r) => r._id) } }).sort({ sortOrder: 1 }).lean();
  res.json({
    data: rows.map((r) => ({
      id: String(r._id), title: r.title, description: r.description || '',
      address: { line1: r.address || '', locality: r.locality, city: r.city, state: r.state || '', pincode: r.pincode || '' },
      latitude: r.latitude ?? null, longitude: r.longitude ?? null, amenities: r.amenities || [],
      images: [...new Set([r.coverImage, ...pictures.filter((p) => String(p.property) === String(r._id)).map((p) => p.url)].filter(Boolean))].slice(0, 20),
    })),
  });
}));

router.post('/organizations/:orgId/properties', inOrganization('property.create'), asyncHandler(async (req, res) => {
  const data = input.property.parse(req.body);
  const { organization } = req.ctx;
  if (data.listing_id && !(await Property.exists({ _id: data.listing_id, user: organization.owner }))) {
    throw new HttpError(422, 'Choose one of the owner’s listings');
  }
  const property = new RentalProperty({ organization: organization._id, createdBy: req.user._id, listing: data.listing_id });
  property.set(input.propertyPaths(data, data.type));
  await property.save();
  req.property = property;
  await record(req, 'property_created', `Property "${property.name}" created`);
  res.status(201).json({ data: input.shapeProperty(property.toObject()) });
}));

router.get('/properties/:pid', inProperty(), asyncHandler(async (req, res) => {
  const counts = await shapedCounts([req.property._id]);
  const managers = await OrganizationMember.find({
    organization: req.ctx.organization._id, role: 'manager', status: 'active', $or: [{ allProperties: true }, { properties: req.property._id }],
  }).populate('user', 'name').lean();
  res.json({
    data: input.shapeProperty(req.property.toObject(), counts.get(String(req.property._id))),
    managers: managers.map((row) => ({ name: row.user?.name || row.email })),
    access: myOrganization(req.ctx),
  });
}));

router.put('/properties/:pid', inProperty('property.edit', { writes: true }), asyncHandler(async (req, res) => {
  const data = input.property.omit({ listing_id: true }).partial().parse(req.body);
  const changes = edits(req.property, input.propertyPaths(data, data.type || req.property.type));
  await req.property.save();
  if (changes.length) await record(req, 'property_updated', `Property "${req.property.name}" updated`, changes);
  res.json({ data: input.shapeProperty(req.property.toObject()) });
}));

router.put('/properties/:pid/status', inProperty('property.edit', { writes: true }), asyncHandler(async (req, res) => {
  const { status } = z.object({ status: z.enum(m.PROPERTY_STATUSES) }).parse(req.body);
  const changes = edits(req.property, { status });
  await req.property.save();
  if (changes.length) await record(req, 'property_status', `Property marked ${status}`, changes);
  res.json({ data: input.shapeProperty(req.property.toObject()) });
}));

router.post('/properties/:pid/archive', inProperty('property.archive', { writes: true }), asyncHandler(async (req, res) => {
  if (await Bed.exists({ property: req.property._id, status: { $in: HELD_BED_STATUSES } })) {
    throw new HttpError(409, 'This property has occupied or reserved beds');
  }
  req.property.archivedAt = new Date();
  req.property.status = 'inactive';
  await req.property.save();
  await record(req, 'property_archived', `Property "${req.property.name}" archived`);
  res.json({ data: input.shapeProperty(req.property.toObject()) });
}));

router.post('/properties/:pid/restore', inProperty('property.archive'), asyncHandler(async (req, res) => {
  if (!req.property.archivedAt) throw new HttpError(409, 'This property is not archived');
  req.property.archivedAt = undefined;
  await req.property.save();
  await record(req, 'property_restored', `Property "${req.property.name}" restored (inactive until you activate it)`);
  res.json({ data: input.shapeProperty(req.property.toObject()) });
}));

router.get('/properties/:pid/activity', inProperty('activity.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const filter = { property: req.property._id };
  const [rows, total] = await Promise.all([
    RentalActivity.find(filter).sort({ createdAt: -1, _id: -1 }).skip(offset).limit(limit).populate('actor', 'name').lean(),
    RentalActivity.countDocuments(filter),
  ]);
  res.json({
    data: rows.map((a) => ({ id: String(a._id), action: a.action, summary: a.summary, actor: a.actor?.name || '', changes: a.changes || [], at: a.createdAt })),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  });
}));

/* ------------------------------------------------- floors, rooms, beds */

router.get('/properties/:pid/board', inProperty(), asyncHandler(async (req, res) => {
  const where = { property: req.property._id };
  const [floors, rooms, beds] = await Promise.all([
    Floor.find(where).sort({ number: 1 }).lean(),
    Room.find(where).sort({ key: 1 }).lean(),
    Bed.find(where).sort({ key: 1 }).lean(),
  ]);
  const show = req.ctx.can('pricing.view');
  const group = (list, field) => list.reduce((map, item) => map.set(String(item[field]), [...(map.get(String(item[field])) || []), item]), new Map());
  const bedsIn = group(beds, 'room');
  const roomsOn = group(rooms, 'floor');
  // who is in each bed, for the roles that may see tenants
  const [stays, bookings] = await Promise.all([
    req.ctx.can('tenant.view') ? Stay.find({ ...where, status: 'active' }).populate('tenant', 'name').lean() : [],
    req.ctx.can('booking.view') ? Booking.find({ ...where, status: 'confirmed' }).populate('tenant', 'name').lean() : [],
  ]);
  const people = (b) => {
    const stay = stays.find((x) => String(x.bed) === String(b._id));
    const next = bookings.find((x) => String(x.bed) === String(b._id));
    return {
      ...(stay ? { occupant: { tenant_id: String(stay.tenant?._id), name: stay.tenant?.name, expected_move_out: ymd(stay.expectedMoveOut) } } : {}),
      ...(next ? { reservation: { tenant_id: String(next.tenant?._id), name: next.tenant?.name, move_in_date: ymd(next.moveInDate) } } : {}),
    };
  };
  res.json({
    data: floors.map((f) => ({
      ...input.shapeFloor(f),
      rooms: (roomsOn.get(String(f._id)) || []).map((r) => ({ ...input.shapeRoom(r, show), beds: (bedsIn.get(String(r._id)) || []).map((b) => ({ ...input.shapeBed(b, r, show), ...people(b) })) })),
    })),
  });
}));

const writer = (permission = 'structure.edit') => inProperty(permission, { writes: true });

router.post('/properties/:pid/floors', writer(), asyncHandler(async (req, res) => {
  const floor = await structure.createFloor(req.property, input.floor.parse(req.body));
  await record(req, 'floor_added', `${floor.name} added`);
  res.status(201).json({ data: input.shapeFloor(floor) });
}));

router.put('/properties/:pid/floors/:floorId', writer(), asyncHandler(async (req, res) => {
  const data = input.floor.partial().parse(req.body);
  const floor = await structure.find(Floor, req.property, req.params.floorId, 'Floor');
  const saved = await structure.updateFloor(floor, data);
  await record(req, 'floor_updated', `${saved.name} updated`);
  res.json({ data: input.shapeFloor(saved) });
}));

router.delete('/properties/:pid/floors/:floorId', writer(), asyncHandler(async (req, res) => {
  const floor = await structure.find(Floor, req.property, req.params.floorId, 'Floor');
  await structure.deleteFloor(floor);
  await record(req, 'floor_removed', `${floor.name} removed`);
  res.json({ message: 'Floor removed' });
}));

router.post('/properties/:pid/rooms', writer(), asyncHandler(async (req, res) => {
  const room = await structure.createRoom(req.property, input.room.parse(req.body));
  await record(req, 'room_added', `Room ${room.number} added`);
  res.status(201).json({ data: input.shapeRoom(room, true) });
}));

router.put('/properties/:pid/rooms/:roomId', writer(), asyncHandler(async (req, res) => {
  const data = input.room.partial().parse(req.body);
  const room = await structure.find(Room, req.property, req.params.roomId, 'Room');
  const watched = ['number', 'sharing', 'capacity', 'rent', 'deposit', 'status'];
  const saved = await structure.updateRoom(req.property, room, data);
  const changes = watched.map((field) => ({ field, from: plain(room[field]), to: plain(saved[field]) })).filter((c) => c.from !== c.to);
  await record(req, 'room_updated', `Room ${saved.number} updated`, changes);
  res.json({ data: input.shapeRoom(saved, true) });
}));

router.delete('/properties/:pid/rooms/:roomId', writer(), asyncHandler(async (req, res) => {
  const room = await structure.find(Room, req.property, req.params.roomId, 'Room');
  await structure.deleteRoom(room);
  await record(req, 'room_removed', `Room ${room.number} and its beds removed`);
  res.json({ message: 'Room removed' });
}));

router.post('/properties/:pid/rooms/:roomId/beds', writer(), asyncHandler(async (req, res) => {
  const data = (req.body?.count !== undefined ? input.bedCount : input.bed).parse(req.body);
  const room = await structure.find(Room, req.property, req.params.roomId, 'Room');
  const beds = await structure.addBeds(req.property, room, data);
  await record(req, 'beds_added', `${beds.length} bed(s) added to room ${room.number}: ${beds.map((b) => b.number).join(', ')}`);
  res.status(201).json({ data: beds.map((b) => input.shapeBed(b, room, true)) });
}));

router.put('/properties/:pid/beds/:bedId', writer(), asyncHandler(async (req, res) => {
  const data = input.bed.partial().parse(req.body);
  const bed = await structure.find(Bed, req.property, req.params.bedId, 'Bed');
  const before = { number: bed.number, rent: bed.rent, deposit: bed.deposit };
  const saved = await structure.updateBed(bed, data);
  const changes = Object.entries(before).map(([field, from]) => ({ field, from: plain(from), to: plain(saved[field]) })).filter((c) => c.from !== c.to);
  await record(req, 'bed_updated', `Bed ${saved.number} updated`, changes);
  res.json({ data: input.shapeBed(saved, await Room.findById(saved.room).lean(), true) });
}));

router.post('/properties/:pid/beds/:bedId/status', writer(null), asyncHandler(async (req, res) => {
  const { ctx } = req;
  if (!ctx.can('bed.status')) ctx.assert('bed.maintenance');
  const data = input.bedStatus.parse(req.body);
  const bed = await structure.find(Bed, req.property, req.params.bedId, 'Bed');
  if (!MANUAL_BED_STATUSES.includes(data.status)) throw new HttpError(422, 'Beds become reserved or occupied through booking and tenant allocation, not by hand');
  if (HELD_BED_STATUSES.includes(bed.status)) throw new HttpError(409, `This bed is ${bed.status}. It is released through the booking or move-out.`);
  if (!ctx.can('bed.status') && ![bed.status, data.status].every((s) => ['available', 'maintenance'].includes(s))) {
    throw new HttpError(403, 'Your role can only move beds between available and under maintenance');
  }
  const set = { status: data.status, statusNote: data.note || '' };
  const unset = {};
  if (data.available_from) set.availableFrom = new Date(`${data.available_from}T00:00:00Z`); else unset.availableFrom = 1;
  // matched on the status we read, so two people cannot overwrite each other
  const saved = await Bed.findOneAndUpdate({ _id: bed._id, status: bed.status }, { $set: set, ...(unset.availableFrom ? { $unset: unset } : {}) }, { new: true });
  if (!saved) throw new HttpError(409, 'This bed changed while you were editing it. Reload and try again.');
  const room = await Room.findById(saved.room).lean();
  await record(req, 'bed_status', `Room ${room?.number} bed ${saved.number}: ${bed.status} → ${saved.status}`, [{ field: 'status', from: bed.status, to: saved.status }]);
  res.json({ data: input.shapeBed(saved, room, ctx.can('pricing.view')) });
}));

router.delete('/properties/:pid/beds/:bedId', writer(), asyncHandler(async (req, res) => {
  const bed = await structure.find(Bed, req.property, req.params.bedId, 'Bed');
  await structure.deleteBed(bed);
  await record(req, 'bed_removed', `Bed ${bed.number} removed`);
  res.json({ message: 'Bed removed' });
}));

router.post('/properties/:pid/bulk', writer(), asyncHandler(async (req, res) => {
  const data = input.bulk.parse(req.body);
  if (data.dry_run) return res.json({ preview: true, summary: (await structure.planBulk(req.property, data)).summary });
  const summary = await structure.runBulk(req.property, data);
  await record(req, 'bulk_added', `Bulk add: ${summary.floors} floor(s), ${summary.rooms} room(s), ${summary.beds} bed(s)`);
  res.status(201).json({ preview: false, summary });
}));

// enquiries, visits, tenants, bookings and stays
router.use(require('./rental-crm.routes'));

module.exports = router;
