import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  AppBar, Avatar, Box, CircularProgress, Divider, IconButton, ListItemIcon, Menu, MenuItem, Toolbar, Typography,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import { ChevronDown, LogOut, Menu as MenuIcon, Users } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ROUTES } from '../../config/constants';
import { initials } from '../../utils/format';
import { thumbnailUrl } from '../../utils/cloudinary';
import { avatarSize, radius } from '../../theme/theme';
import { alpha } from '@mui/material/styles';
import { now } from '../../utils/appTime';
import { getErrorMessage } from '../../utils/errors';

export function Topbar({ onMenuClick, showMenuButton }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { enqueueSnackbar } = useSnackbar();
  const [anchor, setAnchor] = useState(null);
  const [signingOut, setSigningOut] = useState(false);

  // The menu stays open with a spinner until the server confirms, so a slow sign-out is visible.
  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await logout();
      setAnchor(null);
      navigate(ROUTES.LOGIN, { replace: true });
    } catch (error) {
      enqueueSnackbar(getErrorMessage(error, 'Could not sign out'), { variant: 'error' });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <AppBar
      position="sticky"
      color="inherit"
      elevation={0}
      sx={{
        borderBottom: 1,
        borderColor: 'divider',
        bgcolor: (t) => alpha(t.palette.background.paper, 0.9),
        backdropFilter: 'blur(8px)',
        // Installed on iOS the web view starts under the status bar (black-translucent).
        pt: 'var(--safe-top)',
      }}
    >
      <Toolbar
        sx={{
          gap: 1.5,
          minHeight: { xs: 60, sm: 64 },
          pl: { xs: 'calc(16px + var(--safe-left))', sm: 'calc(24px + var(--safe-left))', lg: 'calc(32px + var(--safe-left))' },
          pr: { xs: 'calc(16px + var(--safe-right))', sm: 'calc(24px + var(--safe-right))', lg: 'calc(32px + var(--safe-right))' },
        }}
      >
        {showMenuButton && (
          <IconButton edge="start" color="primary" onClick={onMenuClick} aria-label="Open navigation menu">
            <MenuIcon size={22} />
          </IconButton>
        )}

        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          {/* Short form on phones so the full date fits beside the menu and avatar. */}
          <Typography variant="body2" color="text.secondary" noWrap sx={{ display: { xs: 'none', sm: 'block' } }}>
            {now().format('dddd, DD MMMM YYYY')}
          </Typography>
          <Typography variant="body2" color="text.secondary" noWrap sx={{ display: { xs: 'block', sm: 'none' } }}>
            {now().format('ddd, DD MMM YYYY')}
          </Typography>
        </Box>

        <Box
          component="button"
          type="button"
          onClick={(e) => setAnchor(e.currentTarget)}
          aria-haspopup="menu"
          aria-label="Account menu"
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            border: 0,
            bgcolor: 'transparent',
            cursor: 'pointer',
            borderRadius: radius.md,
            px: 1,
            py: 0.5,
            font: 'inherit',
            color: 'inherit',
          }}
        >
          <Avatar src={thumbnailUrl(user?.avatar?.url, avatarSize.sm.width)} alt={user?.displayName} sx={{ ...avatarSize.sm, bgcolor: 'primary.main' }}>
            {initials(user?.displayName || user?.username)}
          </Avatar>
          <Typography variant="subtitle2" sx={{ display: { xs: 'none', sm: 'block' } }}>
            {user?.displayName || user?.email || user?.username}
          </Typography>
          <Box component={ChevronDown} size={16} sx={{ color: 'text.secondary' }} />
        </Box>

        <Menu
          anchorEl={anchor}
          open={Boolean(anchor)}
          onClose={() => setAnchor(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}
          slotProps={{ paper: { sx: { minWidth: 200, mt: 1 } } }}
        >
          <MenuItem
            selected={pathname === ROUTES.SETTINGS}
            onClick={() => {
              setAnchor(null);
              navigate(ROUTES.settingsTab('users'));
            }}
          >
            <ListItemIcon>
              <Users size={18} />
            </ListItemIcon>
            Users and my account
          </MenuItem>
          <Divider />
          <MenuItem onClick={handleLogout} disabled={signingOut} sx={{ color: 'error.main' }}>
            <ListItemIcon sx={{ color: 'inherit' }}>
              {signingOut ? <CircularProgress size={18} color="inherit" /> : <LogOut size={18} />}
            </ListItemIcon>
            {signingOut ? 'Signing out…' : 'Sign out'}
          </MenuItem>
        </Menu>
      </Toolbar>
    </AppBar>
  );
}
