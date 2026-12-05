// Who may do what in rental management: the one place that answers it.
//
// A person's standing comes from the organization, not from their portal role:
// its owner, or an accepted member with a staff role, limited to the properties
// assigned to them. The platform admin can reach every organization. Anyone
// else is told the organization or property does not exist.
const { Organization, OrganizationMember, RentalProperty, RentalActivity } = require('../../models/rental');
const { HttpError } = require('../../utils/helpers');
const { writeAudit } = require('../audit');

const OWNER_ONLY = ['org.manage', 'members.manage', 'property.create', 'property.archive'];
const ENQUIRIES = ['lead.view', 'lead.manage', 'booking.view', 'booking.manage'];
const TENANTS = ['tenant.view', 'tenant.manage'];
const ROLE_PERMISSIONS = {
  manager: ['property.edit', 'structure.edit', 'bed.status', 'bed.maintenance', 'pricing.view', 'activity.view', ...ENQUIRIES, ...TENANTS, 'tenant.documents', 'tenant.verify'],
  warden: ['bed.status', 'bed.maintenance', 'booking.view', ...TENANTS],
  accountant: ['pricing.view', 'activity.view', 'booking.view', 'tenant.view'],
  receptionist: ['pricing.view', ...ENQUIRIES, ...TENANTS, 'tenant.documents'],
  maintenance: ['bed.maintenance'],
  security: [],
};
// every role may view the properties it is assigned to
const EVERYTHING = [...new Set([...OWNER_ONLY, ...Object.values(ROLE_PERMISSIONS).flat()])];

const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));
const missing = (what) => new HttpError(404, `${what} not found`);

function context(user, organization, role, member) {
  const full = role === 'owner' || role === 'admin';
  const permissions = full ? EVERYTHING : ROLE_PERMISSIONS[role] || [];
  const every = full || member.allProperties;
  const assigned = every ? [] : member.properties.map(String);
  return {
    user,
    organization,
    role,
    permissions,
    allProperties: every,
    can: (permission) => permissions.includes(permission),
    assert(permission) {
      if (!permissions.includes(permission)) throw new HttpError(403, 'Your role does not allow this');
    },
    mayReach: (propertyId) => every || assigned.includes(String(propertyId)),
    /** Mongo filter for the properties of this organization the person may see. */
    scope: (field = '_id') => ({ organization: organization._id, ...(every ? {} : { [field]: { $in: assigned } }) }),
  };
}

async function standing(user, organization) {
  if (String(organization.owner) === String(user._id)) return context(user, organization, 'owner');
  if (user.role === 'admin') return context(user, organization, 'admin');
  const member = await OrganizationMember.findOne({ organization: organization._id, user: user._id, status: 'active' }).lean();
  return member ? context(user, organization, member.role, member) : null;
}

async function organizationContext(user, organizationId) {
  const organization = isId(organizationId) ? await Organization.findById(organizationId).lean() : null;
  const ctx = organization && await standing(user, organization);
  if (!ctx) throw missing('Organization');
  if (organization.status === 'suspended' && ctx.role !== 'admin') {
    throw new HttpError(403, 'This organization is suspended. Contact RNI support.');
  }
  return ctx;
}

async function propertyContext(user, propertyId) {
  const property = isId(propertyId) ? await RentalProperty.findById(propertyId) : null;
  if (!property) throw missing('Property');
  const ctx = await organizationContext(user, property.organization).catch((e) => { throw e.status === 404 ? missing('Property') : e; });
  if (!ctx.mayReach(property._id)) throw missing('Property');
  return { ctx, property };
}

/** The organization's own history; a platform admin acting inside it is also
 *  written to the platform audit log. */
async function log(req, ctx, { property, tenant, action, summary, changes }) {
  await RentalActivity.create({
    organization: ctx.organization._id, property, tenant, actor: req.user._id, action,
    summary: String(summary).slice(0, 300), changes: changes?.length ? changes : undefined,
  });
  if (ctx.role === 'admin') {
    // the summary may name tenants or enquirers, who platform employees must not see
    await writeAudit(req, { targetUser: ctx.organization.owner, action: `rental_${action}`.slice(0, 80), reason: `Rental organization "${ctx.organization.name}": ${action.replace(/_/g, ' ')}` });
  }
}

module.exports = { ROLE_PERMISSIONS, EVERYTHING, standing, organizationContext, propertyContext, log };
