import { useEffect, useRef } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Alert, Box, Dialog, DialogContent, DialogTitle, FormControlLabel, InputAdornment, MenuItem, Switch, TextField, Typography,
} from '@mui/material';
import { PAYMENT_MODES, PAYMENT_MODE_LABELS } from '../../config/constants';
import { formatCurrency } from '../../utils/format';
import { applyServerErrors } from '../../utils/errors';
import { newRequestId } from '../../utils/requestId';
import { DialogCloseButton } from './DialogCloseButton';
import { DialogFooter } from './DialogFooter';

/**
 * Record money (bill payment, customer receipt, refund, supplier payment).
 * - `max`: refuse more than this (supplier payments, refunds). Omit to allow overpayment.
 * - `due`: amount shown as due and offered as the default.
 * - `toggle`: optional { name, label, help, default } boolean switch (e.g. "Use advance first").
 * - `withReference`: adds a reference field (cheque / UTR no.).
 * - `onSubmit(values)` must return a promise; the dialog closes when it resolves.
 * A fresh `requestId` per opening makes a double tap or retried request record the payment once.
 */
export function PaymentDialog({
  open,
  onClose,
  title = 'Record payment',
  subtitle,
  due,
  max,
  confirmLabel = 'Record payment',
  toggle,
  withReference = false,
  note,
  onSubmit,
}) {
  const requestId = useRef(newRequestId());
  const schema = z.object({
    amount: z.coerce
      .number({ error: 'Enter an amount' })
      .refine((v) => (toggle?.allowZero ? v >= 0 : v > 0), 'Amount must be greater than 0')
      .refine((v) => max === undefined || v <= max + 0.004, `Cannot be more than ${formatCurrency(max)}`),
    mode: z.enum(PAYMENT_MODES),
    reference: z.string().max(80).optional(),
    note: z.string().max(300).optional(),
    flag: z.boolean().optional(),
  });

  const defaults = { amount: due > 0 ? due : '', mode: 'cash', reference: '', note: '', flag: toggle?.default ?? false };
  const { control, register, handleSubmit, reset, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: defaults,
  });

  useEffect(() => {
    if (open) {
      requestId.current = newRequestId();
      reset(defaults);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = handleSubmit(async (values) => {
    try {
      await onSubmit({
        amount: values.amount,
        mode: values.mode,
        ...(withReference ? { reference: values.reference } : {}),
        note: values.note,
        ...(toggle ? { [toggle.name]: values.flag } : {}),
        requestId: requestId.current,
      });
      onClose();
    } catch (error) {
      applyServerErrors(error, setError);
    }
  });

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} maxWidth="xs" fullWidth component="form" onSubmit={submit} noValidate>
      <DialogTitle sx={{ pr: 7 }}>
        {title}
        {subtitle && (
          <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 400, mt: 0.25 }}>
            {subtitle}
          </Typography>
        )}
      </DialogTitle>
      <DialogCloseButton onClose={onClose} disabled={isSubmitting} />
      <DialogContent sx={{ display: 'grid', gap: 2, pt: '8px !important' }}>
        {due !== undefined && (
          <Box sx={{ display: 'flex', justifyContent: 'space-between', bgcolor: 'surface.muted', borderRadius: '8px', px: 2, py: 1.25 }}>
            <Typography variant="body2" color="text.secondary">Amount due</Typography>
            <Typography variant="subtitle2">{formatCurrency(due)}</Typography>
          </Box>
        )}
        <TextField
          label="Amount"
          type="number"
          autoFocus
          slotProps={{ input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> }, htmlInput: { step: '0.01', min: 0, inputMode: 'decimal' } }}
          {...register('amount')}
          error={Boolean(errors.amount)}
          helperText={errors.amount?.message}
        />
        <Controller
          name="mode"
          control={control}
          render={({ field }) => (
            <TextField select label="Payment method" {...field}>
              {PAYMENT_MODES.map((m) => (
                <MenuItem key={m} value={m}>{PAYMENT_MODE_LABELS[m]}</MenuItem>
              ))}
            </TextField>
          )}
        />
        {withReference && <TextField label="Reference (cheque / UTR no.)" {...register('reference')} />}
        <TextField label="Note" multiline minRows={2} {...register('note')} error={Boolean(errors.note)} helperText={errors.note?.message} />
        {toggle && (
          <Controller
            name="flag"
            control={control}
            render={({ field }) => (
              <Box>
                <FormControlLabel control={<Switch checked={Boolean(field.value)} onChange={(e) => field.onChange(e.target.checked)} />} label={toggle.label} />
                {toggle.help && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', ml: 6 }}>{toggle.help}</Typography>}
              </Box>
            )}
          />
        )}
        {note && note !== true && <Alert severity="info" variant="outlined">{note}</Alert>}
      </DialogContent>
      <DialogFooter submit confirmLabel={confirmLabel} loading={isSubmitting} />
    </Dialog>
  );
}
