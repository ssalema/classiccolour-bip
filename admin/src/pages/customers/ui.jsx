import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Box, Card, Dialog, DialogContent, DialogTitle, Divider, LinearProgress, Skeleton, Stack, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { History } from 'lucide-react';
import { ClickableRow } from '../../components/common/ClickableRow';
import { EmptyState, ErrorState, TableMessageRow, TableSkeletonRows } from '../../components/common/TableStates';
import { DialogCloseButton } from '../../components/common/DialogCloseButton';
import { DialogFooter } from '../../components/common/DialogFooter';
import { InfoTip } from '../../components/common/InfoTip';
import { PERIODS } from '../../config/constants';
import { cardPadding, radius } from '../../theme/theme';
import { now } from '../../utils/appTime';
import { formatCurrency, formatDateTime } from '../../utils/format';
import { getErrorMessage } from '../../utils/errors';

/** Helpers shared by the Customers, Companies and Purchases pages. */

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

/** One string query param restricted to `allowed` values; the default stays out of the URL. */
export function useQueryParam(name, allowed, fallback) {
  const [searchParams, setSearchParams] = useSearchParams();
  const raw = searchParams.get(name);
  const value = allowed.includes(raw) ? raw : fallback;
  const set = useCallback(
    (next) =>
      setSearchParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          if (!next || next === fallback) p.delete(name);
          else p.set(name, next);
          p.delete('page');
          return p;
        },
        { replace: true },
      ),
    [name, fallback, setSearchParams],
  );
  return [value, set];
}

/** Free-form query param (ids, dates). */
export function useRawParam(name) {
  const [searchParams, setSearchParams] = useSearchParams();
  const value = searchParams.get(name) ?? '';
  const set = useCallback(
    (next) =>
      setSearchParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          if (next) p.set(name, next);
          else p.delete(name);
          p.delete('page');
          return p;
        },
        { replace: true },
      ),
    [name, setSearchParams],
  );
  return [value, set];
}

/** Period filter (monthly | yearly | all | custom) kept in the URL, shaped for DateFilterBar. */
export function usePeriodParams(defaultPeriod = PERIODS.MONTHLY) {
  const [searchParams, setSearchParams] = useSearchParams();
  const value = useMemo(() => {
    const period = Object.values(PERIODS).includes(searchParams.get('period')) ? searchParams.get('period') : defaultPeriod;
    const month = /^\d{4}-\d{2}$/.test(searchParams.get('month') ?? '') ? searchParams.get('month') : now().format('YYYY-MM');
    const year = /^\d{4}$/.test(searchParams.get('year') ?? '') ? searchParams.get('year') : String(now().year());
    return { period, month, year, from: searchParams.get('from') ?? '', to: searchParams.get('to') ?? '' };
  }, [searchParams, defaultPeriod]);
  const onChange = useCallback(
    (changes) =>
      setSearchParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(changes)) {
            if (v === '' || v === undefined || v === null || (k === 'period' && v === defaultPeriod)) p.delete(k);
            else p.set(k, String(v));
          }
          p.delete('page');
          return p;
        },
        { replace: true },
      ),
    [setSearchParams, defaultPeriod],
  );
  return [value, onChange];
}

/**
 * Table card body. columns = [{ key, label, align, render(row), sx }]. On phones (`mobile` given)
 * rows render as stacked cards instead of a wide table.
 * `selectedIds` (optional Set of row ids) highlights rows picked for a bulk action.
 */
export function DataTable({
  columns, rows, loading, fetching, error, onRetry, onRowClick, rowLabel, empty, minWidth = 760, mobile, skeletonRows = 6, ariaLabel, toolbar, footer, selectedIds,
}) {
  const count = columns.length;
  return (
    <Card sx={{ position: 'relative', overflow: 'hidden' }}>
      {fetching && !loading && <LinearProgress sx={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2 }} />}
      {toolbar}
      {mobile && (
        <Box sx={{ display: { xs: 'block', sm: 'none' }, borderTop: toolbar ? 1 : 0, borderColor: 'divider' }}>
          {loading && Array.from({ length: 4 }, (_, i) => (
            <Box key={i} sx={{ p: 2, borderBottom: 1, borderColor: 'divider' }}>
              <Skeleton width="50%" /><Skeleton width="80%" />
            </Box>
          ))}
          {!loading && error && <ErrorState message={getErrorMessage(error)} onRetry={onRetry} />}
          {!loading && !error && rows.length === 0 && empty}
          {!loading && !error && rows.map((row) => (
            <Box
              key={row._id}
              role={onRowClick ? 'button' : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              onKeyDown={onRowClick ? (e) => (e.key === 'Enter' ? onRowClick(row) : null) : undefined}
              sx={{ p: 2, borderBottom: 1, borderColor: 'divider', cursor: onRowClick ? 'pointer' : 'default', bgcolor: selectedIds?.has(row._id) ? 'action.selected' : undefined, '&:active': { bgcolor: 'action.hover' } }}
            >
              {mobile(row)}
            </Box>
          ))}
        </Box>
      )}
      <TableContainer sx={{ display: mobile ? { xs: 'none', sm: 'block' } : 'block', borderTop: toolbar ? 1 : 0, borderColor: 'divider' }}>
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
            {!loading && error && (
              <TableMessageRow columns={count}><ErrorState message={getErrorMessage(error)} onRetry={onRetry} /></TableMessageRow>
            )}
            {!loading && !error && rows.length === 0 && <TableMessageRow columns={count}>{empty}</TableMessageRow>}
            {!loading && !error && rows.map((row) => {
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

/** Label / value pair on a mobile card or info card. */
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

const showValue = (v) => {
  if (v === null || v === undefined || v === '') return 'NA';
  if (typeof v === 'object') return Object.values(v).filter((x) => x !== undefined && x !== '').join(' · ');
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return formatDateTime(v);
  return String(v);
};

/** Modification history: who changed what and when, newest first. */
export function HistoryList({ history = [] }) {
  const items = [...history].reverse();
  if (!items.length) return <EmptyState icon={History} title="No changes yet" description="Edits and their details appear here." />;
  return (
    <Box sx={{ display: 'grid', gap: 1.5 }}>
      {items.map((h, i) => (
        <Box key={`${h.at}-${i}`} sx={{ border: 1, borderColor: 'divider', borderRadius: radius.md, p: 1.75 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
            <Typography variant="subtitle2" sx={{ textTransform: 'capitalize' }}>
              {h.action === 'edit' ? 'Edited' : h.action}
              {h.byName ? ` by ${h.byName}` : ''}
            </Typography>
            <Typography variant="caption" color="text.secondary">{formatDateTime(h.at)}</Typography>
          </Box>
          {h.note && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>Reason: {h.note}</Typography>}
          {h.changes?.length > 0 && (
            <>
              <Divider sx={{ my: 1 }} />
              <Box component="ul" sx={{ m: 0, pl: 2.5, display: 'grid', gap: 0.5 }}>
                {h.changes.map((c, ci) => (
                  <Typography key={ci} component="li" variant="body2">
                    <strong>{c.label}</strong>: <Box component="span" sx={{ color: 'text.secondary', textDecoration: c.from !== null ? 'line-through' : 'none' }}>{showValue(c.from)}</Box>
                    {' → '}
                    {showValue(c.to)}
                  </Typography>
                ))}
              </Box>
            </>
          )}
        </Box>
      ))}
    </Box>
  );
}

const positiveInt = (v, fallback) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/** Search, page and rows-per-page kept in the URL (q, page, limit). */
export function useListState(limits = [10, 25, 50, 100]) {
  const [searchParams, setSearchParams] = useSearchParams();
  const limit = positiveInt(searchParams.get('limit'), limits[0]);
  const state = {
    search: searchParams.get('q') ?? '',
    page: positiveInt(searchParams.get('page'), 1),
    limit: limits.includes(limit) ? limit : limits[0],
  };
  const write = useCallback(
    (changes, resetPage = true) =>
      setSearchParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(changes)) {
            if (v === '' || v === undefined || v === null) p.delete(k);
            else p.set(k, String(v));
          }
          if (resetPage && !('page' in changes)) p.delete('page');
          return p;
        },
        { replace: true },
      ),
    [setSearchParams],
  );
  return {
    ...state,
    setSearch: useCallback((q) => write({ q }), [write]),
    setPage: useCallback((page) => write({ page: page > 1 ? page : '' }, false), [write]),
    setLimit: useCallback((l) => write({ limit: l }), [write]),
  };
}

/** Keeps the page in range after deletes or filter changes. */
export function useClampPage(meta, page, setPage) {
  useEffect(() => {
    if (meta && meta.total > 0 && page > meta.totalPages) setPage(meta.totalPages);
  }, [meta, page, setPage]);
}
