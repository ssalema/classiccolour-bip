import { useEffect } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Alert, Dialog, DialogContent, DialogTitle, FormControl, FormControlLabel, FormLabel, MenuItem, Radio, RadioGroup, TextField, Typography,
} from '@mui/material';
import { useApiMutation } from '../../hooks/useApiMutation';
import { billApi } from '../../api/services';
import { BILL_RETENTION_DAYS, PAYMENT_MODES, PAYMENT_MODE_LABELS } from '../../config/constants';
import { formatCurrency } from '../../utils/format';
import { applyServerErrors } from '../../utils/errors';
import { DialogCloseButton } from '../../components/common/DialogCloseButton';
import { DialogFooter } from '../../components/common/DialogFooter';

const schema = z.object({
  refundTo: z.enum(['advance', 'cash', 'retain']),
  refundMode: z.enum(PAYMENT_MODES),
});

const defaults = { refundTo: 'advance', refundMode: 'cash' };

/**
 * Moves a bill to the recycle bin. Paid money goes to the customer's advance or back in hand, or the
 * bill is retained as a completed sale with its payments left as they were. Sold stock is not returned.
 * A restored bill comes back unpaid, or as it was when it was retained.
 */
export function DeleteBillDialog({ bill, onClose, onDeleted }) {
  const open = Boolean(bill);
  const mutation = useApiMutation((body) => billApi.remove(bill._id, body), {
    onSuccess: (response) => onDeleted?.(response),
  });
  const { control, handleSubmit, reset, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: defaults,
  });
  const refundTo = useWatch({ control, name: 'refundTo' });

  const paid = (bill?.paidAmount ?? 0) + (bill?.advanceApplied ?? 0);
  const pending = bill?.balanceDue ?? 0;
  // Only a fully paid bill can be kept as a completed sale, and for one that is the usual choice.
  const canRetain = paid > 0 && pending <= 0;

  useEffect(() => {
    if (open) reset({ ...defaults, refundTo: canRetain ? 'retain' : defaults.refundTo });
  }, [open, canRetain, reset]);
  const retain = canRetain && refundTo === 'retain';
  // List rows carry no items: assume stock rows exist rather than stay silent.
  const hasStockRows = Array.isArray(bill?.items) ? bill.items.some((i) => i.product) : true;

  const submit = handleSubmit(async (values) => {
    try {
      await mutation.mutateAsync(values);
      onClose();
    } catch (error) {
      applyServerErrors(error, setError);
    }
  });

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} maxWidth="xs" fullWidth component="form" onSubmit={submit} noValidate>
      <DialogTitle sx={{ pr: 7 }}>
        Delete bill {bill?.billNo}
        <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 400, mt: 0.25 }}>
          It moves to the recycle bin for {BILL_RETENTION_DAYS} days. {retain ? 'A restored bill comes back as it is now.' : 'A restored bill comes back unpaid.'}
        </Typography>
      </DialogTitle>
      <DialogCloseButton onClose={onClose} disabled={isSubmitting} />
      <DialogContent sx={{ display: 'grid', gap: 2, pt: '8px !important', pb: 0.5 }}>
        {hasStockRows && (
          <Alert severity="info" variant="outlined">Stock sold on this bill will not be returned to inventory.</Alert>
        )}
        {paid > 0 && (
          <>
            <Controller
              name="refundTo"
              control={control}
              render={({ field }) => (
                <FormControl>
                  <FormLabel sx={{ typography: 'body2', mb: 0.5 }}>{formatCurrency(paid)} was paid on this bill. What happens to it?</FormLabel>
                  <RadioGroup {...field} sx={{ '& .MuiRadio-root': { py: 0.5 } }}>
                    <FormControlLabel value="advance" control={<Radio size="small" />} label="Keep as the customer's advance" />
                    <FormControlLabel value="cash" control={<Radio size="small" />} label="Refund it to the customer now" />
                    {canRetain && <FormControlLabel value="retain" control={<Radio size="small" />} label="Retain as completed sale" />}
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
            {retain && (
              <Alert severity="info" variant="outlined">
                The payments stay as recorded and the sale stays in your reports for {formatCurrency(paid)}.
              </Alert>
            )}
          </>
        )}
      </DialogContent>
      <DialogFooter submit color="error" confirmLabel="Delete bill" loading={isSubmitting} />
    </Dialog>
  );
}
