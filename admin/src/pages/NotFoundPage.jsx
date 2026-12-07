import { Link as RouterLink } from 'react-router';
import { Box, Button, Typography } from '@mui/material';
import { House, SearchX } from 'lucide-react';
import { ROUTES } from '../config/constants';
import { iconStroke, radius } from '../theme/theme';

export default function NotFoundPage() {
  return (
    <Box sx={{ minHeight: '60vh', display: 'grid', placeItems: 'center', textAlign: 'center', px: 2 }}>
      <Box sx={{ maxWidth: 420 }}>
        <Box
          sx={{
            width: 72,
            height: 72,
            mx: 'auto',
            mb: 2.5,
            borderRadius: radius.xl,
            bgcolor: 'secondary.main',
            color: 'secondary.contrastText',
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <SearchX size={34} strokeWidth={iconStroke.hero} />
        </Box>
        <Typography variant="h3" component="p" sx={{ color: 'primary.main', fontWeight: 700 }}>404</Typography>
        <Typography variant="h5" component="h1" sx={{ mt: 1 }}>Page not found</Typography>
        <Typography color="text.secondary" sx={{ mt: 1, mb: 3 }}>
          The page you are looking for does not exist or was moved.
        </Typography>
        <Button component={RouterLink} to={ROUTES.HOME} variant="contained" startIcon={<House size={18} />}>
          Back to home
        </Button>
      </Box>
    </Box>
  );
}
