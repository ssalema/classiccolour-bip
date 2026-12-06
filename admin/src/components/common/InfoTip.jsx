import { IconButton, Tooltip } from '@mui/material';
import { Info as InfoOutlinedIcon } from 'lucide-react';

/** Info icon showing a hint on hover, focus or tap; a real button so keyboard and touch users can reach it. */
export function InfoTip({ title, size = 16 }) {
  return (
    <Tooltip title={title} enterTouchDelay={0} leaveTouchDelay={4000}>
      <IconButton size="small" aria-label={title} sx={{ p: 0.25, color: 'text.secondary' }}>
        <InfoOutlinedIcon size={size} />
      </IconButton>
    </Tooltip>
  );
}
