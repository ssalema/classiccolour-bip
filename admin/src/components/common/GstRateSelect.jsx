import { MenuItem, TextField } from '@mui/material';
import { Controller } from 'react-hook-form';
import { GST_RATES } from '../../config/constants';
import { formatNumber } from '../../utils/format';

/**
 * GST % picked from a fixed list. A saved record whose rate is not in the list (an older entry)
 * still shows that rate as an option, so opening it to edit does not change its GST.
 * `noneLabel` adds a blank choice (for an optional rate); `ariaLabel` names it where the label is not enough.
 */
export function GstRateSelect({ control, name = 'gstPercent', size, label = 'GST %', helperText = 'Split equally into CGST and SGST', noneLabel, ariaLabel }) {
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const current = field.value === '' || field.value === null || field.value === undefined ? '' : Number(field.value);
        const rates = current === '' || current === 0 || GST_RATES.includes(current) ? GST_RATES : [...GST_RATES, current].sort((a, b) => a - b);
        return (
          <TextField
            select
            label={label}
            size={size}
            name={field.name}
            inputRef={field.ref}
            value={current === 0 ? '' : current}
            onChange={(e) => field.onChange(e.target.value)}
            onBlur={field.onBlur}
            error={Boolean(fieldState.error)}
            helperText={fieldState.error?.message ?? helperText}
            slotProps={ariaLabel ? { htmlInput: { 'aria-label': ariaLabel } } : undefined}
          >
            {noneLabel && (
              <MenuItem value="">
                <em>{noneLabel}</em>
              </MenuItem>
            )}
            {rates.map((r) => (
              <MenuItem key={r} value={r}>
                {`${formatNumber(r)}%`}
              </MenuItem>
            ))}
          </TextField>
        );
      }}
    />
  );
}
