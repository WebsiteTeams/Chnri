// Building blocks for the bank auction tests: people with a plan, listings in
// every state, and the checks an administrator ticks. Everything goes through
// the real API, so each test starts from real records with identifiable names.
import { expect } from '@playwright/test';
import { Api, anonymous, asRole, fixtures, json } from './api';
import { registerFresh, approve } from './fresh';
import { qa } from './page';

export const PDF = Buffer.from('%PDF-1.4\n% a test notice, not a real one\n1 0 obj <<>> endobj\n');
export const CHECKLIST = Object.fromEntries(['submitterIdentity', 'bankDetails', 'bankOfficialAuthorization', 'auctionReference', 'auctionNotice', 'auctionDates', 'reservePrice', 'emdAmount', 'propertyInformation', 'location', 'possession', 'supportingDocuments', 'officialUrl'].map((k) => [k, true]));

let n = 0;
const iso = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
export const inDays = iso;

export function auctionBody(over: Record<string, any> = {}) {
  n += 1;
  const tag = `${Date.now().toString(36)}${n}`;
  const base: Record<string, any> = {
    submitter: { type: 'PROPERTY_OWNER', contactName: 'QA Submitter', mobileNumber: '9876500001', email: 'qa.submitter@qa.test' },
    bank: { name: `QA Bank ${tag}`, branchName: 'QA Branch', branchAddress: '1 Bank Street', securedCreditor: 'QA Bank', contactDetails: 'private-bank-contact@qa.test' },
    auction: { referenceNumber: `QA/${tag}`, noticeDate: iso(-5), type: 'E_AUCTION', platform: 'Official e-auction portal', url: 'https://auction.example.org/lot/1', startDate: iso(30), time: '11:00', emdDeadline: iso(28), bidDeadline: iso(29), inspectionContact: 'QA Inspector 9000000000' },
    property: { title: `QA auction flat ${tag}`, category: 'RESIDENTIAL', type: 'Apartment', description: 'A flat made by the browser tests.', state: 'Tamil Nadu', district: 'Chennai', city: 'Chennai', locality: 'Adyar', fullAddress: '12 Main Road, Adyar', pincode: '600020', images: ['https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=900&q=80', 'https://images.unsplash.com/photo-1512918728675-ed5a9ecdebfd?auto=format&fit=crop&w=900&q=80'], bedrooms: 2, bathrooms: 2, builtUpArea: 1100 },
    financial: { reservePrice: 5000000, emdAmount: 500000 },
    legal: { possessionStatus: 'SYMBOLIC', borrowerName: 'Private Borrower', guarantorName: 'Private Guarantor', caseReferenceNumber: 'CASE-QA-1', pendingLitigation: 'UNKNOWN' },
  };
  for (const k of Object.keys(over)) base[k] = { ...(base[k] || {}), ...over[k] };
  return base;
}

export interface Submitter { id: string; email: string; name: string; token: string; api: Api }

/** A new approved account that holds the test plan. */
export async function newSubmitter(role: 'owner' | 'agent' | 'builder' | 'service' = 'owner', label = 'submitter'): Promise<Submitter> {
  const u = await registerFresh(role, label);
  const admin = await asRole('admin');
  await approve(admin, u.id);
  const grant = await admin.post('/admin/subscriptions', { userId: u.id, planId: fixtures().planId });
  expect(grant.status(), await grant.text()).toBe(201);
  return u;
}

export const upload = (api: Api, id: string, kind: string, name = `${kind.toLowerCase()}.pdf`) =>
  api.post(`/bank-auctions/${id}/documents`, undefined, { multipart: { kind, file: { name, mimeType: 'application/pdf', buffer: PDF } } });

/** A draft with every required document. */
export async function readyListing(sub: Submitter, over: Record<string, any> = {}, extraKinds: string[] = []) {
  const made = await sub.api.post('/bank-auctions', auctionBody(over));
  expect(made.status(), await made.text()).toBe(201);
  const id = (await json(made)).data.id as string;
  for (const kind of ['AUCTION_NOTICE', 'SALE_NOTICE', ...extraKinds]) expect((await upload(sub.api, id, kind)).status()).toBe(201);
  return id;
}

export async function submittedListing(sub: Submitter, over: Record<string, any> = {}, extraKinds: string[] = []) {
  const id = await readyListing(sub, over, extraKinds);
  const res = await sub.api.post(`/bank-auctions/${id}/submit`, {});
  expect(res.status(), await res.text()).toBe(200);
  return id;
}

export async function approveListing(id: string, body: Record<string, any> = {}) {
  const admin = await asRole('admin');
  const res = await admin.post(`/admin/bank-auctions/${id}/approve`, { checklist: CHECKLIST, ...body });
  expect(res.status(), await res.text()).toBe(200);
  return (await json(res)).data as { slug: string };
}

/** A listing that is approved and on the public site. */
export async function publishedListing(sub?: Submitter, over: Record<string, any> = {}, body: Record<string, any> = {}) {
  const owner = sub || await newSubmitter();
  const id = await submittedListing(owner, over);
  const { slug } = await approveListing(id, body);
  return { id, slug, owner, title: (auctionBodyTitle(over)) };
}
/** A listing a bank official submitted, an administrator verified, and approved: the only kind that offers the bank's own website. */
export async function officialPublishedListing(over: Record<string, any> = {}) {
  const sub = await newSubmitter('owner', 'bank-official');
  const merged = { ...over, submitter: { type: 'BANK_OFFICIAL', designation: 'Branch Manager', officialEmail: 'manager@bank.example', officialMobile: '9876543210', ...(over.submitter || {}) } };
  const id = await submittedListing(sub, merged, ['AUTHORIZATION_LETTER']);
  const admin = await asRole('admin');
  const verified = await admin.post(`/admin/bank-auctions/${id}/verify-bank-official`, { decision: 'VERIFIED', note: 'Checked by the browser tests' });
  expect(verified.status(), await verified.text()).toBe(200);
  const { slug } = await approveListing(id);
  return { id, slug, owner: sub };
}

const auctionBodyTitle = (over: Record<string, any>) => over.property?.title as string | undefined;

export const publicGet = async (path: string) => (await anonymous()).get(`/public/bank-auctions${path}`);
export { qa };
