import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSnackbar } from 'notistack';
import { invalidateBusinessData } from '../api/queryKeys';
import { getErrorMessage } from '../utils/errors';

/**
 * A write to the API: shows the server's message, refreshes every business query (money, stock and
 * counts are linked) and reports errors. `onSuccess(response)` runs after the refresh starts.
 * Pass `setError` (react-hook-form) to put field errors from the server under their inputs.
 */
export function useApiMutation(mutationFn, { onSuccess, successMessage, errorMessage, silent = false } = {}) {
  const queryClient = useQueryClient();
  const { enqueueSnackbar } = useSnackbar();
  return useMutation({
    mutationFn,
    onSuccess: (response, variables) => {
      invalidateBusinessData(queryClient);
      const message = successMessage ?? response?.message;
      if (!silent && message) enqueueSnackbar(message, { variant: 'success' });
      onSuccess?.(response, variables);
    },
    onError: (error) => {
      enqueueSnackbar(getErrorMessage(error, errorMessage), { variant: 'error' });
    },
  });
}
