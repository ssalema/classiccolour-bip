import { useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Box, Dialog, DialogContent, DialogTitle, Skeleton, TextField, Typography } from '@mui/material';
import { DialogCloseButton } from './DialogCloseButton';
import { DialogFooter } from './DialogFooter';
import { InfoTip } from './InfoTip';

/** Detail-page building blocks: info fields, key figures, and reason prompt. */

/** Label / value pair on an info card. */
export function Field({ label, children, hint }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 500 }}>{label}</Typography>
        {hint && <InfoTip title={hint} size={14} />}
      </Box>
      <Typography variant="body2" component="div" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{children}</Typography>
    </Box>
  );
}

/** Inline key figure for profile strips. */
export function Stat({ label, value, loading, tone }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 500, whiteSpace: 'nowrap' }}>{label}</Typography>
      <Typography variant="kpi" sx={{ fontSize: { xs: '1.125rem', sm: '1.25rem' }, color: tone, overflowWrap: 'anywhere' }}>
        {loading ? <Skeleton width={80} /> : value}
      </Typography>
    </Box>
  );
}

/** Asks for a reason (e.g. void). `onConfirm(reason)` returns a promise; closes when it resolves. */
export function ReasonDialog({ open, onClose, title, message, label = 'Reason', confirmLabel = 'Confirm', tone = 'error', onConfirm, children }) {
  const schema = z.object({ reason: z.string().trim().min(3, 'Enter at least 3 characters').max(300, 'Too long') });
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema), defaultValues: { reason: '' } });
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) reset({ reason: '' });
    wasOpen.current = open;
  }, [open, reset]);

  const submit = handleSubmit(async ({ reason }) => {
    try {
      await onConfirm(reason);
      onClose();
    } catch {
      // The mutation hook already showed the error.
    }
  });

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} maxWidth="xs" fullWidth component="form" onSubmit={submit} noValidate>
      <DialogTitle sx={{ pr: 7 }}>{title}</DialogTitle>
      <DialogCloseButton onClose={onClose} disabled={isSubmitting} />
      <DialogContent sx={{ display: 'grid', gap: 2, pt: '4px !important' }}>
        {message && <Typography color="text.secondary">{message}</Typography>}
        {children}
        <TextField label={label} autoFocus multiline minRows={2} {...register('reason')} error={Boolean(errors.reason)} helperText={errors.reason?.message} />
      </DialogContent>
      <DialogFooter submit confirmLabel={confirmLabel} color={tone} loading={isSubmitting} />
    </Dialog>
  );
}
