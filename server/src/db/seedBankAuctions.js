// Demo bank auction properties for a local database: two listed by the administrator
// and two by an official of each of three banks (eight in all). Like the rest of
// seed.js this is sample data for trying the module; the addresses and reference
// numbers are invented and the auction websites are example.org placeholders.
// Each listing goes in as approved and published, with a plan and a verified
// bank-official record where they apply, but no private documents are made up.
const { BankAuctionProperty, BankOfficialVerification, AdminVerificationLog } = require('../models/BankAuction');
const { UserSubscription } = require('../models/Subscription');
const { grantPlan } = require('../services/subscription');
const { applyDates } = require('../services/bankAuction/lifecycle');
const { dedupeKeyOf } = require('../services/bankAuction/input');
const { upsertBank, makeAuctionSlug } = require('../services/bankAuction/workflow');

const IMG = (id) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=1200&q=80`;
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const CHECKLIST = Object.fromEntries(['submitterIdentity', 'bankDetails', 'bankOfficialAuthorization', 'auctionReference', 'auctionNotice', 'auctionDates', 'reservePrice', 'emdAmount', 'propertyInformation', 'location', 'possession', 'supportingDocuments', 'officialUrl'].map((k) => [k, true]));

const OFFICIALS = [
  { name: 'Karthik Subramanian', email: 'sbi.official@demo.com', phone: '9840071001', bank: 'State Bank of India', branch: 'Adyar Branch, Chennai', designation: 'Chief Manager, Recovery', employee: 'SBI-CH-20418', platform: 'SBI e-Auction (IBAPI)' },
  { name: 'Meera Venkatesh', email: 'canara.official@demo.com', phone: '9840071002', bank: 'Canara Bank', branch: 'T. Nagar Branch, Chennai', designation: 'Senior Manager, Stressed Assets', employee: 'CAN-TN-11732', platform: 'Canara Bank e-Auction (MSTC)' },
  { name: 'Rajesh Annamalai', email: 'indianbank.official@demo.com', phone: '9840071003', bank: 'Indian Bank', branch: 'Coimbatore Main Branch', designation: 'Assistant General Manager', employee: 'IB-CBE-30955', platform: 'Indian Bank e-Auction (IBAPI)' },
];

// two listings per submitter; `by` is an index into OFFICIALS, or 'admin'
const LISTINGS = [
  { by: 'admin', ref: 'RNI/ADM/2026/001', title: 'Three bedroom apartment, Velachery', category: 'RESIDENTIAL', type: 'Apartment', city: 'Chennai', district: 'Chennai', locality: 'Velachery', pincode: '600042', address: 'Flat 4B, Lakeview Apartments, Velachery Main Road', bank: 'Indian Overseas Bank', start: 21, reserve: 6800000, emd: 680000, area: 1280, unit: 'sqft', beds: 3, baths: 2, img: '1545324418-cc1a3fa10c00', possession: 'PHYSICAL' },
  { by: 'admin', ref: 'RNI/ADM/2026/002', title: 'Commercial shop, Gandhipuram', category: 'COMMERCIAL', type: 'Shop', city: 'Coimbatore', district: 'Coimbatore', locality: 'Gandhipuram', pincode: '641012', address: 'Shop 12, Cross Cut Road, Gandhipuram', bank: 'Union Bank of India', start: 45, reserve: 9200000, emd: 920000, area: 640, unit: 'sqft', img: '1497366216548-37526070297c', possession: 'SYMBOLIC' },
  { by: 0, ref: 'SBI/CHN/ARC/2026/0412', title: 'Independent villa, Besant Nagar', category: 'RESIDENTIAL', type: 'Villa', city: 'Chennai', district: 'Chennai', locality: 'Besant Nagar', pincode: '600090', address: '27, 5th Avenue, Besant Nagar', start: 10, reserve: 18500000, emd: 1850000, area: 2400, unit: 'sqft', beds: 4, baths: 4, img: '1568605114967-8130f3a36994', possession: 'PHYSICAL' },
  { by: 0, ref: 'SBI/CHN/ARC/2026/0455', title: 'Residential plot, Sholinganallur', category: 'LAND', type: 'Residential plot', city: 'Chennai', district: 'Chengalpattu', locality: 'Sholinganallur', pincode: '600119', address: 'Survey 88/2, Sholinganallur village', start: 35, reserve: 7400000, emd: 740000, area: 2400, unit: 'sqft', img: '1500382017468-9049fed747ef', possession: 'SYMBOLIC' },
  { by: 1, ref: 'CAN/TNG/SARFAESI/2026/118', title: 'Two bedroom flat, Anna Nagar', category: 'RESIDENTIAL', type: 'Apartment', city: 'Chennai', district: 'Chennai', locality: 'Anna Nagar', pincode: '600040', address: 'Flat 2A, Shanthi Towers, 3rd Main Road, Anna Nagar', start: 7, reserve: 8900000, emd: 890000, area: 980, unit: 'sqft', beds: 2, baths: 2, img: '1512917774080-9991f1c4c750', possession: 'PHYSICAL' },
  { by: 1, ref: 'CAN/TNG/SARFAESI/2026/131', title: 'Industrial shed, Ambattur', category: 'INDUSTRIAL', type: 'Factory / shed', city: 'Chennai', district: 'Tiruvallur', locality: 'Ambattur Industrial Estate', pincode: '600058', address: 'Plot 41, 3rd Cross Road, Ambattur Industrial Estate', start: 60, reserve: 24500000, emd: 2450000, area: 5200, unit: 'sqft', img: '1565793298595-6a879b1d9492', possession: 'SYMBOLIC' },
  { by: 2, ref: 'IB/CBE/RAV/2026/077', title: 'Apartment, Saibaba Colony', category: 'RESIDENTIAL', type: 'Apartment', city: 'Coimbatore', district: 'Coimbatore', locality: 'Saibaba Colony', pincode: '641011', address: 'Flat 6C, Green Park Residency, Saibaba Colony', start: -1, end: 3, reserve: 5600000, emd: 560000, area: 1050, unit: 'sqft', beds: 2, baths: 2, img: '1522708323590-d24dbb6b0267', possession: 'PHYSICAL' },
  { by: 2, ref: 'IB/CBE/RAV/2026/092', title: 'Agricultural land, Pollachi', category: 'AGRICULTURAL', type: 'Agricultural land', city: 'Pollachi', district: 'Coimbatore', locality: 'Kinathukadavu Road', pincode: '642001', address: 'Survey 214/3B, Kinathukadavu Road, Pollachi', start: 28, reserve: 11200000, emd: 1120000, area: 3.5, unit: 'acre', img: '1500937386664-56d1dfef3854', possession: 'SYMBOLIC' },
];

async function seedBankAuctions({ User, hash, admin, plan }) {
  // safe to run again, and on a database that already has data: only what is missing is created
  const officials = [];
  for (const o of OFFICIALS) {
    let user = await User.findOne({ email: o.email });
    if (!user) user = await User.create({ name: o.name, email: o.email, phone: o.phone, passwordHash: hash, role: 'owner', companyName: o.bank, city: 'Chennai', status: 'active', approvalStatus: 'approved' });
    if (!(await UserSubscription.exists({ user: user._id, status: 'ACTIVE' }))) await grantPlan({ userId: user._id, plan, grantedBy: admin._id, note: 'Demo data' });
    officials.push(user);
  }

  let count = 0;
  for (const spec of LISTINGS) {
    if (await BankAuctionProperty.exists({ 'auction.referenceNumber': spec.ref })) continue;
    const isAdmin = spec.by === 'admin';
    const o = isAdmin ? null : OFFICIALS[spec.by];
    const user = isAdmin ? admin : officials[spec.by];
    const bankName = isAdmin ? spec.bank : o.bank;
    const listing = new BankAuctionProperty({
      submittedBy: user._id,
      submitter: isAdmin
        ? { type: 'AGENT', contactName: admin.name, mobileNumber: admin.phone, email: admin.email, companyName: 'RNI Real Estate (administrator listing)' }
        : { type: 'BANK_OFFICIAL', contactName: o.name, mobileNumber: o.phone, email: o.email, companyName: o.bank, designation: o.designation, officialEmail: o.email, officialMobile: o.phone, employeeId: o.employee },
      bank: { name: bankName, branchName: isAdmin ? `${spec.city} branch` : o.branch, securedCreditor: bankName },
      auction: {
        referenceNumber: spec.ref, noticeDate: day(spec.start - 20), type: 'E_AUCTION', platform: isAdmin ? 'Bank e-auction portal' : o.platform,
        url: `https://auctions.example.org/lot/${spec.ref.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}`,
        startDate: day(spec.start), endDate: day(spec.end ?? spec.start), time: '11:00',
        inspectionStart: day(spec.start - 7), inspectionEnd: day(spec.start - 2),
        emdDeadline: day(spec.start - 1),
      },
      property: {
        title: spec.title, category: spec.category, type: spec.type,
        description: `${spec.title}, offered by ${bankName} under its recovery process. Sample listing: read the official auction notice for the full terms, the exact extent and the bidding rules.`,
        images: [IMG(spec.img)], state: 'Tamil Nadu', district: spec.district, city: spec.city, locality: spec.locality, fullAddress: spec.address, pincode: spec.pincode,
        landArea: spec.area, landAreaUnit: spec.unit, ...(spec.beds ? { bedrooms: spec.beds, bathrooms: spec.baths } : {}),
      },
      financial: { reservePrice: spec.reserve, emdAmount: spec.emd, emdPercentage: 10, incrementalBidAmount: Math.round(spec.reserve / 100) },
      legal: { possessionStatus: spec.possession, pendingLitigation: 'NO', titleDocumentAvailability: 'YES' },
      verificationStatus: 'APPROVED', publicationStatus: 'PUBLISHED', auctionStatus: 'UPCOMING',
      checklist: CHECKLIST, reviewedBy: admin._id, reviewedAt: new Date(), publishedAt: new Date(), submittedAt: new Date(),
      verificationNotes: 'Demo data', approvedVersion: 1,
    });
    listing.bank.bank = await upsertBank(bankName);
    listing.dedupeKey = dedupeKeyOf(listing);
    applyDates(listing);
    listing.slug = await makeAuctionSlug(listing);
    if (!isAdmin) {
      const rec = await BankOfficialVerification.create({
        user: user._id, listing: listing._id, bankName: o.bank, branchName: o.branch, designation: o.designation,
        officialEmail: o.email, officialMobile: o.phone, employeeId: o.employee, status: 'VERIFIED', verifiedBy: admin._id, verifiedAt: new Date(), note: 'Demo data',
      });
      listing.submitter.bankOfficialVerification = rec._id;
    }
    await listing.save();
    await AdminVerificationLog.create({ listing: listing._id, actor: admin._id, actorRole: 'admin', action: 'approve', fromStatus: 'PENDING', toStatus: 'APPROVED', note: 'Demo data' });
    count += 1;
  }
  return { count, officials: officials.length };
}

module.exports = { seedBankAuctions, OFFICIALS };
