import { useState } from 'react';
import { Link as RouterLink } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Box, Button, Typography } from '@mui/material';
import {
  AlertTriangle, CalendarDays, Clock, HandCoins, Package, PiggyBank, Plus, Receipt, ReceiptText, TrendingUp, Users, Wallet,
} from 'lucide-react';
import { dashboardApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { PageHeader } from '../../components/common/PageHeader';
import { DateFilterBar } from '../../components/common/DateFilterBar';
import { ErrorState } from '../../components/common/TableStates';
import { PaymentStatusChip, StockChip } from '../../components/common/StatusChip';
import { BarChart, ChartCard, DonutChart } from '../../components/charts/Charts';
import { usePermission } from '../../hooks/usePermission';
import { P } from '../../config/permissions';
import { PAYMENT_MODE_LABELS, PERIODS, ROUTES } from '../../config/constants';
import { describePeriod, resolveDateRange } from '../../utils/dateRange';
import { formatCurrency, formatDate, formatNumber } from '../../utils/format';
import { getErrorMessage } from '../../utils/errors';
import { now } from '../../utils/appTime';
import { formatQty } from '../products/format';
import { DashGrid, KpiLabel, KpiRow, ListCard, MONTH_LABELS, usePeriodParams, YearStepper } from './dashboardParts';

const MODE_COLORS = { cash: 'chart.bar', upi: 'chart.bar2', card: 'info.main', bank: 'grey.500' };

export default function BillingDashboardPage() {
  const { can } = usePermission();
  const [period, setPeriod] = usePeriodParams(PERIODS.MONTHLY);
  const [chartYear, setChartYear] = useState(now().year());
  const range = resolveDateRange(period);

  const overview = useQuery({
    queryKey: queryKeys.dashboard.billing(range),
    queryFn: () => dashboardApi.billing(range).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  const monthly = useQuery({
    queryKey: queryKeys.dashboard.billingMonthly(chartYear),
    queryFn: () => dashboardApi.billingMonthly(chartYear).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  const yearly = useQuery({
    queryKey: queryKeys.dashboard.billingYearly,
    queryFn: () => dashboardApi.billingYearly().then((r) => r.data),
  });

  const d = overview.data;
  const loading = overview.isLoading;
  const label = describePeriod(period);

  if (overview.error && !d) {
    return (
      <>
        <PageHeader title="Billing Dashboard" />
        <ErrorState message={getErrorMessage(overview.error)} onRetry={overview.refetch} />
      </>
    );
  }

  const periodKpis = [
    { label: 'Sales', value: formatCurrency(d?.period.sales), helper: label, icon: TrendingUp },
    { label: 'Collected', value: formatCurrency(d?.period.collected), helper: d?.period.refunded ? `${formatCurrency(d.period.refunded)} refunded` : 'Cash, UPI, card and bank', icon: Wallet, tone: 'secondary' },
    { label: 'Pending on these bills', value: formatCurrency(d?.period.due), helper: `${formatNumber((d?.status.partial.count ?? 0) + (d?.status.unpaid.count ?? 0))} bills not fully paid`, icon: Clock, tone: 'warning' },
    { label: 'Bills', value: formatNumber(d?.period.bills), helper: `Average ${formatCurrency(d?.period.averageBill)}${d?.period.cancelled ? ` · ${d.period.cancelled} cancelled` : ''}`, icon: ReceiptText, tone: 'info' },
  ];
  const standingKpis = [
    { label: "Today's sales", value: formatCurrency(d?.today.sales), helper: `${formatCurrency(d?.today.collected)} collected · ${formatNumber(d?.today.bills)} bills`, icon: Receipt },
    { label: 'This month', value: formatCurrency(d?.month.sales), helper: `${formatNumber(d?.month.bills)} bills · ${now().format('MMMM')}`, icon: CalendarDays, tone: 'info' },
    { label: 'Total outstanding', value: formatCurrency(d?.balances.outstanding), helper: `${formatNumber(d?.balances.customersWithDue)} customers owe money`, icon: HandCoins, tone: 'error' },
    { label: 'Advance held', value: formatCurrency(d?.balances.advance), helper: `${formatNumber(d?.balances.customersWithAdvance)} customers in credit`, icon: PiggyBank, tone: 'secondary' },
  ];

  const months = (monthly.data?.months ?? []).map((m) => ({ ...m, label: MONTH_LABELS[m.month - 1] }));
  const monthTotals = monthly.data?.totals;
  const years = (yearly.data ?? []).map((y) => ({ ...y, label: String(y.year) }));

  const status = d?.status;
  const statusSlices = status
    ? [
      { label: `Paid (${status.paid.count})`, value: status.paid.amount, color: 'success.main' },
      { label: `Partial (${status.partial.count})`, value: status.partial.amount, color: 'warning.main' },
      { label: `Unpaid (${status.unpaid.count})`, value: status.unpaid.amount, color: 'error.main' },
    ]
    : [];
  const modeSlices = (d?.paymentModes ?? []).map((m) => ({ label: PAYMENT_MODE_LABELS[m.mode], value: m.amount, color: MODE_COLORS[m.mode] }));

  return (
    <>
      <PageHeader
        title="Billing Dashboard"
        subtitle={`Sales, collections and dues · ${label}`}
        actions={can(P.BILLS_CREATE) && (
          <Button variant="contained" component={RouterLink} to={ROUTES.BILL_CREATE} startIcon={<Plus size={18} />}>New bill</Button>
        )}
      />
      <Box sx={{ mb: 2.5, display: 'flex', justifyContent: { md: 'flex-end' } }}>
        <DateFilterBar value={period} onChange={setPeriod} />
      </Box>

      <KpiLabel>{label}</KpiLabel>
      <KpiRow items={periodKpis} loading={loading} />
      <KpiLabel>At a glance</KpiLabel>
      <KpiRow items={standingKpis} loading={loading} />

      <DashGrid>
        <ChartCard
          title="Monthly sales"
          subtitle={monthTotals ? `${chartYear}: ${formatCurrency(monthTotals.sales)} sales · ${formatCurrency(monthTotals.collected)} collected` : undefined}
          loading={monthly.isLoading}
          action={<YearStepper year={chartYear} onChange={setChartYear} />}
          chart={
            <BarChart
              title="Monthly sales"
              points={months}
              series={[{ key: 'sales', label: 'Sales', color: 'chart.bar' }, { key: 'collected', label: 'Collected', color: 'chart.bar2' }]}
            />
          }
          rows={monthTotals ? [...months, { label: 'Total', ...monthTotals }] : months}
          columns={[
            { key: 'label', label: 'Month' },
            { key: 'bills', label: 'Bills', format: formatNumber },
            { key: 'sales', label: 'Sales', format: formatCurrency },
            { key: 'collected', label: 'Collected', format: formatCurrency },
            { key: 'due', label: 'Due', format: formatCurrency },
          ]}
        />
        <ChartCard
          title="Bill status"
          subtitle={`${formatNumber(d?.period.bills)} bills · ${label}`}
          loading={loading}
          chartIcon="pie"
          height={220}
          chart={
            <Box sx={{ pt: 1 }}>
              <DonutChart
                slices={statusSlices}
                center={
                  <>
                    <Typography variant="kpi" component="p">{formatNumber(d?.period.bills)}</Typography>
                    <Typography variant="caption" color="text.secondary">bills</Typography>
                  </>
                }
              />
            </Box>
          }
          rows={status ? ['paid', 'partial', 'unpaid'].map((s) => ({ label: s[0].toUpperCase() + s.slice(1), ...status[s] })) : []}
          columns={[
            { key: 'label', label: 'Status' },
            { key: 'count', label: 'Bills', format: formatNumber },
            { key: 'amount', label: 'Amount', format: formatCurrency },
            { key: 'due', label: 'Due', format: formatCurrency },
          ]}
        />
      </DashGrid>

      <DashGrid columns={{ xs: 'minmax(0,1fr)', lg: 'minmax(0,1fr) minmax(0,1fr)' }}>
        <ChartCard
          title="Payment methods"
          subtitle={`Money received · ${label}`}
          loading={loading}
          chartIcon="pie"
          height={220}
          chart={
            <Box sx={{ pt: 1 }}>
              <DonutChart
                slices={modeSlices}
                center={
                  <>
                    <Typography variant="subtitle1" component="p" sx={{ fontWeight: 700 }}>{formatCurrency(d?.period.collected)}</Typography>
                    <Typography variant="caption" color="text.secondary">collected</Typography>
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
        <ChartCard
          title="Year by year"
          subtitle="Sales and collections for every year"
          loading={yearly.isLoading}
          height={220}
          chart={
            years.length ? (
              <BarChart title="Yearly sales" points={years} height={240} series={[{ key: 'sales', label: 'Sales', color: 'chart.bar' }, { key: 'collected', label: 'Collected', color: 'chart.bar2' }]} />
            ) : (
              <Typography variant="body2" color="text.secondary" sx={{ py: 6, textAlign: 'center' }}>No bills yet</Typography>
            )
          }
          rows={years}
          columns={[
            { key: 'label', label: 'Year' },
            { key: 'bills', label: 'Bills', format: formatNumber },
            { key: 'sales', label: 'Sales', format: formatCurrency },
            { key: 'collected', label: 'Collected', format: formatCurrency },
            { key: 'due', label: 'Due', format: formatCurrency },
          ]}
        />
      </DashGrid>

      <DashGrid columns={{ xs: 'minmax(0,1fr)', md: 'repeat(2, minmax(0,1fr))' }}>
        <ListCard
          title="Recent bills"
          icon={ReceiptText}
          loading={loading}
          empty="No bills yet"
          viewAll={{ to: ROUTES.BILLS }}
          rows={(d?.recentBills ?? []).map((b) => ({
            key: b._id,
            to: ROUTES.billDetail(b._id),
            primary: `${b.billNo} · ${b.customerName}`,
            secondary: formatDate(b.date),
            end: formatCurrency(b.total),
            endSub: <PaymentStatusChip status={b.paymentStatus} />,
          }))}
        />
        <ListCard
          title="Top products"
          subtitle={label}
          icon={Package}
          loading={loading}
          empty="No sales in this period"
          rows={(d?.topProducts ?? []).map((p, i) => ({
            key: p.product ?? `${p.name}-${i}`,
            to: p.product ? ROUTES.productDetail(p.product) : undefined,
            primary: p.name,
            secondary: `${formatQty(p.qty)}${p.unit ? ` ${p.unit}` : ''} sold · ${formatNumber(p.bills)} bills`,
            end: formatCurrency(p.amount),
          }))}
        />
        <ListCard
          title="Highest dues"
          icon={Users}
          loading={loading}
          empty="No customer owes money"
          viewAll={{ to: `${ROUTES.CUSTOMERS}?filter=due`, label: 'All dues' }}
          rows={(d?.topDue ?? []).map((c) => ({
            key: c._id,
            to: ROUTES.customerDetail(c._id),
            primary: c.name,
            secondary: c.advanceBalance > 0 ? `${c.phone} · advance ${formatCurrency(c.advanceBalance)}` : c.phone,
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
