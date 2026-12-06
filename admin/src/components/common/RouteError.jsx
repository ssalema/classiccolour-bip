import { Box, Button, Typography } from '@mui/material';
import { CircleAlert as ErrorOutlineRoundedIcon, WifiOff as WifiOffRoundedIcon } from 'lucide-react';
import { useOnline } from '../../hooks/useOnline';
import { getNetworkIssue, NETWORK_ISSUES } from '../../utils/errors';
import { alpha } from '@mui/material/styles';
import { isRouteErrorResponse, useRouteError } from 'react-router';
import { fullViewportHeight, radius } from '../../theme/theme';

// Human-readable summary of whatever the router caught (thrown Error, Response, or value).
function describeError(error) {
  if (!error) return '';
  if (isRouteErrorResponse(error)) {
    const body = typeof error.data === 'string' ? error.data : error.data?.message;
    return [`${error.status} ${error.statusText}`.trim(), body].filter(Boolean).join(': ');
  }
  if (error instanceof Error) return error.name && error.name !== 'Error' ? `${error.name}: ${error.message}` : error.message;
  if (typeof error === 'string') return error;
  return error.message ?? JSON.stringify(error);
}

export function RouteError({ inline = false }) {
  const error = useRouteError();
  // A failed lazy chunk means a dropped connection or a new deployment; a reload fixes both.
  const isChunkError = Boolean(getNetworkIssue(error));
  const offline = !useOnline();
  const details = describeError(error);
  const Icon = isChunkError && offline ? WifiOffRoundedIcon : ErrorOutlineRoundedIcon;

  let title = 'Something went wrong';
  let message = 'An unexpected error occurred while loading this page.';
  if (isChunkError && offline) {
    ({ title } = NETWORK_ISSUES.offline);
    message = 'Check your Wi-Fi or mobile data, then reload the page.';
  } else if (isChunkError) {
    title = "This page couldn't be loaded";
    message = 'Your internet connection may be slow or interrupted, or a new version was released. Reload the page to continue.';
  }

  return (
    <Box
      sx={{
        // Inline errors fill the layout's content area, not the whole viewport.
        ...(inline ? { minHeight: 360 } : fullViewportHeight),
        display: 'grid',
        placeItems: 'center',
        p: 3,
        textAlign: 'center',
      }}
    >
      <Box sx={{ width: '100%', maxWidth: 520 }}>
        <Box sx={{ color: isChunkError && offline ? 'warning.main' : 'error.main', mb: 1, display: 'flex', justifyContent: 'center' }}><Icon size={56} strokeWidth={1.5} /></Box>
        <Typography variant="h5" gutterBottom>
          {title}
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          {message}
        </Typography>
        {!isChunkError && details && (
          <Box
            component="pre"
            sx={{
              m: 0,
              mb: 3,
              px: 2,
              py: 1.5,
              maxHeight: 160,
              overflow: 'auto',
              textAlign: 'left',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
              fontSize: 13,
              color: 'error.main',
              bgcolor: (theme) => alpha(theme.palette.error.main, 0.06),
              border: 1,
              borderColor: (theme) => alpha(theme.palette.error.main, 0.2),
              borderRadius: radius.md,
            }}
          >
            {details}
          </Box>
        )}
        <Button variant="contained" onClick={() => window.location.reload()}>
          Reload page
        </Button>
      </Box>
    </Box>
  );
}
