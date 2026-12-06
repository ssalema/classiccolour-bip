import { useState } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Avatar, Box, Button, Card, Chip, Divider, Link, Skeleton, Tab, Tabs, Typography } from '@mui/material';
import { ArrowLeft, Banknote, CircleDollarSign, HandCoins, Pencil, Plus, ShoppingCart, Trash2, Wallet } from 'lucide-react';
import { companyApi, purchaseApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { PageHeader } from '../../components/common/PageHeader';
import { PaginationBar } from '../../components/common/PaginationBar';
import { StatCard } from '../../components/common/StatCard';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { PaymentDialog } from '../../components/common/PaymentDialog';
import { EmptyState, ErrorState } from '../../components/common/TableStates';
import { useApiMutation } from '../../hooks/useApiMutation';
import { usePermission } from '../../hooks/usePermission';
import { P } from '../../config/permissions';
import { PAYMENT_MODE_LABELS, ROUTES } from '../../config/constants';
import { cardPadding } from '../../theme/theme';
import { EMPTY_VALUE, formatCurrency, formatDate, formatNumber, formatPhone, initials } from '../../utils/format';
import { getErrorMessage } from '../../utils/errors';
import { CompanyFormDialog } from './CompanyFormDialog';
import { DataTable, Field, Money, useQueryParam } from '../customers/ui';
import { PurchaseMobileRow, purchaseColumns } from '../purchases/purchaseColumns';

function usePaged() {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  return { page, limit, setPage, setLimit: (l) => { setLimit(l); setPage(1); } };
}

function PurchasesTab({ companyId }) {
  const navigate = useNavigate();
  const paged = usePaged();
  const params = { company: companyId, page: paged.page, limit: paged.limit, sort: 'date', order: 'desc' };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.purchases.list(params),
    queryFn: () => purchaseApi.list(params),
    placeholderData: keepPreviousData,
  });
  return (
    <DataTable
      ariaLabel="Purchases from this company"
      columns={purchaseColumns({ withCompany: false })}
      rows={data?.data ?? []}
      loading={isLoading}
      fetching={isFetching}
      error={error}
      onRetry={refetch}
      onRowClick={(p) => navigate(ROUTES.purchaseDetail(p._id))}
      rowLabel={(p) => `Open purchase ${p.purchaseNo}`}
      minWidth={820}
      empty={<EmptyState icon={ShoppingCart} title="No purchases yet" description="Purchases from this company will appear here." />}
      mobile={(p) => <PurchaseMobileRow p={p} withCompany={false} />}
      footer={data?.meta?.total > 10 && <PaginationBar {...paged} total={data.meta.total} onPageChange={paged.setPage} onLimitChange={paged.setLimit} />}
    />
  );
}

function PaymentsTab({ companyId }) {
  const paged = usePaged();
  const params = { page: paged.page, limit: paged.limit };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.companies.payments(companyId, params),
    queryFn: () => companyApi.payments(companyId, params),
    placeholderData: keepPreviousData,
  });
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
    { key: 'invoice', label: 'Invoice No', render: (r) => r.invoiceNo || EMPTY_VALUE, sx: { color: 'text.secondary' } },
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
      empty={<EmptyState icon={Wallet} title="No payments yet" description="Payments made to this supplier will appear here." />}
      mobile={(r) => (
        <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{r.purchaseNo}</Typography>
            <Typography variant="caption" color="text.secondary" component="div">
              {formatDate(r.date)} · {PAYMENT_MODE_LABELS[r.mode] ?? r.mode}{r.reference ? ` · ${r.reference}` : ''}
            </Typography>
          </Box>
          <Box sx={{ textAlign: 'right' }}>
            <Money value={r.amount} strong sx={voided(r) ? { textDecoration: 'line-through', color: 'text.disabled' } : undefined} />
            {voided(r) && <Box><Chip size="small" label="Void" variant="outlined" /></Box>}
          </Box>
        </Box>
      )}
      footer={data?.meta?.total > 10 && <PaginationBar {...paged} total={data.meta.total} onPageChange={paged.setPage} onLimitChange={paged.setLimit} />}
    />
  );
}

export default function CompanyDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = usePermission();
  const [tab, setTab] = useQueryParam('tab', ['purchases', 'payments'], 'purchases');
  const [dialog, setDialog] = useState(null); // edit | pay | delete

  const { data: company, isLoading, error, refetch } = useQuery({
    queryKey: queryKeys.companies.detail(id),
    queryFn: () => companyApi.get(id).then((r) => r.data),
  });
  const pay = useApiMutation((body) => companyApi.pay(id, body));
  const remove = useApiMutation(() => companyApi.remove(id), { onSuccess: () => navigate(ROUTES.COMPANIES, { replace: true }) });

  if (error) {
    return (
      <Card>
        <ErrorState message={getErrorMessage(error)} onRetry={error.response?.status === 404 ? undefined : refetch} />
        <Box sx={{ textAlign: 'center', pb: 4 }}>
          <Button component={RouterLink} to={ROUTES.COMPANIES} variant="outlined" startIcon={<ArrowLeft size={18} />}>Back to companies</Button>
        </Box>
      </Card>
    );
  }

  const stats = company?.stats ?? {};
  const outstanding = stats.outstanding ?? 0;
  const canPurchase = can(P.PURCHASES_MANAGE);
  const canManage = can(P.COMPANIES_MANAGE);

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Companies', to: ROUTES.COMPANIES }, { label: isLoading ? <Skeleton width={120} /> : company.name }]}
        title={isLoading ? <Skeleton width={240} /> : company.name}
        actions={
          <>
            {canManage && (
              <Button variant="outlined" startIcon={<Pencil size={18} />} disabled={!company} onClick={() => setDialog('edit')}>Edit</Button>
            )}
            {canManage && (
              <Button
                variant="outlined"
                color="error"
                startIcon={<Trash2 size={18} />}
                disabled={!company || (stats.purchaseCount ?? 0) > 0}
                onClick={() => setDialog('delete')}
              >
                Delete
              </Button>
            )}
            {canPurchase && (
              <Button variant="outlined" color="secondary" startIcon={<Banknote size={18} />} disabled={!company || outstanding <= 0} onClick={() => setDialog('pay')}>
                Pay supplier
              </Button>
            )}
            {canPurchase && (
              <Button variant="contained" startIcon={<Plus size={18} />} onClick={() => navigate(`${ROUTES.PURCHASE_CREATE}?company=${id}`)}>
                New purchase
              </Button>
            )}
          </>
        }
      />

      <Card sx={{ p: cardPadding, mb: 3 }}>
        <Box sx={{ display: 'flex', gap: { xs: 2, md: 3 }, flexWrap: 'wrap', alignItems: 'center' }}>
          <Avatar variant="rounded" sx={{ width: 52, height: 52, bgcolor: 'secondary.main', fontWeight: 700 }}>{initials(company?.name)}</Avatar>
          <Divider orientation="vertical" flexItem sx={{ display: { xs: 'none', md: 'block' } }} />
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0,1fr))', md: 'repeat(5, minmax(0, auto))' }, columnGap: { xs: 2.5, md: 5 }, rowGap: 2, flex: 1 }}>
            {[
              ['Contact person', company?.contactPerson],
              ['Phone', formatPhone(company?.phone)],
              ['Email', company?.email],
              ['GSTIN', company?.gstin],
              ['Last purchase', company?.lastPurchaseAt && formatDate(company.lastPurchaseAt)],
            ].map(([label, value]) => (
              <Field key={label} label={label}>{isLoading ? <Skeleton width={100} /> : value || EMPTY_VALUE}</Field>
            ))}
          </Box>
        </Box>
        {(company?.address || company?.notes) && (
          <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, mt: 2, pt: 2, borderTop: 1, borderColor: 'divider' }}>
            {company.address && <Field label="Address">{company.address}</Field>}
            {company.notes && <Field label="Notes">{company.notes}</Field>}
          </Box>
        )}
      </Card>

      <Box sx={{ display: 'grid', gap: { xs: 1.5, sm: 2 }, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(4, 1fr)' }, mb: 3 }}>
        <StatCard label="Purchases" value={formatNumber(stats.purchaseCount)} icon={ShoppingCart} loading={isLoading} />
        <StatCard label="Total purchased" value={formatCurrency(stats.totalPurchased)} icon={Wallet} tone="secondary" loading={isLoading} />
        <StatCard label="Paid" value={formatCurrency(stats.totalPaid)} icon={CircleDollarSign} tone="success" loading={isLoading} />
        <StatCard label="Outstanding" value={formatCurrency(outstanding)} icon={HandCoins} tone="error" loading={isLoading} helper={outstanding > 0 ? 'Still to pay' : 'Fully paid'} />
      </Box>

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }} indicatorColor="secondary">
        <Tab value="purchases" label="Purchases" />
        <Tab value="payments" label="Payments" />
      </Tabs>
      {tab === 'purchases' ? <PurchasesTab companyId={id} /> : <PaymentsTab companyId={id} />}

      <CompanyFormDialog open={dialog === 'edit'} company={company} onClose={() => setDialog(null)} />

      <PaymentDialog
        open={dialog === 'pay'}
        onClose={() => setDialog(null)}
        title="Pay supplier"
        subtitle={company?.name}
        due={outstanding}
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
    </>
  );
}
