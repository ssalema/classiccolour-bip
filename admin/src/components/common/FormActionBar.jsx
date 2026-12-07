import { Box, Button, Card, CircularProgress, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router';
import { Save } from 'lucide-react';
import { shadow } from '../../theme/theme';

/** `onKeyDown` for editor forms: stops Enter in a text field from submitting the whole form by accident. */
export function preventEnterSubmit(e) {
  // Portalled dialogs (e.g. "Add company") bubble through React, not the DOM: leave their Enter alone.
  if (e.key === 'Enter' && e.target instanceof HTMLInputElement && e.currentTarget.contains(e.target)) e.preventDefault();
}

/**
 * Sticky save bar at the bottom of full-page forms. Must sit inside the <form>.
 * Cancel is a link when `cancelTo` is given, otherwise a button calling `onCancel`.
 */
export function FormActionBar({
  message,
  saveLabel = 'Save changes',
  saving = false,
  disabled = false,
  cancelLabel = 'Cancel',
  cancelTo,
  onCancel,
  sx,
  // Passed by a wrapping transition (e.g. <Slide>), so the sticky card itself animates.
  ref,
  style,
}) {
  const cancelProps = cancelTo ? { component: RouterLink, to: cancelTo } : { onClick: onCancel };
  return (
    <Card
      ref={ref}
      style={style}
      role="region"
      aria-label="Save"
      sx={{
        position: 'sticky',
        bottom: { xs: 'calc(12px + var(--safe-bottom))', sm: 16 },
        zIndex: (t) => t.zIndex.appBar - 1,
        mt: 2.5,
        px: { xs: 2, sm: 2.5 },
        py: 1.5,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 1.5,
        boxShadow: shadow.floating,
        ...sx,
      }}
    >
      <Typography variant="body2" color="text.secondary" component="div" aria-live="polite" sx={{ minWidth: 0 }}>
        {message}
      </Typography>
      <Box sx={{ display: 'flex', gap: 1.5, ml: 'auto', flex: { xs: '1 1 100%', sm: '0 0 auto' }, '& > *': { flex: { xs: 1, sm: 'none' } } }}>
        {(cancelTo || onCancel) && (
          <Button color="inherit" disabled={saving} {...cancelProps}>
            {cancelLabel}
          </Button>
        )}
        <Button
          type="submit"
          variant="contained"
          disabled={saving || disabled}
          startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <Save size={18} />}
        >
          {saveLabel}
        </Button>
      </Box>
    </Card>
  );
}
