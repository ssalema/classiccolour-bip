import { Box, Typography } from '@mui/material';
import { InfoTip } from './InfoTip';

/** Card section heading with optional subtitle and action. `info` shows an InfoTip instead of a subtitle. */
export function SectionHeader({ title, subtitle, info, action, sx }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap', mb: 1.5, ...sx }}>
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <Typography variant="subtitle1" component="h2">
            {title}
          </Typography>
          {info && <InfoTip title={info} />}
        </Box>
        {subtitle && (
          <Typography variant="body2" color="text.secondary">
            {subtitle}
          </Typography>
        )}
      </Box>
      {action && <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexShrink: 0 }}>{action}</Box>}
    </Box>
  );
}
