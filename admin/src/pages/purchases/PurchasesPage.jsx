import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Autocomplete, Box, Button, MenuItem, TextField } from '@mui/material';
import { Banknote, CircleDollarSign, HandCoins, Plus, RotateCcw, ShoppingCart, Wallet } from 'lucide-react';
import { companyApi, purchaseApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { PageHeader } from '../../components/common/PageHeader';
import { SearchField } from '../../components/common/SearchField';
import { PaginationBar } from '../../components/common/PaginationBar';
import { DateFilterBar } from '../../components/common/DateFilterBar';
import { StatCard, StatGrid } from '../../components/common/StatCard';
import { EmptyState } from '../../components/common/TableStates';
import { useDebounce } from '../../hooks/useDebounce';
import { usePermission } from '../../hooks/usePermission';
import { P } from '../../config/permissions';
import { PERIODS, ROUTES } from '../../config/constants';
import { describePeriod, resolveDateRange } from '../../utils/dateRange';
import { formatCurrency, formatNumber } from '../../utils/format';
import { now } from '../../utils/appTime';
import { DataTable, ListToolbar, ResetFiltersButton } from '../../components/common/DataTable';
import { useClampPage, useListState, usePeriodParams, useQueryParam, useRawParam } from '../../hooks/useUrlState';
import { DeletePurchaseDialog, purchaseActionsColumn, purchaseColumns } from './purchaseColumns';
import { RecordSupplierPaymentDialog } from './RecordSupplierPaymentDialog';

const STATUSES = [
  { value: 'all', label: 'All purchases' },
  { value: 'paid', label: 'Paid' },
  { value: 'partial', label: 'Partly paid' },
  { value: 'unpaid', label: 'Unpaid' },
];

const ALL_COMPANIES = { _id: '', name: 'All companies' };

/** Company filter: searchable; the selected company is kept in the URL by id. */
function CompanyFilter({ value, onChange }) {
  const [text, setText] = useState('');
  const search = useDebounce(text, 250);
  const { data: options = [] } = useQuery({
    queryKey: queryKeys.companies.options(search),
    queryFn: () => companyApi.options(search).then((r) => r.data),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
  const { data: selected } = useQuery({
    queryKey: queryKeys.companies.detail(value),
    queryFn: () => companyApi.get(value).then((r) => r.data),
    enabled: Boolean(value),
    staleTime: 5 * 60_000,
  });
  return (
    <Autocomplete
      size="small"
      sx={{ minWidth: 220, flex: 1 }}
      // "All companies" is a real option and the default value, so it reads like the Status select.
      options={[ALL_COMPANIES, ...options]}
      value={value ? selected ?? { _id: value, name: '' } : ALL_COMPANIES}
      onChange={(_, v) => onChange(v?._id ?? '')}
      disableClearable
      // After a pick or clear, go back to the full list for the next open.
      onInputChange={(_, v, reason) => setText(reason === 'input' ? v : '')}
      filterOptions={(x) => x}
      isOptionEqualToValue={(a, b) => a._id === b._id}
      getOptionLabel={(o) => o?.name ?? ''}
      renderInput={(params) => <TextField {...params} label="Company" />}
    />
  );
}

export default function PurchasesPage() {
  const navigate = useNavigate();
  const [, setSearchParams] = useSearchParams();
  const { can } = usePermission();
  const list = useListState();
  const [period, setPeriod] = usePeriodParams(PERIODS.MONTHLY);
  const [status, setStatus] = useQueryParam('status', STATUSES.map((s) => s.value), 'all');
  const [company, setCompany] = useRawParam('company');

  const range = resolveDateRange(period);
  const params = {
    page: list.page,
    limit: list.limit,
    search: list.search,
    status,
    company,
    from: range.from,
    to: range.to,
    summary: true,
    sort: 'date',
    order: 'desc',
  };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.purchases.list(params),
    queryFn: () => purchaseApi.list(params),
    placeholderData: keepPreviousData,
  });
  const rows = data?.data ?? [];
  const meta = data?.meta;
  const summary = meta?.summary;
  useClampPage(meta, list.page, list.setPage);

  // Stepping to another month or year is a filter too: an empty past month offers a reset, not "New purchase".
  const otherPeriod = period.period !== PERIODS.MONTHLY || period.month !== now().format('YYYY-MM');
  const filtered = Boolean(list.search || company) || status !== 'all' || otherPeriod;
  // One URL write that clears every filter but keeps the chosen page size.
  const reset = () =>
    setSearchParams(
      (prev) => {
        const p = new URLSearchParams();
        if (prev.get('limit')) p.set('limit', prev.get('limit'));
        return p;
      },
      { replace: true },
    );
  const canManage = can(P.PURCHASES_MANAGE);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [toDelete, setToDelete] = useState(null);

  const columns = [
    ...purchaseColumns(),
    ...(canManage ? [purchaseActionsColumn({ onDelete: setToDelete })] : []),
  ];

  return (
    <>
      <PageHeader
        title="Purchases"
        subtitle="Stock bought from suppliers"
        actions={canManage && (
          <>
            <Button variant="contained" startIcon={<Plus size={18} />} onClick={() => navigate(ROUTES.PURCHASE_CREATE)}>New purchase</Button>
            <Button variant="outlined" startIcon={<Banknote size={18} />} onClick={() => setPaymentOpen(true)}>Record payment</Button>
          </>
        )}
      />

      <Box sx={{ mb: 2.5 }}>
        <DateFilterBar value={period} onChange={setPeriod} />
      </Box>

      <StatGrid>
        <StatCard label="Total purchased" value={formatCurrency(summary?.totalAmount)} icon={ShoppingCart} loading={isLoading} />
        <StatCard label="Paid" value={formatCurrency(summary?.paid)} icon={CircleDollarSign} tone="success" loading={isLoading} />
        <StatCard label="Pending to suppliers" value={formatCurrency(summary?.due)} icon={HandCoins} tone="error" loading={isLoading} helper={summary ? `${formatNumber(summary.unpaidCount)} not fully paid` : undefined} />
        <StatCard label="Purchases" value={formatNumber(summary?.count)} icon={Wallet} tone="secondary" loading={isLoading} helper={describePeriod(period)} />
      </StatGrid>

      <DataTable
        ariaLabel="Purchases"
        columns={columns}
        rows={rows}
        loading={isLoading}
        fetching={isFetching}
        error={error}
        onRetry={refetch}
        onRowClick={(p) => navigate(ROUTES.purchaseDetail(p._id))}
        rowLabel={(p) => `Open purchase ${p.purchaseNo}`}
        minWidth={canManage ? 1180 : 1080}
        toolbar={
          <ListToolbar>
            <SearchField value={list.search} onSearch={list.setSearch} placeholder="Purchase no., invoice no., company or product" sx={{ maxWidth: { md: 380 } }} />
            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', flex: { md: '0 1 520px' } }}>
              <CompanyFilter value={company} onChange={setCompany} />
              <TextField select size="small" label="Status" value={status} onChange={(e) => setStatus(e.target.value)} sx={{ minWidth: 160, flex: 1 }}>
                {STATUSES.map((s) => <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>)}
              </TextField>
              {filtered && <ResetFiltersButton onClick={reset} />}
            </Box>
          </ListToolbar>
        }
        empty={
          <EmptyState
            icon={ShoppingCart}
            title={filtered ? 'No purchases match' : 'No purchases this month'}
            description={filtered ? 'Try another period, company or status.' : 'Record stock you buy from suppliers to keep inventory and costs up to date.'}
            action={
              filtered
                ? <Button variant="outlined" startIcon={<RotateCcw size={18} />} onClick={reset}>Reset filters</Button>
                : canManage && <Button variant="contained" startIcon={<Plus size={18} />} onClick={() => navigate(ROUTES.PURCHASE_CREATE)}>New purchase</Button>
            }
          />
        }
        footer={<PaginationBar page={list.page} limit={list.limit} total={meta?.total ?? 0} onPageChange={list.setPage} onLimitChange={list.setLimit} disabled={isLoading} />}
      />

      <RecordSupplierPaymentDialog open={paymentOpen} onClose={() => setPaymentOpen(false)} />
      <DeletePurchaseDialog purchase={toDelete} onClose={() => setToDelete(null)} />
    </>
  );
}
