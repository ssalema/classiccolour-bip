import { Button, CircularProgress, DialogActions } from '@mui/material';

/** Primary action footer (`submit` for forms, `onConfirm` for actions). No Cancel: the ✕ button dismisses. */
export function DialogFooter({
  confirmLabel,
  onConfirm,
  submit = false,
  color = 'primary',
  loading = false,
  disabled = false,
}) {
  return (
    <DialogActions>
      {/* Full width on phones, like the other stacked dialog actions; right-aligned from sm up. */}
      <Button
        sx={{ width: { xs: '100%', sm: 'auto' } }}
        type={submit ? 'submit' : 'button'}
        onClick={submit ? undefined : onConfirm}
        variant="contained"
        color={color}
        disabled={loading || disabled}
        startIcon={loading ? <CircularProgress size={16} color="inherit" /> : null}
      >
        {confirmLabel}
      </Button>
    </DialogActions>
  );
}
