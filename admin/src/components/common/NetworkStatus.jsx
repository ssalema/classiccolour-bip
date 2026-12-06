import { useEffect, useRef, useState } from 'react';
import { useIsFetching, useIsMutating } from '@tanstack/react-query';
import { Box, CircularProgress } from '@mui/material';
import { useSnackbar } from 'notistack';
import { useOnline } from '../../hooks/useOnline';

/** Requests still running after this long get a visible "slow connection" notice. */
const SLOW_AFTER_MS = 8000;
/** How long the "back online" confirmation stays up. */
const BACK_ONLINE_MS = 3000;

const NOTICES = {
  offline: {
    variant: 'warning',
    message: "You're offline. Check your Wi-Fi or mobile data. Changes can't be saved until you're back online.",
  },
  slow: {
    variant: 'info',
    // A spinner in place of the info icon: this notice means "still working", not "done".
    hideIconVariant: true,
    message: (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <CircularProgress size={18} color="inherit" sx={{ flexShrink: 0 }} />
        {/* Can't tell a slow link from a slow (e.g. waking) server here, so don't blame the internet. */}
        This is taking longer than usual. Still working…
      </Box>
    ),
  },
  back: {
    variant: 'success',
    message: "You're back online.",
  },
};

/**
 * App-wide connection toast: "offline", "slow" (long-running requests) and a short "back online".
 * A stalled request can take a minute to fail, and a skeleton alone doesn't explain why.
 */
export function NetworkStatus() {
  const { enqueueSnackbar, closeSnackbar } = useSnackbar();
  const busy = useIsFetching() + useIsMutating() > 0;
  const online = useOnline();
  const [slow, setSlow] = useState(false);
  const [back, setBack] = useState(false);
  const wasOffline = useRef(!online);

  useEffect(() => {
    if (!busy) {
      setSlow(false);
      return undefined;
    }
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [busy]);

  useEffect(() => {
    if (!online) {
      wasOffline.current = true;
      setBack(false);
      return undefined;
    }
    if (!wasOffline.current) return undefined;
    wasOffline.current = false;
    setBack(true);
    const timer = setTimeout(() => setBack(false), BACK_ONLINE_MS);
    return () => clearTimeout(timer);
  }, [online]);

  const kind = !online ? 'offline' : slow ? 'slow' : back ? 'back' : null;

  useEffect(() => {
    if (!kind) return undefined;
    const { message, ...options } = NOTICES[kind];
    const key = enqueueSnackbar(message, { ...options, persist: true, preventDuplicate: false });
    return () => closeSnackbar(key);
  }, [kind, enqueueSnackbar, closeSnackbar]);

  return null;
}
