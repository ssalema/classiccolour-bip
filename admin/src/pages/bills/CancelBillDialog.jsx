import { useEffect } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Alert, Dialog, DialogContent, DialogTitle, FormControl, FormControlLabel, FormLabel, MenuItem, Radio, RadioGroup, TextField, Typography,
} from '@mui/material';
import { PAYMENT_MODES, PAYMENT_MODE_LABELS } from '../../config/constants';
import { formatCurrency } from '../../utils/format';
import { applyServerErrors } from '../../utils/errors';
import { DialogCloseButton } from '../../components/common/DialogCloseButton';
import { DialogFooter } from '../../components/common/DialogFooter';

const schema = z.object({
  reason: z.string().trim().min(3, 'Give a reason (at least 3 characters)').max(300, 'Keep it under 300 characters'),
  refundTo: z.enum(['advance', 'cash']),
  refundMode: z.enum(PAYMENT_MODES),
});

const defaults = { reason: '', refundTo: 'advance', refundMode: 'cash' };

/** Cancel a bill: stock comes back, and money already paid goes to the customer's advance or back in hand. */
export function CancelBillDialog({ open, onClose, bill, onSubmit }) {
  const { control, register, handleSubmit, reset, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: defaults,
  });
  const refundTo = useWatch({ control, name: 'refundTo' });

  useEffect(() => {
    if (open) reset(defaults);
  }, [open, reset]);

  const paid = (bill?.paidAmount ?? 0) + (bill?.advanceApplied ?? 0);
  const hasStockRows = (bill?.items ?? []).some((i) => i.product);

  const submit = handleSubmit(async (values) => {
    try {
      await onSubmit(values);
      onClose();
    } catch (error) {
      applyServerErrors(error, setError);
    }
  });

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} maxWidth="xs" fullWidth component="form" onSubmit={submit} noValidate>
      <DialogTitle sx={{ pr: 7 }}>
        Cancel bill {bill?.billNo}
        <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 400, mt: 0.25 }}>
          The bill stays on record, marked cancelled. This can&apos;t be undone.
        </Typography>
      </DialogTitle>
      <DialogCloseButton onClose={onClose} disabled={isSubmitting} />
      <DialogContent sx={{ display: 'grid', gap: 2, pt: '8px !important' }}>
        {hasStockRows && (
          <Alert severity="info" variant="outlined">Stock for the products on this bill will be returned to inventory.</Alert>
        )}
        <TextField
          label="Reason"
          autoFocus
          required
          multiline
          minRows={2}
          {...register('reason')}
          error={Boolean(errors.reason)}
          helperText={errors.reason?.message ?? 'Shown in the bill history'}
        />
        {paid > 0 && (
          <>
            <Controller
              name="refundTo"
              control={control}
              render={({ field }) => (
                <FormControl>
                  <FormLabel sx={{ typography: 'body2', mb: 0.5 }}>{formatCurrency(paid)} was paid on this bill. What happens to it?</FormLabel>
                  <RadioGroup {...field}>
                    <FormControlLabel value="advance" control={<Radio size="small" />} label="Keep as the customer's advance" />
                    <FormControlLabel value="cash" control={<Radio size="small" />} label="Refund it to the customer now" />
                  </RadioGroup>
                </FormControl>
              )}
            />
            {refundTo === 'cash' && (
              <Controller
                name="refundMode"
                control={control}
                render={({ field }) => (
                  <TextField select label="Refund method" {...field} error={Boolean(errors.refundMode)} helperText={errors.refundMode?.message}>
                    {PAYMENT_MODES.map((m) => <MenuItem key={m} value={m}>{PAYMENT_MODE_LABELS[m]}</MenuItem>)}
                  </TextField>
                )}
              />
            )}
          </>
        )}
      </DialogContent>
      <DialogFooter submit color="error" confirmLabel="Cancel bill" loading={isSubmitting} />
    </Dialog>
  );
}
