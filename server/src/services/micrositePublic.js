// Shapes a microsite for the public (or an authorised preview). Only what the
// page needs goes out: no creator, revision or publication internals — and,
// when the listing's contact details are withheld, no way round that through
// a button or link the lister typed.
const { hideOwnerContact } = require('./listingAccess');

const CONTACT_LINK = /^\s*(tel:|mailto:|sms:|whatsapp:|https?:\/\/(www\.)?(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com)\b)/i;

/** A copy of `value` with every phone, mail and WhatsApp link blanked. */
function withoutContactLinks(value) {
  if (typeof value === 'string') return CONTACT_LINK.test(value) ? '' : value;
  if (Array.isArray(value)) return value.map(withoutContactLinks);
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withoutContactLinks(v)]));
  }
  return value;
}

// a typed number or address is contact detail too, link or not
const withoutContacts = ({ phone, email, ...rest } = {}) => rest;

function publicPage({ microsite, content, sections, property, draft }) {
  const open = draft || property.contact_allowed;
  const clean = (v) => (open ? v : withoutContactLinks(v));
  if (!open) hideOwnerContact(property);
  return {
    microsite: {
      id: String(microsite._id),
      slug: microsite.slug,
      status: microsite.status,
      templateId: microsite.templateId,
      property: microsite.property ? String(microsite.property) : null,
      project: microsite.project ? String(microsite.project) : null,
      publishedAt: microsite.publishedAt || null,
      theme: content.theme,
      navbar: clean(content.navbar),
    },
    sections: sections.map((s) => ({
      id: String(s._id),
      sectionType: s.sectionType,
      sectionOrder: s.sectionOrder,
      isVisible: s.isVisible,
      sectionData: clean(!open && s.sectionType === 'footer' ? withoutContacts(s.sectionData) : s.sectionData || {}),
      settings: clean(s.settings || {}),
    })),
    property,
  };
}

module.exports = { publicPage, withoutContactLinks };
