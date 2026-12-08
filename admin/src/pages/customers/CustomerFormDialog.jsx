import { useEffect, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Box, Dialog, DialogContent, DialogTitle, InputAdornment, TextField } from '@mui/material';
import { DialogCloseButton } from '../../components/common/DialogCloseButton';
import { DialogFooter } from '../../components/common/DialogFooter';
import { CONTACT_PATTERN, PhoneField } from '../../components/common/PhoneField';
import { customerApi } from '../../api/services';
import { useApiMutation } from '../../hooks/useApiMutation';
import { applyServerErrors } from '../../utils/errors';
import { toLocalContact } from '../../utils/format';

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const buildSchema = (gstinRequired) =>
  z.object({
    name: z.string().trim().min(1, 'Customer name is required').max(120, 'Name is too long'),
    phone: z.string().trim().regex(CONTACT_PATTERN, 'Enter a valid 10-digit contact number'),
    gstin: z
      .string()
      .trim()
      .toUpperCase()
      .refine((v) => !gstinRequired || v !== '', 'Enter the GSTIN')
      .refine((v) => v === '' || GSTIN.test(v), 'Enter a valid 15-character GSTIN'),
    address: z.string().trim().max(300, 'Address is too long'),
    openingBalance: z.preprocess(
      (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
      z.number({ error: 'Opening balance must be a number' }).min(0, 'Opening balance cannot be negative').optional(),
    ),
  });

const rupee = { input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> }, htmlInput: { step: '0.01', min: 0, inputMode: 'decimal' } };

/**
 * Add or edit a customer. `customer` = null adds; a customer without `_id` adds with those details filled in.
 * `gstinRequired` makes the GSTIN mandatory (GST bills) and `note` says why the form opened.
 * `onSaved(customer)` runs after saving.
 */
export function CustomerFormDialog({ open, customer, onClose, onSaved, gstinRequired = false, note }) {
  const isEdit = Boolean(customer?._id);
  const schema = useMemo(() => buildSchema(gstinRequired), [gstinRequired]);
  const { register, handleSubmit, reset, setError, formState: { errors } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { name: '', phone: '', gstin: '', address: '', openingBalance: '' },
  });

  useEffect(() => {
    if (open) {
      reset({
        name: customer?.name ?? '',
        phone: toLocalContact(customer?.phone ?? ''),
        gstin: customer?.gstin ?? '',
        address: customer?.address ?? '',
        openingBalance: '',
      });
    }
  }, [open, customer, reset]);

  const mutation = useApiMutation(({ openingBalance, ...values }) => (
    isEdit ? customerApi.update(customer._id, values) : customerApi.create({ ...values, openingBalance: openingBalance ?? 0 })
  ), {
    onSuccess: (res) => {
      onSaved?.(res.data);
      onClose();
    },
  });

  const submit = handleSubmit((values) =>
    mutation.mutateAsync(values).catch((error) => applyServerErrors(error, setError)),
  );

  return (
    <Dialog open={open} onClose={mutation.isPending ? undefined : onClose} maxWidth="xs" fullWidth aria-labelledby="customer-form-title">
      <Box component="form" noValidate onSubmit={submit}>
        <DialogTitle id="customer-form-title" sx={{ pr: 7, pb: 1 }}>{isEdit ? 'Edit customer' : 'Add customer'}</DialogTitle>
        <DialogCloseButton onClose={onClose} disabled={mutation.isPending} />
        <DialogContent sx={{ display: 'grid', gap: 2.5, pt: '8px !important', pb: 1 }}>
          {note && <Alert severity="info" variant="outlined">{note}</Alert>}
          <TextField label="Customer name" autoFocus={!gstinRequired} required {...register('name')} error={Boolean(errors.name)} helperText={errors.name?.message} />
          <PhoneField
            label="Contact number"
            required
            registration={register('phone')}
            error={errors.phone}
            helperText={isEdit ? 'Bills already printed keep the number they were saved with.' : 'Used to find the customer at the counter.'}
          />
          <TextField
            label="GSTIN"
            required={gstinRequired}
            autoFocus={gstinRequired}
            {...register('gstin')}
            slotProps={{ htmlInput: { maxLength: 15, style: { textTransform: 'uppercase' } } }}
            error={Boolean(errors.gstin)}
            helperText={errors.gstin?.message ?? (gstinRequired ? 'Required for GST bills' : 'Optional')}
          />
          <TextField label="Address" multiline minRows={2} {...register('address')} error={Boolean(errors.address)} helperText={errors.address?.message} />
          {!isEdit && (
            <TextField
              label="Opening balance"
              type="number"
              slotProps={rupee}
              {...register('openingBalance')}
              error={Boolean(errors.openingBalance)}
              helperText={errors.openingBalance?.message || 'Amount already pending from before (optional)'}
            />
          )}
        </DialogContent>
        <DialogFooter submit confirmLabel={isEdit ? 'Save changes' : 'Add customer'} loading={mutation.isPending} />
      </Box>
    </Dialog>
  );
}
