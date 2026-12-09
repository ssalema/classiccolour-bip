import { Box, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { Controller } from 'react-hook-form';
import { formatCurrency } from '../../utils/format';
import { radius } from '../../theme/theme';

/**
 * Shown under the total when it has paise: drop them (round down) or go up to the next rupee (round up).
 * Clicking the chosen button again keeps the exact total. `rounding` comes from `applyRoundOff`.
 */
export function RoundOffBox({ control, rounding, name = 'roundOff', sx }) {
  return (
    <Controller
      name={name}
      control={control}
      render={({ field }) => (
        <Box sx={{ display: 'grid', gap: 1, bgcolor: 'surface.muted', borderRadius: radius.md, p: 1.5, ...sx }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
            <Typography variant="body2" color="text.secondary">Round off</Typography>
            <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
              {field.value === 'down' || field.value === 'up' ? `from ${formatCurrency(rounding.exact)}` : 'Exact total'}
            </Typography>
          </Box>
          <ToggleButtonGroup
            exclusive
            fullWidth
            size="small"
            color="primary"
            value={field.value === 'down' || field.value === 'up' ? field.value : null}
            onChange={(e, v) => field.onChange(v ?? 'none')}
            aria-label="Round off the total"
            sx={{ bgcolor: 'background.paper', '& .MuiToggleButton-root': { flexDirection: 'column', gap: 0.25, py: 0.75, textTransform: 'none', lineHeight: 1.2 } }}
          >
            {[['down', 'Round down', rounding.down], ['up', 'Round up', rounding.up]].map(([value, label, amount]) => (
              <ToggleButton key={value} value={value}>
                <Typography component="span" variant="body2" sx={{ fontWeight: 600, color: 'inherit' }}>{label}</Typography>
                <Typography component="span" variant="caption" sx={{ fontVariantNumeric: 'tabular-nums', color: 'inherit' }}>{formatCurrency(amount)}</Typography>
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        </Box>
      )}
    />
  );
}

/** "+ ₹0.16" / "− ₹0.84" for a round-off line. */
export const formatRoundOff = (roundOff) => `${roundOff > 0 ? '+' : '−'} ${formatCurrency(Math.abs(roundOff))}`;

/** Form value for a saved document's round-off (negative = rounded down). */
export const roundOffModeOf = (roundOff) => (roundOff < 0 ? 'down' : roundOff > 0 ? 'up' : 'none');
