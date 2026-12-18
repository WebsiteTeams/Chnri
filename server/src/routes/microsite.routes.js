const router = require('express').Router();
const { z } = require('zod');
const Microsite = require('../models/Microsite');
const MicrositeSection = require('../models/MicrositeSection');
const Property = require('../models/Property');
const PropertyImage = require('../models/PropertyImage');
const Project = require('../models/Project');
const ProjectImage = require('../models/ProjectImage');
const { requireAuth, optionalAuth, requireApproved } = require('../middleware/auth');
const { asyncHandler, makeSlug, HttpError, objectId } = require('../utils/helpers');
const plotMap = require('../services/plotMap');
const faira = require('../services/faira');
const { contactAllowed } = require('../services/listingAccess');
const { managesUserId, managedUserIds } = require('../services/staffScope');
const sites = require('../services/microsites');
const schema = require('../services/micrositeSchema');
const { publicPage } = require('../services/micrositePublic');
const { publicProperty } = require('../services/propertyView');

// Not public while its listing is under verification or rejected.
const { UNLISTED } = require('../services/propertyLifecycle');
const NOT_AVAILABLE = 'This microsite is not available';
const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));

/** The listing or project, if the caller may build a microsite for it. Anyone
 *  else is told it does not exist. */
async function loadOwnedEntity(req, kind, id) {
  const isProject = kind === 'project';
  const label = isProject ? 'Project' : 'Property';
  const entity = isId(id)
    ? await (isProject ? Project : Property).findById(id).select(isProject ? 'builder name' : 'user title').lean()
    : null;
  const owner = entity && (isProject ? entity.builder : entity.user);
  if (!entity || (String(owner) !== String(req.user._id) && !(await managesUserId(req.user, owner)))) {
    throw new HttpError(404, `${label} not found`);
  }
  return entity;
}

async function loadOwnedMicrosite(req, id) {
  const microsite = isId(id) ? await Microsite.findById(id).lean() : null;
  if (!microsite || !(await sites.canManage(req.user, microsite))) throw new HttpError(404, 'Microsite not found');
  return microsite;
}

/** A microsite as its editor sees it. */
function shapeMicrosite(m) {
  const { _id, __v, published, sectionBatch, ...obj } = m;
  obj.id = String(_id);
  obj.property = obj.property ? String(obj.property) : null;
  obj.project = obj.project ? String(obj.project) : null;
  obj.revision = sites.revisionOf(m);
  obj.hasUnpublishedChanges = sites.hasUnpublishedChanges(m);
  obj.mapSync = m.mapSync || null;
  return obj;
}

function shapeSection(s) {
  const { _id, __v, batch, ...obj } = s;
  obj.id = String(_id);
  obj.microsite = String(obj.microsite);
  return obj;
}

/** Fetches a property the same way property.routes.js's public GET does — real data, no invented copy.
 *  `plot_map` is the listing's interactive image map for the Image Mapping
 *  section: the published snapshot for visitors, or (`draftMap`) the owner's
 *  current draft for their own previews. null when there is none. */
async function hydrateProperty(propertyId, { draftMap = false } = {}) {
  const property = await Property.findById(propertyId)
    .populate({ path: 'user', select: 'name role phone email companyName avatarUrl isVerified experienceYears about status' })
    .lean();
  if (!property) return null;
  const images = await PropertyImage.find({ property: property._id }).sort({ sortOrder: 1, _id: 1 }).lean();
  const owner = property.user || {};
  const photos = images.filter((i) => !['floor-plan', 'layout-plan', 'panorama'].includes(i.category));
  // the same public fields as the listing page; nothing private reaches a microsite
  return {
    ...publicProperty(property),
    images: photos.map((i) => ({ url: i.url, alt: i.alt || '', caption: i.caption || '' })),
    owner_id: owner._id ? String(owner._id) : null,
    owner_phone: owner.phone,
    owner_email: owner.email,
    owner_faira: owner._id ? (await faira.badgesFor([owner._id]))[String(owner._id)] || null : null,
    contact_allowed: contactAllowed(property, owner),
    entity_type: 'property',
    plot_map: await (draftMap ? plotMap.draftView(property._id) : plotMap.publishedView(property._id)),
  };
}

/** Same idea as hydrateProperty, but for a builder project — shaped as close
 *  to the property object as the data allows (title/price/owner_* etc.) so
 *  the same section components can render either without needing their own
 *  parallel set. `entity_type: 'project'` is how they tell the two apart for
 *  the handful of facts that genuinely don't translate (BHK, floor, etc). */
async function hydrateProject(projectId) {
  const project = await Project.findById(projectId)
    .populate({ path: 'builder', select: 'name role phone email companyName avatarUrl isVerified experienceYears about status' })
    .lean();
  if (!project) return null;
  const images = await ProjectImage.find({ project: project._id }).sort({ sortOrder: 1, _id: 1 }).lean();
  const builder = project.builder || {};
  const hasRange = project.minPrice && project.maxPrice && project.minPrice !== project.maxPrice;
  return {
    id: String(project._id),
    title: project.name,
    slug: project.slug,
    description: [project.tagline, project.description].filter(Boolean).join('\n\n'),
    purpose: 'sale',
    property_type: project.projectType,
    bhk: null,
    bathrooms: null,
    balconies: null,
    furnishing: null,
    facing: null,
    floor_no: null,
    total_floors: null,
    age_years: null,
    possession: null,
    built_up_area: null,
    carpet_area: null,
    area_unit: 'sqft',
    price: project.minPrice || project.maxPrice || 0,
    price_range: hasRange ? { min: project.minPrice, max: project.maxPrice } : null,
    price_negotiable: false,
    maintenance: null,
    address: project.address,
    locality: project.locality,
    city: project.city,
    state: null,
    pincode: null,
    amenities: Array.isArray(project.amenities) ? project.amenities : [],
    cover_image: project.coverImage,
    tour_url: null,
    tour_provider: null,
    video_url: null,
    floor_plan_url: null,
    is_verified: project.verificationStatus === 'verified',
    status: project.status,
    views: project.views,
    images: images.map((i) => ({ url: i.url })),
    owner_id: builder._id ? String(builder._id) : null,
    owner_name: builder.name,
    owner_role: builder.role || 'builder',
    owner_company: builder.companyName,
    owner_avatar: builder.avatarUrl,
    owner_verified: builder.isVerified,
    owner_experience: builder.experienceYears,
    owner_phone: builder.phone,
    owner_faira: builder._id ? (await faira.badgesFor([builder._id]))[String(builder._id)] || null : null,
    owner_email: builder.email,
    contact_allowed: project.verificationStatus === 'verified' && builder.status !== 'suspended',
    entity_type: 'project',
    configuration: project.configuration,
    total_units: project.totalUnits,
    towers: project.towers,
    min_area: project.minArea,
    max_area: project.maxArea,
    possession_on: project.possessionOn,
    rera_no: project.reraNo,
  };
}

/** Hydrates whichever entity a microsite doc points at. */
function hydrateForMicrosite(microsite, opts) {
  return microsite.property ? hydrateProperty(microsite.property, opts) : hydrateProject(microsite.project);
}

/** GET /property/:propertyId/preview — hydrated listing for the "choose a
 *  template" live preview, before any microsite exists. */
router.get('/property/:propertyId/preview', requireAuth, asyncHandler(async (req, res) => {
  await loadOwnedEntity(req, 'property', req.params.propertyId);
  const property = await hydrateProperty(req.params.propertyId, { draftMap: true });
  if (!property) throw new HttpError(404, 'Property not found');
  res.json({ data: property });
}));

/** GET /project/:projectId/preview — same idea, for a builder project. */
router.get('/project/:projectId/preview', requireAuth, asyncHandler(async (req, res) => {
  await loadOwnedEntity(req, 'project', req.params.projectId);
  const project = await hydrateProject(req.params.projectId);
  if (!project) throw new HttpError(404, 'Project not found');
  res.json({ data: project });
}));

/** GET /slug-check?slug=&microsite= — may this address be used? */
router.get('/slug-check', requireAuth, asyncHandler(async (req, res) => {
  const parsed = schema.slugInput.safeParse(req.query.slug || '');
  if (!parsed.success) return res.json({ data: { available: false, reason: parsed.error.issues[0].message } });
  const filter = { slug: parsed.data };
  if (isId(req.query.microsite)) filter._id = { $ne: req.query.microsite };
  const taken = await Microsite.exists(filter);
  return res.json({ data: { available: !taken, slug: parsed.data, reason: taken ? 'That URL is already taken' : null } });
}));

/** POST / — create a microsite from a chosen template, for either a property
 *  listing or a builder project. */
router.post('/', requireAuth, requireApproved, asyncHandler(async (req, res) => {
  const d = z.object({
    entity_type: z.enum(['property', 'project']).default('property'),
    entity_id: objectId('Invalid listing').optional(),
    property_id: objectId('Invalid listing').optional(), // back-compat alias for entity_type: 'property'
    template_id: z.enum(schema.TEMPLATE_IDS),
    sections: schema.sectionsInput,
    theme: schema.themeInput.optional(),
    navbar: schema.navbarInput.optional(),
    slug: schema.slugInput.optional(),
  }).parse(req.body);

  const id = d.entity_id || d.property_id;
  if (!id) throw new HttpError(422, 'Missing the property or project to build this microsite for');
  const isProject = d.entity_type === 'project';
  const entity = await loadOwnedEntity(req, d.entity_type, id);
  const target = isProject ? { project: entity._id } : { property: entity._id };
  const exists = `This ${isProject ? 'project' : 'property'} already has a microsite. Edit the existing one instead.`;

  if (await Microsite.exists(target)) throw new HttpError(409, exists);
  if (d.slug && await Microsite.exists({ slug: d.slug })) throw new HttpError(409, 'That URL is already taken — try another.');

  let microsite;
  try {
    microsite = await Microsite.create({
      ...target,
      createdBy: req.user._id,
      templateId: d.template_id,
      slug: d.slug || await makeSlug('microsites', isProject ? entity.name : entity.title),
      theme: d.theme || undefined,
      navbar: d.navbar || undefined,
    });
  } catch (e) {
    // a second submission, or someone taking the URL, in the same instant
    if (e.code !== 11000) throw e;
    throw new HttpError(409, e.keyPattern?.slug ? 'That URL is already taken — try another.' : exists);
  }

  let sections;
  try {
    sections = await MicrositeSection.insertMany(sites.sectionRows(microsite._id, undefined, d.sections));
  } catch (e) {
    // never leave an empty microsite holding the listing's one slot
    await sites.remove(microsite).catch(() => {});
    console.error('[microsite] create failed:', e.message);
    throw new HttpError(500, 'The microsite could not be created. Please try again.');
  }

  res.status(201).json({
    data: { microsite: shapeMicrosite(microsite.toObject()), sections: sections.map((s) => shapeSection(s.toObject())) },
  });
}));

/** GET /mine — microsites of the listings and projects the caller owns (an
 *  employee: of the users assigned to them; an admin: all). */
router.get('/mine', requireAuth, asyncHandler(async (req, res) => {
  let filter = {};
  if (req.user.role !== 'admin') {
    const owners = req.user.role === 'employee' ? await managedUserIds(req.user) : [req.user._id];
    filter = await sites.ownedByFilter(owners);
  }
  const rows = await Microsite.find(filter)
    .populate('property', 'title slug coverImage')
    .populate('project', 'name slug coverImage')
    .sort({ updatedAt: -1 })
    .limit(500)
    .lean();
  res.json({
    data: rows.map((m) => {
      const entity = m.property || m.project;
      return {
        ...shapeMicrosite(m),
        entityType: m.property ? 'property' : 'project',
        propertyTitle: entity?.title || entity?.name,
        propertySlug: entity?.slug,
        propertyImage: entity?.coverImage,
        property: m.property ? String(m.property._id) : null,
        project: m.project ? String(m.project._id) : null,
      };
    }),
  });
}));

/** GET /:id — the draft, its sections and the live listing data, for the builder. */
router.get('/:id', requireAuth, asyncHandler(async (req, res) => {
  const microsite = await loadOwnedMicrosite(req, req.params.id);
  const [{ sections }, property] = await Promise.all([
    sites.loadSections(microsite),
    hydrateForMicrosite(microsite, { draftMap: true }),
  ]);
  res.json({ data: { microsite: shapeMicrosite(microsite), sections: sections.map(shapeSection), property } });
}));

async function draftReply(res, microsite) {
  const { sections } = await sites.loadSections(microsite);
  res.json({ data: { microsite: shapeMicrosite(microsite), sections: sections.map(shapeSection) } });
}

/** PUT /:id/draft — save sections, theme and navbar together, as one revision.
 *  The builder's save: the revision it loaded is required. */
router.put('/:id/draft', requireAuth, asyncHandler(async (req, res) => {
  const microsite = await loadOwnedMicrosite(req, req.params.id);
  const d = z.object({
    revision: schema.revisionInput,
    sections: schema.sectionsInput.optional(),
    theme: schema.themeInput.optional(),
    navbar: schema.navbarInput.optional(),
  }).parse(req.body);
  await draftReply(res, await sites.saveDraft(microsite, d, d.revision));
}));

/** PUT /:id — theme / navbar / URL. `revision` is checked when sent. */
router.put('/:id', requireAuth, asyncHandler(async (req, res) => {
  const microsite = await loadOwnedMicrosite(req, req.params.id);
  const d = z.object({
    slug: schema.slugInput.optional(),
    theme: schema.themeInput.optional(),
    navbar: schema.navbarInput.optional(),
    revision: schema.revisionInput.optional(),
  }).parse(req.body);
  res.json({ data: shapeMicrosite(await sites.saveDraft(microsite, d, d.revision)) });
}));

/** PUT /:id/sections — replace the section list. `revision` is checked when sent. */
router.put('/:id/sections', requireAuth, asyncHandler(async (req, res) => {
  const microsite = await loadOwnedMicrosite(req, req.params.id);
  const d = z.object({ sections: schema.sectionsInput, revision: schema.revisionInput.optional() }).parse(req.body);
  const after = await sites.saveDraft(microsite, { sections: d.sections }, d.revision);
  const { sections } = await sites.loadSections(after);
  res.json({ data: { sections: sections.map(shapeSection), revision: sites.revisionOf(after) } });
}));

async function syncMap(microsite, options) {
  if (!microsite.property) return null; // projects have no plot map
  const mapSync = await plotMap.syncForProperty(microsite.property, options);
  await Microsite.updateOne({ _id: microsite._id }, { $set: { mapSync } }, { timestamps: false });
  return mapSync;
}

/** Why a published page is not yet visible to the public, if it is not. */
async function hiddenBecause(microsite) {
  if (microsite.property) {
    const p = await Property.findById(microsite.property).select('status').lean();
    return !p || UNLISTED.includes(p.status) ? 'It will be visible once the property is approved and published.' : null;
  }
  const p = await Project.findById(microsite.project).select('verificationStatus').lean();
  return p?.verificationStatus === 'verified' ? null : 'It will be visible once the project is verified.';
}

const NOT_YET_VERIFIED = 'Public publishing will become available after your property is verified by RNI.';

/** A property's microsite may be designed and previewed at any time, but only
 *  published once the property itself is approved. */
async function assertListingApproved(microsite) {
  if (!microsite.property) return;
  const p = await Property.findById(microsite.property).select('status').lean();
  if (p?.status === 'approved') throw new HttpError(422, 'Publish your property listing first, then publish its microsite.');
  if (!p || UNLISTED.includes(p.status)) throw new HttpError(422, NOT_YET_VERIFIED);
}

/** POST /:id/publish — make the saved draft the public page. */
router.post('/:id/publish', requireAuth, requireApproved, asyncHandler(async (req, res) => {
  const microsite = await loadOwnedMicrosite(req, req.params.id);
  const d = z.object({ revision: schema.revisionInput.optional() }).parse(req.body || {});
  await assertListingApproved(microsite);
  const row = await sites.publish(microsite, d.revision);
  // the Image Mapping section shows the listing's published map
  const mapSync = await syncMap(row);
  res.json({ data: { ...shapeMicrosite(row), mapSync }, meta: { hiddenBecause: await hiddenBecause(row) } });
}));

/** POST /:id/sync-map — try taking the plot map live again. */
router.post('/:id/sync-map', requireAuth, requireApproved, asyncHandler(async (req, res) => {
  const microsite = await loadOwnedMicrosite(req, req.params.id);
  if (!microsite.property) throw new HttpError(422, 'Project microsites have no plot map');
  if (microsite.status !== 'published') throw new HttpError(409, 'Publish the microsite first');
  const mapSync = await syncMap(microsite, { explicit: true });
  res.json({ data: { mapSync } });
}));

/** POST /:id/unpublish — pull it offline without deleting the draft. */
router.post('/:id/unpublish', requireAuth, asyncHandler(async (req, res) => {
  const microsite = await loadOwnedMicrosite(req, req.params.id);
  res.json({ data: shapeMicrosite(await sites.unpublish(microsite)) });
}));

router.delete('/:id', requireAuth, asyncHandler(async (req, res) => {
  await sites.remove(await loadOwnedMicrosite(req, req.params.id));
  res.json({ message: 'Microsite deleted' });
}));

/**
 * What a visitor — or, with ?preview=1, someone entitled to see the draft —
 * gets. A draft or a hidden listing looks exactly like a missing microsite.
 * The preview flag is only a request: the right to it is checked here.
 */
async function publicResponse(req, res, microsite) {
  const preview = req.query.preview === '1';
  if (preview && !req.user) throw new HttpError(401, 'Sign in to preview this microsite');
  const draft = preview && !!microsite && await sites.canManage(req.user, microsite);
  if (!microsite || (microsite.status !== 'published' && !draft)) throw new HttpError(404, NOT_AVAILABLE);

  const [{ content, sections }, property] = await Promise.all([
    sites.loadSections(microsite, { live: !draft, visibleOnly: true }),
    hydrateForMicrosite(microsite, { draftMap: draft }),
  ]);
  if (!property) throw new HttpError(404, NOT_AVAILABLE);
  const hidden = microsite.property ? UNLISTED.includes(property.status) : !property.is_verified;
  if (hidden && !draft) throw new HttpError(404, NOT_AVAILABLE);

  res.set('Cache-Control', 'no-store');
  if (draft) res.set('X-Robots-Tag', 'noindex, nofollow');
  res.json({ data: publicPage({ microsite, content, sections, property, draft }) });
}

router.get('/public/:slug', optionalAuth, asyncHandler(async (req, res) => {
  await publicResponse(req, res, await Microsite.findOne({ slug: String(req.params.slug) }).lean());
}));

/** The same page, found through the listing or project it belongs to. */
const byEntity = (Model, field) => asyncHandler(async (req, res) => {
  const key = String(req.params.idOrSlug);
  const entity = await Model.findOne(isId(key) ? { _id: key } : { slug: key }).select('_id').lean();
  await publicResponse(req, res, entity ? await Microsite.findOne({ [field]: entity._id }).lean() : null);
});
router.get('/for-property/:idOrSlug', optionalAuth, byEntity(Property, 'property'));
router.get('/for-project/:idOrSlug', optionalAuth, byEntity(Project, 'project'));

module.exports = router;
