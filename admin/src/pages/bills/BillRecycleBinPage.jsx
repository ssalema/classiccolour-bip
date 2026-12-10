import { useEffect, useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Box, Button, Checkbox, Stack, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { History as RestoreIcon, ArrowLeft, Trash2 } from 'lucide-react';
import { billApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { useApiMutation } from '../../hooks/useApiMutation';
import { useListParams } from '../../hooks/useListParams';
import { useClampPage } from '../../hooks/useUrlState';
import { formatCurrency, formatDate, formatDateTime, formatPhone, formatTimeRemaining } from '../../utils/format';
import { BILL_RETENTION_DAYS, ROUTES } from '../../config/constants';
import { cardPadding } from '../../theme/theme';
import { DocNumberCell } from '../../components/common/DocNumberCell';
import { PageHeader } from '../../components/common/PageHeader';
import { SearchField } from '../../components/common/SearchField';
import { PaginationBar } from '../../components/common/PaginationBar';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { ActionIconButton, RowActions } from '../../components/common/ActionIconButton';
import { EmptyState } from '../../components/common/TableStates';
import { DataTable, ListToolbar, Money } from '../../components/common/DataTable';

const TICK_MS = 60 * 1000; // keeps "time left" honest without refetching

// Clicks and keys on a checkbox select the row; they must not open the bill.
const stop = (e) => e.stopPropagation();

const describe = (rows, verb) => {
  if (rows.length === 1) {
    const [row] = rows;
    return `Bill ${row.billNo} for ${row.customerName} (${formatCurrency(row.total)}) ${verb}`;
  }
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  return `${rows.length} bills worth ${formatCurrency(total)} in total ${verb}`;
};

/** What a restore does: a deleted bill comes back unpaid, a retained sale comes back with its payments. */
function restoreMessage(rows) {
  const retained = rows.filter((r) => r.retained).length;
  if (rows.length === 1) {
    return retained
      ? `${describe(rows, 'goes back to the bills list with its payments as they were')}.`
      : `${describe(rows, 'goes back to the bills list as an unpaid bill')}. Payments were settled when it was deleted, so record any payment again.`;
  }
  if (retained === rows.length) return `${describe(rows, 'go back to the bills list with their payments as they were')}.`;
  if (!retained) return `${describe(rows, 'go back to the bills list as unpaid bills')}. Payments were settled when they were deleted, so record any payment again.`;
  return `${describe(rows, 'go back to the bills list')}. Retained sales come back with their payments as they were; deleted bills come back unpaid, so record any payment on those again.`;
}

/** What clearing does: a deleted bill is gone for good, a retained sale only leaves the bin. */
function purgeMessage(rows) {
  const retained = rows.filter((r) => r.retained).length;
  if (retained === rows.length) {
    return `${describe(rows, rows.length === 1 ? 'leaves the recycle bin' : 'leave the recycle bin')}. ${rows.length === 1 ? 'It stays' : 'They stay'} in the books as a completed sale with ${rows.length === 1 ? 'its' : 'their'} payments, and can no longer be restored.`;
  }
  const kept = retained ? ' Retained sales only leave the recycle bin; they stay in the books.' : '';
  return `${describe(rows, 'will be deleted permanently')}. Payment entries stay on the customer's statement.${kept} This can't be undone.`;
}

function TimeLeft({ bill }) {
  const remaining = formatTimeRemaining(bill.expiresAt);
  const verb = bill.retained ? 'Retained' : 'Deleted';
  return (
    <Box>
      <Typography variant="body2" sx={{ fontWeight: 600, color: remaining.urgent ? 'error.main' : 'text.secondary', whiteSpace: 'nowrap' }}>
        {remaining.label}
      </Typography>
      <Typography
        variant="caption"
        color="text.secondary"
        component="div"
        noWrap
        title={`${verb} on ${formatDateTime(bill.binnedAt)}${bill.deletedByName ? ` by ${bill.deletedByName}` : ''}`}
      >
        {verb} on {formatDate(bill.binnedAt)}
      </Typography>
    </Box>
  );
}

export default function BillRecycleBinPage() {
  const params = useListParams();
  const navigate = useNavigate();
  const [toRestore, setToRestore] = useState(null); // rows awaiting the restore confirmation
  const [toPurge, setToPurge] = useState(null); // rows awaiting the "delete permanently" confirmation
  const [, setTick] = useState(0);

  const apiParams = { search: params.search, page: params.page, limit: params.limit };

  // A selection belongs to one page of one search: changing either starts afresh.
  const selectionKey = JSON.stringify(apiParams);
  const [selection, setSelection] = useState({ key: selectionKey, ids: new Set() });
  const selectedIds = selection.key === selectionKey ? selection.ids : new Set();
  const setSelectedIds = (ids) => setSelection({ key: selectionKey, ids });
  const clearSelection = () => setSelectedIds(new Set());

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.bills.trash(apiParams),
    queryFn: () => billApi.listDeleted(apiParams),
    placeholderData: keepPreviousData,
  });

  const restoreMutation = useApiMutation((rows) => (rows.length === 1 ? billApi.restore(rows[0]._id) : billApi.restoreMany(rows.map((r) => r._id))));
  const purgeMutation = useApiMutation((rows) => (rows.length === 1 ? billApi.purge(rows[0]._id) : billApi.purgeMany(rows.map((r) => r._id))));
  const busy = restoreMutation.isPending || purgeMutation.isPending;
  // Retained sales only leave the bin, so the confirmation says "remove" rather than "delete permanently".
  const onlyRetained = Boolean(toPurge?.length) && toPurge.every((r) => r.retained);

  const rows = data?.data ?? [];
  const meta = data?.meta;
  // Rows restored or deleted drop out of the selection with the refetch.
  const selectedRows = rows.filter((row) => selectedIds.has(row._id));
  const allSelected = rows.length > 0 && selectedRows.length === rows.length;

  const toggleRow = (id) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };
  const toggleAll = () => setSelectedIds(allSelected ? new Set() : new Set(rows.map((row) => row._id)));

  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), TICK_MS);
    return () => clearInterval(id);
  }, []);

  // Step back a page if its last row was restored or deleted.
  useClampPage(meta, params.page, params.setPage);

  const runAndClose = (mutation, targets, close) => async () => {
    try {
      await mutation.mutateAsync(targets);
    } catch {
      return; // already reported; keep the dialog open to retry
    }
    clearSelection();
    close(null);
  };

  const rowCheckbox = (bill) => (
    <Box component="span" onClick={stop} onKeyDown={stop} sx={{ display: 'inline-flex' }}>
      <Checkbox
        size="small"
        checked={selectedIds.has(bill._id)}
        onChange={() => toggleRow(bill._id)}
        disabled={busy}
        slotProps={{ input: { 'aria-label': `Select ${bill.billNo}` } }}
      />
    </Box>
  );

  const rowActions = (bill) => (
    <RowActions>
      <ActionIconButton title="Restore" ariaLabel={`Restore ${bill.billNo}`} disabled={busy} onClick={() => setToRestore([bill])}>
        <RestoreIcon size={16} />
      </ActionIconButton>
      <ActionIconButton title="Delete permanently" ariaLabel={`Permanently delete ${bill.billNo}`} color="error" disabled={busy} onClick={() => setToPurge([bill])}>
        <Trash2 size={16} />
      </ActionIconButton>
    </RowActions>
  );

  const columns = [
    {
      key: 'select',
      label: (
        <Checkbox
          size="small"
          checked={allSelected}
          indeterminate={selectedRows.length > 0 && !allSelected}
          onChange={toggleAll}
          disabled={rows.length === 0 || busy}
          slotProps={{ input: { 'aria-label': 'Select all bills on this page' } }}
        />
      ),
      render: rowCheckbox,
      sx: { width: 56, py: 0 },
    },
    { key: 'billNo', label: 'Bill no.', render: (b) => <DocNumberCell number={b.billNo} gst={b.gst} /> },
    { key: 'date', label: 'Date', render: (b) => formatDate(b.date), sx: { whiteSpace: 'nowrap' } },
    {
      key: 'customer',
      label: 'Customer',
      render: (b) => (
        <>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{b.customerName}</Typography>
          <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>{formatPhone(b.customerPhone)}</Typography>
        </>
      ),
      sx: { minWidth: 160 },
    },
    {
      key: 'total',
      label: 'Total',
      align: 'right',
      render: (b) => (
        <>
          <Money value={b.total} strong />
          {b.retained && (
            <Typography variant="caption" component="div" color="secondary.main" sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
              Retained sale
            </Typography>
          )}
        </>
      ),
    },
    { key: 'timeLeft', label: 'Time left', render: (b) => <TimeLeft bill={b} /> },
    { key: 'actions', label: 'Actions', align: 'right', render: rowActions },
  ];

  const selectionBar = selectedRows.length > 0 && (
    <Box
      role="region"
      aria-label="Selected bills"
      sx={(t) => ({
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 1.5,
        px: cardPadding,
        py: 1.25,
        borderTop: 1,
        borderColor: 'divider',
        bgcolor: alpha(t.palette.primary.main, 0.06),
      })}
    >
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }} aria-live="polite">{selectedRows.length} selected</Typography>
        <Button size="small" onClick={clearSelection} disabled={busy}>Clear</Button>
      </Stack>
      <Stack direction="row" spacing={1}>
        <Button size="small" variant="outlined" startIcon={<RestoreIcon size={16} />} onClick={() => setToRestore(selectedRows)} disabled={busy}>
          Restore
        </Button>
        <Button size="small" variant="outlined" color="error" startIcon={<Trash2 size={16} />} onClick={() => setToPurge(selectedRows)} disabled={busy}>
          Delete permanently
        </Button>
      </Stack>
    </Box>
  );

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Bills', to: ROUTES.BILLS }, { label: 'Recycle bin' }]}
        title="Recycle bin"
        subtitle={`Bills stay here for ${BILL_RETENTION_DAYS} days. Deleted bills are then removed permanently; retained sales stay in the books.`}
      />

      <DataTable
        ariaLabel="Deleted bills"
        columns={columns}
        rows={rows}
        selectedIds={selectedIds}
        loading={isLoading}
        fetching={isFetching}
        error={error}
        onRetry={refetch}
        onRowClick={(b) => navigate(ROUTES.billDetail(b._id))}
        rowLabel={(b) => `Open bill ${b.billNo}`}
        minWidth={900}
        toolbar={(
          <>
            <ListToolbar>
              <SearchField value={params.search} onSearch={params.setSearch} placeholder="Bill no., customer or contact" sx={{ maxWidth: { md: 350 } }} />
            </ListToolbar>
            {selectionBar}
          </>
        )}
        empty={params.search ? (
          <EmptyState icon={Trash2} title="No deleted bills match your search" description="Try another bill number, customer or contact." />
        ) : (
          <EmptyState
            icon={Trash2}
            title="Recycle bin is empty"
            description={`Bills you delete land here and can be restored for ${BILL_RETENTION_DAYS} days.`}
            action={(
              <Button component={RouterLink} to={ROUTES.BILLS} variant="contained" startIcon={<ArrowLeft size={18} />}>
                Back to bills
              </Button>
            )}
          />
        )}
        footer={meta && meta.total > 0 && (
          <PaginationBar page={params.page} limit={params.limit} total={meta.total} onPageChange={params.setPage} onLimitChange={params.setLimit} disabled={isFetching} />
        )}
      />

      <ConfirmDialog
        open={Boolean(toRestore)}
        title={toRestore?.length > 1 ? `Restore ${toRestore.length} bills?` : 'Restore bill?'}
        message={toRestore && restoreMessage(toRestore)}
        confirmLabel="Restore"
        tone="primary"
        icon={RestoreIcon}
        loading={restoreMutation.isPending}
        onConfirm={toRestore ? runAndClose(restoreMutation, toRestore, setToRestore) : undefined}
        onClose={() => setToRestore(null)}
      />

      <ConfirmDialog
        open={Boolean(toPurge)}
        title={onlyRetained ? (toPurge.length > 1 ? `Remove ${toPurge.length} bills from the recycle bin?` : 'Remove from recycle bin?') : toPurge?.length > 1 ? `Delete ${toPurge.length} bills permanently?` : 'Delete permanently?'}
        message={toPurge && purgeMessage(toPurge)}
        confirmLabel={onlyRetained ? 'Remove' : 'Delete permanently'}
        loading={purgeMutation.isPending}
        onConfirm={toPurge ? runAndClose(purgeMutation, toPurge, setToPurge) : undefined}
        onClose={() => setToPurge(null)}
      />
    </>
  );
}
