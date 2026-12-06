import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Avatar, Box, Button, Card, Chip, IconButton, LinearProgress, MenuItem, Table, TableBody, TableCell, TableContainer, TableHead,
  TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import { AlertTriangle, Boxes, IndianRupee, Package, PackageX, Plus, RotateCcw } from 'lucide-react';
import { productApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { PageHeader } from '../../components/common/PageHeader';
import { SearchField } from '../../components/common/SearchField';
import { PaginationBar } from '../../components/common/PaginationBar';
import { StatCard, StatGrid } from '../../components/common/StatCard';
import { StockChip } from '../../components/common/StatusChip';
import { ClickableRow } from '../../components/common/ClickableRow';
import { EmptyState, ErrorState, TableMessageRow, TableSkeletonRows } from '../../components/common/TableStates';
import { useListParams } from '../../hooks/useListParams';
import { usePermission } from '../../hooks/usePermission';
import { P } from '../../config/permissions';
import { ROUTES, UNIT_OPTIONS } from '../../config/constants';
import { formatCurrency, formatNumber } from '../../utils/format';
import { getErrorMessage } from '../../utils/errors';
import { formatQty } from './format';
import { cardPadding, radius } from '../../theme/theme';
import { ProductFormDialog } from './ProductFormDialog';

const COLUMNS = 8;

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
    <Avatar variant="rounded" src={product?.image?.url || undefined} alt={product?.name} sx={{ width: size, height: size, bgcolor: 'surface.muted', color: 'primary.main', borderRadius: radius.md }}>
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

  const clearFilters = () => params.setFilter({ search: '', stock: '', unit: '', state: '', sort: '' });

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

      <Card>
        <Box sx={{ p: cardPadding }}>
          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
            <SearchField value={params.search} onSearch={params.setSearch} placeholder="Search products…" sx={{ flex: '1 1 260px', maxWidth: { sm: 420 } }} />
            {/* "all" stands for no unit filter, so the select always shows a value and its label floats like the others. */}
            <TextField select label="Unit" value={unit || 'all'} onChange={(e) => params.setFilter({ unit: e.target.value === 'all' ? '' : e.target.value })} sx={{ width: { xs: 'calc(50% - 6px)', sm: 150 } }}>
              <MenuItem value="all">All units</MenuItem>
              {UNIT_OPTIONS.map((u) => <MenuItem key={u.value} value={u.value}>{u.label}</MenuItem>)}
            </TextField>
            <TextField select label="Stock" value={stock} onChange={(e) => params.setFilter({ stock: e.target.value === 'all' ? '' : e.target.value })} sx={{ width: { xs: 'calc(50% - 6px)', sm: 160 } }}>
              {STOCK_FILTERS.map((f) => <MenuItem key={f.value} value={f.value}>{f.label}</MenuItem>)}
            </TextField>
            <TextField select label="Status" value={state} onChange={(e) => params.setFilter({ state: e.target.value === 'active' ? '' : e.target.value })} sx={{ width: { xs: 'calc(50% - 6px)', sm: 150 } }}>
              {STATES.map((s) => <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>)}
            </TextField>
            <TextField select label="Sort by" value={sort} onChange={(e) => params.setFilter({ sort: e.target.value === 'name' ? '' : e.target.value })} sx={{ width: { xs: 'calc(50% - 6px)', sm: 220 } }}>
              {SORTS.map((s) => <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>)}
            </TextField>
            {customized && (
              <Tooltip title="Reset filters">
                <IconButton onClick={clearFilters} aria-label="Reset filters" sx={{ border: 1, borderColor: 'divider' }}>
                  <RotateCcw size={18} />
                </IconButton>
              </Tooltip>
            )}
          </Box>
        </Box>
        {isFetching && !isLoading ? <LinearProgress sx={{ height: 2 }} /> : <Box sx={{ height: 2 }} />}

        {error && !data ? (
          <ErrorState message={getErrorMessage(error)} onRetry={refetch} />
        ) : (
          <>
            {/* Phones: one card per product. */}
            <Box sx={{ display: { xs: 'block', md: 'none' }, borderTop: 1, borderColor: 'divider' }}>
              {isLoading && <Box sx={{ p: 2 }}><Typography color="text.secondary">Loading products…</Typography></Box>}
              {!isLoading && !rows.length && <EmptyList isFiltered={isFiltered} canAdd={can(P.PRODUCTS_MANAGE)} onAdd={() => setFormOpen(true)} onReset={clearFilters} />}
              {rows.map((p) => (
                <Box
                  key={p._id}
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate(ROUTES.productDetail(p._id))}
                  onKeyDown={(e) => e.key === 'Enter' && navigate(ROUTES.productDetail(p._id))}
                  sx={{ display: 'flex', gap: 1.5, alignItems: 'center', px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider', cursor: 'pointer', '&:active': { bgcolor: 'action.hover' } }}
                >
                  <ProductThumb product={p} size={44} />
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography variant="subtitle2" noWrap>{p.name}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      Sell {formatCurrency(p.sellingPrice)} · Cost {formatCurrency(p.purchasePrice)}
                    </Typography>
                  </Box>
                  <Box sx={{ textAlign: 'right' }}>
                    <Typography variant="subtitle2" sx={{ color: stockColor(p.stockLevel), fontVariantNumeric: 'tabular-nums' }}>
                      {formatQty(p.stock)} {p.unit}
                    </Typography>
                    {!p.isActive ? <Chip size="small" label="Inactive" variant="outlined" /> : p.stockLevel !== 'ok' && <StockChip level={p.stockLevel} />}
                  </Box>
                </Box>
              ))}
            </Box>

            <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
              <Table aria-label="Products">
                <TableHead>
                  <TableRow>
                    <TableCell>Product</TableCell>
                    <TableCell>Unit</TableCell>
                    <TableCell align="right">Stock</TableCell>
                    <TableCell>Level</TableCell>
                    <TableCell align="right">Low at</TableCell>
                    <TableCell align="right">Purchase price</TableCell>
                    <TableCell align="right">Selling price</TableCell>
                    <TableCell>Status</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {isLoading && <TableSkeletonRows columns={COLUMNS} rows={8} />}
                  {!isLoading && !rows.length && (
                    <TableMessageRow columns={COLUMNS}>
                      <EmptyList isFiltered={isFiltered} canAdd={can(P.PRODUCTS_MANAGE)} onAdd={() => setFormOpen(true)} onReset={clearFilters} />
                    </TableMessageRow>
                  )}
                  {rows.map((p) => (
                    <ClickableRow key={p._id} label={`Open ${p.name}`} onOpen={() => navigate(ROUTES.productDetail(p._id))}>
                      <TableCell>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 220 }}>
                          <ProductThumb product={p} />
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>{p.name}</Typography>
                        </Box>
                      </TableCell>
                      <TableCell>{p.unit}</TableCell>
                      <TableCell align="right" sx={{ fontWeight: 600, color: stockColor(p.stockLevel), fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                        {formatQty(p.stock)} {p.unit}
                      </TableCell>
                      <TableCell><StockChip level={p.stockLevel} /></TableCell>
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{formatQty(p.lowStockThreshold)}</TableCell>
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(p.purchasePrice)}</TableCell>
                      <TableCell align="right" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(p.sellingPrice)}</TableCell>
                      <TableCell>
                        {p.isActive ? <Chip size="small" label="Active" color="secondary" variant="outlined" /> : <Chip size="small" label="Inactive" variant="outlined" />}
                      </TableCell>
                    </ClickableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            {meta && (
              <PaginationBar page={params.page} limit={params.limit} total={meta.total ?? 0} onPageChange={params.setPage} onLimitChange={params.setLimit} disabled={isFetching} />
            )}
          </>
        )}
      </Card>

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
