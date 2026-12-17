// Every role the application has, taken from server/src/models/User.js (portal
// roles) and server/src/models/rental.js (rental team roles), plus the
// signed-out visitor. Accounts are the demo data from server/src/db/seed.js and
// the QA accounts from setup/qa-accounts.mjs. Nothing here is a real person.
import path from 'node:path';
import { AUTH_DIR } from './env';

export const PASSWORD = 'Test@123';
// accounts the tests register themselves must meet the password policy (12+ characters, not common)
export const FRESH_PASSWORD = 'Orchid&Lantern77';
export const STAFF_PASSWORD = 'Staff@12345678';

export type RoleKey =
  | 'public' | 'buyer' | 'owner' | 'agent' | 'builder' | 'service' | 'admin' | 'employee'
  | 'rental-owner' | 'rental-manager' | 'rental-warden' | 'rental-accountant' | 'rental-receptionist' | 'rental-maintenance' | 'rental-security';

export interface RoleInfo {
  key: RoleKey;
  label: string;
  kind: 'public' | 'portal' | 'rental';
  email?: string;
  password?: string;
  /** where the person is sent after signing in */
  home: string;
  /** the dashboard shell */
  dashboard: string;
  /** file the role's report is written to */
  report: string;
  summary: string;
}

const rental = (r: string, summary: string): RoleInfo => ({
  key: `rental-${r}` as RoleKey, label: `Rental ${r[0].toUpperCase()}${r.slice(1)}`, kind: 'rental',
  email: `rental.${r}@qa.test`, home: '/', dashboard: '/rentals',
  report: `ROLE_RENTAL_${r.toUpperCase()}_REPORT.md`, summary,
});

export const ROLES: Record<RoleKey, RoleInfo> = {
  public: { key: 'public', label: 'Public visitor (not signed in)', kind: 'public', home: '/', dashboard: '/', report: 'PUBLIC_USER_REPORT.md', summary: 'Anyone without an account: browsing, searching, enquiring, registering.' },
  buyer: { key: 'buyer', label: 'Buyer', kind: 'portal', email: 'buyer@qa.test', home: '/', dashboard: '/account/enquiries', report: 'ROLE_BUYER_REPORT.md', summary: 'Browses, shortlists and enquires. Has no dashboard shell; uses /account pages.' },
  owner: { key: 'owner', label: 'Owner', kind: 'portal', email: 'owner@demo.com', home: '/dashboard', dashboard: '/dashboard', report: 'ROLE_OWNER_REPORT.md', summary: 'Lists own properties, microsites and leads.' },
  agent: { key: 'agent', label: 'Agent', kind: 'portal', email: 'agent@demo.com', home: '/dashboard', dashboard: '/dashboard', report: 'ROLE_AGENT_REPORT.md', summary: 'Lists properties for clients; has a KYC and RERA verification page.' },
  builder: { key: 'builder', label: 'Builder', kind: 'portal', email: 'builder@demo.com', home: '/dashboard', dashboard: '/dashboard', report: 'ROLE_BUILDER_REPORT.md', summary: 'Posts projects and properties; has a company verification page.' },
  service: { key: 'service', label: 'Service Provider', kind: 'portal', email: 'service@demo.com', home: '/dashboard', dashboard: '/dashboard', report: 'ROLE_SERVICE_PROVIDER_REPORT.md', summary: 'Lists services, publishes a service microsite, receives enquiries.' },
  admin: { key: 'admin', label: 'Admin (super admin)', kind: 'portal', email: 'admin@demo.com', home: '/dashboard', dashboard: '/dashboard/admin', report: 'ROLE_ADMIN_REPORT.md', summary: 'Full access: users, employees, every listing, verification, home page, audit log.' },
  employee: { key: 'employee', label: 'Employee (staff)', kind: 'portal', email: 'staff@qa.test', password: STAFF_PASSWORD, home: '/staff', dashboard: '/staff', report: 'ROLE_EMPLOYEE_REPORT.md', summary: 'Reviews only the users assigned to them, from the Staff Portal.' },
  'rental-owner': { key: 'rental-owner', label: 'Rental Owner', kind: 'rental', email: 'rental.owner@qa.test', home: '/dashboard', dashboard: '/rentals', report: 'ROLE_RENTAL_OWNER_REPORT.md', summary: 'Owner of a rental organization: full rental management, team and settings.' },
  'rental-manager': rental('manager', 'Edits properties and structure; enquiries, bookings, tenants, verification.'),
  'rental-warden': rental('warden', 'Bed status and maintenance; views bookings; manages tenants.'),
  'rental-accountant': rental('accountant', 'Views pricing, activity, bookings and tenants.'),
  'rental-receptionist': rental('receptionist', 'Enquiries, bookings, tenants and tenant documents.'),
  'rental-maintenance': rental('maintenance', 'Bed maintenance only.'),
  'rental-security': rental('security', 'Views assigned properties only; no other permission.'),
};

export const ROLE_KEYS = Object.keys(ROLES) as RoleKey[];
export const LOGIN_ROLES = ROLE_KEYS.filter((k) => k !== 'public');
export const authFile = (role: RoleKey) => path.join(AUTH_DIR, `${role}.json`);

/** Extra accounts used by security and edge-case tests. */
export const QA = {
  owner2: { email: 'owner2@qa.test', password: PASSWORD },
  rentalOwner2: { email: 'rental.owner2@qa.test', password: PASSWORD },
  pendingOwner: { email: 'pending.owner@qa.test', password: PASSWORD },
  rejectedAgent: { email: 'rejected.agent@qa.test', password: PASSWORD },
  suspendedOwner: { email: 'suspended.owner@qa.test', password: PASSWORD },
  throttle: { email: 'throttle@qa.test', password: PASSWORD },
  outsider: { email: 'outsider@qa.test', password: PASSWORD },
  staffNone: { email: 'staff.none@qa.test', password: STAFF_PASSWORD },
  staffTemp: { email: 'staff.temp@qa.test', password: STAFF_PASSWORD },
  serviceLegal: { email: 'legal@demo.com', password: PASSWORD },
  builder2: { email: 'anandha.builder@demo.com', password: PASSWORD },
  owner3: { email: 'lakshmi.owner@demo.com', password: PASSWORD },
};
