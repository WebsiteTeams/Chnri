import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { PageLoader } from './ui.jsx';

/** Gate a route behind login, and optionally behind a set of roles. */
export default function ProtectedRoute({ children, roles, redirectTo = '/dashboard' }) {
  const { user, ready } = useAuth();
  const loc = useLocation();

  if (!ready) return <PageLoader label="Checking your session…" />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />;
  if (user.role === 'employee' && user.must_change_password) return <Navigate to="/staff/profile?first=1" replace />;
  // telecallers have their own workspace and nothing else behind a sign-in
  if (user.role === 'telecaller' && !loc.pathname.startsWith('/dashboard')) return <Navigate to="/dashboard/telecalling" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to={redirectTo} replace />;

  return children;
}
