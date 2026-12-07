// The QA accounts added to the test database on top of the demo data. Every
// one lives on the reserved domain qa.test, so none can be a real person.
export const QA_PASSWORD = 'Test@123';
export const STAFF_PASSWORD = 'Staff@12345678';

const base = { approvalStatus: 'approved', status: 'active' };
export const QA_ACCOUNTS = [
  { key: 'buyer', name: 'QA Buyer', email: 'buyer@qa.test', role: 'buyer' },
  { key: 'owner2', name: 'QA Second Owner', email: 'owner2@qa.test', role: 'owner' },
  { key: 'rentalOwner', name: 'QA Rental Owner', email: 'rental.owner@qa.test', role: 'owner' },
  { key: 'rentalOwner2', name: 'QA Other Rental Owner', email: 'rental.owner2@qa.test', role: 'owner' },
  { key: 'pendingOwner', name: 'QA Pending Owner', email: 'pending.owner@qa.test', role: 'owner', approvalStatus: 'pending' },
  { key: 'rejectedAgent', name: 'QA Rejected Agent', email: 'rejected.agent@qa.test', role: 'agent', approvalStatus: 'rejected' },
  { key: 'suspendedOwner', name: 'QA Suspended Owner', email: 'suspended.owner@qa.test', role: 'owner', status: 'suspended' },
  { key: 'throttle', name: 'QA Throttle Target', email: 'throttle@qa.test', role: 'buyer' },
  { key: 'outsider', name: 'QA Outsider', email: 'outsider@qa.test', role: 'buyer' },
  // rental team members: ordinary accounts that accept an invitation
  ...['manager', 'warden', 'accountant', 'receptionist', 'maintenance', 'security'].map((r) => ({
    key: `rental-${r}`, name: `QA Rental ${r[0].toUpperCase()}${r.slice(1)}`, email: `rental.${r}@qa.test`, role: 'buyer',
  })),
  // employees: one in charge of whole owner and agent types, one with nobody, one on a temporary password
  { key: 'staff', name: 'QA Staff Member', email: 'staff@qa.test', role: 'employee', managedPortals: ['owner', 'agent'], password: STAFF_PASSWORD },
  { key: 'staffNone', name: 'QA Staff Unassigned', email: 'staff.none@qa.test', role: 'employee', managedPortals: [], password: STAFF_PASSWORD },
  { key: 'staffTemp', name: 'QA Staff Temporary', email: 'staff.temp@qa.test', role: 'employee', managedPortals: ['owner'], password: STAFF_PASSWORD,
    mustChangePassword: true, tempPasswordExpiresAt: new Date(Date.now() + 72 * 3600 * 1000) },
];

export async function ensureQaAccounts(require) {
  const mongoose = require('mongoose');
  await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.MONGODB_DB });
  if (mongoose.connection.name !== process.env.MONGODB_DB || !/rni_e2e/.test(mongoose.connection.name)) throw new Error('Wrong database');
  const User = require('./src/models/User');
  let phone = 7100000000;
  for (const a of QA_ACCOUNTS) {
    phone += 1;
    const { key, password, ...fields } = a; // eslint-disable-line no-unused-vars
    await User.create({ ...base, phone: String(phone), password: password || QA_PASSWORD, ...fields });
  }
  const count = await User.countDocuments({ email: /@qa\.test$/ });
  console.log(`  QA accounts: ${count}`);
  await mongoose.disconnect();
}
