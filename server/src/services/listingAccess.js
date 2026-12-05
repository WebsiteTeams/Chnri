// When an advertiser's phone number and email may be given out for a property.
// Every public route that shows a listing's contact details asks here.
//
// Public means approved AND open for enquiries (status 'active') AND the
// advertiser's account not suspended. The advertiser and the staff in charge
// of them can still see their own listing in full.

const contactAllowed = (property, owner) => !!property && property.status === 'active' && owner?.status !== 'suspended';

function hideOwnerContact(shaped) {
  delete shaped.owner_phone;
  delete shaped.owner_email;
  return shaped;
}

/** A published plot map without the lister's, or any unit's, contact details. */
function hideMapContact(view) {
  const bare = (unit) => ({ ...unit, contactName: '', contactPhone: '' });
  return {
    ...view,
    project: { ...view.project, contactPhone: '', contactEmail: '' },
    floors: (view.floors || []).map((f) => ({ ...f, flats: (f.flats || []).map(bare) })),
    properties: (view.properties || []).map(bare),
  };
}

module.exports = { contactAllowed, hideOwnerContact, hideMapContact };
