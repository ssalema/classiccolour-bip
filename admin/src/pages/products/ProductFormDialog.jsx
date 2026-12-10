import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Box, Dialog, DialogContent, DialogTitle, InputAdornment, TextField,
} from '@mui/material';
import { productApi } from '../../api/services';
import { useApiMutation } from '../../hooks/useApiMutation';
import { applyServerErrors } from '../../utils/errors';
import { DialogCloseButton } from '../../components/common/DialogCloseButton';
import { DialogFooter } from '../../components/common/DialogFooter';
import { GstRateSelect } from '../../components/common/GstRateSelect';

const optionalNumber = (label, { whole = false } = {}) =>
  z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
    z.number({ error: `${label} must be a number` })
      .min(0, `${label} cannot be negative`)
      .refine((n) => !whole || Number.isInteger(n), `${label} must be a whole number`)
      .optional(),
  );

const schema = z
  .object({
    name: z.string().trim().min(1, 'Product name is required').max(150, 'Name is too long'),
    purchasePrice: optionalNumber('Purchase price'),
    sellingPrice: optionalNumber('Selling price'),
    gstPercent: optionalNumber('GST %'),
    lowStockThreshold: optionalNumber('Low-stock level', { whole: true }),
    openingStock: optionalNumber('Opening stock', { whole: true }),
  });

const toForm = (p) => ({
  name: p?.name ?? '',
  purchasePrice: p ? String(p.purchasePrice ?? '') : '',
  sellingPrice: p ? String(p.sellingPrice ?? '') : '',
  gstPercent: p?.gstPercent || '',
  lowStockThreshold: p ? String(p.lowStockThreshold ?? '') : '',
  openingStock: '',
});

const rupee = { input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> }, htmlInput: { step: '0.01', min: 0, inputMode: 'decimal' } };

/** Add or edit a product. Stock itself only changes through purchases, bills and stock adjustments. */
export function ProductFormDialog({ open, onClose, product, onSaved }) {
  const isEdit = Boolean(product);
  const { control, register, handleSubmit, reset, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: toForm(product),
  });

  useEffect(() => {
    if (open) reset(toForm(product));
  }, [open, product, reset]);

  const save = useApiMutation((body) => (isEdit ? productApi.update(product._id, body) : productApi.create(body)));

  const submit = handleSubmit(async (v) => {
    const body = {
      name: v.name,
      purchasePrice: v.purchasePrice ?? 0,
      sellingPrice: v.sellingPrice ?? 0,
      gstPercent: v.gstPercent ?? 0,
      ...(v.lowStockThreshold !== undefined ? { lowStockThreshold: v.lowStockThreshold } : {}),
      ...(isEdit ? {} : { openingStock: v.openingStock ?? 0 }),
    };
    let saved;
    try {
      saved = (await save.mutateAsync(body)).data;
    } catch (error) {
      applyServerErrors(error, setError);
      return;
    }
    onClose();
    onSaved?.(saved);
  });

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth component="form" onSubmit={submit} noValidate>
      <DialogTitle sx={{ pr: 7 }}>{isEdit ? 'Edit product' : 'Add product'}</DialogTitle>
      <DialogCloseButton onClose={onClose} disabled={isSubmitting} />
      <DialogContent sx={{ pt: '8px !important', pb: 1 }}>
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
          <TextField
            label="Product name"
            placeholder="e.g. Royal Interior Emulsion – White"
            autoFocus
            {...register('name')}
            error={Boolean(errors.name)}
            helperText={errors.name?.message}
            sx={{ gridColumn: { sm: '1 / -1' } }}
          />
          <TextField
            label="Low-stock level"
            type="number"
            slotProps={{ htmlInput: { step: 1, min: 0, inputMode: 'numeric' } }}
            {...register('lowStockThreshold')}
            error={Boolean(errors.lowStockThreshold)}
            helperText={errors.lowStockThreshold?.message || (isEdit ? 'Alert when stock falls to this' : 'Blank uses the default from Settings')}
          />
          <TextField
            label="Purchase price"
            type="number"
            slotProps={rupee}
            {...register('purchasePrice')}
            error={Boolean(errors.purchasePrice)}
            helperText={errors.purchasePrice?.message || 'Updated automatically by purchases'}
          />
          <TextField
            label="Selling price"
            type="number"
            slotProps={rupee}
            {...register('sellingPrice')}
            error={Boolean(errors.sellingPrice)}
            helperText={errors.sellingPrice?.message || 'Per item; changes are kept in price history'}
          />
          <GstRateSelect control={control} noneLabel="Not set" helperText="Filled in on GST purchases" />
          {!isEdit && (
            <TextField
              label="Opening stock"
              type="number"
              slotProps={{ htmlInput: { step: 1, min: 0, inputMode: 'numeric' } }}
              {...register('openingStock')}
              error={Boolean(errors.openingStock)}
              helperText={errors.openingStock?.message || 'Stock already on the shelf (optional)'}
            />
          )}
        </Box>
      </DialogContent>
      <DialogFooter submit confirmLabel={isEdit ? 'Save changes' : 'Add product'} loading={isSubmitting} />
    </Dialog>
  );
}
