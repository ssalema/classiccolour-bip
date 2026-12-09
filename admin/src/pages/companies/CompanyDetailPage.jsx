import { useState } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Avatar, Box, Button, Card, Chip, Divider, Link, MenuItem, Tab, Tabs, TextField, Typography } from '@mui/material';
import { Banknote, BookOpenText, CircleDollarSign, HandCoins, Pencil, Plus, RotateCcw, ShoppingCart, Trash2, Wallet } from 'lucide-react';
import { companyApi, purchaseApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { PageHeader } from '../../components/common/PageHeader';
import { DetailPageSkeleton } from '../../components/common/Skeletons';
import { PageError } from '../../components/common/PageError';
import { PaginationBar } from '../../components/common/PaginationBar';
import { StatCard } from '../../components/common/StatCard';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { MoreActionsMenu } from '../../components/common/MoreActionsMenu';
import { PaymentDialog } from '../../components/common/PaymentDialog';
import { EmptyState } from '../../components/common/TableStates';
import { useApiMutation } from '../../hooks/useApiMutation';
import { usePermission } from '../../hooks/usePermission';
import { P } from '../../config/permissions';
import { PAYMENT_MODE_LABELS, PAYMENT_MODES, PERIODS, ROUTES } from '../../config/constants';
import { cardPadding } from '../../theme/theme';
import { EMPTY_VALUE, formatCurrency, formatDate, formatNumber, initials } from '../../utils/format';
import { CompanyFormDialog } from './CompanyFormDialog';
import { DataTable, ListToolbar, Money, ResetFiltersButton } from '../../components/common/DataTable';
import { SearchField } from '../../components/common/SearchField';
import { DateFilterBar } from '../../components/common/DateFilterBar';
import { resolveDateRange } from '../../utils/dateRange';
import { Field } from '../../components/common/DetailParts';
import { usePeriodParams, useQueryParam } from '../../hooks/useUrlState';
import { DeletePurchaseDialog, purchaseActionsColumn, purchaseColumns } from '../purchases/purchaseColumns';

const PAGE_SIZE = 10;
const PURCHASE_STATUS_FILTERS = [
  { value: 'all', label: 'All purchases' },
  { value: 'paid', label: 'Paid' },
  { value: 'partial', label: 'Partly paid' },
  { value: 'unpaid', label: 'Unpaid' },
];
// Supplier payments are real money only: no advance or adjustment rows.
const MODE_FILTERS = [{ value: 'all', label: 'All modes' }, ...PAYMENT_MODES.map((value) => ({ value, label: PAYMENT_MODE_LABELS[value] }))];
const PAYMENT_STATUS_FILTERS = [{ value: 'all', label: 'All payments' }, { value: 'active', label: 'Active' }, { value: 'void', label: 'Voided' }];

/** Search, page and filter state for a tab's table; filters reset the page. */
function useTabList(defaults) {
  const [state, setState] = useState({ search: '', page: 1, limit: PAGE_SIZE, ...defaults });
  const isFiltered = Boolean(state.search) || Object.keys(defaults).some((k) => state[k] !== defaults[k]);
  return {
    ...state,
    isFiltered,
    setFilter: (changes) => setState((st) => ({ ...st, ...changes, page: 1 })),
    setPage: (page) => setState((st) => ({ ...st, page })),
    setLimit: (limit) => setState((st) => ({ ...st, limit, page: 1 })),
    reset: () => setState((st) => ({ ...st, search: '', page: 1, ...defaults })),
  };
}

function FilterSelect({ label, value, options, onChange }) {
  return (
    <TextField select size="small" label={label} value={value} onChange={(e) => onChange(e.target.value)} sx={{ minWidth: 160, flex: 1 }}>
      {options.map((opt) => <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>)}
    </TextField>
  );
}

function PurchasesTab({ companyId, range, periodFiltered, resetPeriod }) {
  const navigate = useNavigate();
  const { can } = usePermission();
  const canManage = can(P.PURCHASES_MANAGE);
  const list = useTabList({ status: 'all' });
  const [toDelete, setToDelete] = useState(null);
  const params = {
    company: companyId, page: list.page, limit: list.limit, search: list.search, status: list.status, from: range.from, to: range.to, sort: 'date', order: 'desc',
  };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.purchases.list(params),
    queryFn: () => purchaseApi.list(params),
    placeholderData: keepPreviousData,
  });
  const filtered = list.isFiltered || periodFiltered;
  const reset = () => { list.reset(); resetPeriod(); };
  const columns = [
    ...purchaseColumns({ withCompany: false }),
    ...(canManage ? [purchaseActionsColumn({ onDelete: setToDelete })] : []),
  ];
  return (
    <>
      <DataTable
        ariaLabel="Purchases from this company"
        columns={columns}
        rows={data?.data ?? []}
        loading={isLoading}
        fetching={isFetching}
        error={error}
        onRetry={refetch}
        onRowClick={(p) => navigate(ROUTES.purchaseDetail(p._id))}
        rowLabel={(p) => `Open purchase ${p.purchaseNo}`}
        minWidth={canManage ? 960 : 860}
        toolbar={
          <ListToolbar>
            <SearchField value={list.search} onSearch={(search) => list.setFilter({ search })} placeholder="Purchase no., invoice no. or product" sx={{ maxWidth: { md: 380 } }} />
            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
              <FilterSelect label="Status" value={list.status} options={PURCHASE_STATUS_FILTERS} onChange={(status) => list.setFilter({ status })} />
              {filtered && <ResetFiltersButton onClick={reset} />}
            </Box>
          </ListToolbar>
        }
        empty={
          filtered
            ? <EmptyState icon={ShoppingCart} title="No purchases match" description="Try another period, search or status." action={<Button variant="outlined" startIcon={<RotateCcw size={18} />} onClick={reset}>Reset filters</Button>} />
            : <EmptyState icon={ShoppingCart} title="No purchases yet" description="Purchases from this company will appear here." />
        }
        footer={<PaginationBar page={list.page} limit={list.limit} total={data?.meta?.total ?? 0} onPageChange={list.setPage} onLimitChange={list.setLimit} disabled={isFetching} />}
      />
      <DeletePurchaseDialog purchase={toDelete} onClose={() => setToDelete(null)} />
    </>
  );
}

function PaymentsTab({ companyId, range, periodFiltered, resetPeriod }) {
  const list = useTabList({ mode: 'all', status: 'all' });
  const params = { page: list.page, limit: list.limit, search: list.search, mode: list.mode, status: list.status, from: range.from, to: range.to };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.companies.payments(companyId, params),
    queryFn: () => companyApi.payments(companyId, params),
    placeholderData: keepPreviousData,
  });
  const filtered = list.isFiltered || periodFiltered;
  const reset = () => { list.reset(); resetPeriod(); };
  const voided = (r) => Boolean(r.voidedAt);
  const columns = [
    { key: 'date', label: 'Date', render: (r) => formatDate(r.date), sx: { whiteSpace: 'nowrap' } },
    {
      key: 'purchase',
      label: 'Purchase',
      render: (r) => (
        <Link component={RouterLink} to={ROUTES.purchaseDetail(r.purchase)} sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{r.purchaseNo}</Link>
      ),
    },
    { key: 'invoice', label: 'Invoice no.', render: (r) => r.invoiceNo || EMPTY_VALUE, sx: { color: 'text.secondary' } },
    { key: 'mode', label: 'Mode', render: (r) => PAYMENT_MODE_LABELS[r.mode] ?? r.mode },
    { key: 'ref', label: 'Reference', render: (r) => r.reference || EMPTY_VALUE, sx: { color: 'text.secondary' } },
    {
      key: 'amount',
      label: 'Amount',
      align: 'right',
      render: (r) => (
        <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
          {voided(r) && <Chip size="small" label="Void" variant="outlined" />}
          <Money value={r.amount} strong sx={voided(r) ? { textDecoration: 'line-through', color: 'text.disabled' } : undefined} />
        </Box>
      ),
    },
    { key: 'by', label: 'By', render: (r) => r.createdByName || EMPTY_VALUE, sx: { color: 'text.secondary', whiteSpace: 'nowrap' } },
  ];
  return (
    <DataTable
      ariaLabel="Payments to this company"
      columns={columns}
      rows={data?.data ?? []}
      loading={isLoading}
      fetching={isFetching}
      error={error}
      onRetry={refetch}
      minWidth={820}
      toolbar={
        <ListToolbar>
          <SearchField value={list.search} onSearch={(search) => list.setFilter({ search })} placeholder="Purchase no., invoice no. or reference" sx={{ maxWidth: { md: 380 } }} />
          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
            <FilterSelect label="Mode" value={list.mode} options={MODE_FILTERS} onChange={(mode) => list.setFilter({ mode })} />
            <FilterSelect label="Status" value={list.status} options={PAYMENT_STATUS_FILTERS} onChange={(status) => list.setFilter({ status })} />
            {filtered && <ResetFiltersButton onClick={reset} />}
          </Box>
        </ListToolbar>
      }
      empty={
        filtered
          ? <EmptyState icon={Wallet} title="No payments match" description="Try another period, search, mode or status." action={<Button variant="outlined" startIcon={<RotateCcw size={18} />} onClick={reset}>Reset filters</Button>} />
          : <EmptyState icon={Wallet} title="No payments yet" description="Payments made to this supplier will appear here." />
      }
      footer={<PaginationBar page={list.page} limit={list.limit} total={data?.meta?.total ?? 0} onPageChange={list.setPage} onLimitChange={list.setLimit} disabled={isFetching} />}
    />
  );
}

export default function CompanyDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = usePermission();
  const [tab, setTab] = useQueryParam('tab', ['purchases', 'payments'], 'purchases');
  // One period for both tabs; a supplier page shows its whole history by default.
  const [period, setPeriod] = usePeriodParams(PERIODS.ALL);
  const range = resolveDateRange(period);
  const periodFiltered = period.period !== PERIODS.ALL;
  const resetPeriod = () => setPeriod({ period: PERIODS.ALL, from: '', to: '' });
  const [dialog, setDialog] = useState(null); // edit | pay | delete | cannotDelete

  const { data: company, isLoading, error, refetch } = useQuery({
    queryKey: queryKeys.companies.detail(id),
    queryFn: () => companyApi.get(id).then((r) => r.data),
  });
  const pay = useApiMutation((body) => companyApi.pay(id, body));
  const remove = useApiMutation(() => companyApi.remove(id), { onSuccess: () => navigate(ROUTES.COMPANIES, { replace: true }) });

  if (error) {
    return <PageError title="Company" breadcrumbs={[{ label: 'Companies', to: ROUTES.COMPANIES }]} error={error} onRetry={refetch} backTo={ROUTES.COMPANIES} backLabel="Back to companies" />;
  }
  if (isLoading) return <DetailPageSkeleton />;

  const stats = company?.stats ?? {};
  const outstanding = stats.outstanding ?? 0;
  const canPurchase = can(P.PURCHASES_MANAGE);
  const canManage = can(P.COMPANIES_MANAGE);
  const purchaseCount = stats.purchaseCount ?? 0;
  const hasPurchases = purchaseCount > 0;

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Companies', to: ROUTES.COMPANIES }, { label: company.name }]}
        actions={
          <>
            {canPurchase && (
              <Button variant="contained" startIcon={<Plus size={18} />} onClick={() => navigate(`${ROUTES.PURCHASE_CREATE}?company=${id}`)}>
                New purchase
              </Button>
            )}
            {canPurchase && (
              <Button variant="outlined" startIcon={<Banknote size={18} />} disabled={!company || outstanding <= 0} onClick={() => setDialog('pay')}>
                Record payment
              </Button>
            )}
            {can(P.LEDGERS_VIEW) && (
              <Button variant="outlined" startIcon={<BookOpenText size={18} />} component={RouterLink} to={ROUTES.ledgerFor('supplier', id)}>
                Ledger
              </Button>
            )}
            {canManage && (
              <MoreActionsMenu
                ariaLabel={`More actions for ${company.name}`}
                items={[
                  { label: 'Edit', icon: <Pencil size={18} />, onClick: () => setDialog('edit') },
                  // Always clickable: a company with purchases gets an explanation instead of a greyed-out item.
                  { label: 'Delete', icon: <Trash2 size={18} />, color: 'error', onClick: () => setDialog(hasPurchases ? 'cannotDelete' : 'delete') },
                ]}
              />
            )}
          </>
        }
      />

      <Card sx={{ p: cardPadding, mb: 3 }}>
        <Box sx={{ display: 'flex', gap: { xs: 2, md: 3 }, flexWrap: 'wrap', alignItems: 'center' }}>
          <Avatar variant="rounded" sx={{ width: 52, height: 52, bgcolor: 'secondary.main', fontWeight: 700 }}>{initials(company?.name)}</Avatar>
          <Typography variant="h6" component="h1" sx={{ fontWeight: 700, lineHeight: 1.25, minWidth: 0, overflowWrap: 'anywhere' }}>{company.name}</Typography>
          <Divider orientation="vertical" flexItem sx={{ display: { xs: 'none', md: 'block' } }} />
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0,1fr))', md: 'repeat(2, minmax(0, auto))' }, columnGap: { xs: 2.5, md: 5 }, rowGap: 2, flex: 1 }}>
            {[
              ['GSTIN', company?.gstin],
              ['Last purchase', company?.lastPurchaseAt && formatDate(company.lastPurchaseAt)],
            ].map(([label, value]) => (
              <Field key={label} label={label}>{value || EMPTY_VALUE}</Field>
            ))}
          </Box>
        </Box>
      </Card>

      <Box sx={{ display: 'grid', gap: { xs: 1.5, sm: 2 }, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(4, 1fr)' }, mb: 3 }}>
        <StatCard label="Purchases" value={formatNumber(stats.purchaseCount)} icon={ShoppingCart} />
        <StatCard label="Total purchased" value={formatCurrency(stats.totalPurchased)} icon={Wallet} tone="secondary" />
        <StatCard label="Paid" value={formatCurrency(stats.totalPaid)} icon={CircleDollarSign} tone="success" />
        <StatCard label="Total pending" value={formatCurrency(outstanding)} icon={HandCoins} tone="error" helper={outstanding > 0 ? 'Across all purchases' : 'Fully paid'} />
      </Box>

      <Box sx={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap', mb: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)} indicatorColor="secondary">
          <Tab value="purchases" label="Purchases" />
          <Tab value="payments" label="Payments" />
        </Tabs>
        <Box sx={{ pb: 1 }}>
          <DateFilterBar value={period} onChange={setPeriod} />
        </Box>
      </Box>
      {tab === 'purchases'
        ? <PurchasesTab companyId={id} range={range} periodFiltered={periodFiltered} resetPeriod={resetPeriod} />
        : <PaymentsTab companyId={id} range={range} periodFiltered={periodFiltered} resetPeriod={resetPeriod} />}

      <CompanyFormDialog open={dialog === 'edit'} company={company} onClose={() => setDialog(null)} />

      <PaymentDialog
        open={dialog === 'pay'}
        onClose={() => setDialog(null)}
        title="Record payment"
        subtitle={company?.name}
        due={outstanding}
        dueLabel="Total pending to company"
        max={outstanding}
        withReference
        note="The payment settles this company's unpaid purchases, oldest first."
        onSubmit={(body) => pay.mutateAsync(body)}
      />

      <ConfirmDialog
        open={dialog === 'delete'}
        title="Delete company?"
        message={company && `${company.name} will be permanently removed. Companies with purchases or payments cannot be deleted.`}
        confirmLabel="Delete company"
        loading={remove.isPending}
        onConfirm={() => remove.mutate(undefined, { onError: () => setDialog(null) })}
        onClose={() => setDialog(null)}
      />

      <ConfirmDialog
        open={dialog === 'cannotDelete'}
        title="Can't delete company"
        message={company && `${company.name} has ${formatNumber(purchaseCount)} ${purchaseCount === 1 ? 'purchase' : 'purchases'}, so it can't be deleted. Companies with purchases or payments are kept for your records.`}
        confirmLabel="Got it"
        tone="warning"
        onConfirm={() => setDialog(null)}
        onClose={() => setDialog(null)}
      />
    </>
  );
}
