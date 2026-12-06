import { Box, Skeleton } from '@mui/material';
import { useSiteSettings } from '../../hooks/useSiteSettings';

/** Bundled Classic Colour logo, used until a logo is uploaded in Settings. */
const DEFAULT_LOGO = '/logo.png';

/** Logo from settings, falling back to the bundled logo. */
export function BrandLogo({ height, sx }) {
  const { siteName, logoUrl, isLoading, data } = useSiteSettings();

  // Only a first visit with nothing cached waits; afterwards the cached logo shows at once.
  if (isLoading && !data) {
    return <Skeleton variant="rounded" width={height * 3} height={height} sx={{ maxWidth: '100%', ...sx }} />;
  }
  return (
    <Box
      component="img"
      src={logoUrl || DEFAULT_LOGO}
      alt={siteName || 'Classic Colour'}
      onError={(e) => {
        // A broken uploaded image falls back to the bundled logo (once).
        if (!e.currentTarget.src.endsWith(DEFAULT_LOGO)) e.currentTarget.src = DEFAULT_LOGO;
      }}
      sx={{ maxHeight: height, maxWidth: '100%', objectFit: 'contain', display: 'block', ...sx }}
    />
  );
}
