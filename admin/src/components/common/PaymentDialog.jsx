import { useEffect, useRef } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Alert, Box, Dialog, DialogContent, DialogTitle, FormControlLabel, InputAdornment, MenuItem, Switch, TextField, Typography,
} from '@mui/material';
import { PAYMENT_MODES, PAYMENT_MODE_LABELS } from '../../config/constants';
import { formatCurrency } from '../../utils/format';
import { appTime, atCurrentTime, now } from '../../utils/appTime';
import { radius } from '../../theme/theme';
import { applyServerErrors } from '../../utils/errors';
import { newRequestId } from '../../utils/requestId';
import { DialogCloseButton } from './DialogCloseButton';
import { DialogFooter } from './DialogFooter';
import { LocalizedDatePicker } from './LocalizedDatePicker';

/**
 * Records a payment, receipt or refund. `max` caps the amount (omit to allow overpayment).
 * Every payment carries a date (today by default, never in the future; `minDate` sets the earliest).
 * `children` render above the amount (e.g. a customer picker); `disabled` holds the submit button.
 * `onSubmit` must return a promise; the dialog closes when it resolves.
 * A new `requestId` per opening stops a double tap or retry from recording the payment twice.
 */
export function PaymentDialog({
  open,
  onClose,
  title = 'Record payment',
  subtitle,
  due,
  dueLabel = 'Amount pending',
  max,
  minDate,
  confirmLabel = 'Record payment',
  toggle,
  withReference = false,
  note,
  disabled = false,
  children,
  onSubmit,
}) {
  const requestId = useRef(newRequestId());
  const earliest = minDate ? appTime(minDate).startOf('day') : null;
  const schema = z.object({
    amount: z.coerce
      .number({ error: 'Enter an amount' })
      .refine((v) => (toggle?.allowZero ? v >= 0 : v > 0), 'Amount must be greater than 0')
      .refine((v) => max === undefined || v <= max + 0.004, `Cannot be more than ${formatCurrency(max)}`),
    date: z
      .any()
      .refine((d) => d && d.isValid?.(), 'Enter the payment date')
      .refine((d) => !d?.isAfter?.(now(), 'day'), 'Date cannot be in the future')
      .refine((d) => !earliest || !d?.isBefore?.(earliest, 'day'), `Date can't be before ${earliest?.format('DD/MM/YYYY')}`),
    mode: z.enum(PAYMENT_MODES),
    reference: z.string().max(80).optional(),
    note: z.string().max(300).optional(),
    flag: z.boolean().optional(),
  }).refine((v) => !toggle?.allowZero || v.amount > 0 || v.flag, { path: ['amount'], message: 'Enter the amount received' });

  // With the toggle on, `toggle.dueWhenOn` is the cash still to collect (e.g. the due less the advance used first).
  const prefill = (flag) => {
    const value = flag && toggle?.dueWhenOn !== undefined ? toggle.dueWhenOn : due;
    return value > 0 ? value : '';
  };
  const blank = () => {
    const flag = toggle?.default ?? false;
    return { amount: prefill(flag), date: now(), mode: 'cash', reference: '', note: '', flag };
  };
  const { control, register, handleSubmit, reset, setValue, getValues, getFieldState, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: blank(),
  });

  useEffect(() => {
    if (open) {
      requestId.current = newRequestId();
      reset(blank());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // The amount pending can arrive after opening (e.g. once a customer is picked): prefill it unless typed over.
  useEffect(() => {
    if (open && !getFieldState('amount').isDirty) setValue('amount', prefill(getValues('flag')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due, toggle?.dueWhenOn]);

  const submit = handleSubmit(async (values) => {
    try {
      await onSubmit({
        amount: values.amount,
        mode: values.mode,
        // Today keeps the exact time of entry; another day files under that day at the current time.
        date: atCurrentTime(values.date),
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
        {children}
        {due !== undefined && (
          <Box sx={{ display: 'flex', justifyContent: 'space-between', bgcolor: 'surface.muted', borderRadius: radius.md, px: 2, py: 1.25 }}>
            <Typography variant="body2" color="text.secondary">{dueLabel}</Typography>
            <Typography variant="subtitle2">{formatCurrency(due)}</Typography>
          </Box>
        )}
        <TextField
          label="Amount"
          type="number"
          autoFocus={!children}
          slotProps={{ input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> }, htmlInput: { step: '0.01', min: 0, inputMode: 'decimal' } }}
          {...register('amount')}
          error={Boolean(errors.amount)}
          helperText={errors.amount?.message}
        />
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' } }}>
          <Controller
            name="date"
            control={control}
            render={({ field, fieldState }) => (
              <LocalizedDatePicker
                label="Payment date"
                value={field.value}
                onChange={field.onChange}
                minDate={earliest ?? undefined}
                maxDate={now()}
                slotProps={{ textField: { fullWidth: true, error: Boolean(fieldState.error), helperText: fieldState.error?.message, onBlur: field.onBlur } }}
              />
            )}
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
        </Box>
        {withReference && <TextField label="Reference (cheque / UTR no.)" {...register('reference')} />}
        <TextField label="Note" multiline minRows={2} {...register('note')} error={Boolean(errors.note)} helperText={errors.note?.message} />
        {toggle && (
          <Controller
            name="flag"
            control={control}
            render={({ field }) => (
              <Box>
                <FormControlLabel control={<Switch
                  checked={Boolean(field.value)}
                  onChange={(e) => {
                    field.onChange(e.target.checked);
                    // Keep the suggested cash amount in step with the switch unless it was typed over.
                    if (!getFieldState('amount').isDirty) setValue('amount', prefill(e.target.checked));
                  }}
                />} label={toggle.label} />
                {toggle.help && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', ml: 6 }}>{toggle.help}</Typography>}
              </Box>
            )}
          />
        )}
        {note && note !== true && <Alert severity="info" variant="outlined">{note}</Alert>}
      </DialogContent>
      <DialogFooter submit confirmLabel={confirmLabel} loading={isSubmitting} disabled={disabled} />
    </Dialog>
  );
}
