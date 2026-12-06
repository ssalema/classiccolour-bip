import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSnackbar } from 'notistack';
import { Box, Button, Card, CircularProgress, Slide, Typography } from '@mui/material';
import { settingsApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { applyServerErrors, getErrorMessage } from '../../utils/errors';
import { shadow } from '../../theme/theme';

/**
 * Saves one settings section (partial body, e.g. { billing: {...} }), then refreshes both the
 * private settings and the public branding used by the login page, sidebar and bills.
 */
export function useSaveSettings({ setError, onSaved, successMessage = 'Settings saved' } = {}) {
  const queryClient = useQueryClient();
  const { enqueueSnackbar } = useSnackbar();
  return useMutation({
    mutationFn: (body) => settingsApi.update(body),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.privateSettings });
      queryClient.invalidateQueries({ queryKey: queryKeys.settings });
      enqueueSnackbar(successMessage, { variant: 'success' });
      onSaved?.(res);
    },
    onError: (error) => {
      if (!(setError && applyServerErrors(error, setError))) enqueueSnackbar(getErrorMessage(error, 'Could not save settings'), { variant: 'error' });
    },
  });
}

/** Sticky bar shown while a settings form has unsaved changes. */
export function SaveBar({ show, saving, onDiscard, message = 'You have unsaved changes.' }) {
  return (
    <Slide direction="up" in={show || saving} mountOnEnter unmountOnExit>
      <Card
        role="status"
        sx={{
          position: 'sticky',
          bottom: { xs: 12, sm: 16 },
          zIndex: (t) => t.zIndex.appBar - 1,
          mt: 2.5,
          px: { xs: 2, sm: 2.5 },
          py: 1.5,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 1.5,
          boxShadow: shadow.floating,
        }}
      >
        <Typography variant="body2" color="text.secondary" aria-live="polite">
          {message}
        </Typography>
        <Box sx={{ display: 'flex', gap: 1.5 }}>
          <Button color="inherit" onClick={onDiscard} disabled={saving}>
            Discard changes
          </Button>
          <Button type="submit" variant="contained" disabled={saving} startIcon={saving ? <CircularProgress size={16} color="inherit" /> : null}>
            Save changes
          </Button>
        </Box>
      </Card>
    </Slide>
  );
}

/** Values of the fields the user changed, so a save never overwrites fields edited elsewhere. */
export const changedValues = (values, dirtyFields) =>
  Object.fromEntries(Object.keys(dirtyFields).filter((k) => dirtyFields[k]).map((k) => [k, values[k]]));
