import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Box, Dialog, DialogContent, DialogTitle, TextField } from '@mui/material';
import { DialogCloseButton } from '../../components/common/DialogCloseButton';
import { DialogFooter } from '../../components/common/DialogFooter';
import { CONTACT_PATTERN, PhoneField } from '../../components/common/PhoneField';
import { customerApi } from '../../api/services';
import { useApiMutation } from '../../hooks/useApiMutation';
import { applyServerErrors } from '../../utils/errors';
import { toLocalContact } from '../../utils/format';

const schema = z.object({
  name: z.string().trim().min(1, 'Customer name is required').max(120, 'Name is too long'),
  phone: z.string().trim().regex(CONTACT_PATTERN, 'Enter a valid 10-digit contact number'),
  address: z.string().trim().max(300, 'Address is too long'),
  notes: z.string().trim().max(300, 'Notes are too long'),
});

/** Add or edit a customer. `customer` = null adds. `onSaved(customer)` runs after saving. */
export function CustomerFormDialog({ open, customer, onClose, onSaved }) {
  const isEdit = Boolean(customer?._id);
  const { register, handleSubmit, reset, setError, formState: { errors } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { name: '', phone: '', address: '', notes: '' },
  });

  useEffect(() => {
    if (open) {
      reset({
        name: customer?.name ?? '',
        phone: toLocalContact(customer?.phone ?? ''),
        address: customer?.address ?? '',
        notes: customer?.notes ?? '',
      });
    }
  }, [open, customer, reset]);

  const mutation = useApiMutation((values) => (isEdit ? customerApi.update(customer._id, values) : customerApi.create(values)), {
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
          <TextField label="Customer name" autoFocus required {...register('name')} error={Boolean(errors.name)} helperText={errors.name?.message} />
          <PhoneField
            label="Contact number"
            required
            registration={register('phone')}
            error={errors.phone}
            helperText={isEdit ? 'Bills already printed keep the number they were saved with.' : 'Used to find the customer at the counter.'}
          />
          <TextField label="Address" multiline minRows={2} {...register('address')} error={Boolean(errors.address)} helperText={errors.address?.message} />
          <TextField label="Notes" multiline minRows={2} {...register('notes')} error={Boolean(errors.notes)} helperText={errors.notes?.message} />
        </DialogContent>
        <DialogFooter submit confirmLabel={isEdit ? 'Save changes' : 'Add customer'} loading={mutation.isPending} />
      </Box>
    </Dialog>
  );
}
