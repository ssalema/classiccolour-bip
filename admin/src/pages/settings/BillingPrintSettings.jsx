import { useEffect, useMemo } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Alert, Box, Card, Divider, FormControlLabel, MenuItem, Switch, TextField, Typography,
} from '@mui/material';
import { cardPadding, radius } from '../../theme/theme';
import { now } from '../../utils/appTime';
import { formatNumber } from '../../utils/format';
import { SectionHeader } from '../../components/common/SectionHeader';
import { UnsavedChangesDialog } from '../../components/common/UnsavedChangesDialog';
import { SaveBar, useSaveSettings } from './settingsShared';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const PRINT_OPTIONS = [
  { key: 'showLogo', label: 'Logo' },
  { key: 'showTagline', label: 'Dealer in' },
  { key: 'showAddress', label: 'Address' },
  { key: 'showContact', label: 'Contact numbers & email' },
  { key: 'showGstin', label: 'GSTIN' },
  { key: 'showPaymentDetails', label: 'Payment details (paid, balance, advance)' },
  { key: 'showAmountInWords', label: 'Amount in words' },
  { key: 'showSignature', label: 'Signature line' },
];

const schema = z.object({
  billing: z.object({
    prefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,6}$/, 'Use 1-6 letters or digits, e.g. CC'),
    sequenceDigits: z.coerce.number().int().min(3, 'At least 3 digits').max(6, 'At most 6 digits'),
    fyStartMonth: z.coerce.number().int().min(1).max(12),
    footerMessage: z.string().trim().max(200, 'At most 200 characters'),
    terms: z.string().trim().max(500, 'At most 500 characters'),
    nextNumber: z.union([z.literal(''), z.coerce.number().int().min(1, 'Must be at least 1').max(999999, 'Too large')]),
  }),
  print: z.object({
    ...Object.fromEntries(PRINT_OPTIONS.map((o) => [o.key, z.boolean()])),
    signatureLabel: z.string().trim().max(60, 'At most 60 characters'),
  }),
});

const toForm = (s) => ({
  billing: {
    prefix: s.billing?.prefix ?? 'CC',
    sequenceDigits: s.billing?.sequenceDigits ?? 4,
    fyStartMonth: s.billing?.fyStartMonth ?? 4,
    footerMessage: s.billing?.footerMessage ?? '',
    terms: s.billing?.terms ?? '',
    nextNumber: '',
  },
  print: {
    ...Object.fromEntries(PRINT_OPTIONS.map((o) => [o.key, s.print?.[o.key] ?? true])),
    signatureLabel: s.print?.signatureLabel ?? 'Authorised Signatory',
  },
});

/** Financial-year label for today with the given start month, e.g. "26-27". */
function fyLabel(startMonth) {
  const today = now();
  const month = today.month() + 1;
  const start = month >= startMonth ? today.year() : today.year() - 1;
  if (startMonth === 1) return String(start);
  const pad = (n) => String(n % 100).padStart(2, '0');
  return `${pad(start)}-${pad(start + 1)}`;
}

/** Only the changed fields of each section, so a save never overwrites changes made elsewhere. */
function changedSections(values, dirty) {
  const body = {};
  for (const section of ['billing', 'print']) {
    const fields = Object.keys(dirty[section] ?? {}).filter((k) => dirty[section][k]);
    const part = Object.fromEntries(fields.map((k) => [k, values[section][k]]));
    if (section === 'billing' && part.nextNumber === '') delete part.nextNumber;
    if (Object.keys(part).length) body[section] = part;
  }
  return body;
}

export function BillingPrintSettings({ settings }) {
  const { register, control, handleSubmit, reset, setError, formState: { errors, isDirty, dirtyFields } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: toForm(settings),
  });
  useEffect(() => reset(toForm(settings)), [settings, reset]);
  const save = useSaveSettings({ setError });

  const [prefix, digits, startMonth, nextNumber] = useWatch({
    control,
    name: ['billing.prefix', 'billing.sequenceDigits', 'billing.fyStartMonth', 'billing.nextNumber'],
  });
  const numbering = settings.numbering ?? {};
  const preview = useMemo(() => {
    const p = String(prefix || 'CC').toUpperCase();
    const d = Math.min(6, Math.max(3, Number(digits) || 4));
    // The counter is never lowered, so a number at or below the bills issued has no effect.
    const seq = Math.max(Number(nextNumber) || 0, (numbering.billsThisYear ?? 0) + 1);
    return `${p}/${fyLabel(Number(startMonth) || 4)}/${String(seq).padStart(d, '0')}`;
  }, [prefix, digits, startMonth, nextNumber, numbering.billsThisYear]);

  const formatChanged = Boolean(dirtyFields.billing?.prefix || dirtyFields.billing?.sequenceDigits || dirtyFields.billing?.fyStartMonth);

  return (
    <Box component="form" noValidate onSubmit={handleSubmit((v) => save.mutate(changedSections(v, dirtyFields)))}>
      <Box sx={{ display: 'grid', gap: { xs: 2, sm: 2.5 }, gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, alignItems: 'start' }}>
        <Card sx={{ p: cardPadding }}>
          <SectionHeader title="Bill numbering" subtitle="Bills are numbered per financial year, e.g. CC/26-27/0001." />
          <Box sx={{ bgcolor: 'surface.muted', borderRadius: radius.md, p: 2, mb: 2.5, display: 'flex', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
            <Box>
              <Typography variant="caption" color="text.secondary">Next bill number</Typography>
              <Typography variant="h6" sx={{ fontVariantNumeric: 'tabular-nums', color: 'primary.main' }}>{preview}</Typography>
            </Box>
            <Box sx={{ textAlign: { sm: 'right' } }}>
              <Typography variant="caption" color="text.secondary">Financial year {numbering.financialYear ?? 'NA'}</Typography>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>{formatNumber(numbering.billsThisYear ?? 0)} bills so far</Typography>
            </Box>
          </Box>
          <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
            <TextField
              label="Prefix"
              error={Boolean(errors.billing?.prefix)}
              helperText={errors.billing?.prefix?.message ?? '1-6 letters or digits'}
              slotProps={{ htmlInput: { maxLength: 6, style: { textTransform: 'uppercase' } } }}
              {...register('billing.prefix')}
            />
            <TextField
              label="Number digits"
              type="number"
              error={Boolean(errors.billing?.sequenceDigits)}
              helperText={errors.billing?.sequenceDigits?.message ?? '3 to 6, e.g. 4 → 0001'}
              slotProps={{ htmlInput: { min: 3, max: 6 } }}
              {...register('billing.sequenceDigits')}
            />
            <Controller
              name="billing.fyStartMonth"
              control={control}
              render={({ field }) => (
                <TextField select label="Financial year starts in" helperText="April for the Indian financial year" {...field}>
                  {MONTHS.map((m, i) => (
                    <MenuItem key={m} value={i + 1}>{m}</MenuItem>
                  ))}
                </TextField>
              )}
            />
            <TextField
              label="Continue from number (optional)"
              type="number"
              placeholder={String((numbering.billsThisYear ?? 0) + 1)}
              error={Boolean(errors.billing?.nextNumber)}
              helperText={errors.billing?.nextNumber?.message ?? 'e.g. to carry on from a paper bill book. Never lowered.'}
              slotProps={{ htmlInput: { min: 1 } }}
              {...register('billing.nextNumber')}
            />
          </Box>
          {settings.hasBills && formatChanged && (
            <Alert severity="warning" sx={{ mt: 2.5 }}>
              Bills already exist. A new prefix, digit count or year start applies to new bills only; existing bill numbers stay as they are.
            </Alert>
          )}
          <Divider sx={{ my: 2.5 }} />
          <Box sx={{ display: 'grid', gap: 2.5 }}>
            <TextField
              label="Footer message"
              error={Boolean(errors.billing?.footerMessage)}
              helperText={errors.billing?.footerMessage?.message ?? 'Printed at the bottom of every bill'}
              {...register('billing.footerMessage')}
            />
            <TextField
              label="Terms (optional)"
              multiline
              minRows={2}
              error={Boolean(errors.billing?.terms)}
              helperText={errors.billing?.terms?.message}
              {...register('billing.terms')}
            />
          </Box>
        </Card>

        <Card sx={{ p: cardPadding }}>
          <SectionHeader title="A5 print layout" subtitle="Choose what appears on the printed bill and PDF." />
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, columnGap: 2 }}>
            {PRINT_OPTIONS.map((o) => (
              <Controller
                key={o.key}
                name={`print.${o.key}`}
                control={control}
                render={({ field }) => (
                  <FormControlLabel
                    control={<Switch color="secondary" checked={Boolean(field.value)} onChange={(e) => field.onChange(e.target.checked)} />}
                    label={<Typography variant="body2">{o.label}</Typography>}
                  />
                )}
              />
            ))}
          </Box>
          <TextField
            label="Signature label"
            sx={{ mt: 2 }}
            error={Boolean(errors.print?.signatureLabel)}
            helperText={errors.print?.signatureLabel?.message}
            {...register('print.signatureLabel')}
          />
          <Alert severity="info" variant="outlined" sx={{ mt: 2.5 }}>
            GST is added only on bills where it is switched on (CGST + SGST).
          </Alert>
        </Card>
      </Box>
      <SaveBar show={isDirty} saving={save.isPending} onDiscard={() => reset(toForm(settings))} />
      <UnsavedChangesDialog when={isDirty && !save.isPending} message="Your billing and print settings have not been saved. If you leave now, they will be lost." />
    </Box>
  );
}
