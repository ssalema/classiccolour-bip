import { useEffect } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Box, Card, FormControlLabel, Switch, TextField, Typography } from '@mui/material';
import { cardPadding } from '../../theme/theme';
import { SectionHeader } from '../../components/common/SectionHeader';
import { UnsavedChangesDialog } from '../../components/common/UnsavedChangesDialog';
import { SaveBar, changedValues, useSaveSettings } from './settingsShared';

const schema = z.object({
  allowNegativeStock: z.boolean(),
  defaultLowStockThreshold: z.coerce.number({ error: 'Enter a number' }).min(0, 'Cannot be negative').max(100000, 'Too large'),
});

const toForm = (s) => ({
  allowNegativeStock: Boolean(s.inventory?.allowNegativeStock),
  defaultLowStockThreshold: s.inventory?.defaultLowStockThreshold ?? 5,
});

export function InventorySettings({ settings }) {
  const { register, control, handleSubmit, reset, setError, formState: { errors, isDirty, dirtyFields } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: toForm(settings),
  });
  useEffect(() => reset(toForm(settings)), [settings, reset]);
  const save = useSaveSettings({ setError });
  const allowNegative = useWatch({ control, name: 'allowNegativeStock' });

  return (
    <Box component="form" noValidate onSubmit={handleSubmit((v) => save.mutate({ inventory: changedValues(v, dirtyFields) }))}>
      <Card sx={{ p: cardPadding, maxWidth: 760 }}>
        <SectionHeader title="Stock rules" subtitle="How bills and purchases treat product stock." />
        <Controller
          name="allowNegativeStock"
          control={control}
          render={({ field }) => (
            <Box sx={{ mb: 2 }}>
              <FormControlLabel
                control={<Switch color="secondary" checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />}
                label="Allow billing when stock is not enough"
              />
              <Typography variant="body2" color="text.secondary" sx={{ ml: 6 }}>
                Off (recommended): a bill that needs more stock than is available is refused, so stock never goes below zero.
              </Typography>
            </Box>
          )}
        />
        {allowNegative && (
          <Alert severity="warning" sx={{ mb: 2.5 }}>
            Stock can go negative. Use this only while you are still entering opening stock, then turn it off again.
          </Alert>
        )}
        <TextField
          label="Default low-stock level"
          type="number"
          sx={{ maxWidth: 320 }}
          error={Boolean(errors.defaultLowStockThreshold)}
          helperText={errors.defaultLowStockThreshold?.message ?? 'Used for new products; each product can set its own.'}
          slotProps={{ htmlInput: { min: 0, step: 'any' } }}
          {...register('defaultLowStockThreshold')}
        />
      </Card>
      <SaveBar show={isDirty} saving={save.isPending} onDiscard={() => reset(toForm(settings))} />
      <UnsavedChangesDialog when={isDirty && !save.isPending} message="Your inventory settings have not been saved. If you leave now, they will be lost." />
    </Box>
  );
}
