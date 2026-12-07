import { useEffect, useRef } from 'react';
import { TableRow } from '@mui/material';

/** Hover delay before `onIntent`, so sweeping the mouse across a table doesn't fire it. */
const INTENT_DELAY_MS = 150;

/** Table row opened by click or Enter/Space. `onIntent` runs on hover/focus, e.g. to prefetch. */
export function ClickableRow({ onOpen, onIntent, label, selected = false, children, sx }) {
  const timer = useRef(null);
  const cancelIntent = () => clearTimeout(timer.current);
  useEffect(() => cancelIntent, []);

  return (
    <TableRow
      hover
      selected={selected}
      tabIndex={0}
      aria-label={label}
      onClick={onOpen}
      onPointerEnter={onIntent && (() => {
        cancelIntent();
        timer.current = setTimeout(onIntent, INTENT_DELAY_MS);
      })}
      onPointerLeave={onIntent && cancelIntent}
      onFocus={onIntent && ((e) => e.target === e.currentTarget && onIntent())}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
      sx={{
        cursor: 'pointer',
        outline: 'none',
        '&:focus-visible': { bgcolor: 'action.hover' },
        ...sx,
      }}
    >
      {children}
    </TableRow>
  );
}
