import { Box, IconButton, Typography } from '@mui/material';
import { ChevronLeft as ChevronLeftRoundedIcon, ChevronRight as ChevronRightRoundedIcon } from 'lucide-react';
import { control, radius } from '../../theme/theme';

/** "‹ Sep 2026 ›" stepper used by the period filter and the dashboard chart. */
export function PeriodStepper({ label, onPrev, onNext, prevDisabled = false, nextDisabled = false, prevLabel, nextLabel }) {
  return (
    <Box
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        border: 1,
        borderColor: 'divider',
        // Same shape and height as the period toggle it sits beside.
        borderRadius: radius.lg,
        bgcolor: 'background.paper',
        height: control.md,
        px: 0.5,
        flexShrink: 0,
      }}
    >
      <IconButton size="small" onClick={onPrev} disabled={prevDisabled} aria-label={prevLabel} sx={{ borderRadius: radius.round }}>
        <ChevronLeftRoundedIcon size={18} />
      </IconButton>
      <Typography
        component="span"
        variant="body2"
        aria-live="polite"
        sx={{ minWidth: 72, textAlign: 'center', fontWeight: 700, px: 1, fontVariantNumeric: 'tabular-nums' }}
      >
        {label}
      </Typography>
      <IconButton size="small" onClick={onNext} disabled={nextDisabled} aria-label={nextLabel} sx={{ borderRadius: radius.round }}>
        <ChevronRightRoundedIcon size={18} />
      </IconButton>
    </Box>
  );
}
