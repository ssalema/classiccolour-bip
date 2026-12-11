import { NavLink, useLocation } from 'react-router';
import { Box, List, ListItemButton, ListItemIcon, ListItemText, Typography } from '@mui/material';
import {
  BookOpenText, Building2, LayoutDashboard, Package, ReceiptText, Settings, ShoppingCart, TrendingUp, Users,
} from 'lucide-react';
import { brand, onBrand, radius } from '../../theme/theme';
import { ROUTES } from '../../config/constants';
import { P } from '../../config/permissions';
import { usePermission } from '../../hooks/usePermission';
import { useSiteSettings } from '../../hooks/useSiteSettings';
import { BrandLogo } from '../common/BrandLogo';

export const SIDEBAR_WIDTH = 264;

const NAV_GROUPS = [
  {
    label: 'Billing',
    items: [
      { label: 'Dashboard', to: ROUTES.BILLING_DASHBOARD, icon: LayoutDashboard, perm: [P.BILLING_DASHBOARD] },
      { label: 'Bills', to: ROUTES.BILLS, icon: ReceiptText, perm: [P.BILLS_VIEW] },
      { label: 'Customers', to: ROUTES.CUSTOMERS, icon: Users, perm: [P.CUSTOMERS_VIEW] },
    ],
  },
  {
    label: 'Purchase',
    items: [
      { label: 'Dashboard', to: ROUTES.PURCHASE_DASHBOARD, icon: TrendingUp, perm: [P.PURCHASE_DASHBOARD] },
      { label: 'Purchases', to: ROUTES.PURCHASES, icon: ShoppingCart, perm: [P.PURCHASES_VIEW] },
      { label: 'Companies', to: ROUTES.COMPANIES, icon: Building2, perm: [P.COMPANIES_VIEW] },
    ],
  },
  {
    label: 'Inventory',
    items: [{ label: 'Products & Stock', to: ROUTES.PRODUCTS, icon: Package, perm: [P.PRODUCTS_VIEW] }],
  },
  {
    label: 'Reports',
    items: [{ label: 'Ledgers', to: ROUTES.LEDGERS, icon: BookOpenText, perm: [P.LEDGERS_VIEW] }],
  },
  {
    label: 'System',
    items: [{ label: 'Settings', to: ROUTES.SETTINGS, icon: Settings, perm: [P.SETTINGS_MANAGE, P.USERS_MANAGE] }],
  },
];

function NavItem({ item, active, onNavigate }) {
  const Icon = item.icon;
  return (
    <ListItemButton
      component={NavLink}
      to={item.to}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      sx={{
        mb: 0.25,
        py: 0.9,
        px: 1.5,
        color: active ? onBrand.text : onBrand.textMuted,
        bgcolor: active ? onBrand.selected : 'transparent',
        position: 'relative',
        '&:hover': { bgcolor: active ? onBrand.selectedHover : onBrand.hover, color: onBrand.text },
        // Teal marker on the active item: the one accent colour on the navy rail.
        '&::before': active
          ? { content: '""', position: 'absolute', left: -12, top: 8, bottom: 8, width: 4, borderRadius: radius.pill, bgcolor: brand.tealLight }
          : undefined,
      }}
    >
      <ListItemIcon sx={{ minWidth: 36, color: active ? brand.tealLight : 'inherit' }}>
        <Icon size={19} strokeWidth={active ? 2.2 : 1.9} />
      </ListItemIcon>
      <ListItemText primary={item.label} slotProps={{ primary: { variant: 'body2', fontWeight: active ? 600 : 500 } }} />
    </ListItemButton>
  );
}

export function Sidebar({ onNavigate }) {
  const { pathname } = useLocation();
  const { siteName } = useSiteSettings();
  const { can } = usePermission();

  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => can(...i.perm)) })).filter((g) => g.items.length);
  const isActive = (to) => pathname === to || pathname.startsWith(`${to}/`);

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', bgcolor: brand.dark, color: onBrand.text }}>
      <Box sx={{ px: 2.5, pt: 2.5, pb: 1.5 }}>
        <Box sx={{ bgcolor: 'common.white', borderRadius: radius.lg, px: 0, py: 0.5, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 64, overflow: 'hidden' }}>
          <BrandLogo height={64} sx={{ width: '100%' }} />
        </Box>
      </Box>

      <Box sx={{ flexGrow: 1, overflowY: 'auto', px: 1.5, pb: 2 }}>
        {groups.map((group) => (
          <Box key={group.label} sx={{ mt: 1.5 }}>
            <Typography variant="overline" sx={{ px: 1.5, color: onBrand.textSubtle, display: 'block', mb: 0.25 }}>
              {group.label}
            </Typography>
            <List disablePadding>
              {group.items.map((item) => (
                <NavItem key={item.to} item={item} active={isActive(item.to)} onNavigate={onNavigate} />
              ))}
            </List>
          </Box>
        ))}
      </Box>

      <Box sx={{ px: 3, py: 2, borderTop: 1, borderColor: onBrand.divider }}>
        <Typography variant="caption" sx={{ color: onBrand.textSubtle, display: 'block', lineHeight: 1.4 }}>
          {siteName || 'Classic Colour'} - Billing, Purchases and Inventory
        </Typography>
      </Box>
    </Box>
  );
}
