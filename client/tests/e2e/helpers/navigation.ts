// The sidebar each role should see, written from client/src/components/dashboard/DashSidebar.jsx
// and client/src/staff/StaffLayout.jsx. The suite checks the real sidebar against these lists,
// both ways: a missing link and an extra link are both failures.
import type { RoleKey } from './accounts';

export interface NavItem {
  label: string;
  to: string;
  /** false when the link leaves the dashboard shell (a different layout) */
  shell?: boolean;
}

const OVERVIEW: NavItem = { label: 'Overview', to: '/dashboard' };
const TAIL: NavItem[] = [
  { label: 'Leads', to: '/dashboard/leads' },
  { label: 'Site Visits', to: '/dashboard/visits' },
  { label: 'Shortlist', to: '/dashboard/favorites' },
  { label: 'Rental Management', to: '/rentals', shell: false },
];
const PUBLIC_PROFILE: NavItem = { label: 'Public profile', to: '/profile/{id}', shell: false };
const ACCOUNT: NavItem = { label: 'Account', to: '/dashboard/profile' };
const PROPERTIES: NavItem[] = [
  { label: 'My Properties', to: '/dashboard/properties' },
  { label: 'Post Property', to: '/dashboard/property/new' },
  { label: 'Microsites', to: '/dashboard/microsites' },
];
const BANK_AUCTIONS: NavItem = { label: 'Bank Auctions', to: '/dashboard/bank-auctions' };
const PROJECTS: NavItem[] = [
  { label: 'My Projects', to: '/dashboard/projects' },
  { label: 'Add Project', to: '/dashboard/project/new' },
];

export const ADMIN_LINKS: NavItem[] = [
  { label: 'Admin Overview', to: '/dashboard/admin' },
  { label: 'Home Page', to: '/dashboard/admin/home-page' },
  { label: 'Bank Auctions', to: '/dashboard/admin/bank-auctions' },
  { label: 'Plans & Subscriptions', to: '/dashboard/admin/subscriptions' },
  { label: 'Employees', to: '/dashboard/admin/employees' },
  { label: 'Telecalling', to: '/dashboard/admin/telecalling' },
  { label: 'Jobs', to: '/dashboard/admin/jobs' },
  { label: 'Manage Users', to: '/dashboard/admin/users' },
  { label: 'Manage Properties', to: '/dashboard/admin/properties' },
  { label: 'Agent Applications', to: '/dashboard/admin/agents' },
  { label: 'Builder Applications', to: '/dashboard/admin/builders' },
  { label: 'Manage Projects', to: '/dashboard/admin/projects' },
  { label: 'Service Applications', to: '/dashboard/admin/service-providers' },
  { label: 'Manage Services', to: '/dashboard/admin/services' },
  { label: 'All Enquiries', to: '/dashboard/admin/leads' },
  { label: 'Microsites', to: '/dashboard/admin/microsites' },
  { label: 'Audit Log', to: '/dashboard/admin/audit-log' },
];

export const STAFF_LINKS: NavItem[] = [
  { label: 'Dashboard', to: '/staff' },
  { label: 'Assigned Users', to: '/staff/users' },
  { label: 'User Verification', to: '/staff/user-verification' },
  { label: 'Properties Under Verification', to: '/staff/properties-under-verification' },
  { label: 'Property Verification', to: '/staff/properties' },
  { label: 'Leads', to: '/staff/leads' },
  { label: 'Approval History', to: '/staff/history' },
  { label: 'Profile / Change Password', to: '/staff/profile' },
];

// Jobs & Requirements: the three dashboard links for every role that can post a requirement
const JOBS: NavItem[] = [
  { label: 'My Requirements', to: '/dashboard/jobs' }, { label: 'Post a Requirement', to: '/dashboard/jobs/new' }, { label: 'Job Applications', to: '/dashboard/jobs/applications' },
];

export const SIDEBAR: Partial<Record<RoleKey, NavItem[]>> = {
  owner: [OVERVIEW, ...PROPERTIES, ...JOBS, BANK_AUCTIONS, ...TAIL, ACCOUNT, PUBLIC_PROFILE],
  agent: [OVERVIEW, ...PROPERTIES, ...JOBS, BANK_AUCTIONS, ...TAIL, ACCOUNT, { label: 'Verification', to: '/dashboard/agent/verification' }, PUBLIC_PROFILE],
  builder: [OVERVIEW, ...PROPERTIES, ...PROJECTS, ...JOBS, BANK_AUCTIONS, ...TAIL, ACCOUNT, { label: 'Verification', to: '/dashboard/builder/verification' }, PUBLIC_PROFILE],
  service: [
    OVERVIEW, { label: 'Verification', to: '/dashboard/service/verification' },
    { label: 'My Services', to: '/dashboard/services' }, { label: 'Add New Service', to: '/dashboard/service/new' },
    { label: 'Enquiries / Leads', to: '/dashboard/leads' }, ...JOBS, BANK_AUCTIONS, TAIL[1], TAIL[2], TAIL[3],
    { label: 'Profile & Business', to: '/dashboard/profile' }, PUBLIC_PROFILE,
  ],
  admin: [
    OVERVIEW, ...PROPERTIES, ...PROJECTS,
    { label: 'My Services', to: '/dashboard/services' }, { label: 'Add Service', to: '/dashboard/service/new' },
    ...JOBS, ...TAIL, ACCOUNT, ...ADMIN_LINKS,
  ],
  employee: STAFF_LINKS,
};

/** What the person sees in the browser's navigation bar of the public site. */
export const PUBLIC_NAV = [
  { label: 'Buy', href: '/properties?purpose=sale' }, { label: 'Rent', href: '/properties?purpose=rent' },
  { label: 'New Projects', href: '/projects' }, { label: 'Bank Auction Properties', href: '/bank-auction-properties' }, { label: 'Agents', href: '/agents' },
  { label: 'Builders', href: '/builders' }, { label: 'Services', href: '/services' }, { label: 'Jobs', href: '/jobs' },
];

/** The rental management sidebar each rental role should see (client/src/rentals/RentalLayout.jsx). */
export const RENTAL_SIDEBAR: Record<string, NavItem[]> = {
  'rental-owner': [
    { label: 'Dashboard', to: '/rentals' }, { label: 'Properties', to: '/rentals/properties' }, { label: 'Enquiries', to: '/rentals/leads' },
    { label: 'Tenants', to: '/rentals/tenants' }, { label: 'Bookings and stays', to: '/rentals/bookings' },
    { label: 'Team', to: '/rentals/team' }, { label: 'Organization', to: '/rentals/settings' },
  ],
  'rental-manager': [
    { label: 'Dashboard', to: '/rentals' }, { label: 'Properties', to: '/rentals/properties' }, { label: 'Enquiries', to: '/rentals/leads' },
    { label: 'Tenants', to: '/rentals/tenants' }, { label: 'Bookings and stays', to: '/rentals/bookings' },
  ],
  'rental-warden': [
    { label: 'Dashboard', to: '/rentals' }, { label: 'Properties', to: '/rentals/properties' },
    { label: 'Tenants', to: '/rentals/tenants' }, { label: 'Bookings and stays', to: '/rentals/bookings' },
  ],
  'rental-accountant': [
    { label: 'Dashboard', to: '/rentals' }, { label: 'Properties', to: '/rentals/properties' },
    { label: 'Tenants', to: '/rentals/tenants' }, { label: 'Bookings and stays', to: '/rentals/bookings' },
  ],
  'rental-receptionist': [
    { label: 'Dashboard', to: '/rentals' }, { label: 'Properties', to: '/rentals/properties' }, { label: 'Enquiries', to: '/rentals/leads' },
    { label: 'Tenants', to: '/rentals/tenants' }, { label: 'Bookings and stays', to: '/rentals/bookings' },
  ],
  'rental-maintenance': [{ label: 'Dashboard', to: '/rentals' }, { label: 'Properties', to: '/rentals/properties' }],
  'rental-security': [{ label: 'Dashboard', to: '/rentals' }, { label: 'Properties', to: '/rentals/properties' }],
};
