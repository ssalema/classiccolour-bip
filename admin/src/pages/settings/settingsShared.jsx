import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSnackbar } from 'notistack';
import { Slide } from '@mui/material';
import { settingsApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { applyServerErrors, getErrorMessage } from '../../utils/errors';
import { FormActionBar } from '../../components/common/FormActionBar';

/** Saves one settings section, then refreshes both private settings and public branding. */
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

/** Save bar shown while a settings form has unsaved changes: the shared FormActionBar, sliding in. */
export function SaveBar({ show, saving, onDiscard, message = 'You have unsaved changes.' }) {
  return (
    <Slide direction="up" in={show || saving} mountOnEnter unmountOnExit>
      <FormActionBar message={message} saving={saving} cancelLabel="Discard changes" onCancel={onDiscard} />
    </Slide>
  );
}

/** Values of the fields the user changed, so a save never overwrites fields edited elsewhere. */
export const changedValues = (values, dirtyFields) =>
  Object.fromEntries(Object.keys(dirtyFields).filter((k) => dirtyFields[k]).map((k) => [k, values[k]]));
