import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Box, Card, TextField } from '@mui/material';
import { cardPadding } from '../../theme/theme';
import { toLocalMobile } from '../../utils/format';
import { SectionHeader } from '../../components/common/SectionHeader';
import { PhoneField, phoneNumberSchema } from '../../components/common/PhoneField';
import { UnsavedChangesDialog } from '../../components/common/UnsavedChangesDialog';
import { SaveBar, changedValues, useSaveSettings } from './settingsShared';

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const schema = z.object({
  siteName: z.string().trim().min(2, 'Business name must be at least 2 characters').max(120, 'Business name is too long'),
  tagline: z.string().trim().max(160, 'Tagline is too long'),
  contactNumber: phoneNumberSchema,
  alternateNumber: phoneNumberSchema,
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
  contactNumber: toLocalMobile(s.contactNumber ?? ''),
  alternateNumber: toLocalMobile(s.alternateNumber ?? ''),
  email: s.email ?? '',
  address: s.address ?? '',
  gstin: s.gstin ?? '',
});

/** Business details printed on every bill and shown on the login page. */
export function BusinessSettings({ settings }) {
  const { register, handleSubmit, reset, setError, formState: { errors, isDirty, dirtyFields } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: toForm(settings),
  });
  useEffect(() => reset(toForm(settings)), [settings, reset]);
  const save = useSaveSettings({ setError });

  return (
    <Box component="form" noValidate onSubmit={handleSubmit((v) => save.mutate(changedValues(v, dirtyFields)))}>
      <Card sx={{ p: cardPadding }}>
        <SectionHeader title="Business information" subtitle="Printed on the top of every bill and shown on the login page." />
        <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
          <TextField label="Business name" required error={Boolean(errors.siteName)} helperText={errors.siteName?.message} {...register('siteName')} />
          <TextField label="Tagline" placeholder="Paints · Hardware · Colour Solutions" error={Boolean(errors.tagline)} helperText={errors.tagline?.message} {...register('tagline')} />
          <PhoneField label="Contact number" registration={register('contactNumber')} error={errors.contactNumber} />
          <PhoneField label="Alternate number" registration={register('alternateNumber')} error={errors.alternateNumber} />
          <TextField label="Email" type="email" error={Boolean(errors.email)} helperText={errors.email?.message} {...register('email')} />
          <TextField
            label="GSTIN"
            placeholder="27AAAAA0000A1Z5"
            error={Boolean(errors.gstin)}
            helperText={errors.gstin?.message ?? 'Shown on bills as information only. No GST is calculated.'}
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
