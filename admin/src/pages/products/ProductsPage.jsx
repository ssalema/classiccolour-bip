import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Avatar, Box, Button, Chip, MenuItem, TextField, Typography } from '@mui/material';
import { AlertTriangle, Boxes, IndianRupee, Package, PackageX, Plus, RotateCcw } from 'lucide-react';
import { productApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { PageHeader } from '../../components/common/PageHeader';
import { SearchField } from '../../components/common/SearchField';
import { PaginationBar } from '../../components/common/PaginationBar';
import { StatCard, StatGrid } from '../../components/common/StatCard';
import { StockChip } from '../../components/common/StatusChip';
import { EmptyState } from '../../components/common/TableStates';
import { DataTable, ListToolbar, Money, ResetFiltersButton } from '../../components/common/DataTable';
import { useListParams } from '../../hooks/useListParams';
import { useClampPage } from '../../hooks/useUrlState';
import { usePermission } from '../../hooks/usePermission';
import { P } from '../../config/permissions';
import { ROUTES, UNIT_OPTIONS } from '../../config/constants';
import { formatCurrency, formatNumber } from '../../utils/format';
import { formatQty } from './format';
import { thumbnailUrl } from '../../utils/cloudinary';
import { radius } from '../../theme/theme';
import { ProductFormDialog } from './ProductFormDialog';

const STOCK_FILTERS = [
  { value: 'all', label: 'All stock' },
  { value: 'alert', label: 'Needs restock' },
  { value: 'ok', label: 'In stock' },
  { value: 'low', label: 'Low' },
  { value: 'out', label: 'Out' },
];
const SORTS = [
  { value: 'name', label: 'Name (A–Z)', order: 'asc' },
  { value: 'stock', label: 'Stock (lowest first)', order: 'asc' },
  { value: 'updatedAt', label: 'Recently updated', order: 'desc' },
  { value: 'sellingPrice', label: 'Selling price (high–low)', order: 'desc' },
  { value: 'purchasePrice', label: 'Purchase price (high–low)', order: 'desc' },
];
const STATES = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'all', label: 'All products' },
];

const pick = (value, options, fallback) => (options.some((o) => o.value === value) ? value : fallback);

export const stockColor = (level) => (level === 'out' ? 'error.main' : level === 'low' ? 'warning.main' : 'text.primary');

export function ProductThumb({ product, size = 40 }) {
  return (
    <Avatar
      variant="rounded"
      src={thumbnailUrl(product?.image?.url, size)}
      alt={product?.name}
      slotProps={{ img: { loading: 'lazy', decoding: 'async' } }}
      sx={{ width: size, height: size, bgcolor: 'surface.muted', color: 'primary.main', borderRadius: radius.md }}
    >
      <Package size={size * 0.5} />
    </Avatar>
  );
}

export default function ProductsPage() {
  const navigate = useNavigate();
  const { can } = usePermission();
  const params = useListParams();
  const [searchParams] = useSearchParams();
  const [formOpen, setFormOpen] = useState(false);

  // Extra filters live in the URL beside search/page (state = active/inactive/all).
  const stock = pick(searchParams.get('stock'), STOCK_FILTERS, 'all');
  const unit = pick(searchParams.get('unit'), UNIT_OPTIONS, '');
  const state = pick(searchParams.get('state'), STATES, 'active');
  const sort = pick(searchParams.get('sort'), SORTS, 'name');
  const order = SORTS.find((s) => s.value === sort).order;
  const isFiltered = params.isFiltered || stock !== 'all' || unit || state !== 'active';
  const customized = isFiltered || sort !== 'name';

  const apiParams = { page: params.page, limit: params.limit, search: params.search, stock, unit, status: state, sort, order };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.products.list(apiParams),
    queryFn: () => productApi.list(apiParams),
    placeholderData: keepPreviousData,
  });
  const rows = data?.data ?? [];
  const meta = data?.meta;
  const summary = meta?.summary;

  useClampPage(meta, params.page, params.setPage);

  const clearFilters = () => params.setFilter({ search: '', stock: '', unit: '', state: '', sort: '' });

  const columns = [
    {
      key: 'name',
      label: 'Product',
      render: (p) => (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: { xs: 180, sm: 220 } }}>
          <ProductThumb product={p} />
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{p.name}</Typography>
        </Box>
      ),
    },
    { key: 'unit', label: 'Unit' },
    {
      key: 'stock',
      label: 'Stock',
      align: 'right',
      render: (p) => <Box component="span" sx={{ color: stockColor(p.stockLevel) }}>{formatQty(p.stock)} {p.unit}</Box>,
      sx: { fontWeight: 600 },
    },
    { key: 'level', label: 'Level', render: (p) => <StockChip level={p.stockLevel} /> },
    { key: 'low', label: 'Low at', align: 'right', render: (p) => formatQty(p.lowStockThreshold) },
    { key: 'purchase', label: 'Purchase price', align: 'right', render: (p) => <Money value={p.purchasePrice} /> },
    { key: 'selling', label: 'Selling price', align: 'right', render: (p) => <Money value={p.sellingPrice} strong /> },
    {
      key: 'status',
      label: 'Status',
      render: (p) => (p.isActive ? <Chip size="small" label="Active" color="secondary" variant="outlined" /> : <Chip size="small" label="Inactive" variant="outlined" />),
    },
  ];

  return (
    <>
      <PageHeader
        title="Products & Stock"
        subtitle="Paints, putty and tools with live stock, prices and low-stock alerts."
        actions={can(P.PRODUCTS_MANAGE) && (
          <Button variant="contained" startIcon={<Plus size={18} />} onClick={() => setFormOpen(true)}>Add product</Button>
        )}
      />

      <StatGrid>
        <StatCard label="Active products" value={formatNumber(summary?.active)} icon={Boxes} loading={!summary} />
        <StatCard label="Low stock" value={formatNumber(summary?.low)} helper="At or below their low-stock level" icon={AlertTriangle} tone="warning" loading={!summary} />
        <StatCard label="Out of stock" value={formatNumber(summary?.out)} icon={PackageX} tone="error" loading={!summary} />
        <StatCard label="Stock value" value={formatCurrency(summary?.stockValue)} helper="At latest purchase cost" icon={IndianRupee} tone="secondary" loading={!summary} />
      </StatGrid>

      <DataTable
        ariaLabel="Products"
        columns={columns}
        rows={rows}
        loading={isLoading}
        fetching={isFetching}
        error={error && !data ? error : null}
        onRetry={refetch}
        onRowClick={(p) => navigate(ROUTES.productDetail(p._id))}
        rowLabel={(p) => `Open ${p.name}`}
        minWidth={900}
        skeletonRows={8}
        toolbar={
          <ListToolbar>
            <SearchField value={params.search} onSearch={params.setSearch} placeholder="Search products" sx={{ maxWidth: { md: 380 } }} />
            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
              {/* "all" means no unit filter, so the select always has a value. */}
              <TextField select size="small" label="Unit" value={unit || 'all'} onChange={(e) => params.setFilter({ unit: e.target.value === 'all' ? '' : e.target.value })} sx={{ minWidth: 140, flex: 1 }}>
                <MenuItem value="all">All units</MenuItem>
                {UNIT_OPTIONS.map((u) => <MenuItem key={u.value} value={u.value}>{u.label}</MenuItem>)}
              </TextField>
              <TextField select size="small" label="Stock" value={stock} onChange={(e) => params.setFilter({ stock: e.target.value === 'all' ? '' : e.target.value })} sx={{ minWidth: 150, flex: 1 }}>
                {STOCK_FILTERS.map((f) => <MenuItem key={f.value} value={f.value}>{f.label}</MenuItem>)}
              </TextField>
              <TextField select size="small" label="Status" value={state} onChange={(e) => params.setFilter({ state: e.target.value === 'active' ? '' : e.target.value })} sx={{ minWidth: 140, flex: 1 }}>
                {STATES.map((s) => <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>)}
              </TextField>
              <TextField select size="small" label="Sort by" value={sort} onChange={(e) => params.setFilter({ sort: e.target.value === 'name' ? '' : e.target.value })} sx={{ minWidth: 200, flex: 1 }}>
                {SORTS.map((s) => <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>)}
              </TextField>
              {customized && <ResetFiltersButton onClick={clearFilters} />}
            </Box>
          </ListToolbar>
        }
        empty={<EmptyList isFiltered={isFiltered} canAdd={can(P.PRODUCTS_MANAGE)} onAdd={() => setFormOpen(true)} onReset={clearFilters} />}
        footer={
          <PaginationBar page={params.page} limit={params.limit} total={meta?.total ?? 0} onPageChange={params.setPage} onLimitChange={params.setLimit} disabled={isFetching} />
        }
      />

      <ProductFormDialog open={formOpen} onClose={() => setFormOpen(false)} onSaved={(p) => navigate(ROUTES.productDetail(p._id))} />
    </>
  );
}

function EmptyList({ isFiltered, canAdd, onAdd, onReset }) {
  return isFiltered ? (
    <EmptyState
      icon={Package}
      title="No matching products"
      description="Try another search or filter."
      action={<Button variant="outlined" startIcon={<RotateCcw size={18} />} onClick={onReset}>Reset filters</Button>}
    />
  ) : (
    <EmptyState
      icon={Package}
      title="No products yet"
      description="Add the paints, putty and tools you sell. Stock arrives through purchases or as opening stock."
      action={canAdd && <Button variant="contained" startIcon={<Plus size={18} />} onClick={onAdd}>Add product</Button>}
    />
  );
}
