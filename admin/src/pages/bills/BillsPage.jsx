import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Box, Button, Card, CardActionArea, IconButton, LinearProgress, MenuItem, Stack, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, TextField, Tooltip, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import { CircleDollarSign, Clock, Plus, ReceiptText, RotateCcw, Trash2, Wallet } from 'lucide-react';
import { billApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { resolveDateRange, describePeriod } from '../../utils/dateRange';
import { formatCurrency, formatDate, formatNumber, formatPhone } from '../../utils/format';
import { getErrorMessage } from '../../utils/errors';
import { BILL_STATUS_FILTERS, ROUTES } from '../../config/constants';
import { P } from '../../config/permissions';
import { usePermission } from '../../hooks/usePermission';
import { cardPadding, radius } from '../../theme/theme';
import { PageHeader } from '../../components/common/PageHeader';
import { DateFilterBar } from '../../components/common/DateFilterBar';
import { StatCard, StatGrid } from '../../components/common/StatCard';
import { SearchField } from '../../components/common/SearchField';
import { PaginationBar } from '../../components/common/PaginationBar';
import { ClickableRow } from '../../components/common/ClickableRow';
import { EmptyState, ErrorState, TableMessageRow, TableSkeletonRows } from '../../components/common/TableStates';
import { PaymentStatusChip } from '../../components/common/StatusChip';
import { useListParams } from '../../hooks/useListParams';
import { useBillActions } from '../../hooks/useBillActions';
import { BillRowActions } from '../../components/bill/BillRowActions';
import { DeleteBillDialog } from './DeleteBillDialog';

const COLUMNS = 8;

function MobileBillCard({ bill, onOpen, actions }) {
  return (
    <Card sx={{ borderRadius: radius.lg }}>
      <CardActionArea onClick={onOpen} sx={{ p: 2 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, alignItems: 'flex-start' }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle2" color="primary">{bill.billNo}</Typography>
            <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>{bill.customerName}</Typography>
            <Typography variant="caption" color="text.secondary">
              {formatDate(bill.date)} · {formatPhone(bill.customerPhone)}
            </Typography>
          </Box>
          <PaymentStatusChip status={bill.paymentStatus} />
        </Box>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 1.5 }}>
          <Typography variant="body2" color="text.secondary">Total <b style={{ color: 'inherit' }}>{formatCurrency(bill.total)}</b></Typography>
          {bill.balanceDue > 0 && (
            <Typography variant="body2" color="error.main" sx={{ fontWeight: 600 }}>Due {formatCurrency(bill.balanceDue)}</Typography>
          )}
        </Box>
      </CardActionArea>
      {/* Outside the action area: buttons can't nest inside its button. */}
      <Box sx={{ px: 2, pb: 1.5 }}>{actions}</Box>
    </Card>
  );
}

export default function BillsPage() {
  const params = useListParams({ withPeriod: true });
  const navigate = useNavigate();
  const { can } = usePermission();
  const theme = useTheme();
  const isPhone = useMediaQuery(theme.breakpoints.down('sm'));
  const actions = useBillActions();
  const [toDelete, setToDelete] = useState(null);

  const range = useMemo(
    () => resolveDateRange(params),
    [params.period, params.month, params.year, params.from, params.to], // eslint-disable-line react-hooks/exhaustive-deps
  );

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

  const { setPage } = params;
  useEffect(() => {
    if (meta && params.page > meta.totalPages && meta.total > 0) setPage(meta.totalPages);
  }, [meta, params.page, setPage]);

  const open = (bill) => navigate(ROUTES.billDetail(bill._id));
  const newBill = can(P.BILLS_CREATE) && (
    <Button component={RouterLink} to={ROUTES.BILL_CREATE} variant="contained" startIcon={<Plus size={18} />}>
      New bill
    </Button>
  );
  const headerActions = (
    <>
      {newBill}
      {can(P.BILLS_DELETE) && (
        // Same square outlined icon button as "More actions" on the customer page.
        <Tooltip title="Recycle bin">
          <IconButton
            component={RouterLink}
            to={ROUTES.BILL_RECYCLE_BIN}
            aria-label="Open recycle bin"
            sx={{ border: 1, borderColor: 'divider', flex: '0 0 auto !important', minWidth: '40px !important' }}
          >
            <Trash2 size={18} />
          </IconButton>
        </Tooltip>
      )}
    </>
  );
  const rowActions = (bill) => <BillRowActions bill={bill} actions={actions} onDelete={setToDelete} />;

  let message = null;
  if (error) message = <ErrorState message={getErrorMessage(error)} onRetry={refetch} />;
  else if (!isLoading && rows.length === 0 && params.isFiltered && (params.search || status !== 'all')) {
    message = <EmptyState icon={ReceiptText} title="No bills match these filters" description="Try another bill number, customer, status or period." />;
  } else if (!isLoading && rows.length === 0) {
    message = (
      <EmptyState
        icon={ReceiptText}
        title="No bills found"
        description={`There are no bills for ${periodLabel.toLowerCase()}.`}
        action={newBill}
      />
    );
  }

  return (
    <>
      <PageHeader title="Bills" subtitle="Every sale, its payments and what is still due." actions={headerActions} />

      <StatGrid>
        <StatCard label="Total billed" value={formatCurrency(summary?.totalAmount)} helper={periodLabel} icon={Wallet} loading={isLoading} />
        <StatCard label="Collected" value={formatCurrency(summary?.collected)} helper="Cash + advance used" icon={CircleDollarSign} tone="success" loading={isLoading} />
        <StatCard label="Pending" value={formatCurrency(summary?.due)} helper="Balance due on these bills" icon={Clock} tone="warning" loading={isLoading} />
        <StatCard
          label="Bills"
          value={formatNumber(summary?.count)}
          helper={`${formatNumber(summary?.paidCount)} paid · ${formatNumber(summary?.partialCount)} partial · ${formatNumber(summary?.unpaidCount)} unpaid`}
          icon={ReceiptText}
          tone="secondary"
          loading={isLoading}
        />
      </StatGrid>

      <Card sx={{ position: 'relative', overflow: 'hidden' }}>
        {isFetching && !isLoading && <LinearProgress sx={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2 }} />}
        <Stack direction={{ xs: 'column', lg: 'row' }} spacing={1.5} sx={{ p: cardPadding, alignItems: { lg: 'center' }, justifyContent: 'space-between' }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ flex: { lg: 1 }, width: '100%', maxWidth: { sm: 640 } }}>
            <SearchField value={params.search} onSearch={params.setSearch} placeholder="Bill no., customer or contact" sx={{ flex: 1, minWidth: 0, maxWidth: 'none' }} />
            <TextField
              select
              value={status}
              onChange={(e) => params.setFilter({ status: e.target.value })}
              sx={{ width: { xs: '100%', sm: 160 }, flexShrink: 0 }}
              slotProps={{ htmlInput: { 'aria-label': 'Filter by status' } }}
            >
              {BILL_STATUS_FILTERS.map((opt) => (
                <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
              ))}
            </TextField>
          </Stack>
          <DateFilterBar value={params} onChange={params.setFilter}>
            {params.isFiltered && (
              <Tooltip title="Reset filters">
                <IconButton onClick={params.resetFilters} aria-label="Reset filters" sx={{ border: 1, borderColor: 'divider' }}>
                  <RotateCcw size={18} />
                </IconButton>
              </Tooltip>
            )}
          </DateFilterBar>
        </Stack>

        {isPhone ? (
          <Box sx={{ px: 2, pb: 2, display: 'grid', gap: 1.5 }}>
            {isLoading && Array.from({ length: 4 }, (_, i) => <Card key={i} sx={{ height: 96, bgcolor: 'surface.subtle' }} />)}
            {message}
            {rows.map((bill) => <MobileBillCard key={bill._id} bill={bill} onOpen={() => open(bill)} actions={rowActions(bill)} />)}
          </Box>
        ) : (
          <TableContainer>
            <Table aria-label="Bills">
              <TableHead>
                <TableRow>
                  <TableCell>Bill No</TableCell>
                  <TableCell>Date</TableCell>
                  <TableCell>Customer</TableCell>
                  <TableCell align="right">Total</TableCell>
                  <TableCell align="right">Paid</TableCell>
                  <TableCell align="right">Due</TableCell>
                  <TableCell align="center">Status</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {isLoading && <TableSkeletonRows columns={COLUMNS} rows={params.limit > 10 ? 10 : params.limit} />}
                {message && <TableMessageRow columns={COLUMNS}>{message}</TableMessageRow>}
                {rows.map((bill) => {
                  return (
                    <ClickableRow key={bill._id} onOpen={() => open(bill)} label={`Open bill ${bill.billNo}`}>
                      <TableCell sx={{ fontWeight: 600, color: 'primary.main', whiteSpace: 'nowrap' }}>{bill.billNo}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDate(bill.date)}</TableCell>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{bill.customerName}</Typography>
                        <Typography variant="caption" color="text.secondary">{formatPhone(bill.customerPhone)}</Typography>
                      </TableCell>
                      <TableCell align="right" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(bill.total)}</TableCell>
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(bill.paidAmount + (bill.advanceApplied ?? 0))}</TableCell>
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', color: bill.balanceDue > 0 ? 'error.main' : 'text.secondary', fontWeight: 600 }}>
                        {formatCurrency(bill.balanceDue)}
                      </TableCell>
                      <TableCell align="center"><PaymentStatusChip status={bill.paymentStatus} /></TableCell>
                      <TableCell align="right">{rowActions(bill)}</TableCell>
                    </ClickableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}

        {meta && meta.total > 0 && (
          <PaginationBar page={params.page} limit={params.limit} total={meta.total} onPageChange={params.setPage} onLimitChange={params.setLimit} disabled={isFetching} />
        )}
      </Card>

      <DeleteBillDialog bill={toDelete} onClose={() => setToDelete(null)} />
    </>
  );
}
