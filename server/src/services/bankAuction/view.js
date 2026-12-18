// What each audience may see of a listing. Every shape is an allow-list written
// out by hand, so a field added to the model later is private until someone
// decides otherwise.
const id = (v) => (v ? String(v) : null);

const place = (p = {}) => ({ state: p.state || null, district: p.district || null, city: p.city || null, locality: p.locality || null, pincode: p.pincode || null });

/** A card on the public list. */
function publicCard(l) {
  const p = l.property || {}; const a = l.auction || {}; const f = l.financial || {};
  return {
    id: id(l._id), slug: l.slug, title: p.title, bankName: l.bank?.name || null, branchName: l.bank?.branchName || null,
    ...place(p), category: p.category || null, type: p.type || null,
    reservePrice: f.reservePrice ?? null, emdAmount: f.emdAmount ?? null,
    auctionStartAt: a.startAt || null, auctionDate: a.startDate || null, auctionStatus: l.auctionStatus,
    possessionStatus: l.legal?.possessionStatus || 'NOT_SPECIFIED', coverImage: p.images?.[0] || null, imageCount: p.images?.length || 0,
    auctionType: a.type || null, publishedAt: l.publishedAt || null,
  };
}

/** The public detail page. Submitter contact, bank contact, borrower, guarantor, case number and notes never appear. */
function publicDetail(l, publicDocs = []) {
  const p = l.property || {}; const a = l.auction || {}; const f = l.financial || {}; const g = l.legal || {};
  return {
    ...publicCard(l),
    auctionReferenceNumber: a.referenceNumber || null,
    description: p.description || null, images: p.images || [], fullAddress: p.fullAddress || null,
    latitude: p.latitude ?? null, longitude: p.longitude ?? null,
    landArea: p.landArea ?? null, landAreaUnit: p.landAreaUnit || null, builtUpArea: p.builtUpArea ?? null, buildingAge: p.buildingAge ?? null,
    bedrooms: p.bedrooms ?? null, bathrooms: p.bathrooms ?? null, parking: p.parking ?? null, additionalFeatures: p.additionalFeatures || [],
    securedCreditor: l.bank?.securedCreditor || null,
    financial: {
      reservePrice: f.reservePrice ?? null, emdAmount: f.emdAmount ?? null, emdPercentage: f.emdPercentage ?? null,
      incrementalBidAmount: f.incrementalBidAmount ?? null, propertyValuation: f.propertyValuation ?? null,
      inspectionCharges: f.inspectionCharges ?? null, otherCharges: f.otherCharges ?? null, outstandingDues: f.outstandingDues ?? null,
    },
    auction: {
      type: a.type || null, platform: a.platform || null, noticeDate: a.noticeDate || null, startDate: a.startDate || null, time: a.time || null,
      endDate: a.endDate || null, startAt: a.startAt || null, endAt: a.endAt || null,
      inspectionStart: a.inspectionStart || null, inspectionEnd: a.inspectionEnd || null,
      inspectionContact: a.inspectionContactPublic ? a.inspectionContact || null : null,
      emdDeadline: a.emdDeadline || null, bidDeadline: a.bidDeadline || null,
    },
    // the bank's own website is offered only on a listing a verified bank official submitted (an administrator
    // verifies the official before approval); on anyone else's listing visitors are sent to the enquiry form instead
    listedBy: l.submitter?.type || null,
    officialAuctionUrl: l.submitter?.type === 'BANK_OFFICIAL' ? a.url || null : null,
    legal: {
      possessionStatus: g.possessionStatus || 'NOT_SPECIFIED', encumbranceDetails: g.encumbranceDetails || null,
      pendingLitigation: g.pendingLitigation || 'NOT_DISCLOSED', litigationDetails: g.litigationDetails || null,
      occupancyStatus: g.occupancyStatus || null, titleDocumentAvailability: g.titleDocumentAvailability || 'NOT_DISCLOSED',
    },
    noticeDocuments: publicDocs.map((d) => ({ id: id(d._id), kind: d.kind, name: d.originalName, mimeType: d.mimeType })),
  };
}

/** A document as its submitter or a reviewer sees it: never the storage key or the encryption fields. */
const documentView = (d) => ({
  id: id(d._id), kind: d.kind, version: d.version, current: d.current, publicApproved: !!d.publicApproved,
  name: d.originalName, description: d.description || null, mimeType: d.mimeType, sizeBytes: d.sizeBytes, uploadedAt: d.createdAt,
});

const correctionView = (c) => ({ id: id(c._id), field: c.field || null, comment: c.comment, requestedAt: c.requestedAt, resolvedAt: c.resolvedAt || null });

/** The submitter's own view: everything they entered, plus where it stands. */
function ownerView(l, docs = []) {
  return {
    id: id(l._id), slug: l.slug,
    submitter: l.submitter, bank: { ...l.bank, bank: undefined }, auction: l.auction, property: l.property, financial: l.financial, legal: l.legal,
    verificationStatus: l.verificationStatus, publicationStatus: l.publicationStatus, auctionStatus: l.auctionStatus,
    verificationNotes: l.verificationNotes || null, rejectionReason: l.rejectionReason || null,
    correctionRequests: (l.correctionRequests || []).map(correctionView),
    reviewedAt: l.reviewedAt || null, publishedAt: l.publishedAt || null, suspendedAt: l.suspendedAt || null, suspensionReason: l.suspensionReason || null,
    submittedAt: l.submittedAt || null, createdAt: l.createdAt, updatedAt: l.updatedAt,
    bankOfficialStatus: l.bankOfficialStatus || null,
    documents: docs.map(documentView),
  };
}

/** The reviewer's view: the owner's, plus who is behind it and the review fields. */
function adminView(l, docs = [], extra = {}) {
  return {
    ...ownerView(l, docs),
    submittedBy: l.submittedBy && typeof l.submittedBy === 'object' ? { id: id(l.submittedBy._id), name: l.submittedBy.name, email: l.submittedBy.email, phone: l.submittedBy.phone, role: l.submittedBy.role } : { id: id(l.submittedBy) },
    checklist: l.checklist || null, duplicateAllowed: !!l.duplicateAllowed, dedupeKey: l.dedupeKey || null, views: l.views || 0,
    imported: l.importMeta?.batch ? {
      batchId: id(l.importMeta.batch), reference: l.importMeta.reference || null, row: l.importMeta.row ?? null,
      documentUrls: l.importMeta.documentUrls || [], imageFiles: l.importMeta.imageFiles || [], imageFilesDone: l.importMeta.imageFilesDone || [], notes: l.importMeta.notes || null, inspectionTime: l.importMeta.inspectionTime || null,
      contactPerson: l.importMeta.contactPerson || null, contactNumber: l.importMeta.contactNumber || null, contactEmail: l.importMeta.contactEmail || null,
    } : null,
    auctionStatusLocked: !!l.auctionStatusLocked, quota: l.quota || null, approvedVersion: l.approvedVersion || 0, reviewedBy: id(l.reviewedBy),
    ...extra,
  };
}

/** A row in a list for the owner or a reviewer. */
function summaryView(l) {
  const p = l.property || {};
  return {
    id: id(l._id), slug: l.slug, title: p.title || 'Untitled listing', bankName: l.bank?.name || null, city: p.city || null, state: p.state || null,
    imported: !!l.importMeta?.batch, importReference: l.importMeta?.reference || null,
    submitterType: l.submitter?.type || null, referenceNumber: l.auction?.referenceNumber || null, auctionDate: l.auction?.startDate || null,
    reservePrice: l.financial?.reservePrice ?? null, coverImage: p.images?.[0] || null,
    verificationStatus: l.verificationStatus, publicationStatus: l.publicationStatus, auctionStatus: l.auctionStatus,
    openCorrections: (l.correctionRequests || []).filter((c) => !c.resolvedAt).length,
    submittedAt: l.submittedAt || null, updatedAt: l.updatedAt, createdAt: l.createdAt,
  };
}

module.exports = { publicCard, publicDetail, ownerView, adminView, summaryView, documentView };
