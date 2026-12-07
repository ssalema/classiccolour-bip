import { CircularProgress, IconButton, Stack, Tooltip } from '@mui/material';
import { control } from '../../theme/theme';

/**
 * Outlined icon button with tooltip (`disabledReason` when disabled). Clicks don't bubble to the row.
 * `size="sm"` for tables, `size="md"` next to fields/buttons.
 */
export function ActionIconButton({
  title,
  ariaLabel,
  onClick,
  color = 'default',
  size = 'sm',
  loading = false,
  disabled = false,
  disabledReason,
  children,
  ...rest
}) {
  const isDisabled = disabled || loading;
  const dimension = control[size];
  return (
    <Tooltip title={disabled && disabledReason ? disabledReason : title}>
      <span className="ActionIconButton-root" style={{ display: 'inline-flex', flexShrink: 0, alignSelf: 'center' }}>
        <IconButton
          {...rest}
          size="small"
          color={color}
          aria-label={ariaLabel ?? title}
          disabled={isDisabled}
          onClick={(e) => {
            e.stopPropagation();
            onClick?.(e);
          }}
          onKeyDown={(e) => e.stopPropagation()}
          sx={{ width: dimension, height: dimension, border: 1, borderColor: 'divider' }}
        >
          {loading ? <CircularProgress size={16} color="inherit" /> : children}
        </IconButton>
      </span>
    </Tooltip>
  );
}

/** Right-aligned group of ActionIconButtons for a table's Actions column. */
export function RowActions({ children }) {
  return (
    <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
      {children}
    </Stack>
  );
}
