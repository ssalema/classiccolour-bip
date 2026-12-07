import { Box, Button, CircularProgress, Typography } from '@mui/material';
import { WifiOff as WifiOffRoundedIcon, Gauge as NetworkCheckRoundedIcon, CloudOff as CloudOffRoundedIcon, Hourglass as HourglassTopRoundedIcon } from 'lucide-react';
import { fullViewportHeight, iconStroke } from '../../theme/theme';
import { useOnline } from '../../hooks/useOnline';
import { getNetworkIssue, NETWORK_ISSUES } from '../../utils/errors';

// Internet problems are warnings the user can act on; a failing server is an error.
const ICONS = {
  offline: { Icon: WifiOffRoundedIcon, color: 'warning' },
  noInternet: { Icon: WifiOffRoundedIcon, color: 'warning' },
  slow: { Icon: NetworkCheckRoundedIcon, color: 'warning' },
  timeout: { Icon: HourglassTopRoundedIcon, color: 'warning' },
  serverSlow: { Icon: HourglassTopRoundedIcon, color: 'warning' },
  unreachable: { Icon: CloudOffRoundedIcon, color: 'error' },
  server: { Icon: CloudOffRoundedIcon, color: 'error' },
};

/** Full-screen state when the session could not be checked (offline, slow or down server). */
export function ConnectionError({ error, onRetry, retrying = false }) {
  const online = useOnline();
  const kind = online ? getNetworkIssue(error) ?? 'unreachable' : 'offline';
  // The server sent its own error (e.g. 429), so the internet is fine: show its message.
  const serverMessage = online && !getNetworkIssue(error) ? error?.response?.data?.message : null;
  const issue = serverMessage
    ? { title: "Couldn't restore your session", detail: `${serverMessage} Then try again.` }
    : NETWORK_ISSUES[kind];
  const { Icon, color } = ICONS[kind];

  return (
    <Box sx={{ ...fullViewportHeight, display: 'grid', placeItems: 'center', p: 3, textAlign: 'center' }}>
      <Box sx={{ width: '100%', maxWidth: 520 }} role="alert" aria-live="assertive">
        <Box sx={{ color: `${color}.main`, mb: 1, display: 'flex', justifyContent: 'center' }}><Icon size={56} strokeWidth={iconStroke.hero} /></Box>
        <Typography variant="h5" gutterBottom>
          {issue.title}
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          {issue.detail}
        </Typography>
        <Button
          variant="contained"
          onClick={onRetry}
          disabled={retrying}
          startIcon={retrying ? <CircularProgress size={16} color="inherit" /> : null}
        >
          {retrying ? 'Trying again…' : 'Try again'}
        </Button>
      </Box>
    </Box>
  );
}
