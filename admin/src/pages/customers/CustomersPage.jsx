import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Avatar, Box, Button, IconButton, MenuItem, TextField, Tooltip, Typography } from '@mui/material';
import { HandCoins, Plus, RotateCcw, Users, Wallet, WalletCards } from 'lucide-react';
import { customerApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { PageHeader } from '../../components/common/PageHeader';
import { SearchField } from '../../components/common/SearchField';
import { PaginationBar } from '../../components/common/PaginationBar';
import { StatCard, StatGrid } from '../../components/common/StatCard';
import { EmptyState } from '../../components/common/TableStates';
import { usePermission } from '../../hooks/usePermission';
import { P } from '../../config/permissions';
import { ROUTES } from '../../config/constants';
import { formatCurrency, formatDate, formatNumber, formatPhone, initials } from '../../utils/format';
import { CustomerFormDialog } from './CustomerFormDialog';
import { DataTable, Field, ListToolbar, Money, useClampPage, useListState, useQueryParam } from './ui';

const FILTERS = [
  { value: 'all', label: 'All customers' },
  { value: 'due', label: 'With dues' },
  { value: 'advance', label: 'With advance' },
];
const SORTS = [
  { value: 'lastBillAt', label: 'Recent bill' },
  { value: 'name', label: 'Name' },
  { value: 'outstanding', label: 'Highest due' },
  { value: 'advance', label: 'Highest advance' },
  { value: 'totalBilled', label: 'Highest sales' },
];

function NameCell({ c }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
      <Avatar sx={{ width: 34, height: 34, fontSize: 14, fontWeight: 700, bgcolor: 'primary.main' }}>{initials(c.name)}</Avatar>
      <Typography sx={{ fontWeight: 600, color: 'primary.main' }} noWrap>{c.name}</Typography>
    </Box>
  );
}

export default function CustomersPage() {
  const navigate = useNavigate();
  const { can } = usePermission();
  const list = useListState();
  const [filter, setFilter] = useQueryParam('filter', FILTERS.map((f) => f.value), 'all');
  const [sort, setSort] = useQueryParam('sort', SORTS.map((s) => s.value), 'lastBillAt');
  const [formOpen, setFormOpen] = useState(false);
  const [, setSearchParams] = useSearchParams();

  const params = { page: list.page, limit: list.limit, search: list.search, filter, sort, order: sort === 'name' ? 'asc' : 'desc' };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.customers.list(params),
    queryFn: () => customerApi.list(params),
    placeholderData: keepPreviousData,
  });
  const rows = data?.data ?? [];
  const meta = data?.meta;
  const summary = meta?.summary;
  useClampPage(meta, list.page, list.setPage);

  const open = (c) => navigate(ROUTES.customerDetail(c._id));
  const filtered = Boolean(list.search) || filter !== 'all';
  const customized = filtered || sort !== 'lastBillAt';
  // One URL write, so search, filter and sort clear together (page size is kept).
  const resetFilters = () =>
    setSearchParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        ['q', 'filter', 'sort', 'page'].forEach((k) => p.delete(k));
        return p;
      },
      { replace: true },
    );
  const canManage = can(P.CUSTOMERS_MANAGE);

  const columns = [
    { key: 'name', label: 'Customer', render: (c) => <NameCell c={c} /> },
    { key: 'phone', label: 'Contact', render: (c) => formatPhone(c.phone), sx: { whiteSpace: 'nowrap' } },
    { key: 'bills', label: 'Bills', align: 'right', render: (c) => formatNumber(c.stats?.billCount) },
    { key: 'billed', label: 'Total billed', align: 'right', render: (c) => <Money value={c.stats?.totalBilled} strong /> },
    { key: 'paid', label: 'Paid', align: 'right', render: (c) => <Money value={c.stats?.totalPaid} /> },
    { key: 'due', label: 'Outstanding', align: 'right', render: (c) => <Money value={c.stats?.outstanding} tone="due" /> },
    { key: 'advance', label: 'Advance', align: 'right', render: (c) => <Money value={c.advanceBalance} tone="credit" /> },
    { key: 'last', label: 'Last bill', render: (c) => formatDate(c.lastBillAt), sx: { color: 'text.secondary', whiteSpace: 'nowrap' } },
  ];

  return (
    <>
      <PageHeader
        title="Customers"
        subtitle="Customer accounts, dues and advance balances."
        actions={
          canManage && (
            <Button variant="contained" startIcon={<Plus size={18} />} onClick={() => setFormOpen(true)}>
              Add customer
            </Button>
          )
        }
      />

      <StatGrid>
        <StatCard label="Customers" value={formatNumber(summary?.customers)} icon={Users} loading={isLoading} />
        <StatCard label="Total outstanding" value={formatCurrency(summary?.outstanding)} icon={HandCoins} tone="error" loading={isLoading} helper="Unpaid on bills" />
        <StatCard label="Advance held" value={formatCurrency(summary?.advance)} icon={WalletCards} tone="secondary" loading={isLoading} helper="Customer credit with the shop" />
        <StatCard label="Showing" value={formatNumber(meta?.total)} icon={Wallet} tone="info" loading={isLoading} helper={FILTERS.find((f) => f.value === filter)?.label} />
      </StatGrid>

      <DataTable
        ariaLabel="Customers"
        columns={columns}
        rows={rows}
        loading={isLoading}
        fetching={isFetching}
        error={error}
        onRetry={refetch}
        onRowClick={open}
        rowLabel={(c) => `Open ${c.name}`}
        minWidth={960}
        toolbar={
          <ListToolbar>
            <SearchField value={list.search} onSearch={list.setSearch} placeholder="Search name or contact number" sx={{ maxWidth: { md: 380 } }} />
            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
              <TextField select size="small" label="Show" value={filter} onChange={(e) => setFilter(e.target.value)} sx={{ minWidth: 170, flex: 1 }}>
                {FILTERS.map((f) => <MenuItem key={f.value} value={f.value}>{f.label}</MenuItem>)}
              </TextField>
              <TextField select size="small" label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)} sx={{ minWidth: 170, flex: 1 }}>
                {SORTS.map((s) => <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>)}
              </TextField>
              {customized && (
                <Tooltip title="Reset filters">
                  <IconButton onClick={resetFilters} aria-label="Reset filters" sx={{ border: 1, borderColor: 'divider', alignSelf: 'center' }}>
                    <RotateCcw size={18} />
                  </IconButton>
                </Tooltip>
              )}
            </Box>
          </ListToolbar>
        }
        empty={
          <EmptyState
            icon={Users}
            title={filtered ? 'No customers match' : 'No customers yet'}
            description={filtered ? 'Try another name, number or filter.' : 'Customers are added automatically when you save their first bill.'}
            action={
              filtered
                ? <Button variant="outlined" startIcon={<RotateCcw size={18} />} onClick={resetFilters}>Reset filters</Button>
                : canManage && <Button variant="contained" startIcon={<Plus size={18} />} onClick={() => setFormOpen(true)}>Add customer</Button>
            }
          />
        }
        mobile={(c) => (
          <>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, mb: 1 }}>
              <NameCell c={c} />
              <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>{formatPhone(c.phone)}</Typography>
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1 }}>
              <Field label="Billed"><Money value={c.stats?.totalBilled} /></Field>
              <Field label="Due"><Money value={c.stats?.outstanding} tone="due" /></Field>
              <Field label="Advance"><Money value={c.advanceBalance} tone="credit" /></Field>
            </Box>
          </>
        )}
        footer={
          <PaginationBar page={list.page} limit={list.limit} total={meta?.total ?? 0} onPageChange={list.setPage} onLimitChange={list.setLimit} disabled={isLoading} />
        }
      />

      <CustomerFormDialog open={formOpen} customer={null} onClose={() => setFormOpen(false)} onSaved={(c) => c?._id && navigate(ROUTES.customerDetail(c._id))} />
    </>
  );
}
