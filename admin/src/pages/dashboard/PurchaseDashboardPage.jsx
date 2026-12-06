import { useState } from 'react';
import { Link as RouterLink } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Box, Button, Card, LinearProgress, Link, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography,
} from '@mui/material';
import {
  AlertTriangle, Boxes, Building2, CalendarDays, HandCoins, Package, Plus, ShoppingCart, Truck, Wallet,
} from 'lucide-react';
import { dashboardApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { PageHeader } from '../../components/common/PageHeader';
import { DateFilterBar } from '../../components/common/DateFilterBar';
import { SectionHeader } from '../../components/common/SectionHeader';
import { ErrorState, TableSkeletonRows } from '../../components/common/TableStates';
import { PaymentStatusChip, StockChip } from '../../components/common/StatusChip';
import { BarChart, ChartCard, DonutChart } from '../../components/charts/Charts';
import { usePermission } from '../../hooks/usePermission';
import { P } from '../../config/permissions';
import { PAYMENT_MODE_LABELS, PERIODS, ROUTES } from '../../config/constants';
import { describePeriod, resolveDateRange } from '../../utils/dateRange';
import { formatCurrency, formatDate, formatNumber } from '../../utils/format';
import { getErrorMessage } from '../../utils/errors';
import { now } from '../../utils/appTime';
import { cardPadding, radius } from '../../theme/theme';
import { formatQty } from '../products/format';
import { DashGrid, KpiLabel, KpiRow, ListCard, MONTH_LABELS, usePeriodParams, YearStepper } from './dashboardParts';

const MODE_COLORS = { cash: 'chart.bar', upi: 'chart.bar2', card: 'info.main', bank: 'grey.500' };

/** Company-wise purchases: share bar per supplier plus amount and due. */
function CompanyBreakdown({ rows, loading, label }) {
  const max = Math.max(1, ...rows.map((r) => r.amount));
  return (
    <Card sx={{ p: cardPadding, height: '100%' }}>
      <SectionHeader title="Company-wise purchases" subtitle={label} />
      <TableContainer>
        <Table size="small" aria-label="Company-wise purchases">
          <TableHead>
            <TableRow>
              <TableCell>Company</TableCell>
              <TableCell align="right">Purchases</TableCell>
              <TableCell align="right">Amount</TableCell>
              <TableCell align="right">Due</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {loading && <TableSkeletonRows columns={4} rows={4} />}
            {!loading && !rows.length && (
              <TableRow>
                <TableCell colSpan={4} sx={{ borderBottom: 0, py: 4, textAlign: 'center', color: 'text.secondary' }}>No purchases in this period</TableCell>
              </TableRow>
            )}
            {rows.map((c) => (
              <TableRow key={c.company}>
                <TableCell sx={{ minWidth: 180 }}>
                  <Link component={RouterLink} to={ROUTES.companyDetail(c.company)} underline="hover" color="text.primary" sx={{ fontWeight: 600 }}>{c.name}</Link>
                  <LinearProgress
                    variant="determinate"
                    value={(c.amount / max) * 100}
                    aria-hidden
                    sx={{ mt: 0.75, height: 6, borderRadius: radius.pill, bgcolor: 'surface.muted', '& .MuiLinearProgress-bar': { bgcolor: 'secondary.main', borderRadius: radius.pill } }}
                  />
                </TableCell>
                <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{formatNumber(c.count)}</TableCell>
                <TableCell align="right" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(c.amount)}</TableCell>
                <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', color: c.due > 0 ? 'error.main' : 'text.secondary' }}>{formatCurrency(c.due)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Card>
  );
}

export default function PurchaseDashboardPage() {
  const { can } = usePermission();
  const [period, setPeriod] = usePeriodParams(PERIODS.MONTHLY);
  const [chartYear, setChartYear] = useState(now().year());
  const range = resolveDateRange(period);

  const overview = useQuery({
    queryKey: queryKeys.dashboard.purchase(range),
    queryFn: () => dashboardApi.purchase(range).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  const monthly = useQuery({
    queryKey: queryKeys.dashboard.purchaseMonthly(chartYear),
    queryFn: () => dashboardApi.purchaseMonthly(chartYear).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  const yearly = useQuery({
    queryKey: queryKeys.dashboard.purchaseYearly,
    queryFn: () => dashboardApi.purchaseYearly().then((r) => r.data),
  });

  const d = overview.data;
  const loading = overview.isLoading;
  const label = describePeriod(period);

  if (overview.error && !d) {
    return (
      <>
        <PageHeader title="Purchase Dashboard" />
        <ErrorState message={getErrorMessage(overview.error)} onRetry={overview.refetch} />
      </>
    );
  }

  const periodKpis = [
    { label: 'Purchases', value: formatCurrency(d?.period.amount), helper: `${formatNumber(d?.period.count)} purchases · ${label}`, icon: ShoppingCart },
    { label: 'Paid to suppliers', value: formatCurrency(d?.period.paid), helper: label, icon: Wallet, tone: 'secondary' },
    { label: 'Supplier dues', value: formatCurrency(d?.suppliers.outstanding), helper: `${formatNumber(d?.suppliers.withDue)} of ${formatNumber(d?.suppliers.companies)} companies`, icon: HandCoins, tone: 'error' },
    { label: 'Stock value', value: formatCurrency(d?.stock.value), helper: `${formatNumber(d?.stock.low)} low · ${formatNumber(d?.stock.out)} out of stock`, icon: Boxes, tone: 'info' },
  ];

  const months = (monthly.data?.months ?? []).map((m) => ({ ...m, label: MONTH_LABELS[m.month - 1] }));
  const monthTotals = monthly.data?.totals;
  const years = (yearly.data ?? []).map((y) => ({ ...y, label: String(y.year) }));
  const modeSlices = (d?.paymentModes ?? []).map((m) => ({ label: PAYMENT_MODE_LABELS[m.mode], value: m.amount, color: MODE_COLORS[m.mode] }));

  return (
    <>
      <PageHeader
        title="Purchase Dashboard"
        subtitle={`Stock bought, supplier payments and dues · ${label}`}
        actions={can(P.PURCHASES_MANAGE) && (
          <Button variant="contained" component={RouterLink} to={ROUTES.PURCHASE_CREATE} startIcon={<Plus size={18} />}>New purchase</Button>
        )}
      />
      <Box sx={{ mb: 2.5, display: 'flex', justifyContent: { md: 'flex-end' } }}>
        <DateFilterBar value={period} onChange={setPeriod} />
      </Box>

      <KpiLabel>{label}</KpiLabel>
      <KpiRow items={periodKpis} loading={loading} />
      <Card sx={{ p: cardPadding, mb: { xs: 2, sm: 2.5 }, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
        <Box sx={{ color: 'primary.main', display: 'flex' }}><CalendarDays size={20} /></Box>
        <Typography variant="body2" color="text.secondary">This month ({now().format('MMMM')})</Typography>
        <Typography variant="subtitle2">{loading ? '…' : `${formatCurrency(d?.month.amount)} across ${formatNumber(d?.month.count)} purchases`}</Typography>
      </Card>

      <DashGrid>
        <ChartCard
          title="Monthly purchases"
          subtitle={monthTotals ? `${chartYear}: ${formatCurrency(monthTotals.amount)} bought · ${formatCurrency(monthTotals.paid)} paid` : undefined}
          loading={monthly.isLoading}
          action={<YearStepper year={chartYear} onChange={setChartYear} />}
          chart={
            <BarChart
              title="Monthly purchases"
              points={months}
              series={[{ key: 'amount', label: 'Purchased', color: 'chart.bar' }, { key: 'paid', label: 'Paid', color: 'chart.bar2' }]}
            />
          }
          rows={monthTotals ? [...months, { label: 'Total', ...monthTotals }] : months}
          columns={[
            { key: 'label', label: 'Month' },
            { key: 'count', label: 'Purchases', format: formatNumber },
            { key: 'amount', label: 'Purchased', format: formatCurrency },
            { key: 'paid', label: 'Paid', format: formatCurrency },
            { key: 'due', label: 'Due', format: formatCurrency },
          ]}
        />
        <ChartCard
          title="Supplier payments"
          subtitle={`By method · ${label}`}
          loading={loading}
          chartIcon="pie"
          height={220}
          chart={
            <Box sx={{ pt: 1 }}>
              <DonutChart
                slices={modeSlices}
                center={
                  <>
                    <Typography variant="subtitle1" component="p" sx={{ fontWeight: 700 }}>{formatCurrency(d?.period.paid)}</Typography>
                    <Typography variant="caption" color="text.secondary">paid</Typography>
                  </>
                }
              />
            </Box>
          }
          rows={(d?.paymentModes ?? []).map((m) => ({ label: PAYMENT_MODE_LABELS[m.mode], count: m.count, amount: m.amount }))}
          columns={[
            { key: 'label', label: 'Method' },
            { key: 'count', label: 'Payments', format: formatNumber },
            { key: 'amount', label: 'Amount', format: formatCurrency },
          ]}
        />
      </DashGrid>

      <DashGrid columns={{ xs: 'minmax(0,1fr)', lg: 'minmax(0,1.3fr) minmax(0,1fr)' }}>
        <CompanyBreakdown rows={d?.byCompany ?? []} loading={loading} label={label} />
        <ChartCard
          title="Year by year"
          subtitle="Purchases and payments for every year"
          loading={yearly.isLoading}
          height={220}
          chart={
            years.length ? (
              <BarChart title="Yearly purchases" points={years} height={240} series={[{ key: 'amount', label: 'Purchased', color: 'chart.bar' }, { key: 'paid', label: 'Paid', color: 'chart.bar2' }]} />
            ) : (
              <Typography variant="body2" color="text.secondary" sx={{ py: 6, textAlign: 'center' }}>No purchases yet</Typography>
            )
          }
          rows={years}
          columns={[
            { key: 'label', label: 'Year' },
            { key: 'count', label: 'Purchases', format: formatNumber },
            { key: 'amount', label: 'Purchased', format: formatCurrency },
            { key: 'paid', label: 'Paid', format: formatCurrency },
            { key: 'due', label: 'Due', format: formatCurrency },
          ]}
        />
      </DashGrid>

      <DashGrid columns={{ xs: 'minmax(0,1fr)', md: 'repeat(2, minmax(0,1fr))' }}>
        <ListCard
          title="Recent purchases"
          icon={Truck}
          loading={loading}
          empty="No purchases yet"
          viewAll={{ to: ROUTES.PURCHASES }}
          rows={(d?.recentPurchases ?? []).map((p) => ({
            key: p._id,
            to: ROUTES.purchaseDetail(p._id),
            primary: `${p.purchaseNo} · ${p.companyName}`,
            secondary: `${formatDate(p.date)}${p.invoiceNo ? ` · Inv ${p.invoiceNo}` : ''}`,
            end: formatCurrency(p.total),
            endSub: <PaymentStatusChip status={p.paymentStatus} />,
          }))}
        />
        <ListCard
          title="Most purchased products"
          subtitle={label}
          icon={Package}
          loading={loading}
          empty="No purchases in this period"
          rows={(d?.topProducts ?? []).map((p) => ({
            key: p.product,
            to: ROUTES.productDetail(p.product),
            primary: p.name,
            secondary: `${formatQty(p.qty)} ${p.unit} · last rate ${formatCurrency(p.lastRate)}/${p.unit}`,
            end: formatCurrency(p.amount),
          }))}
        />
        <ListCard
          title="Pending supplier payments"
          icon={Building2}
          loading={loading}
          empty="Nothing is due to suppliers"
          viewAll={{ to: `${ROUTES.COMPANIES}?filter=due`, label: 'All companies' }}
          rows={(d?.pendingSuppliers ?? []).map((c) => ({
            key: c._id,
            to: ROUTES.companyDetail(c._id),
            primary: c.name,
            secondary: c.lastPurchaseAt ? `Last purchase ${formatDate(c.lastPurchaseAt)}` : c.phone,
            end: <Typography variant="body2" sx={{ fontWeight: 600, color: 'error.main' }}>{formatCurrency(c.stats?.outstanding)}</Typography>,
          }))}
        />
        <ListCard
          title="Low stock"
          icon={AlertTriangle}
          loading={loading}
          empty="All products are well stocked"
          viewAll={{ to: `${ROUTES.PRODUCTS}?stock=alert`, label: 'Restock list' }}
          rows={(d?.lowStock ?? []).map((p) => ({
            key: p._id,
            to: ROUTES.productDetail(p._id),
            primary: p.name,
            secondary: `Alert at ${formatQty(p.lowStockThreshold)} ${p.unit}`,
            end: `${formatQty(p.stock)} ${p.unit}`,
            endSub: <StockChip level={p.stockLevel} />,
          }))}
        />
      </DashGrid>
    </>
  );
}
