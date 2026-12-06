import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Avatar, Box, Button, IconButton, MenuItem, TextField, Tooltip, Typography } from '@mui/material';
import { Building2, HandCoins, Plus, RotateCcw, ShoppingCart, Truck } from 'lucide-react';
import { companyApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { PageHeader } from '../../components/common/PageHeader';
import { SearchField } from '../../components/common/SearchField';
import { PaginationBar } from '../../components/common/PaginationBar';
import { StatCard, StatGrid } from '../../components/common/StatCard';
import { EmptyState } from '../../components/common/TableStates';
import { usePermission } from '../../hooks/usePermission';
import { P } from '../../config/permissions';
import { formatCurrency, formatDate, formatNumber, initials } from '../../utils/format';
import { ROUTES } from '../../config/constants';
import { CompanyFormDialog } from './CompanyFormDialog';
import { DataTable, Field, ListToolbar, Money, useClampPage, useListState, useQueryParam } from '../customers/ui';

const FILTERS = [
  { value: 'all', label: 'All companies' },
  { value: 'due', label: 'With dues' },
];
const SORTS = [
  { value: 'name', label: 'Name' },
  { value: 'lastPurchaseAt', label: 'Recent purchase' },
  { value: 'outstanding', label: 'Highest due' },
  { value: 'totalPurchased', label: 'Highest purchases' },
  { value: 'createdAt', label: 'Recently added' },
];

function NameCell({ c }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
      <Avatar variant="rounded" sx={{ width: 34, height: 34, fontSize: 14, fontWeight: 700, bgcolor: 'secondary.main' }}>{initials(c.name)}</Avatar>
      <Typography sx={{ fontWeight: 600, color: 'primary.main' }} noWrap>{c.name}</Typography>
    </Box>
  );
}

export default function CompaniesPage() {
  const navigate = useNavigate();
  const { can } = usePermission();
  const list = useListState();
  const [filter, setFilter] = useQueryParam('filter', FILTERS.map((f) => f.value), 'all');
  const [sort, setSort] = useQueryParam('sort', SORTS.map((s) => s.value), 'name');
  const [, setSearchParams] = useSearchParams();
  const [formOpen, setFormOpen] = useState(false);

  const params = { page: list.page, limit: list.limit, search: list.search, filter, sort, order: sort === 'name' ? 'asc' : 'desc' };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.companies.list(params),
    queryFn: () => companyApi.list(params),
    placeholderData: keepPreviousData,
  });
  const rows = data?.data ?? [];
  const meta = data?.meta;
  const summary = meta?.summary;
  useClampPage(meta, list.page, list.setPage);

  const canAdd = can(P.COMPANIES_MANAGE, P.PURCHASES_MANAGE);
  const filtered = Boolean(list.search) || filter !== 'all';
  const customized = filtered || sort !== 'name';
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
  const open = (c) => navigate(ROUTES.companyDetail(c._id));

  const columns = [
    { key: 'name', label: 'Company', render: (c) => <NameCell c={c} /> },
    { key: 'count', label: 'Purchases', align: 'right', render: (c) => formatNumber(c.stats?.purchaseCount) },
    { key: 'total', label: 'Total purchased', align: 'right', render: (c) => <Money value={c.stats?.totalPurchased} strong /> },
    { key: 'paid', label: 'Paid', align: 'right', render: (c) => <Money value={c.stats?.totalPaid} /> },
    { key: 'due', label: 'Outstanding', align: 'right', render: (c) => <Money value={c.stats?.outstanding} tone="due" /> },
    { key: 'last', label: 'Last purchase', render: (c) => formatDate(c.lastPurchaseAt), sx: { color: 'text.secondary', whiteSpace: 'nowrap' } },
  ];

  return (
    <>
      <PageHeader
        title="Companies"
        subtitle="Suppliers, their purchases and what you owe them."
        actions={canAdd && <Button variant="contained" startIcon={<Plus size={18} />} onClick={() => setFormOpen(true)}>Add company</Button>}
      />

      <StatGrid>
        <StatCard label="Companies" value={formatNumber(summary?.companies)} icon={Building2} loading={isLoading} />
        <StatCard label="Total purchased" value={formatCurrency(summary?.purchased)} icon={ShoppingCart} tone="secondary" loading={isLoading} helper="All active purchases" />
        <StatCard label="Outstanding" value={formatCurrency(summary?.outstanding)} icon={HandCoins} tone="error" loading={isLoading} helper="Still to pay suppliers" />
        <StatCard label="Showing" value={formatNumber(meta?.total)} icon={Truck} tone="info" loading={isLoading} helper={FILTERS.find((f) => f.value === filter)?.label} />
      </StatGrid>

      <DataTable
        ariaLabel="Companies"
        columns={columns}
        rows={rows}
        loading={isLoading}
        fetching={isFetching}
        error={error}
        onRetry={refetch}
        onRowClick={open}
        rowLabel={(c) => `Open ${c.name}`}
        minWidth={820}
        toolbar={
          <ListToolbar>
            <SearchField value={list.search} onSearch={list.setSearch} placeholder="Search company" sx={{ maxWidth: { md: 380 } }} />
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
            icon={Building2}
            title={filtered ? 'No companies match' : 'No companies yet'}
            description={filtered ? 'Try another name or filter.' : 'Add the suppliers you buy paint and hardware from.'}
            action={
              filtered
                ? <Button variant="outlined" startIcon={<RotateCcw size={18} />} onClick={resetFilters}>Reset filters</Button>
                : canAdd && <Button variant="contained" startIcon={<Plus size={18} />} onClick={() => setFormOpen(true)}>Add company</Button>
            }
          />
        }
        mobile={(c) => (
          <>
            <Box sx={{ mb: 1 }}>
              <NameCell c={c} />
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1 }}>
              <Field label="Purchased"><Money value={c.stats?.totalPurchased} /></Field>
              <Field label="Paid"><Money value={c.stats?.totalPaid} /></Field>
              <Field label="Due"><Money value={c.stats?.outstanding} tone="due" /></Field>
            </Box>
          </>
        )}
        footer={<PaginationBar page={list.page} limit={list.limit} total={meta?.total ?? 0} onPageChange={list.setPage} onLimitChange={list.setLimit} disabled={isLoading} />}
      />

      <CompanyFormDialog open={formOpen} company={null} onClose={() => setFormOpen(false)} onSaved={(c) => c?._id && navigate(ROUTES.companyDetail(c._id))} />
    </>
  );
}
