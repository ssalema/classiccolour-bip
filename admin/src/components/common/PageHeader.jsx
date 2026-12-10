import { Box, Breadcrumbs, Link, Typography } from '@mui/material';
import { ChevronRight as NavigateNextRoundedIcon } from 'lucide-react';
import { Link as RouterLink } from 'react-router';

export function PageHeader({ title, subtitle, breadcrumbs, actions }) {
  return (
    <Box
      component="header"
      sx={{
        display: 'flex',
        flexDirection: { xs: 'column', sm: 'row' },
        alignItems: { xs: 'stretch', sm: 'flex-end' },
        justifyContent: 'space-between',
        gap: 2,
        mb: { xs: 2, sm: 2.5 },
      }}
    >
      <Box sx={{ minWidth: 0 }}>
        {breadcrumbs?.length > 0 && (
          <Breadcrumbs separator={<NavigateNextRoundedIcon size={18} />} sx={{ mb: 0.75, typography: 'body2' }}>
            {breadcrumbs.map((crumb, i) =>
              crumb.to ? (
                <Link key={i} component={RouterLink} to={crumb.to} underline="hover" color="text.secondary">
                  {crumb.label}
                </Link>
              ) : (
                <Typography key={i} variant="body2" color="text.primary" sx={{ fontWeight: 600 }} noWrap>
                  {crumb.label}
                </Typography>
              ),
            )}
          </Breadcrumbs>
        )}
        {title && (
          <Typography variant="h5" component="h1">
            {title}
          </Typography>
        )}
        {subtitle && (
          <Typography color="text.secondary" sx={{ mt: 0.5 }}>
            {subtitle}
          </Typography>
        )}
      </Box>
      {actions && (
        // Phones: equal-width buttons; one that doesn't fit wraps instead of clipping.
        <Box
          sx={{
            display: 'flex',
            gap: 1.5,
            flexWrap: 'wrap',
            justifyContent: { xs: 'stretch', sm: 'flex-end' },
            // "&&" outranks MUI Button's own min-width (64px), which would otherwise let labels clip.
            '&& > *': { flex: { xs: '1 1 0', sm: 'none' }, minWidth: 'max-content', whiteSpace: 'nowrap' },
            // Square icon buttons (ActionIconButton) keep their size instead of stretching.
            '&& > .ActionIconButton-root': { flex: '0 0 auto' },
          }}
        >
          {actions}
        </Box>
      )}
    </Box>
  );
}
