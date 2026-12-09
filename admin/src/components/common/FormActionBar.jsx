import { Box, Button, Card, CircularProgress, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router';
import { Save } from 'lucide-react';
import { shadow } from '../../theme/theme';

/** `onKeyDown` for editor forms: stops Enter in a text field from submitting the whole form by accident. */
export function preventEnterSubmit(e) {
  // Portalled dialogs (e.g. "Add company") bubble through React, not the DOM: leave their Enter alone.
  if (e.key === 'Enter' && e.target instanceof HTMLInputElement && e.currentTarget.contains(e.target)) e.preventDefault();
}

/** Stops Up/Down from stepping a number field's value: amounts were changed by accident while moving around. */
export function preventNumberStep(e) {
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.target instanceof HTMLInputElement && e.target.type === 'number' && e.currentTarget.contains(e.target)) {
    e.preventDefault();
  }
}

/** `onKeyDown` for the bill and purchase forms: no Enter submit, no arrow-key stepping of numbers. */
export function editorFormKeyDown(e) {
  preventEnterSubmit(e);
  preventNumberStep(e);
}

const isScrollable = (el) => {
  const { overflowY } = getComputedStyle(el);
  return (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') && el.scrollHeight > el.clientHeight;
};
const scrollParent = (el) => {
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    if (isScrollable(node)) return node;
  }
  return document.scrollingElement ?? document.documentElement;
};

// The wheel over a focused number field changes its value: stop that and scroll the page as the wheel meant.
function stopNumberWheel(e) {
  const el = e.target;
  if (!(el instanceof HTMLInputElement) || el.type !== 'number' || el !== document.activeElement) return;
  e.preventDefault();
  const scroller = scrollParent(el);
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? scroller.clientHeight : 1;
  scroller.scrollBy({ top: e.deltaY * unit, left: e.deltaX * unit });
}

/**
 * `ref` for the bill and purchase forms: the mouse wheel never changes a number field.
 * A native listener, because React's wheel listener is passive and cannot cancel the change.
 */
export function noNumberWheelRef(node) {
  if (!node) return undefined;
  node.addEventListener('wheel', stopNumberWheel, { passive: false });
  return () => node.removeEventListener('wheel', stopNumberWheel);
}

/**
 * `onKeyDown` for an editable item row (bill and purchase). The row carries `data-item-row={index}` and sits
 * beside the other rows in one parent.
 * - Enter: onEnter(index) (next row, or a new one from the last row).
 * - Up / Down: the same box in the row above / below.
 * Keys the product list already used (choosing an option, moving through the open list) are left alone.
 */
export function itemRowKeyDown(e, index, onEnter) {
  if (e.defaultPrevented || e.nativeEvent?.isComposing || !(e.target instanceof HTMLInputElement)) return;

  if (e.key === 'Enter') {
    e.preventDefault();
    onEnter(index);
    return;
  }
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;

  e.preventDefault();
  const row = e.currentTarget;
  const column = [...row.querySelectorAll('input')].indexOf(e.target);
  const target = row.parentElement?.querySelector(`[data-item-row="${index + (e.key === 'ArrowDown' ? 1 : -1)}"]`);
  const input = column >= 0 ? target?.querySelectorAll('input')[column] : null;
  if (!input) return;
  input.focus();
  try {
    input.select();
  } catch {
    // Some input types cannot be selected; focus is enough.
  }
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
