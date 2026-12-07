import { useEffect, useRef, useState } from 'react';
import { useIsFetching, useIsMutating } from '@tanstack/react-query';
import { Box, CircularProgress } from '@mui/material';
import { useSnackbar } from 'notistack';
import { useOnline } from '../../hooks/useOnline';
import { checkConnection, classifyConnection, isSlowConnection } from '../../api/connection';

/** Requests still running after this long get a visible "slow connection" notice. */
const SLOW_AFTER_MS = 8000;
/** The connection is checked this long before the notice, so it can already say what is slow. */
const CHECK_AHEAD_MS = 3000;
/** How long the "back online" confirmation stays up. */
const BACK_ONLINE_MS = 3000;

/** A spinner in place of the info icon: these notices mean "still working", not "done". */
const stillWorking = (text) => ({
  variant: 'info',
  hideIconVariant: true,
  message: (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
      <CircularProgress size={18} color="inherit" sx={{ flexShrink: 0 }} />
      {text}
    </Box>
  ),
});

const NOTICES = {
  offline: {
    variant: 'warning',
    message: "You're offline. Check your Wi-Fi or mobile data. Changes can't be saved until you're back online.",
  },
  // Until the connection check says which side is slow, blame neither.
  slow: stillWorking('This is taking longer than usual. Still working…'),
  slowInternet: stillWorking('Your internet connection is slow. Still working…'),
  noInternet: stillWorking("Can't reach the internet right now. Check your Wi-Fi or mobile data. Still trying…"),
  slowServer: stillWorking('Your internet is working, but the server is slow to respond. Still working…'),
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
  // What the connection check blamed: slowInternet | noInternet | slowServer | null (not known).
  const [cause, setCause] = useState(null);
  const [back, setBack] = useState(false);
  const wasOffline = useRef(!online);

  useEffect(() => {
    if (!busy) {
      setSlow(false);
      setCause(null);
      return undefined;
    }
    let active = true;
    const check = setTimeout(() => {
      // Known already from recent requests: no need to wait for the check.
      if (isSlowConnection()) setCause('slowInternet');
      checkConnection()
        .then((state) => {
          if (!active) return;
          const issue = classifyConnection(state);
          if (issue === 'slow') setCause('slowInternet');
          else if (issue === 'noInternet') setCause('noInternet');
          else if (issue === 'server' || issue === 'serverSlow') setCause('slowServer');
        })
        .catch(() => {});
    }, SLOW_AFTER_MS - CHECK_AHEAD_MS);
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => {
      active = false;
      clearTimeout(check);
      clearTimeout(timer);
    };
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

  const kind = !online ? 'offline' : slow ? (cause ?? 'slow') : back ? 'back' : null;

  useEffect(() => {
    if (!kind) return undefined;
    const { message, ...options } = NOTICES[kind];
    const key = enqueueSnackbar(message, { ...options, persist: true, preventDuplicate: false });
    return () => closeSnackbar(key);
  }, [kind, enqueueSnackbar, closeSnackbar]);

  return null;
}
