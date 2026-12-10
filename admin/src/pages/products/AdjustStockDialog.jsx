import { useEffect, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Alert, Box, Dialog, DialogContent, DialogTitle, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import { productApi } from '../../api/services';
import { useApiMutation } from '../../hooks/useApiMutation';
import { applyServerErrors } from '../../utils/errors';
import { newRequestId } from '../../utils/requestId';
import { formatQty } from './format';
import { radius } from '../../theme/theme';
import { DialogCloseButton } from '../../components/common/DialogCloseButton';
import { DialogFooter } from '../../components/common/DialogFooter';
import { NOTE_MAX, NoteField } from '../../components/common/NoteField';
import { ProductPicker } from '../../components/common/ProductPicker';

const MODES = [
  { value: 'add', label: 'Add', help: 'Stock found or returned to the shelf' },
  { value: 'remove', label: 'Remove', help: 'Damaged, expired or missing stock' },
  { value: 'set', label: 'Set count', help: 'Physical count: stock becomes exactly this' },
];

const roundQty = (v) => Math.round((Number(v) || 0) * 1000) / 1000;

/**
 * Manual stock correction with a required reason; every change is logged as a stock movement.
 * Without a `product` (opened from the products list) it asks which product to adjust first.
 */
export function AdjustStockDialog({ open, onClose, product }) {
  const [picked, setPicked] = useState(null);
  const [pickError, setPickError] = useState('');
  const target = product ?? picked;

  const schema = z
    .object({
      mode: z.enum(['add', 'remove', 'set']),
      // A blank count is an error, never 0 (which would wipe the stock in "set" mode).
      qty: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number({ error: 'Enter a quantity' }).int('Whole numbers only').min(0, 'Quantity cannot be negative')),
      reason: z.string().trim().min(3, 'Enter a reason (at least 3 characters)').max(NOTE_MAX, 'Too long'),
    })
    .refine((v) => v.mode === 'set' || v.qty > 0, { path: ['qty'], message: 'Quantity must be greater than 0' });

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
    setPicked(null);
    setPickError('');
  }, [open, reset]);

  const adjust = useApiMutation((body) => productApi.adjustStock(target._id, { ...body, requestId: requestId.current }), { onSuccess: onClose });

  const mode = watch('mode');
  const qty = roundQty(watch('qty'));
  const current = target?.stock ?? 0;
  const next = mode === 'add' ? roundQty(current + qty) : mode === 'remove' ? roundQty(current - qty) : qty;

  const submit = handleSubmit(async (values) => {
    if (!target) {
      setPickError('Choose a product');
      return;
    }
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
        {product && <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 400 }}>{product.name}</Typography>}
      </DialogTitle>
      <DialogCloseButton onClose={onClose} disabled={isSubmitting} />
      <DialogContent sx={{ display: 'grid', gap: 2, pt: '8px !important' }}>
        {!product && (
          <ProductPicker
            size="medium"
            autoFocus
            value={picked}
            onChange={(p) => {
              setPicked(p);
              if (p) setPickError('');
            }}
            error={Boolean(pickError)}
            helperText={pickError || undefined}
          />
        )}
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
          autoFocus={Boolean(product)}
          slotProps={{ htmlInput: { step: 1, min: 0, inputMode: 'numeric' } }}
          {...register('qty')}
          error={Boolean(errors.qty)}
          helperText={errors.qty?.message}
        />
        <NoteField label="Reason" placeholder="e.g. 2 tins damaged in transit" field={register('reason')} error={errors.reason} />
        <Box sx={{ display: 'flex', justifyContent: 'space-between', bgcolor: 'surface.muted', borderRadius: radius.md, px: 2, py: 1.25 }}>
          <Typography variant="body2" color="text.secondary">
            {formatQty(current)} → new stock
          </Typography>
          <Typography variant="subtitle2" sx={{ color: next < 0 ? 'error.main' : 'text.primary' }}>
            {formatQty(next)}
          </Typography>
        </Box>
        {next < 0 && <Alert severity="warning" variant="outlined">This would take stock below zero, so it will be refused.</Alert>}
      </DialogContent>
      <DialogFooter submit confirmLabel="Save adjustment" loading={isSubmitting} />
    </Dialog>
  );
}
