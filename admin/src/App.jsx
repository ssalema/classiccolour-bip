import { RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CssBaseline, ThemeProvider, styled } from '@mui/material';
import { MaterialDesignContent, SnackbarProvider } from 'notistack';
import { radius, theme } from './theme/theme';
import { AuthProvider } from './context/AuthContext';
import { router } from './router';
import { useDocumentBranding } from './hooks/useSiteSettings';
import { persistQueryCache, restoreQueryCache } from './api/queryPersistence';
import { readSessionHint } from './api/sessionHint';

function DocumentBranding() {
  useDocumentBranding();
  return null;
}

// notistack ships its own Material colours; draw snackbars from the theme palette instead.
const Snackbar = styled(MaterialDesignContent)(({ theme: t }) => ({
  borderRadius: radius.lg,
  fontWeight: 500,
  '&.notistack-MuiContent-default': { backgroundColor: t.palette.primary.dark },
  '&.notistack-MuiContent-success': { backgroundColor: t.palette.success.main },
  '&.notistack-MuiContent-error': { backgroundColor: t.palette.error.main },
  '&.notistack-MuiContent-warning': { backgroundColor: t.palette.warning.main },
  '&.notistack-MuiContent-info': { backgroundColor: t.palette.info.main },
}));

const snackbarComponents = {
  default: Snackbar,
  success: Snackbar,
  error: Snackbar,
  warning: Snackbar,
  info: Snackbar,
};

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Every write invalidates affected queries, so data can stay fresh longer.
      staleTime: 2 * 60 * 1000,
      gcTime: 10 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: (count, error) => {
        const status = error?.response?.status;
        if (status && status >= 400 && status < 500) return false;
        // No internet: retrying only delays the message. Queries refetch by themselves once back online.
        if (['offline', 'noInternet'].includes(error?.networkIssue)) return false;
        if (error?.code === 'ECONNABORTED') {
          // A timeout already waited 30s; only a slow (waking) server gets one more try.
          return error.networkIssue === 'serverSlow' && count < 1;
        }
        return count < 2;
      },
    },
    mutations: { retry: false },
  },
});

// A reload starts from the last shown data, then refetches.
if (readSessionHint()) restoreQueryCache(queryClient);
persistQueryCache(queryClient);

export default function App() {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <QueryClientProvider client={queryClient}>
        <SnackbarProvider
          maxSnack={3}
          autoHideDuration={3500}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          preventDuplicate
          Components={snackbarComponents}
        >
          <DocumentBranding />
          <AuthProvider>
            <RouterProvider router={router} />
          </AuthProvider>
        </SnackbarProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
