import { InputAdornment, TextField } from '@mui/material';
import { z } from 'zod';
import { toLocalContact } from '../../utils/format';

export const CONTACT_PATTERN = /^[6-9]\d{9}$/;

/** Optional Indian contact number (clients are reached on their contact numbers). */
export const contactNumberSchema = z
  .string()
  .trim()
  .refine((v) => v === '' || CONTACT_PATTERN.test(v), 'Enter a valid 10-digit contact number');

/** Optional 10-digit number that may also be a landline with STD code (business contact). */
export const phoneNumberSchema = z
  .string()
  .trim()
  .refine((v) => v === '' || /^\d{10}$/.test(v), 'Enter a valid 10-digit phone number');

/** 10-digit Indian number with a fixed +91 prefix; pasted "+91 98765 43210" is trimmed to 10 digits. */
export function PhoneField({ label = 'Contact number', registration, error, helperText, endAdornment, ...rest }) {
  const { ref, onChange, ...field } = registration;
  return (
    <TextField
      {...rest}
      {...field}
      // On the <input> itself so setFocus() lands in the field.
      inputRef={ref}
      label={label}
      type="tel"
      placeholder="9876543210"
      error={Boolean(error)}
      helperText={error?.message ?? helperText}
      onChange={(e) => {
        e.target.value = toLocalContact(e.target.value).slice(0, 10);
        onChange(e);
      }}
      slotProps={{
        input: {
          startAdornment: (
            <InputAdornment
              position="start"
              sx={{ alignSelf: 'stretch', height: 'auto', maxHeight: 'none', m: 0, mr: 1.5, pr: 1.5, borderRight: 1, borderColor: 'divider' }}
            >
              +91
            </InputAdornment>
          ),
          endAdornment: endAdornment ? <InputAdornment position="end">{endAdornment}</InputAdornment> : undefined,
        },
        // No maxLength: a pasted "+91 98765 43210" is trimmed in onChange.
        htmlInput: { inputMode: 'numeric' },
      }}
    />
  );
}
