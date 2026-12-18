// Turns a listing into the plain facts a video may state. Two adapters, one
// shape. Nothing is invented: a fact that is missing stays missing, and the
// scene builder leaves that line out. An auction's reserve price is never
// called a price.
const crypto = require('crypto');
const mongoose = require('mongoose');
const Property = require('../../models/Property');
const PropertyImage = require('../../models/PropertyImage');
const { BankAuctionProperty } = require('../../models/BankAuction');
const { uploadedName } = require('./media');

const MAX_IMAGES = 12;
const NOT_PHOTO = new Set(['floor-plan', 'layout-plan', 'panorama']);

const uniq = (list) => [...new Set(list.filter(Boolean))];
const photos = (list) => uniq(list).filter((u) => uploadedName(u)); // only pictures uploaded to this site
const place = (...parts) => uniq(parts.map((p) => String(p || '').trim())).join(', ');
const hash = (o) => crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex').slice(0, 32);
// approval and publication are not things a video states: a change there does not make it out of date
const factsHash = (f) => hash({ ...f, images: undefined, listingStatus: undefined, publishable: undefined });

/** Property facts, or null when it does not exist or is not this person's. */
async function propertyFacts(id, user) {
  if (!mongoose.isValidObjectId(id)) return null;
  const p = await Property.findOne({ _id: id, user: user._id }).lean();
  if (!p) return null;
  const rows = await PropertyImage.find({ property: p._id }).sort({ sortOrder: 1 }).lean();
  const images = photos([p.coverImage, ...(p.images || []).map((i) => i.url), ...rows.filter((r) => !NOT_PHOTO.has(r.category)).map((r) => r.url)]).slice(0, MAX_IMAGES);
  const facts = {
    kind: 'property', id: String(p._id), reference: `RNI-P-${String(p._id).slice(-6).toUpperCase()}`,
    title: p.title, purpose: p.purpose, propertyType: p.propertyType, bhk: p.bhk ?? null, bathrooms: p.bathrooms ?? null,
    furnishing: p.furnishing || null, facing: p.facing || null,
    area: p.builtUpArea || p.carpetArea || null, areaUnit: p.areaUnit,
    plotArea: ['plot', 'farmhouse'].includes(p.propertyType) ? (p.builtUpArea || null) : null,
    price: p.price, negotiable: !!p.priceNegotiable,
    locality: p.locality, city: p.city, state: p.state || null, location: place(p.locality, p.city, p.state),
    coordinates: p.latitude != null && p.longitude != null ? { lat: p.latitude, lng: p.longitude } : null,
    amenities: (p.amenities || []).slice(0, 12), description: p.description || '',
    images, listingStatus: p.status,
    publishable: p.status === 'active',
  };
  facts.hash = factsHash(facts);
  return facts;
}

/** Bank auction facts, or null. Only the person who submitted it (or an administrator) gets them. */
async function auctionFacts(id, user) {
  if (!mongoose.isValidObjectId(id)) return null;
  const filter = user.role === 'admin' ? { _id: id } : { _id: id, submittedBy: user._id };
  const a = await BankAuctionProperty.findOne(filter).lean();
  if (!a) return null;
  const pr = a.property || {}; const au = a.auction || {}; const fi = a.financial || {}; const bk = a.bank || {};
  const images = photos(pr.images || []).slice(0, MAX_IMAGES);
  const facts = {
    kind: 'bankAuction', id: String(a._id), reference: au.referenceNumber || `RNI-BA-${String(a._id).slice(-6).toUpperCase()}`,
    title: pr.title, propertyType: 'auction', category: pr.category, subtype: pr.type || null,
    bank: bk.name || null, branch: bk.branchName || null, notice: au.referenceNumber || null, officialUrl: au.url || null, platform: au.platform || null,
    reservePrice: fi.reservePrice ?? null, emd: fi.emdAmount ?? null,
    auctionAt: au.startAt || au.startDate || null, auctionEndAt: au.endAt || au.endDate || null,
    possession: a.legal?.possessionStatus && a.legal.possessionStatus !== 'NOT_SPECIFIED' ? a.legal.possessionStatus : null,
    area: pr.landArea || pr.builtUpArea || null, areaUnit: pr.landAreaUnit || 'sqft', bhk: pr.bedrooms ?? null,
    locality: pr.locality || null, city: pr.city || pr.district || null, state: pr.state || null,
    location: place(pr.locality, pr.city || pr.district, pr.state),
    coordinates: pr.latitude != null && pr.longitude != null ? { lat: pr.latitude, lng: pr.longitude } : null,
    amenities: (pr.additionalFeatures || []).slice(0, 12), description: pr.description || '',
    images, listingStatus: `${a.verificationStatus}/${a.publicationStatus}`,
    publishable: a.verificationStatus === 'APPROVED' && a.publicationStatus === 'PUBLISHED',
  };
  facts.hash = factsHash(facts);
  return facts;
}

const factsFor = (kind, id, user) => (kind === 'bankAuction' ? auctionFacts(id, user) : kind === 'property' ? propertyFacts(id, user) : Promise.resolve(null));

/** The picker: a person's own listings, each with the few facts the list shows. */
async function listMine(user, { q = '', kind, limit = 30 } = {}) {
  const rx = q ? new RegExp(String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 60), 'i') : null;
  const out = [];
  if (!kind || kind === 'property') {
    const f = { user: user._id }; if (rx) f.$or = [{ title: rx }, { locality: rx }, { city: rx }];
    for (const p of await Property.find(f).sort({ createdAt: -1 }).limit(limit).select('title propertyType locality city price purpose status coverImage').lean()) {
      out.push({ kind: 'property', id: String(p._id), reference: `RNI-P-${String(p._id).slice(-6).toUpperCase()}`, title: p.title, type: p.propertyType, purpose: p.purpose, location: place(p.locality, p.city), amount: p.price, amountLabel: 'Price', status: p.status, thumb: p.coverImage || null });
    }
  }
  if (!kind || kind === 'bankAuction') {
    const f = { submittedBy: user._id }; if (rx) f.$or = [{ 'property.title': rx }, { 'property.city': rx }, { 'property.locality': rx }, { 'bank.name': rx }];
    for (const a of await BankAuctionProperty.find(f).sort({ createdAt: -1 }).limit(limit).select('property bank auction financial verificationStatus publicationStatus').lean()) {
      out.push({ kind: 'bankAuction', id: String(a._id), reference: a.auction?.referenceNumber || `RNI-BA-${String(a._id).slice(-6).toUpperCase()}`, title: a.property?.title, type: 'auction', location: place(a.property?.locality, a.property?.city || a.property?.district), amount: a.financial?.reservePrice ?? null, amountLabel: 'Reserve price', status: `${a.verificationStatus}`, thumb: a.property?.images?.[0] || null });
    }
  }
  return out;
}

module.exports = { factsFor, listMine, propertyFacts, auctionFacts, MAX_IMAGES };
