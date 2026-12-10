import { TextField } from '@mui/material';

/** A short remark (payment note, void / adjustment reason): two lines, about as much as the box shows. */
export const NOTE_MAX = 100;

/**
 * Two-line text box for a short remark. `field` is react-hook-form's `register(name)` result.
 * A second line break is ignored, and pasted text keeps its first line break only.
 */
export function NoteField({ field, error, max = NOTE_MAX, ...props }) {
  return (
    <TextField
      multiline
      rows={2}
      {...props}
      {...field}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.currentTarget.value.includes('\n')) e.preventDefault();
      }}
      onChange={(e) => {
        const [first, ...rest] = e.target.value.split('\n');
        if (rest.length > 1) e.target.value = `${first}\n${rest.join(' ')}`.slice(0, max);
        return field.onChange(e);
      }}
      slotProps={{ htmlInput: { maxLength: max } }}
      error={Boolean(error)}
      helperText={error?.message}
    />
  );
}
