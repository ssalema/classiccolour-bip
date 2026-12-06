import { Box, Dialog, DialogContent, DialogTitle, Typography } from '@mui/material';
import { TriangleAlert as WarningAmberRoundedIcon } from 'lucide-react';
import { alpha } from '@mui/material/styles';
import { radius } from '../../theme/theme';
import { DialogCloseButton } from './DialogCloseButton';
import { DialogFooter } from './DialogFooter';

export function ConfirmDialog({
  open,
  title = 'Are you sure?',
  message,
  confirmLabel = 'Delete',
  tone = 'error',
  icon: Icon = WarningAmberRoundedIcon,
  loading = false,
  onConfirm,
  onClose,
}) {
  return (
    <Dialog open={open} onClose={loading ? undefined : onClose} maxWidth="xs" fullWidth aria-labelledby="confirm-title">
      <DialogTitle id="confirm-title" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, pb: 1, pr: 7 }}>
        <Box
          sx={(t) => ({
            width: 40,
            height: 40,
            borderRadius: radius.round,
            display: 'grid',
            placeItems: 'center',
            bgcolor: alpha(t.palette[tone].main, 0.1),
            color: `${tone}.main`,
            flexShrink: 0,
          })}
        >
          <Icon size={18} />
        </Box>
        {title}
      </DialogTitle>
      <DialogCloseButton onClose={onClose} disabled={loading} />
      {/* The close button between title and content defeats MUI's title+content rule, so trim the padding here. */}
      <DialogContent sx={{ pt: '0 !important', pb: 1 }}>
        <Typography color="text.secondary">{message}</Typography>
      </DialogContent>
      <DialogFooter
        confirmLabel={confirmLabel}
        onConfirm={onConfirm}
        color={tone}
        loading={loading}
        disabled={!onConfirm}
      />
    </Dialog>
  );
}
