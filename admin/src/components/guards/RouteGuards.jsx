import { Navigate, Outlet, useLocation } from 'react-router';
import { Button } from '@mui/material';
import { ShieldOff } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { AppShellSkeleton, LoginSkeleton } from '../common/Skeletons';
import { ConnectionError } from '../common/ConnectionError';
import { EmptyState } from '../common/TableStates';
import { ROUTES } from '../../config/constants';
import { homeRouteFor, usePermission } from '../../hooks/usePermission';

export function ProtectedRoute() {
  const { status, user, restoreSession, sessionError, retrying } = useAuth();
  const location = useLocation();

  // A reload in a signed-in tab renders the page at once (cached data, requests queued behind
  // the session refresh); a rejected refresh then redirects to the login page as usual.
  if (status === 'loading' && !user) return <AppShellSkeleton />;
  if (status === 'unreachable') return <ConnectionError error={sessionError} onRetry={restoreSession} retrying={retrying} />;
  if (status === 'guest') return <Navigate to={ROUTES.LOGIN} replace state={{ from: location }} />;
  return <Outlet />;
}

export function GuestRoute() {
  const { status, user, restoreSession, sessionError, retrying } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <LoginSkeleton />;
  // Signing in needs the same server, and a valid session may still exist.
  if (status === 'unreachable') return <ConnectionError error={sessionError} onRetry={restoreSession} retrying={retrying} />;
  if (status === 'authenticated') {
    const from = location.state?.from;
    const target = from && from.pathname !== ROUTES.HOME ? `${from.pathname}${from.search ?? ''}` : homeRouteFor(user);
    return <Navigate to={target} replace />;
  }
  return <Outlet />;
}

/** "/" opens the first dashboard this user can open. */
export function HomeRedirect() {
  const { user } = useAuth();
  return <Navigate to={homeRouteFor(user)} replace />;
}

/** Page-level permission check. The server enforces the same rule on every request. */
export function RequirePermission({ perm, children }) {
  const { can } = usePermission();
  const { user } = useAuth();
  if (can(...perm)) return children ?? <Outlet />;
  return (
    <EmptyState
      icon={ShieldOff}
      tone="warning"
      title="You don't have access to this page"
      description="This section is not available for your account."
      action={<Button variant="contained" href={homeRouteFor(user)}>Go to my dashboard</Button>}
    />
  );
}
