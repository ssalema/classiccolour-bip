import { useEffect, useRef } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Alert, Box, Dialog, DialogContent, DialogTitle, InputAdornment, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import { productApi } from '../../api/services';
import { useApiMutation } from '../../hooks/useApiMutation';
import { applyServerErrors } from '../../utils/errors';
import { newRequestId } from '../../utils/requestId';
import { formatQty } from './format';
import { radius } from '../../theme/theme';
import { DialogCloseButton } from '../../components/common/DialogCloseButton';
import { DialogFooter } from '../../components/common/DialogFooter';

const MODES = [
  { value: 'add', label: 'Add', help: 'Stock found or returned to the shelf' },
  { value: 'remove', label: 'Remove', help: 'Damaged, expired or missing stock' },
  { value: 'set', label: 'Set count', help: 'Physical count: stock becomes exactly this' },
];

const roundQty = (v) => Math.round((Number(v) || 0) * 1000) / 1000;

/** Manual stock correction with a required reason; every change is logged as a stock movement. */
export function AdjustStockDialog({ open, onClose, product }) {
  const schema = z
    .object({
      mode: z.enum(['add', 'remove', 'set']),
      qty: z.coerce.number({ error: 'Enter a quantity' }).min(0, 'Quantity cannot be negative'),
      reason: z.string().trim().min(3, 'Enter a reason (at least 3 characters)').max(300),
    })
    .refine((v) => v.mode === 'set' || v.qty > 0, { path: ['qty'], message: 'Quantity must be greater than 0' })
    .refine((v) => product?.unit !== 'PCS' || Number.isInteger(v.qty), { path: ['qty'], message: 'Pieces must be a whole number' });

  const { control, register, handleSubmit, reset, watch, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { mode: 'add', qty: '', reason: '' },
  });

  // A fresh key per opening: a save retried after a lost response adjusts the stock once, not twice.
  const requestId = useRef(newRequestId());
  useEffect(() => {
    if (!open) return;
    requestId.current = newRequestId();
    reset({ mode: 'add', qty: '', reason: '' });
  }, [open, reset]);

  const adjust = useApiMutation((body) => productApi.adjustStock(product._id, { ...body, requestId: requestId.current }), { onSuccess: onClose });

  const mode = watch('mode');
  const qty = roundQty(watch('qty'));
  const current = product?.stock ?? 0;
  const next = mode === 'add' ? roundQty(current + qty) : mode === 'remove' ? roundQty(current - qty) : qty;
  const unit = product?.unit ?? '';

  const submit = handleSubmit(async (values) => {
    try {
      await adjust.mutateAsync(values);
    } catch (error) {
      applyServerErrors(error, setError);
    }
  });

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} maxWidth="xs" fullWidth component="form" onSubmit={submit} noValidate>
      <DialogTitle sx={{ pr: 7 }}>
        Adjust stock
        <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 400 }}>{product?.name}</Typography>
      </DialogTitle>
      <DialogCloseButton onClose={onClose} disabled={isSubmitting} />
      <DialogContent sx={{ display: 'grid', gap: 2, pt: '8px !important' }}>
        <Controller
          name="mode"
          control={control}
          render={({ field }) => (
            <Box>
              <ToggleButtonGroup exclusive fullWidth size="small" value={field.value} onChange={(_, v) => v && field.onChange(v)} aria-label="Adjustment type">
                {MODES.map((m) => <ToggleButton key={m.value} value={m.value}>{m.label}</ToggleButton>)}
              </ToggleButtonGroup>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
                {MODES.find((m) => m.value === field.value)?.help}
              </Typography>
            </Box>
          )}
        />
        <TextField
          label={mode === 'set' ? 'Counted stock' : 'Quantity'}
          type="number"
          autoFocus
          slotProps={{ input: { endAdornment: <InputAdornment position="end">{unit}</InputAdornment> }, htmlInput: { step: unit === 'PCS' ? 1 : '0.001', min: 0, inputMode: 'decimal' } }}
          {...register('qty')}
          error={Boolean(errors.qty)}
          helperText={errors.qty?.message}
        />
        <TextField label="Reason" placeholder="e.g. 2 tins damaged in transit" multiline minRows={2} {...register('reason')} error={Boolean(errors.reason)} helperText={errors.reason?.message} />
        <Box sx={{ display: 'flex', justifyContent: 'space-between', bgcolor: 'surface.muted', borderRadius: radius.md, px: 2, py: 1.25 }}>
          <Typography variant="body2" color="text.secondary">
            {formatQty(current)} {unit} → new stock
          </Typography>
          <Typography variant="subtitle2" sx={{ color: next < 0 ? 'error.main' : 'text.primary' }}>
            {formatQty(next)} {unit}
          </Typography>
        </Box>
        {next < 0 && <Alert severity="warning" variant="outlined">This would take stock below zero, so it will be refused.</Alert>}
      </DialogContent>
      <DialogFooter submit confirmLabel="Save adjustment" loading={isSubmitting} />
    </Dialog>
  );
}
