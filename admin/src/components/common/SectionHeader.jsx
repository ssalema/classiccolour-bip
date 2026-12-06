import { Box, Typography } from '@mui/material';
import { InfoTip } from './InfoTip';

/**
 * Card section heading: title, optional subtitle underneath, optional action on the right.
 * `info` puts an InfoTip beside the title instead of a visible subtitle.
 */
export function SectionHeader({ title, subtitle, info, action, sx }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap', mb: 2, ...sx }}>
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
