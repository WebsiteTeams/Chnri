import { useEffect, useState } from 'react';
import api from '../../api/client.js';
import { NavLink } from 'react-router-dom';
import Logo from '../Logo.jsx';
import {
  Dashboard, Home, Plus, Building, Wrench, Inbox, Heart, Settings, Shield, User, Calendar,
  Chart, Users, Document, Clock, ChevronDown, X, Layers, Key, Briefcase, Award, Play, Star,
} from '../Icons.jsx';

export default function DashSidebar({ user, mobileOpen, onClose }) {
  const [adminOpen, setAdminOpen] = useState(true);
  // a provider's menu follows the divisions they registered for (professional, home, or both)
  const [divs, setDivs] = useState(null);
  useEffect(() => {
    if (user.role !== 'service') return;
    api.get('/service-providers/me').then((r) => setDivs(r.data.data)).catch(() => setDivs(null));
  }, [user.role, user.id]);

  const isPending = user.approval_status === 'pending';
  // Post-listing links stay visible while pending — RequireApproved (App.jsx)
  // shows a clear "under verification" screen if they're clicked, which is
  // more informative than the link silently disappearing.
  const canProperty = ['owner', 'agent', 'builder', 'admin'].includes(user.role);
  const isBuilder = ['builder', 'admin'].includes(user.role);
  const isService = ['service', 'admin'].includes(user.role);

  const canJobs = ['owner', 'agent', 'builder', 'service', 'admin'].includes(user.role);
  const isAdmin = user.role === 'admin';
  const isEmployee = user.role === 'employee';
  // Buyers, admins and employees have no public profile: linking them there
  // only ever shows "Profile not found".
  const hasPublicProfile = ['owner', 'agent', 'builder', 'service'].includes(user.role);
  const portals = isAdmin ? ['owner', 'agent', 'builder', 'service'] : (user.scope_portals || user.managed_portals || []);

  const isTelecaller = user.role === 'telecaller';
  const isPartner = ['owner', 'agent', 'builder', 'service'].includes(user.role);
  const hasListings = portals.some((p) => p === 'owner' || p === 'agent' || p === 'builder');

  // Each group is a labelled block of the sidebar; empty groups are dropped below.
  const menuGroups = isEmployee ? [] : isTelecaller ? [
    { title: 'Telecalling', links: [
      { to: '/dashboard/telecalling', label: 'My Workspace', icon: Dashboard, end: true },
      { to: '/dashboard/telecalling/leads', label: 'My Leads', icon: Inbox },
      { to: '/dashboard/telecalling/followups', label: 'Follow-ups', icon: Clock },
      { to: '/dashboard/telecalling/calls', label: 'My Calls', icon: Document },
      { to: '/dashboard/telecalling/performance', label: 'My Performance', icon: Chart },
    ] },
  ] : [
    { title: 'Menu', links: user.role === 'buyer' ? [] : [{ to: '/dashboard', label: 'Overview', icon: Dashboard, end: true }] },
    { title: 'Properties', links: canProperty ? [
      { to: '/dashboard/properties', label: 'My Properties', icon: Home },
      { to: '/dashboard/property/new', label: 'Post Property', icon: Plus, locked: isPending },
      { to: '/dashboard/microsites', label: 'Microsites', icon: Layers },
    ] : [] },
    { title: 'Projects', links: isBuilder ? [
      { to: '/dashboard/projects', label: 'My Projects', icon: Building },
      { to: '/dashboard/project/new', label: 'Add Project', icon: Plus, locked: isPending },
    ] : [] },
    { title: 'Services', links: isService ? [
      { to: '/dashboard/services', label: 'My Services', icon: Wrench },
      { to: '/dashboard/service/new', label: user.role === 'service' ? 'Add New Service' : 'Add Service', icon: Plus, locked: isPending },
    ] : [] },
    { title: 'Service Provider', links: user.role === 'service' ? [
      { to: '/dashboard/provider', label: 'Divisions', icon: Layers, end: true },
      ...(divs?.divisions.includes('professional') ? [
        { to: '/dashboard/provider/portfolio', label: 'Portfolio', icon: Briefcase },
        { to: '/dashboard/provider/projects', label: 'Projects', icon: Layers },
      ] : []),
      ...(divs?.divisions.includes('home') ? [
        { to: '/dashboard/provider/bookings', label: 'Bookings', icon: Calendar, count: divs.home?.pending_bookings || 0 },
        { to: '/dashboard/provider/business', label: 'Home Business', icon: Wrench },
        { to: '/dashboard/provider/home-services', label: 'Services & Prices', icon: Document },
      ] : []),
      ...(divs ? [{ to: '/dashboard/provider/reviews', label: 'Reviews', icon: Star }] : []),
    ] : [] },
    { title: 'Jobs', links: canJobs ? [
      { to: '/dashboard/jobs', label: 'My Requirements', icon: Briefcase, end: true },
      { to: '/dashboard/jobs/new', label: 'Post a Requirement', icon: Plus, locked: isPending },
      { to: '/dashboard/jobs/applications', label: 'Job Applications', icon: Users },
    ] : [] },
    { title: 'Leads & Visits', links: [
      { to: '/dashboard/leads', label: user.role === 'service' ? 'Enquiries / Leads' : 'Leads', icon: Inbox },
      { to: '/dashboard/visits', label: 'Site Visits', icon: Calendar },
      { to: '/dashboard/favorites', label: 'Shortlist', icon: Heart },
    ] },
    { title: 'Video Studio', links: isPartner ? [
      { to: '/dashboard/video-studio/new', label: 'Create New Video', icon: Plus, locked: isPending },
      { to: '/dashboard/video-studio', label: 'My Videos', icon: Play, end: true },
    ] : [] },
    { title: 'Tools', links: [
      ...(isPartner ? [
        { to: '/dashboard/bank-auctions', label: 'Bank Auctions', icon: Document, end: true },
        { to: '/dashboard/bank-auction-imports', label: 'Auction Bulk Import', icon: Layers },
      ] : []),
      { to: '/rentals', label: 'Rental Management', icon: Key },
      ...(isPartner ? [{ to: '/community', label: 'Community', icon: Users }] : []),
    ] },
    { title: 'Invest', links: ['owner', 'buyer', 'agent', 'builder', 'service'].includes(user.role) ? [
      { to: '/dashboard/investments', label: 'Investments hub', icon: Chart, end: true },
      { to: '/dashboard/investor', label: 'My dashboard', icon: Dashboard, end: true },
      { to: '/dashboard/investor/enquiries', label: 'My enquiries', icon: Inbox },
      { to: '/dashboard/investor/agreements', label: 'My agreements', icon: Document },
      ...(user.role === 'agent' ? [{ to: '/dashboard/investment-consultant', label: 'Referrals', icon: Users }] : []),
    ] : [] },
    { title: 'Offer investments', links: ['owner', 'builder'].includes(user.role) ? [
      { to: '/dashboard/provider/investments', label: 'My listings', icon: Building, end: true },
      { to: '/dashboard/provider/investments/enquiries', label: 'Enquiries received', icon: Inbox },
      { to: '/dashboard/provider/investments/agreements', label: 'Agreements', icon: Document },
    ] : [] },
  ];

  const accountLinks = [
    ...(['telecaller', 'employee'].includes(user.role) || isAdmin ? [] : [{ to: '/dashboard/my-bookings', label: 'My Bookings', icon: Calendar }]),
    { to: '/dashboard/profile', label: user.role === 'service' ? 'Profile & Business' : 'Account', icon: Settings },
    ...(['agent', 'builder', 'service'].includes(user.role) ? [{ to: `/dashboard/${user.role}/verification`, label: 'Verification', icon: Shield }] : []),
    ...(['agent', 'builder'].includes(user.role) ? [{ to: '/dashboard/faira', label: 'FAIRA Membership', icon: Award }] : []),
    ...(hasPublicProfile ? [{ to: `/profile/${user.id}`, label: 'Public profile', icon: User }] : []),
  ];

  const adminGroups = (isAdmin || isEmployee) ? [
    { title: 'Overview', links: [
      { to: '/dashboard/admin', label: isAdmin ? 'Admin Overview' : 'Overview', icon: Chart, end: true },
    ] },
    { title: 'People', links: [
      { to: '/dashboard/admin/users', label: isAdmin ? 'Manage Users' : 'Assigned Users', icon: Users },
      ...(isAdmin ? [
        { to: '/dashboard/admin/employees', label: 'Employees', icon: Users },
        { to: '/dashboard/admin/telecalling', label: 'Telecalling', icon: Users },
        { to: '/dashboard/admin/community', label: 'Community', icon: Users },
        { to: '/dashboard/admin/investments', label: 'Investments', icon: Chart },
      ] : []),
    ] },
    { title: 'Approvals', links: [
      ...(portals.includes('agent') ? [{ to: '/dashboard/admin/agents', label: 'Agent Applications', icon: Shield }] : []),
      ...(portals.includes('builder') ? [{ to: '/dashboard/admin/builders', label: 'Builder Applications', icon: Shield }] : []),
      ...(portals.includes('service') ? [{ to: '/dashboard/admin/service-providers', label: 'Service Applications', icon: Shield }] : []),
      ...(isAdmin ? [{ to: '/dashboard/admin/faira', label: 'FAIRA Verification', icon: Award }] : []),
    ] },
    { title: 'Listings', links: [
      ...(hasListings ? [{ to: '/dashboard/admin/properties', label: isAdmin ? 'Manage Properties' : 'Property Verification', icon: Home }] : []),
      ...(portals.includes('builder') ? [{ to: '/dashboard/admin/projects', label: 'Manage Projects', icon: Building }] : []),
      ...(portals.includes('service') ? [{ to: '/dashboard/admin/services', label: 'Manage Services', icon: Wrench }] : []),
      ...(portals.includes('service') ? [
        { to: '/dashboard/admin/services-platform', label: 'Services Platform', icon: Chart },
        { to: '/dashboard/admin/service-divisions', label: 'Providers by Division', icon: Shield },
        { to: '/dashboard/admin/service-bookings', label: 'Service Bookings', icon: Calendar },
        { to: '/dashboard/admin/service-categories', label: 'Service Categories', icon: Layers },
      ] : []),
      ...(hasListings ? [{ to: '/dashboard/admin/microsites', label: 'Microsites', icon: Layers }] : []),
      ...(isAdmin ? [
        { to: '/dashboard/admin/bank-auctions', label: 'Bank Auctions', icon: Document, end: true },
        { to: '/dashboard/admin/bank-auction-imports', label: 'Auction Imports', icon: Layers },
        { to: '/dashboard/admin/jobs', label: 'Jobs', icon: Briefcase },
      ] : []),
    ] },
    { title: 'Leads', links: [
      { to: '/dashboard/admin/leads', label: isAdmin ? 'All Enquiries' : 'User Leads', icon: Inbox },
    ] },
    { title: 'Site & Billing', links: isAdmin ? [
      { to: '/dashboard/admin/home-page', label: 'Home Page', icon: Home },
      { to: '/dashboard/admin/subscriptions', label: 'Plans & Subscriptions', icon: Shield },
      { to: '/dashboard/admin/video-studio', label: 'Video Studio', icon: Play },
    ] : [] },
    { title: 'Records', links: [
      { to: '/dashboard/admin/audit-log', label: isAdmin ? 'Audit Log' : 'Approval History', icon: Document },
    ] },
  ] : [];

  const renderGroups = (groups) => groups.filter((g) => g.links.length > 0).map((g) => (
    <div className="app-nav-group" key={g.title}>
      <span className="app-nav-label">{g.title}</span>
      {g.links.map(renderLink)}
    </div>
  ));

  const renderLink = (l) => {
    const Icon = l.icon;
    return (
      <NavLink key={l.to + l.label} to={l.to} end={l.end} onClick={onClose}
               className={({ isActive }) => (isActive ? 'active' : '')}>
        <Icon /> {l.label}
        {l.locked && (
          <span title="Pending admin approval">
            <Clock style={{ width: 12, height: 12, marginLeft: 5, color: 'var(--muted)' }} />
          </span>
        )}
        {l.count > 0 && <span className="cnt">{l.count}</span>}
      </NavLink>
    );
  };

  return (
    <>
      {mobileOpen && <div className="drawer-bg" onClick={onClose} />}
      <aside className={`app-sidebar ${mobileOpen ? 'open' : ''}`}>
        <div className="app-sidebar-head">
          <Logo size={34} />
          <button type="button" className="app-sidebar-close" onClick={onClose} aria-label="Close menu">
            <X />
          </button>
        </div>

        <nav className="dash-nav app-nav">
          {renderGroups(menuGroups)}

          {renderGroups([{ title: 'Account', links: accountLinks }])}

          {adminGroups.length > 0 && (
            <>
              <button type="button" className="app-nav-label app-nav-toggle" onClick={() => setAdminOpen((o) => !o)}>
                {isAdmin ? 'Admin' : 'Employee Portal'}
                <ChevronDown style={{ width: 13, height: 13, transform: adminOpen ? 'rotate(180deg)' : 'none' }} />
              </button>
              {adminOpen && renderGroups(adminGroups)}
            </>
          )}
        </nav>
      </aside>
    </>
  );
}
