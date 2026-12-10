import { useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Box, Button, MenuItem, TextField, Typography } from '@mui/material';
import { Banknote, CircleDollarSign, Clock, Plus, ReceiptText, RotateCcw, Trash2, Wallet, WalletCards } from 'lucide-react';
import { billApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { resolveDateRange, describePeriod } from '../../utils/dateRange';
import { formatCurrency, formatDate, formatNumber, formatPhone } from '../../utils/format';
import { BILL_STATUS_FILTERS, ROUTES } from '../../config/constants';
import { P } from '../../config/permissions';
import { usePermission } from '../../hooks/usePermission';
import { DocNumberCell } from '../../components/common/DocNumberCell';
import { PageHeader } from '../../components/common/PageHeader';
import { DateFilterBar } from '../../components/common/DateFilterBar';
import { StatCard, StatGrid } from '../../components/common/StatCard';
import { SearchField } from '../../components/common/SearchField';
import { PaginationBar } from '../../components/common/PaginationBar';
import { ActionIconButton } from '../../components/common/ActionIconButton';
import { EmptyState } from '../../components/common/TableStates';
import { DataTable, ListToolbar, Money, ResetFiltersButton } from '../../components/common/DataTable';
import { PaymentStatusChip } from '../../components/common/StatusChip';
import { useListParams } from '../../hooks/useListParams';
import { useClampPage } from '../../hooks/useUrlState';
import { useBillActions } from '../../hooks/useBillActions';
import { BillRowActions } from '../../components/bill/BillRowActions';
import { DeleteBillDialog } from './DeleteBillDialog';
import { RecordPaymentDialog } from './RecordPaymentDialog';

export default function BillsPage() {
  const params = useListParams({ withPeriod: true });
  const navigate = useNavigate();
  const { can } = usePermission();
  const actions = useBillActions();
  const [toDelete, setToDelete] = useState(null);
  const [paymentOpen, setPaymentOpen] = useState(false);

  const range = resolveDateRange(params);
  const status = BILL_STATUS_FILTERS.some((s) => s.value === params.status) ? params.status : 'all';
  const apiParams = {
    page: params.page,
    limit: params.limit,
    search: params.search,
    status,
    from: range.from,
    to: range.to,
    sort: 'date',
    order: 'desc',
    summary: true,
  };

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.bills.list(apiParams),
    queryFn: () => billApi.list(apiParams),
    placeholderData: keepPreviousData,
  });

  const rows = data?.data ?? [];
  const meta = data?.meta;
  const summary = meta?.summary;
  const periodLabel = describePeriod(params);
  useClampPage(meta, params.page, params.setPage);

  const canCreate = can(P.BILLS_CREATE);
  const newBill = canCreate && (
    <Button component={RouterLink} to={ROUTES.BILL_CREATE} variant="contained" startIcon={<Plus size={18} />}>
      New bill
    </Button>
  );

  const columns = [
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
    { key: 'total', label: 'Total', align: 'right', render: (b) => <Money value={b.total} strong /> },
    { key: 'paid', label: 'Paid', align: 'right', render: (b) => <Money value={b.paidAmount} /> },
    { key: 'advance', label: 'Advance', align: 'right', render: (b) => <Money value={b.advanceApplied ?? 0} tone="credit" /> },
    { key: 'due', label: 'Pending', align: 'right', render: (b) => <Money value={b.balanceDue} tone="due" /> },
    { key: 'status', label: 'Status', align: 'center', render: (b) => <PaymentStatusChip status={b.paymentStatus} /> },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (b) => <BillRowActions bill={b} actions={actions} onDelete={setToDelete} />,
    },
  ];

  const searched = Boolean(params.search) || status !== 'all';

  return (
    <>
      <PageHeader
        title="Bills"
        subtitle="Every sale, its payments and what is still pending"
        actions={
          <>
            {newBill}
            {can(P.PAYMENTS_RECORD) && (
              <Button variant="outlined" startIcon={<Banknote size={18} />} onClick={() => setPaymentOpen(true)}>
                Record payment
              </Button>
            )}
            {can(P.BILLS_DELETE) && (
              <ActionIconButton title="Recycle bin" ariaLabel="Open recycle bin" size="md" component={RouterLink} to={ROUTES.BILL_RECYCLE_BIN}>
                <Trash2 size={18} />
              </ActionIconButton>
            )}
          </>
        }
      />

      <Box sx={{ mb: 2.5 }}>
        <DateFilterBar value={params} onChange={params.setFilter} />
      </Box>

      <StatGrid columns={5}>
        <StatCard label="Total billed" value={formatCurrency(summary?.totalAmount)} helper={periodLabel} icon={Wallet} loading={isLoading} />
        <StatCard label="Paid" value={formatCurrency(summary?.cashPaid)} helper="Money received on these bills" icon={CircleDollarSign} tone="success" loading={isLoading} />
        <StatCard label="Advance used" value={formatCurrency(summary?.advanceUsed)} helper="Paid from customer advance" icon={WalletCards} tone="secondary" loading={isLoading} />
        <StatCard label="Pending" value={formatCurrency(summary?.due)} helper="Still to collect on these bills" icon={Clock} tone="error" loading={isLoading} />
        <StatCard
          label="Bills"
          value={formatNumber(summary?.count)}
          helper={`${formatNumber(summary?.paidCount)} paid · ${formatNumber(summary?.partialCount)} partly paid · ${formatNumber(summary?.unpaidCount)} unpaid`}
          icon={ReceiptText}
          tone="secondary"
          loading={isLoading}
        />
      </StatGrid>

      <DataTable
        ariaLabel="Bills"
        columns={columns}
        rows={rows}
        loading={isLoading}
        fetching={isFetching}
        error={error}
        onRetry={refetch}
        onRowClick={(b) => navigate(ROUTES.billDetail(b._id))}
        rowLabel={(b) => `Open bill ${b.billNo}`}
        minWidth={960}
        toolbar={
          <ListToolbar>
            <SearchField value={params.search} onSearch={params.setSearch} placeholder="Bill no., customer or contact" sx={{ maxWidth: { md: 350 } }} />
            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
              <TextField select size="small" label="Status" value={status} onChange={(e) => params.setFilter({ status: e.target.value })} sx={{ minWidth: 160, flex: 1 }}>
                {BILL_STATUS_FILTERS.map((opt) => <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>)}
              </TextField>
              {params.isFiltered && <ResetFiltersButton onClick={params.resetFilters} />}
            </Box>
          </ListToolbar>
        }
        empty={
          <EmptyState
            icon={ReceiptText}
            title={searched ? 'No bills match' : `No bills for ${periodLabel.toLowerCase()}`}
            description={searched ? 'Try another bill number, customer, status or period.' : 'Bills you save appear here with their payments.'}
            action={
              params.isFiltered
                ? <Button variant="outlined" startIcon={<RotateCcw size={18} />} onClick={params.resetFilters}>Reset filters</Button>
                : newBill
            }
          />
        }
        footer={
          <PaginationBar page={params.page} limit={params.limit} total={meta?.total ?? 0} onPageChange={params.setPage} onLimitChange={params.setLimit} disabled={isFetching} />
        }
      />

      <DeleteBillDialog bill={toDelete} onClose={() => setToDelete(null)} />
      <RecordPaymentDialog open={paymentOpen} onClose={() => setPaymentOpen(false)} />
    </>
  );
}
