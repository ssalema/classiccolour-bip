import { useEffect, useLayoutEffect, useState } from 'react';
import { Outlet, useLocation, useNavigationType } from 'react-router';
import { Box, Drawer, useMediaQuery, useTheme } from '@mui/material';
import { fullViewportHeight } from '../../theme/theme';
import { Sidebar, SIDEBAR_WIDTH } from './Sidebar';
import { Topbar } from './Topbar';
import { NetworkStatus } from '../common/NetworkStatus';
import { preloadAllPages } from '../../routePages';

export function AppLayout() {
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up('lg'));
  const [mobileOpen, setMobileOpen] = useState(false);
  const { pathname } = useLocation();
  const navigationType = useNavigationType();

  // Scroll to top on a new page. Keyed on pathname only, so filter/page changes
  // (search params) keep the scroll; Back/Forward is left to the browser.
  useLayoutEffect(() => {
    if (navigationType !== 'POP') window.scrollTo(0, 0);
  }, [pathname]);

  // Signed in: fetch the other pages' code in the background, so moving between them is instant.
  useEffect(() => {
    preloadAllPages();
  }, []);

  return (
    <Box sx={{ display: 'flex', ...fullViewportHeight, bgcolor: 'background.default' }}>
      <Box component="nav" aria-label="Main navigation" sx={{ width: { lg: SIDEBAR_WIDTH }, flexShrink: { lg: 0 } }}>
        {isDesktop ? (
          <Drawer
            variant="permanent"
            open
            sx={{ '& .MuiDrawer-paper': { width: SIDEBAR_WIDTH, boxSizing: 'border-box', borderRight: 0 } }}
          >
            <Sidebar />
          </Drawer>
        ) : (
          <Drawer
            variant="temporary"
            open={mobileOpen}
            onClose={() => setMobileOpen(false)}
            ModalProps={{ keepMounted: true }}
            sx={{ '& .MuiDrawer-paper': { width: SIDEBAR_WIDTH, boxSizing: 'border-box', borderRight: 0 } }}
          >
            <Sidebar onNavigate={() => setMobileOpen(false)} />
          </Drawer>
        )}
      </Box>

      <Box sx={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <Topbar onMenuClick={() => setMobileOpen(true)} showMenuButton={!isDesktop} />
        <Box
          component="main"
          sx={{
            flexGrow: 1,
            maxWidth: 1480,
            width: '100%',
            mx: 'auto',
            pt: { xs: 2, sm: 2.5 },
            // Landscape phones inset the sides; the home indicator eats the bottom.
            pl: { xs: 'calc(16px + var(--safe-left))', sm: 'calc(24px + var(--safe-left))', lg: 'calc(32px + var(--safe-left))' },
            pr: { xs: 'calc(16px + var(--safe-right))', sm: 'calc(24px + var(--safe-right))', lg: 'calc(32px + var(--safe-right))' },
            pb: { xs: 'calc(16px + var(--safe-bottom))', sm: 'calc(24px + var(--safe-bottom))' },
          }}
        >
          <Outlet />
        </Box>
      </Box>
      <NetworkStatus />
    </Box>
  );
}
