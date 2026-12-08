import { useState } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Box, Button, Card, Chip, Link, ListItemIcon, Menu, MenuItem, Tab, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs,
  Typography,
} from '@mui/material';
import {
  AlertTriangle, ArrowRightLeft, Boxes, EllipsisVertical, History, IndianRupee, Pencil, SlidersHorizontal, Tag, Trash2, Wallet,
} from 'lucide-react';
import { productApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { PageHeader } from '../../components/common/PageHeader';
import { PageError } from '../../components/common/PageError';
import { StatCard, StatGrid } from '../../components/common/StatCard';
import { StockChip } from '../../components/common/StatusChip';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { ActionIconButton } from '../../components/common/ActionIconButton';
import { PaginationBar } from '../../components/common/PaginationBar';
import { DetailPageSkeleton } from '../../components/common/Skeletons';
import { EmptyState, ErrorState, TableMessageRow, TableSkeletonRows } from '../../components/common/TableStates';
import { usePermission } from '../../hooks/usePermission';
import { useApiMutation } from '../../hooks/useApiMutation';
import { P } from '../../config/permissions';
import { MOVEMENT_LABELS, ROUTES } from '../../config/constants';
import { EMPTY_VALUE, formatCurrency, formatDate, formatTime } from '../../utils/format';
import { getErrorMessage } from '../../utils/errors';
import { cardPadding } from '../../theme/theme';
import { ProductFormDialog } from './ProductFormDialog';
import { AdjustStockDialog } from './AdjustStockDialog';
import { formatQty } from './format';

const HISTORY_LIMIT = 10;

const PRICE_SOURCE = {
  purchase: 'Purchase',
  purchase_edit: 'Purchase edited',
  purchase_delete: 'Purchase deleted',
  manual: 'Changed by hand',
};

const refLink = (ref) => {
  if (!ref?.id || !ref?.no) return ref?.no || EMPTY_VALUE;
  const to = ref.kind === 'Bill' ? ROUTES.billDetail(ref.id) : ref.kind === 'Purchase' ? ROUTES.purchaseDetail(ref.id) : null;
  return to ? <Link component={RouterLink} to={to} underline="hover" sx={{ fontWeight: 600 }}>{ref.no}</Link> : ref.no;
};

/** Date over time, so the column stays narrow on phones. */
function DateTimeCell({ value }) {
  return (
    <TableCell sx={{ whiteSpace: 'nowrap' }}>
      <Typography variant="body2">{formatDate(value)}</Typography>
      <Typography variant="caption" color="text.secondary">{formatTime(value)}</Typography>
    </TableCell>
  );
}

function MovementsTable({ productId }) {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(HISTORY_LIMIT);
  const params = { page, limit };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.products.movements(productId, params),
    queryFn: () => productApi.movements(productId, params),
    placeholderData: keepPreviousData,
  });
  const rows = data?.data ?? [];
  if (error && !data) return <ErrorState message={getErrorMessage(error)} onRetry={refetch} />;
  return (
    <>
      <TableContainer>
        <Table size="small" aria-label="Stock movements">
          <TableHead>
            <TableRow>
              <TableCell>Date</TableCell>
              <TableCell>Type</TableCell>
              <TableCell>Reference</TableCell>
              <TableCell align="right">Used</TableCell>
              <TableCell align="right">Available</TableCell>
              <TableCell align="right">Unit cost</TableCell>
              <TableCell>Note</TableCell>
              <TableCell>By</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {isLoading && <TableSkeletonRows columns={8} rows={5} />}
            {!isLoading && !rows.length && (
              <TableMessageRow columns={8}>
                <EmptyState icon={ArrowRightLeft} title="No stock movements yet" description="Purchases, bills and adjustments will appear here." />
              </TableMessageRow>
            )}
            {rows.map((m) => (
              <TableRow key={m._id}>
                <DateTimeCell value={m.createdAt} />
                <TableCell sx={{ whiteSpace: 'nowrap' }}>{MOVEMENT_LABELS[m.type] ?? m.type}</TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>{refLink(m.ref)}</TableCell>
                <TableCell align="right" sx={{ fontWeight: 600, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', color: m.qty >= 0 ? 'success.main' : 'error.main' }}>
                  {m.qty > 0 ? '+' : '−'}{formatQty(Math.abs(m.qty))}
                </TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{formatQty(m.balanceAfter)}</TableCell>
                <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{m.unitCost != null ? formatCurrency(m.unitCost) : EMPTY_VALUE}</TableCell>
                <TableCell sx={{ maxWidth: 240 }}><Typography variant="body2" noWrap title={m.note}>{m.note || 'NA'}</Typography></TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>{m.byName || 'NA'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {data?.meta && <PaginationBar page={page} limit={limit} total={data.meta.total} onPageChange={setPage} onLimitChange={(l) => { setLimit(l); setPage(1); }} disabled={isFetching} />}
    </>
  );
}

function PriceHistoryTable({ productId }) {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(HISTORY_LIMIT);
  const params = { page, limit };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.products.priceHistory(productId, params),
    queryFn: () => productApi.priceHistory(productId, params),
    placeholderData: keepPreviousData,
  });
  const rows = data?.data ?? [];
  if (error && !data) return <ErrorState message={getErrorMessage(error)} onRetry={refetch} />;
  return (
    <>
      <TableContainer>
        <Table size="small" aria-label="Price history">
          <TableHead>
            <TableRow>
              <TableCell>Date</TableCell>
              <TableCell>Price</TableCell>
              <TableCell align="right">From</TableCell>
              <TableCell align="right">To</TableCell>
              <TableCell>Source</TableCell>
              <TableCell>By</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {isLoading && <TableSkeletonRows columns={6} rows={4} />}
            {!isLoading && !rows.length && (
              <TableMessageRow columns={6}>
                <EmptyState icon={History} title="No price changes yet" />
              </TableMessageRow>
            )}
            {rows.map((h) => {
              const up = h.to > h.from;
              return (
                <TableRow key={h._id}>
                  <DateTimeCell value={h.createdAt} />
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>
                    <Chip size="small" variant="outlined" color={h.field === 'sellingPrice' ? 'secondary' : 'primary'} label={h.field === 'sellingPrice' ? 'Selling price' : 'Purchase price'} />
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(h.from)}</TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap', fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: h.to === h.from ? 'text.primary' : up ? 'error.main' : 'success.main' }}>
                    {formatCurrency(h.to)}
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>
                    <Typography variant="body2">{PRICE_SOURCE[h.source] ?? h.source}</Typography>
                    {h.ref?.no && <Typography variant="caption" component="div">{refLink(h.ref)}</Typography>}
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{h.byName || 'NA'}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
      {data?.meta && <PaginationBar page={page} limit={limit} total={data.meta.total} onPageChange={setPage} onLimitChange={(l) => { setLimit(l); setPage(1); }} disabled={isFetching} />}
    </>
  );
}

export default function ProductDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = usePermission();
  const [tab, setTab] = useState('movements');
  const [editOpen, setEditOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState(null);
  const closeMenu = () => setMenuAnchor(null);

  const { data: product, isLoading, error, refetch } = useQuery({
    queryKey: queryKeys.products.detail(id),
    queryFn: () => productApi.get(id).then((r) => r.data),
  });

  const remove = useApiMutation(() => productApi.remove(id), {
    onSuccess: () => {
      setDeleteOpen(false);
      navigate(ROUTES.PRODUCTS, { replace: true });
    },
  });

  if (isLoading) return <DetailPageSkeleton />;
  if (error || !product) {
    return (
      <PageError
        title="Product"
        breadcrumbs={[{ label: 'Products & Stock', to: ROUTES.PRODUCTS }]}
        error={error}
        fallbackMessage="Product not found"
        onRetry={refetch}
        backTo={ROUTES.PRODUCTS}
        backLabel="Back to products"
      />
    );
  }

  const canManage = can(P.PRODUCTS_MANAGE);
  const stockValue = Math.max(0, product.stock) * (product.purchasePrice || 0);
  const margin = product.sellingPrice - product.purchasePrice;

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Products & Stock', to: ROUTES.PRODUCTS }, { label: product.name }]}
        title={
          <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap' }}>
            {product.name}
            <StockChip level={product.stockLevel} />
            {!product.isActive && <Chip size="small" label="Inactive" variant="outlined" />}
          </Box>
        }
        actions={
          <>
            {can(P.STOCK_ADJUST) && (
              <Button variant="contained" startIcon={<SlidersHorizontal size={18} />} onClick={() => setAdjustOpen(true)}>Adjust stock</Button>
            )}
            {can(P.LEDGERS_VIEW) && (
              <Button variant="outlined" startIcon={<BookOpenText size={18} />} component={RouterLink} to={ROUTES.ledgerFor('stock', id)}>
                Stock ledger
              </Button>
            )}
            {canManage && (
              <ActionIconButton title="More actions" size="md" aria-haspopup="menu" aria-expanded={menuAnchor ? 'true' : undefined} onClick={(e) => setMenuAnchor(e.currentTarget)}>
                <EllipsisVertical size={18} />
              </ActionIconButton>
            )}
          </>
        }
      />

      <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={closeMenu} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <MenuItem onClick={() => { closeMenu(); setEditOpen(true); }}>
          <ListItemIcon><Pencil size={18} /></ListItemIcon>Edit
        </MenuItem>
        <MenuItem onClick={() => { closeMenu(); setDeleteOpen(true); }} sx={{ color: 'error.main' }}>
          <ListItemIcon sx={{ color: 'inherit' }}><Trash2 size={18} /></ListItemIcon>Delete
        </MenuItem>
      </Menu>

      <StatGrid>
        <StatCard label="Stock in hand" value={formatQty(product.stock)} helper={`Low-stock alert at ${formatQty(product.lowStockThreshold)}`} icon={Boxes} tone={product.stockLevel === 'out' ? 'error' : product.stockLevel === 'low' ? 'warning' : 'primary'} />
        <StatCard label="Purchase price" value={formatCurrency(product.purchasePrice)} helper={product.lastPurchaseAt ? `Last purchase: ${formatDate(product.lastPurchaseAt)}` : 'No purchase yet'} icon={Wallet} />
        <StatCard label="Selling price" value={formatCurrency(product.sellingPrice)} helper={`Margin ${formatCurrency(margin)} each`} icon={Tag} tone="secondary" />
        <StatCard label="Stock value" value={formatCurrency(stockValue)} helper="At latest purchase cost" icon={IndianRupee} tone="info" />
      </StatGrid>

      <Box>
        <Card>
          <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ px: { xs: 1, sm: 2 }, borderBottom: 1, borderColor: 'divider' }}>
            <Tab value="movements" label="Stock movements" icon={<ArrowRightLeft size={16} />} iconPosition="start" sx={{ minHeight: 52 }} />
            <Tab value="prices" label="Price history" icon={<History size={16} />} iconPosition="start" sx={{ minHeight: 52 }} />
          </Tabs>
          {tab === 'movements' ? <MovementsTable productId={id} /> : <PriceHistoryTable productId={id} />}
        </Card>
      </Box>

      {product.stockLevel !== 'ok' && product.isActive && (
        <Card sx={{ p: cardPadding, mt: 2.5, display: 'flex', gap: 1.5, alignItems: 'center', borderColor: 'warning.main' }}>
          <Box sx={{ color: 'warning.main', display: 'flex' }}><AlertTriangle size={20} /></Box>
          <Typography variant="body2">
            {product.stockLevel === 'out' ? 'Out of stock. ' : 'Running low. '}
            Record a purchase to restock{can(P.PURCHASES_MANAGE) && (
              <> — <Link component={RouterLink} to={ROUTES.PURCHASE_CREATE} underline="hover">new purchase</Link></>
            )}.
          </Typography>
        </Card>
      )}

      <ProductFormDialog open={editOpen} onClose={() => setEditOpen(false)} product={product} />
      <AdjustStockDialog open={adjustOpen} onClose={() => setAdjustOpen(false)} product={product} />
      <ConfirmDialog
        open={deleteOpen}
        title="Delete this product?"
        message={`${product.name} will be removed for good. A product already used on bills or purchases cannot be deleted; mark it inactive instead.`}
        confirmLabel="Delete product"
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
        onClose={() => setDeleteOpen(false)}
      />
    </>
  );
}
