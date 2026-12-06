import { useEffect, useState } from 'react';
import { useSnackbar } from 'notistack';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Box, Dialog, DialogContent, DialogTitle, FormControlLabel, InputAdornment, MenuItem, Switch, TextField, Typography,
} from '@mui/material';
import { productApi } from '../../api/services';
import { UNIT_OPTIONS } from '../../config/constants';
import { useApiMutation } from '../../hooks/useApiMutation';
import { applyServerErrors } from '../../utils/errors';
import { DialogCloseButton } from '../../components/common/DialogCloseButton';
import { DialogFooter } from '../../components/common/DialogFooter';
import { ImagePickerBox } from '../../components/common/ImagePickerBox';
import { getErrorMessage } from '../../utils/errors';

const optionalNumber = (label) =>
  z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
    z.number({ error: `${label} must be a number` }).min(0, `${label} cannot be negative`).optional(),
  );

const schema = z
  .object({
    name: z.string().trim().min(1, 'Product name is required').max(150, 'Name is too long'),
    unit: z.enum(['L', 'KG', 'PCS'], { error: 'Choose a unit' }),
    purchasePrice: optionalNumber('Purchase price'),
    sellingPrice: optionalNumber('Selling price'),
    lowStockThreshold: optionalNumber('Low-stock level'),
    openingStock: optionalNumber('Opening stock'),
    isActive: z.boolean(),
  })
  .refine((v) => v.unit !== 'PCS' || !v.openingStock || Number.isInteger(v.openingStock), {
    path: ['openingStock'],
    message: 'Pieces must be a whole number',
  });

const toForm = (p) => ({
  name: p?.name ?? '',
  unit: p?.unit ?? 'L',
  purchasePrice: p ? String(p.purchasePrice ?? '') : '',
  sellingPrice: p ? String(p.sellingPrice ?? '') : '',
  lowStockThreshold: p ? String(p.lowStockThreshold ?? '') : '',
  openingStock: '',
  isActive: p?.isActive ?? true,
});

const rupee = { input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> }, htmlInput: { step: '0.01', min: 0, inputMode: 'decimal' } };

/** Add or edit a product. Stock itself only changes through purchases, bills and stock adjustments. */
export function ProductFormDialog({ open, onClose, product, onSaved }) {
  const isEdit = Boolean(product);
  // The server refuses a unit change once stock history exists; lock it here when that is likely.
  const unitLocked = isEdit && (product.stock !== 0 || Boolean(product.lastPurchaseAt));
  const { control, register, handleSubmit, reset, watch, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: toForm(product),
  });

  const { enqueueSnackbar } = useSnackbar();
  // Image change staged until Save: null (none) | { file, preview } | 'remove'.
  const [pendingImage, setPendingImage] = useState(null);
  const [progress, setProgress] = useState(null);

  useEffect(() => {
    if (open) {
      reset(toForm(product));
      setPendingImage(null);
      setProgress(null);
    }
  }, [open, product, reset]);

  // Free the local preview when it is replaced or the dialog closes.
  useEffect(() => () => pendingImage?.preview && URL.revokeObjectURL(pendingImage.preview), [pendingImage]);

  const save = useApiMutation((body) => (isEdit ? productApi.update(product._id, body) : productApi.create(body)));
  const uploadImage = useApiMutation(({ id, file }) => productApi.uploadImage(id, file, setProgress), { silent: true });
  const removeImage = useApiMutation((id) => productApi.removeImage(id), { silent: true });

  const savedUrl = product?.image?.url;
  const imageSrc = pendingImage === 'remove' ? null : pendingImage?.preview || savedUrl;

  const unit = watch('unit');

  const submit = handleSubmit(async (v) => {
    const body = {
      name: v.name,
      purchasePrice: v.purchasePrice ?? 0,
      sellingPrice: v.sellingPrice ?? 0,
      isActive: v.isActive,
      ...(v.lowStockThreshold !== undefined ? { lowStockThreshold: v.lowStockThreshold } : {}),
      ...(unitLocked ? {} : { unit: v.unit }),
      ...(isEdit ? {} : { openingStock: v.openingStock ?? 0 }),
    };
    let saved;
    try {
      saved = (await save.mutateAsync(body)).data;
    } catch (error) {
      applyServerErrors(error, setError);
      return;
    }
    // The product is saved; an image problem now is reported but does not undo it (edit to retry).
    try {
      if (pendingImage?.file) {
        setProgress(0);
        saved = (await uploadImage.mutateAsync({ id: saved._id, file: pendingImage.file })).data ?? saved;
      } else if (pendingImage === 'remove') {
        saved = (await removeImage.mutateAsync(saved._id)).data ?? saved;
      }
    } catch (error) {
      // useApiMutation already showed why; say what state things are in.
      enqueueSnackbar(`Product saved without the image change (${getErrorMessage(error)}). Edit it to try again.`, { variant: 'warning' });
    } finally {
      setProgress(null);
    }
    onClose();
    onSaved?.(saved);
  });

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth component="form" onSubmit={submit} noValidate>
      <DialogTitle sx={{ pr: 7 }}>{isEdit ? 'Edit product' : 'Add product'}</DialogTitle>
      <DialogCloseButton onClose={onClose} disabled={isSubmitting} />
      <DialogContent sx={{ pt: '8px !important' }}>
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
          <Controller
            name="unit"
            control={control}
            render={({ field }) => (
              <TextField
                select
                label="Unit"
                {...field}
                disabled={unitLocked}
                error={Boolean(errors.unit)}
                helperText={errors.unit?.message || (unitLocked ? 'Locked once the product has stock history' : 'PCS is counted in whole numbers')}
              >
                {UNIT_OPTIONS.map((u) => <MenuItem key={u.value} value={u.value}>{u.label}</MenuItem>)}
              </TextField>
            )}
          />
          <TextField
            label="Low-stock level"
            type="number"
            slotProps={{ input: { endAdornment: <InputAdornment position="end">{unit}</InputAdornment> }, htmlInput: { step: unit === 'PCS' ? 1 : '0.001', min: 0 } }}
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
            helperText={errors.sellingPrice?.message || `Per ${unit}; changes are kept in price history`}
          />
          {!isEdit && (
            <TextField
              label="Opening stock"
              type="number"
              slotProps={{ input: { endAdornment: <InputAdornment position="end">{unit}</InputAdornment> }, htmlInput: { step: unit === 'PCS' ? 1 : '0.001', min: 0 } }}
              {...register('openingStock')}
              error={Boolean(errors.openingStock)}
              helperText={errors.openingStock?.message || 'Stock already on the shelf (optional)'}
            />
          )}
          <Box sx={{ gridColumn: { sm: '1 / -1' } }}>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>Product image</Typography>
            <ImagePickerBox
              src={imageSrc}
              alt={product?.name}
              label="product image"
              progress={progress}
              disabled={isSubmitting}
              onPick={(file) => setPendingImage({ file, preview: URL.createObjectURL(file) })}
              onRemove={() => setPendingImage(savedUrl ? 'remove' : null)}
              sx={{ height: 150 }}
            />
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
              Optional · shown in lists and the bill product picker · PNG, JPG or WEBP, up to 2 MB
            </Typography>
          </Box>
          {isEdit && (
            <Controller
              name="isActive"
              control={control}
              render={({ field }) => (
                <Box sx={{ gridColumn: { sm: '1 / -1' } }}>
                  <FormControlLabel control={<Switch checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />} label="Active" />
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', ml: 6 }}>
                    Inactive products are hidden from new bills and purchases but keep their history.
                  </Typography>
                </Box>
              )}
            />
          )}
        </Box>
      </DialogContent>
      <DialogFooter submit confirmLabel={isEdit ? 'Save changes' : 'Add product'} loading={isSubmitting} />
    </Dialog>
  );
}
