import { useEffect, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Box, Dialog, DialogContent, DialogTitle, TextField } from '@mui/material';
import { DialogCloseButton } from '../../components/common/DialogCloseButton';
import { DialogFooter } from '../../components/common/DialogFooter';
import { companyApi } from '../../api/services';
import { useApiMutation } from '../../hooks/useApiMutation';
import { applyServerErrors } from '../../utils/errors';

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const buildSchema = (gstinRequired) =>
  z.object({
    name: z.string().trim().min(2, 'Company name must be at least 2 characters').max(120, 'Name is too long'),
    gstin: z
      .string()
      .trim()
      .toUpperCase()
      .refine((v) => !gstinRequired || v !== '', 'Enter the GSTIN')
      .refine((v) => v === '' || GSTIN.test(v), 'Enter a valid 15-character GSTIN'),
  });

const EMPTY = { name: '', gstin: '' };

/**
 * Add or edit a supplier. `company` = null adds. `gstinRequired` makes the GSTIN mandatory (GST purchases)
 * and `note` says why the form opened. `onSaved(company)` runs after saving.
 */
export function CompanyFormDialog({ open, company, onClose, onSaved, gstinRequired = false, note }) {
  const isEdit = Boolean(company?._id);
  const schema = useMemo(() => buildSchema(gstinRequired), [gstinRequired]);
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
  // The validation error wins over the static hint, so the spread must not carry helperText.
  const text = (name, label, { helperText, ...props } = {}) => (
    <TextField label={label} {...register(name)} {...props} error={Boolean(errors[name])} helperText={errors[name]?.message ?? helperText} />
  );

  return (
    <Dialog open={open} onClose={mutation.isPending ? undefined : onClose} maxWidth="xs" fullWidth aria-labelledby="company-form-title">
      <Box component="form" noValidate onSubmit={submit}>
        <DialogTitle id="company-form-title" sx={{ pr: 7, pb: 1 }}>{isEdit ? 'Edit company' : 'Add company'}</DialogTitle>
        <DialogCloseButton onClose={onClose} disabled={mutation.isPending} />
        <DialogContent sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: '1fr', pt: '8px !important', pb: 1 }}>
          {note && <Alert severity="info" variant="outlined">{note}</Alert>}
          {text('name', 'Company name', { autoFocus: !gstinRequired, required: true })}
          {text('gstin', 'GSTIN', {
            autoFocus: gstinRequired,
            required: gstinRequired,
            slotProps: { htmlInput: { maxLength: 15, style: { textTransform: 'uppercase' } } },
            helperText: gstinRequired ? 'Required for GST purchases' : 'Optional, for your records',
          })}
        </DialogContent>
        <DialogFooter submit confirmLabel={isEdit ? 'Save changes' : 'Add company'} loading={mutation.isPending} />
      </Box>
    </Dialog>
  );
}
