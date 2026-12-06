import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Box, Dialog, DialogContent, DialogTitle, TextField } from '@mui/material';
import { DialogCloseButton } from '../../components/common/DialogCloseButton';
import { DialogFooter } from '../../components/common/DialogFooter';
import { companyApi } from '../../api/services';
import { useApiMutation } from '../../hooks/useApiMutation';
import { applyServerErrors } from '../../utils/errors';

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const schema = z.object({
  name: z.string().trim().min(2, 'Company name must be at least 2 characters').max(120, 'Name is too long'),
  gstin: z.string().trim().toUpperCase().refine((v) => v === '' || GSTIN.test(v), 'Enter a valid 15-character GSTIN'),
  notes: z.string().trim().max(300, 'Notes are too long'),
});

const EMPTY = { name: '', gstin: '', notes: '' };

/** Add or edit a supplier. `company` = null adds. `onSaved(company)` runs after saving. */
export function CompanyFormDialog({ open, company, onClose, onSaved }) {
  const isEdit = Boolean(company?._id);
  const { register, handleSubmit, reset, setError, formState: { errors } } = useForm({ resolver: zodResolver(schema), defaultValues: EMPTY });

  useEffect(() => {
    if (open) {
      reset({
        ...EMPTY,
        ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, company?.[k] ?? ''])),
      });
    }
  }, [open, company, reset]);

  const mutation = useApiMutation((values) => (isEdit ? companyApi.update(company._id, values) : companyApi.create(values)), {
    onSuccess: (res) => {
      onSaved?.(res.data);
      onClose();
    },
  });

  const submit = handleSubmit((values) => mutation.mutateAsync(values).catch((error) => applyServerErrors(error, setError)));
  const text = (name, label, props = {}) => (
    <TextField label={label} {...register(name)} error={Boolean(errors[name])} helperText={errors[name]?.message ?? props.helperText} {...props} />
  );

  return (
    <Dialog open={open} onClose={mutation.isPending ? undefined : onClose} maxWidth="xs" fullWidth aria-labelledby="company-form-title">
      <Box component="form" noValidate onSubmit={submit}>
        <DialogTitle id="company-form-title" sx={{ pr: 7, pb: 1 }}>{isEdit ? 'Edit company' : 'Add company'}</DialogTitle>
        <DialogCloseButton onClose={onClose} disabled={mutation.isPending} />
        <DialogContent sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: '1fr', pt: '8px !important', pb: 1 }}>
          {text('name', 'Company name', { autoFocus: true, required: true })}
          {text('gstin', 'GSTIN', { slotProps: { htmlInput: { maxLength: 15, style: { textTransform: 'uppercase' } } }, helperText: 'Optional, for your records' })}
          {text('notes', 'Notes', { multiline: true, minRows: 2 })}
        </DialogContent>
        <DialogFooter submit confirmLabel={isEdit ? 'Save changes' : 'Add company'} loading={mutation.isPending} />
      </Box>
    </Dialog>
  );
}
