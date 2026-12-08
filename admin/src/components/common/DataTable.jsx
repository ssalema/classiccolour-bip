import { Alert, Box, Button, Card, LinearProgress, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from '@mui/material';
import { RotateCcw } from 'lucide-react';
import { ActionIconButton } from './ActionIconButton';
import { ClickableRow } from './ClickableRow';
import { ErrorState, TableMessageRow, TableSkeletonRows } from './TableStates';
import { cardPadding } from '../../theme/theme';
import { formatCurrency } from '../../utils/format';
import { getErrorMessage } from '../../utils/errors';

/** Shared list-page parts: table card, toolbar row and currency cells. */

const numeric = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };

/** Currency text; `tone` 'due' is red when positive, 'credit' teal when positive. */
export function Money({ value, tone, strong = false, sx }) {
  const v = Number(value) || 0;
  const color = tone === 'due' && v > 0 ? 'error.main' : tone === 'credit' && v > 0 ? 'secondary.main' : tone === 'signed' ? (v < 0 ? 'error.main' : 'success.main') : 'inherit';
  return (
    <Box component="span" sx={{ ...numeric, color, fontWeight: strong || (tone && v !== 0) ? 600 : 400, ...sx }}>
      {formatCurrency(v)}
    </Box>
  );
}

/**
 * Table card. columns = [{ key, label, align, render(row), sx }].
 * On phones it scrolls sideways below `minWidth`. `selectedIds` highlights rows for bulk actions.
 */
export function DataTable({
  columns, rows, loading, fetching, error, onRetry, onRowClick, rowLabel, empty, minWidth = 760, skeletonRows = 6, ariaLabel, toolbar, footer, selectedIds,
}) {
  const count = columns.length;
  const hasRows = rows.length > 0;
  return (
    <Card sx={{ position: 'relative', overflow: 'hidden' }}>
      {fetching && !loading && <LinearProgress sx={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2 }} />}
      {toolbar}
      <TableContainer sx={{ borderTop: toolbar ? 1 : 0, borderColor: 'divider' }}>
        <Table sx={{ minWidth }} aria-label={ariaLabel}>
          <TableHead>
            <TableRow>
              {columns.map((c) => (
                <TableCell key={c.key} align={c.align}>{c.label}</TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {loading && <TableSkeletonRows rows={skeletonRows} columns={count} />}
            {!loading && error && !hasRows && (
              <TableMessageRow columns={count}><ErrorState message={getErrorMessage(error)} onRetry={onRetry} /></TableMessageRow>
            )}
            {/* A failed refresh keeps the rows already on screen, with a notice above them. */}
            {!loading && error && hasRows && (
              <TableRow>
                <TableCell colSpan={count} sx={{ p: 1 }}>
                  <Alert
                    severity="warning"
                    variant="outlined"
                    action={onRetry ? <Button color="inherit" size="small" onClick={() => onRetry()}>Retry</Button> : undefined}
                  >
                    Couldn't refresh. {getErrorMessage(error)} Showing the last loaded list.
                  </Alert>
                </TableCell>
              </TableRow>
            )}
            {!loading && !error && !hasRows && <TableMessageRow columns={count}>{empty}</TableMessageRow>}
            {!loading && (!error || hasRows) && rows.map((row) => {
              const cells = columns.map((c) => (
                <TableCell key={c.key} align={c.align} sx={{ ...(c.align === 'right' ? numeric : {}), ...c.sx }}>
                  {c.render ? c.render(row) : row[c.key]}
                </TableCell>
              ));
              return onRowClick ? (
                <ClickableRow key={row._id} onOpen={() => onRowClick(row)} label={rowLabel?.(row)} selected={selectedIds?.has(row._id) ?? false}>{cells}</ClickableRow>
              ) : (
                <TableRow key={row._id} selected={selectedIds?.has(row._id) ?? false}>{cells}</TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
      {footer}
    </Card>
  );
}

/** Toolbar row above a table: search on the left, filters on the right; wraps on phones. */
export function ListToolbar({ children }) {
  return (
    <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} useFlexGap sx={{ p: cardPadding, justifyContent: 'space-between', alignItems: { md: 'center' }, flexWrap: 'wrap' }}>
      {children}
    </Stack>
  );
}

/** Toolbar icon button that clears search, filters and sort. Render it only while something has changed. */
export function ResetFiltersButton({ onClick }) {
  return (
    <ActionIconButton title="Reset filters" size="md" onClick={onClick}>
      <RotateCcw size={18} />
    </ActionIconButton>
  );
}
