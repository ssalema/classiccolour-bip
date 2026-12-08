import { useEffect } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Box, Button, Card, IconButton, TextField, Tooltip, Typography } from '@mui/material';
import { Plus, X } from 'lucide-react';
import { cardPadding } from '../../theme/theme';
import { toLocalContact } from '../../utils/format';
import { MAX_CONTACT_NUMBERS } from '../../config/constants';
import { SectionHeader } from '../../components/common/SectionHeader';
import { PhoneField, phoneNumberSchema } from '../../components/common/PhoneField';
import { UnsavedChangesDialog } from '../../components/common/UnsavedChangesDialog';
import { SaveBar, changedValues, useSaveSettings } from './settingsShared';

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const schema = z.object({
  siteName: z.string().trim().min(2, 'Business name must be at least 2 characters').max(120, 'Business name is too long'),
  tagline: z.string().trim().max(160, '"Dealer in" text is too long'),
  contactNumbers: z
    .array(z.object({ value: phoneNumberSchema }))
    .max(MAX_CONTACT_NUMBERS)
    .superRefine((rows, ctx) => {
      const seen = new Set();
      rows.forEach(({ value }, i) => {
        if (value && seen.has(value)) ctx.addIssue({ code: 'custom', path: [i, 'value'], message: 'This number is already added' });
        seen.add(value);
      });
    }),
  email: z.union([z.literal(''), z.string().trim().email('Enter a valid email address').max(120)]),
  address: z.string().trim().max(500, 'Address is too long'),
  gstin: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => v === '' || GSTIN.test(v), 'Enter a valid 15-character GSTIN'),
});

const toForm = (s) => ({
  siteName: s.siteName ?? '',
  tagline: s.tagline ?? '',
  contactNumbers: (s.contactNumbers?.length ? s.contactNumbers : ['']).map((n) => ({ value: toLocalContact(n) })),
  email: s.email ?? '',
  address: s.address ?? '',
  gstin: s.gstin ?? '',
});

const filledNumbers = (rows) => rows.map((r) => r.value.trim()).filter(Boolean);

/** Changed fields only; numbers are compared by value since a removed row isn't always marked dirty. */
function toBody(values, dirtyFields, settings) {
  const { contactNumbers: _rows, ...rest } = changedValues(values, dirtyFields);
  const saved = (settings.contactNumbers ?? []).map(toLocalContact);
  const numbers = filledNumbers(values.contactNumbers);
  // Blank rows are kept so server errors line up with the rows on screen; the server drops them.
  return JSON.stringify(numbers) === JSON.stringify(saved) ? rest : { ...rest, contactNumbers: values.contactNumbers.map((r) => r.value) };
}

/** Business details printed on every bill and shown on the login page. */
export function BusinessSettings({ settings }) {
  const { control, register, handleSubmit, reset, setError, formState: { errors, isDirty, dirtyFields } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: toForm(settings),
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'contactNumbers' });
  useEffect(() => reset(toForm(settings)), [settings, reset]);
  // Server paths are "contactNumbers.1"; the form field is "contactNumbers.1.value".
  const save = useSaveSettings({
    setError: (field, error) => setError(/^contactNumbers\.\d+$/.test(field) ? `${field}.value` : field, error),
  });

  return (
    <Box component="form" noValidate onSubmit={handleSubmit((v) => save.mutate(toBody(v, dirtyFields, settings)))}>
      <Card sx={{ p: cardPadding }}>
        <SectionHeader title="Business information" subtitle="Printed on the top of every bill and shown on the login page." />
        <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
          <TextField label="Business name" required error={Boolean(errors.siteName)} helperText={errors.siteName?.message} {...register('siteName')} />
          <TextField label="Dealer in" placeholder="Paints · Hardware · Colour Solutions" error={Boolean(errors.tagline)} helperText={errors.tagline?.message} {...register('tagline')} />
          <Box sx={{ gridColumn: { md: '1 / -1' } }}>
            <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
              Contact numbers
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
              All numbers print on bills in this order. Up to {MAX_CONTACT_NUMBERS}.
            </Typography>
            <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(3, 1fr)' } }}>
              {fields.map((field, index) => (
                <PhoneField
                  key={field.id}
                  label={index === 0 ? 'Contact number' : `Contact number ${index + 1}`}
                  registration={register(`contactNumbers.${index}.value`)}
                  error={errors.contactNumbers?.[index]?.value}
                  endAdornment={
                    fields.length > 1 ? (
                      <Tooltip title="Remove number">
                        <IconButton size="small" edge="end" aria-label={`Remove contact number ${index + 1}`} onClick={() => remove(index)}>
                          <X size={16} />
                        </IconButton>
                      </Tooltip>
                    ) : null
                  }
                />
              ))}
            </Box>
            {fields.length < MAX_CONTACT_NUMBERS && (
              <Button size="small" startIcon={<Plus size={16} />} onClick={() => append({ value: '' })} sx={{ mt: 1.5 }}>
                Add number
              </Button>
            )}
          </Box>
          <TextField label="Email" type="email" error={Boolean(errors.email)} helperText={errors.email?.message} {...register('email')} />
          <TextField
            label="GSTIN"
            placeholder="27AAAAA0000A1Z5"
            error={Boolean(errors.gstin)}
            helperText={errors.gstin?.message ?? 'Shown on bills. GST is added only on bills where it is switched on.'}
            slotProps={{ htmlInput: { style: { textTransform: 'uppercase' }, maxLength: 15 } }}
            {...register('gstin')}
          />
          <TextField
            label="Address"
            multiline
            minRows={3}
            sx={{ gridColumn: { md: '1 / -1' } }}
            error={Boolean(errors.address)}
            helperText={errors.address?.message}
            {...register('address')}
          />
        </Box>
        <Alert severity="info" variant="outlined" sx={{ mt: 2.5 }}>
          Changes apply to bills printed from now on. Bills already printed keep their old details.
        </Alert>
      </Card>
      <SaveBar show={isDirty} saving={save.isPending} onDiscard={() => reset(toForm(settings))} />
      <UnsavedChangesDialog when={isDirty && !save.isPending} message="Your business details have not been saved. If you leave now, they will be lost." />
    </Box>
  );
}
