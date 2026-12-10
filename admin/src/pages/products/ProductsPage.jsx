import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useSnackbar } from 'notistack';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Avatar, Box, Button, Chip, MenuItem, TextField, Tooltip, Typography } from '@mui/material';
import { AlertTriangle, Boxes, IndianRupee, Package, PackageX, Pencil, Plus, RotateCcw, SlidersHorizontal, Trash2, Upload } from 'lucide-react';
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
import { useApiMutation } from '../../hooks/useApiMutation';
import { ActionIconButton, RowActions } from '../../components/common/ActionIconButton';
import { useClampPage } from '../../hooks/useUrlState';
import { usePermission } from '../../hooks/usePermission';
import { P } from '../../config/permissions';
import { ROUTES } from '../../config/constants';
import { formatCurrency, formatNumber } from '../../utils/format';
import { formatQty } from './format';
import { thumbnailUrl } from '../../utils/cloudinary';
import { radius } from '../../theme/theme';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { ProductFormDialog } from './ProductFormDialog';
import { AdjustStockDialog } from './AdjustStockDialog';
import { BulkUploadDialog } from './bulk/BulkUploadDialog';

const STOCK_FILTERS = [
  { value: 'all', label: 'All stock' },
  { value: 'alert', label: 'Needs restock' },
  { value: 'ok', label: 'In stock' },
  { value: 'low', label: 'Low stock' },
  { value: 'out', label: 'Out of stock' },
];
const SORTS = [
  { value: 'name', label: 'Name (A–Z)', order: 'asc' },
  { value: 'stock', label: 'Stock (lowest first)', order: 'asc' },
  { value: 'updatedAt', label: 'Recently updated', order: 'desc' },
  { value: 'sellingPrice', label: 'Selling price (high–low)', order: 'desc' },
  { value: 'purchasePrice', label: 'Purchase price (high–low)', order: 'desc' },
];
const STATES = [
  { value: 'all', label: 'All products' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

const statusHint = (isActive) => (isActive
  ? 'Active products can be shown to new bills and purchases.'
  : 'Inactive products are hidden from new bills and purchases but keep their history.');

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
  const { enqueueSnackbar } = useSnackbar();
  const params = useListParams();
  const [searchParams] = useSearchParams();
  const [formOpen, setFormOpen] = useState(false);
  // Kept after closing so the edit dialog doesn't flash to "Add product" while it animates out.
  const [editing, setEditing] = useState(null);
  const [editOpen, setEditOpen] = useState(false);
  const canManage = can(P.PRODUCTS_MANAGE);
  const canAdjust = can(P.STOCK_ADJUST);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);

  // Clicking the status chip flips the product between Active and Inactive.
  const toggleStatus = useApiMutation((p) => productApi.update(p._id, { isActive: !p.isActive }), {
    silent: true,
    onSuccess: (_, p) => enqueueSnackbar(`${p.name} marked ${p.isActive ? 'inactive' : 'active'}`, { variant: 'success' }),
  });
  const [deleting, setDeleting] = useState(null);
  const remove = useApiMutation((p) => productApi.remove(p._id), { onSuccess: () => setDeleting(null) });

  const openEdit = (p) => {
    setEditing(p);
    setEditOpen(true);
  };

  // Extra filters live in the URL beside search/page (state = all/active/inactive).
  const stock = pick(searchParams.get('stock'), STOCK_FILTERS, 'all');
  const state = pick(searchParams.get('state'), STATES, 'all');
  const sort = pick(searchParams.get('sort'), SORTS, 'updatedAt');
  const order = SORTS.find((s) => s.value === sort).order;
  const isFiltered = params.isFiltered || stock !== 'all' || state !== 'all';
  const customized = isFiltered || sort !== 'updatedAt';

  const apiParams = { page: params.page, limit: params.limit, search: params.search, stock, status: state, sort, order };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.products.list(apiParams),
    queryFn: () => productApi.list(apiParams),
    placeholderData: keepPreviousData,
  });
  const rows = data?.data ?? [];
  const meta = data?.meta;
  const summary = meta?.summary;

  useClampPage(meta, params.page, params.setPage);

  const clearFilters = () => params.setFilter({ search: '', stock: '', state: '', sort: '' });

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
    {
      key: 'stock',
      label: 'Stock',
      align: 'right',
      render: (p) => <Box component="span" sx={{ color: stockColor(p.stockLevel) }}>{formatQty(p.stock)}</Box>,
      sx: { fontWeight: 600 },
    },
    { key: 'level', label: 'Level', render: (p) => <StockChip level={p.stockLevel} /> },
    { key: 'low', label: 'Low at', align: 'right', render: (p) => formatQty(p.lowStockThreshold) },
    { key: 'purchase', label: 'Purchase price', align: 'right', render: (p) => <Money value={p.purchasePrice} /> },
    { key: 'selling', label: 'Selling price', align: 'right', render: (p) => <Money value={p.sellingPrice} strong /> },
    {
      key: 'status',
      label: 'Status',
      render: (p) => {
        const chipProps = p.isActive ? { label: 'Active', color: 'secondary' } : { label: 'Inactive' };
        if (!canManage) {
          return (
            <Tooltip title={statusHint(p.isActive)}>
              <Chip size="small" variant="outlined" {...chipProps} />
            </Tooltip>
          );
        }
        const busy = toggleStatus.isPending && toggleStatus.variables?._id === p._id;
        // The tooltip describes the state a click switches to.
        return (
          <Tooltip title={`${statusHint(!p.isActive)} Click to mark ${p.isActive ? 'inactive' : 'active'}.`}>
            <Chip
              size="small"
              variant="outlined"
              {...chipProps}
              disabled={busy}
              aria-label={`${p.name} is ${chipProps.label.toLowerCase()}. ${p.isActive ? 'Mark inactive' : 'Mark active'}`}
              onClick={(e) => {
                e.stopPropagation();
                toggleStatus.mutate(p);
              }}
              onKeyDown={(e) => e.stopPropagation()}
            />
          </Tooltip>
        );
      },
    },
    ...(canManage
      ? [{
          key: 'actions',
          label: 'Actions',
          align: 'right',
          render: (p) => (
            // Stops the click reaching the row, which would open the product.
            <Box onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
              <RowActions>
                <ActionIconButton title="Edit" ariaLabel={`Edit ${p.name}`} onClick={() => openEdit(p)} color="primary">
                  <Pencil size={16} />
                </ActionIconButton>
                <ActionIconButton title="Delete" ariaLabel={`Delete ${p.name}`} onClick={() => setDeleting(p)} color="error">
                  <Trash2 size={16} />
                </ActionIconButton>
              </RowActions>
            </Box>
          ),
        }]
      : []),
  ];

  return (
    <>
      <PageHeader
        title="Products & Stock"
        subtitle="Paints, putty and tools with live stock, prices and low-stock alerts."
        actions={(canManage || canAdjust) && (
          <>
            {canManage && (
              <Button variant="outlined" startIcon={<Upload size={18} />} onClick={() => setBulkOpen(true)}>Bulk upload</Button>
            )}
            {canManage && (
              <Button variant="contained" startIcon={<Plus size={18} />} onClick={() => setFormOpen(true)}>Add product</Button>
            )}
            {canAdjust && (
              <Button variant="outlined" startIcon={<SlidersHorizontal size={18} />} onClick={() => setAdjustOpen(true)}>Adjust stock</Button>
            )}
          </>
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
        minWidth={980}
        skeletonRows={8}
        toolbar={
          <ListToolbar>
            <SearchField value={params.search} onSearch={params.setSearch} placeholder="Search products" sx={{ maxWidth: { md: 350 } }} />
            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
              <TextField select size="small" label="Stock" value={stock} onChange={(e) => params.setFilter({ stock: e.target.value === 'all' ? '' : e.target.value })} sx={{ minWidth: 150, flex: 1 }}>
                {STOCK_FILTERS.map((f) => <MenuItem key={f.value} value={f.value}>{f.label}</MenuItem>)}
              </TextField>
              <TextField select size="small" label="Status" value={state} onChange={(e) => params.setFilter({ state: e.target.value === 'all' ? '' : e.target.value })} sx={{ minWidth: 140, flex: 1 }}>
                {STATES.map((s) => <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>)}
              </TextField>
              <TextField select size="small" label="Sort by" value={sort} onChange={(e) => params.setFilter({ sort: e.target.value === 'updatedAt' ? '' : e.target.value })} sx={{ minWidth: 200, flex: 1 }}>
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
      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete this product?"
        message={`${deleting?.name ?? 'This product'} will be removed for good. A product already used on bills or purchases cannot be deleted; mark it inactive instead.`}
        confirmLabel="Delete product"
        loading={remove.isPending}
        onConfirm={() => remove.mutate(deleting)}
        onClose={() => setDeleting(null)}
      />
      <AdjustStockDialog open={adjustOpen} onClose={() => setAdjustOpen(false)} />
      {canManage && <BulkUploadDialog open={bulkOpen} onClose={() => setBulkOpen(false)} />}
      {editing && <ProductFormDialog open={editOpen} onClose={() => setEditOpen(false)} product={editing} />}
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
