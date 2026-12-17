import { NavLink } from 'react-router-dom';

const TABS = [
  { to: '/dashboard/admin/telecalling', label: 'Performance', end: true },
  { to: '/dashboard/admin/telecalling/team', label: 'Team' },
  { to: '/dashboard/admin/telecalling/leads', label: 'Lead queue' },
  { to: '/dashboard/admin/telecalling/listings', label: 'Managed listings' },
];

/** The parts of the admin's telecalling area. */
export default function TelecallingTabs() {
  return (
    <nav className="row" style={{ gap: 8, flexWrap: 'wrap' }} aria-label="Telecalling">
      {TABS.map((t) => (
        <NavLink key={t.to} to={t.to} end={t.end}
                 className={({ isActive }) => `btn btn-sm ${isActive ? 'btn-primary' : 'btn-outline'}`}>
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}
