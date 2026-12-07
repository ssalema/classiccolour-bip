import { useState } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Avatar, Box, Button, Card, Divider, Link, ListItemIcon, Menu, MenuItem, Tab, Tabs, Typography,
} from '@mui/material';
import {
  Banknote, CircleDollarSign, EllipsisVertical, HandCoins, Pencil, Plus, ReceiptText, RotateCcw, Trash2, Undo2, Wallet,
  WalletCards,
} from 'lucide-react';
import { billApi, customerApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { PageHeader } from '../../components/common/PageHeader';
import { DetailPageSkeleton } from '../../components/common/Skeletons';
import { PageError } from '../../components/common/PageError';
import { ActionIconButton } from '../../components/common/ActionIconButton';
import { PaginationBar } from '../../components/common/PaginationBar';
import { StatCard } from '../../components/common/StatCard';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { PaymentDialog } from '../../components/common/PaymentDialog';
import { PaymentStatusChip } from '../../components/common/StatusChip';
import { EmptyState } from '../../components/common/TableStates';
import { useApiMutation } from '../../hooks/useApiMutation';
import { usePermission } from '../../hooks/usePermission';
import { P } from '../../config/permissions';
import { LEDGER_KIND_LABELS, PAYMENT_MODE_LABELS, ROUTES } from '../../config/constants';
import { cardPadding } from '../../theme/theme';
import { EMPTY_VALUE, formatCurrency, formatDate, formatNumber, formatPhone, initials } from '../../utils/format';
import { useBillActions } from '../../hooks/useBillActions';
import { BillRowActions } from '../../components/bill/BillRowActions';
import { DeleteBillDialog } from '../bills/DeleteBillDialog';
import { CustomerFormDialog } from './CustomerFormDialog';
import { DataTable, Money } from '../../components/common/DataTable';
import { Field, Stat } from '../../components/common/DetailParts';
import { useQueryParam } from '../../hooks/useUrlState';

const PAGE_SIZE = 10;

function BillsTab({ customerId }) {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const actions = useBillActions();
  const [toDelete, setToDelete] = useState(null);
  const rowActions = (b) => <BillRowActions bill={b} actions={actions} onDelete={setToDelete} />;
  const params = { customer: customerId, page, limit, sort: 'date', order: 'desc' };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.bills.list(params),
    queryFn: () => billApi.list(params),
    placeholderData: keepPreviousData,
  });
  const rows = data?.data ?? [];
  const columns = [
    { key: 'billNo', label: 'Bill no.', render: (b) => <Typography variant="body2" sx={{ fontWeight: 600, color: 'primary.main', whiteSpace: 'nowrap' }}>{b.billNo}</Typography> },
    { key: 'date', label: 'Date', render: (b) => formatDate(b.date), sx: { whiteSpace: 'nowrap' } },
    { key: 'total', label: 'Total', align: 'right', render: (b) => <Money value={b.total} strong /> },
    { key: 'paid', label: 'Paid', align: 'right', render: (b) => <Money value={(b.paidAmount ?? 0) + (b.advanceApplied ?? 0)} /> },
    { key: 'due', label: 'Due', align: 'right', render: (b) => <Money value={b.balanceDue} tone="due" /> },
    { key: 'status', label: 'Status', render: (b) => <PaymentStatusChip status={b.paymentStatus} /> },
    { key: 'actions', label: 'Actions', align: 'right', render: rowActions },
  ];
  return (
    <>
    <DataTable
      ariaLabel="Customer bills"
      columns={columns}
      rows={rows}
      loading={isLoading}
      fetching={isFetching}
      error={error}
      onRetry={refetch}
      onRowClick={(b) => navigate(ROUTES.billDetail(b._id))}
      rowLabel={(b) => `Open bill ${b.billNo}`}
      minWidth={820}
      empty={<EmptyState icon={ReceiptText} title="No bills yet" description="Bills for this customer will appear here." />}
      footer={data?.meta?.total > PAGE_SIZE && (
        <PaginationBar page={page} limit={limit} total={data.meta.total} onPageChange={setPage} onLimitChange={(l) => { setLimit(l); setPage(1); }} />
      )}
    />
    <DeleteBillDialog bill={toDelete} onClose={() => setToDelete(null)} />
    </>
  );
}

function LedgerTab({ customerId }) {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const params = { page, limit };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.customers.ledger(customerId, params),
    queryFn: () => customerApi.ledger(customerId, params),
    placeholderData: keepPreviousData,
  });
  const rows = data?.data ?? [];
  const billLink = (r) =>
    r.bill ? (
      <Link component={RouterLink} to={ROUTES.billDetail(r.bill)} onClick={(e) => e.stopPropagation()} sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
        {r.billNo}
      </Link>
    ) : EMPTY_VALUE;
  const columns = [
    { key: 'date', label: 'Date', render: (r) => formatDate(r.date), sx: { whiteSpace: 'nowrap' } },
    { key: 'kind', label: 'Entry', render: (r) => LEDGER_KIND_LABELS[r.kind] ?? r.kind },
    { key: 'bill', label: 'Bill', render: billLink },
    { key: 'mode', label: 'Mode', render: (r) => PAYMENT_MODE_LABELS[r.mode] ?? r.mode },
    { key: 'amount', label: 'Amount', align: 'right', render: (r) => <Money value={r.amount} tone="signed" /> },
    { key: 'note', label: 'Note', render: (r) => r.note || EMPTY_VALUE, sx: { color: 'text.secondary', minWidth: 160, maxWidth: 260 } },
    { key: 'by', label: 'By', render: (r) => r.createdByName || EMPTY_VALUE, sx: { color: 'text.secondary', whiteSpace: 'nowrap' } },
  ];
  return (
    <DataTable
      ariaLabel="Payment history"
      columns={columns}
      rows={rows}
      loading={isLoading}
      fetching={isFetching}
      error={error}
      onRetry={refetch}
      minWidth={860}
      empty={<EmptyState icon={Wallet} title="No payments yet" description="Payments, advances and refunds will appear here." />}
      footer={data?.meta?.total > PAGE_SIZE && (
        <PaginationBar page={page} limit={limit} total={data.meta.total} onPageChange={setPage} onLimitChange={(l) => { setLimit(l); setPage(1); }} />
      )}
    />
  );
}

export default function CustomerDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = usePermission();
  const [tab, setTab] = useQueryParam('tab', ['bills', 'payments'], 'bills');
  const [dialog, setDialog] = useState(null); // edit | pay | refund | apply | delete
  const [menuAnchor, setMenuAnchor] = useState(null);

  const { data: customer, isLoading, error, refetch } = useQuery({
    queryKey: queryKeys.customers.detail(id),
    queryFn: () => customerApi.get(id).then((r) => r.data),
  });

  const pay = useApiMutation((body) => customerApi.receivePayment(id, body));
  const refund = useApiMutation((body) => customerApi.refund(id, body));
  const apply = useApiMutation(() => customerApi.applyAdvance(id), { onSuccess: () => setDialog(null) });
  const remove = useApiMutation(() => customerApi.remove(id), { onSuccess: () => navigate(ROUTES.CUSTOMERS, { replace: true }) });

  if (error) {
    return <PageError title="Customer" breadcrumbs={[{ label: 'Customers', to: ROUTES.CUSTOMERS }]} error={error} onRetry={refetch} backTo={ROUTES.CUSTOMERS} backLabel="Back to customers" />;
  }
  if (isLoading) return <DetailPageSkeleton />;

  const stats = customer?.stats ?? {};
  const advance = customer?.advanceBalance ?? 0;
  const outstanding = stats.outstanding ?? 0;
  const canPay = can(P.PAYMENTS_RECORD);
  const canManage = can(P.CUSTOMERS_MANAGE);
  const closeMenu = () => setMenuAnchor(null);

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Customers', to: ROUTES.CUSTOMERS }, { label: customer.name }]}
        actions={
          <>
            {canPay && (
              <Button variant="outlined" startIcon={<Banknote size={18} />} disabled={!customer} onClick={() => setDialog('pay')}>
                Record payment
              </Button>
            )}
            {can(P.BILLS_CREATE) && (
              <Button variant="contained" startIcon={<Plus size={18} />} disabled={!customer} onClick={() => navigate(`${ROUTES.BILL_CREATE}?phone=${customer.phone}`)}>
                New bill
              </Button>
            )}
            {(canPay || canManage) && (
              <ActionIconButton title="More actions" size="md" aria-haspopup="menu" aria-expanded={menuAnchor ? 'true' : undefined} onClick={(e) => setMenuAnchor(e.currentTarget)} disabled={!customer}>
                <EllipsisVertical size={18} />
              </ActionIconButton>
            )}
          </>
        }
      />

      <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={closeMenu} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        {canPay && advance > 0 && outstanding > 0 && (
          <MenuItem onClick={() => { closeMenu(); setDialog('apply'); }}>
            <ListItemIcon><RotateCcw size={18} /></ListItemIcon>Use advance on dues
          </MenuItem>
        )}
        {canPay && advance > 0 && (
          <MenuItem onClick={() => { closeMenu(); setDialog('refund'); }}>
            <ListItemIcon><Undo2 size={18} /></ListItemIcon>Refund advance
          </MenuItem>
        )}
        {canManage && (
          <MenuItem onClick={() => { closeMenu(); setDialog('edit'); }}>
            <ListItemIcon><Pencil size={18} /></ListItemIcon>Edit customer
          </MenuItem>
        )}
        {canManage && (
          <MenuItem onClick={() => { closeMenu(); setDialog('delete'); }} disabled={(stats.billCount ?? 0) > 0} sx={{ color: 'error.main' }}>
            <ListItemIcon sx={{ color: 'inherit' }}><Trash2 size={18} /></ListItemIcon>
            {(stats.billCount ?? 0) > 0 ? 'Delete (has bills)' : 'Delete customer'}
          </MenuItem>
        )}
      </Menu>

      <Card sx={{ p: cardPadding, mb: 3 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: { xs: 2, md: 3 }, flexWrap: 'wrap' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, minWidth: 0, flex: '1 1 260px' }}>
            <Avatar sx={{ width: 52, height: 52, bgcolor: 'primary.main', fontWeight: 700 }}>{initials(customer?.name)}</Avatar>
            <Box sx={{ display: 'grid', gap: 1, minWidth: 0 }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="h6" component="h1" sx={{ fontWeight: 700, lineHeight: 1.25, overflowWrap: 'anywhere' }}>{customer.name}</Typography>
                <Typography variant="body2" color="text.secondary">{formatPhone(customer.phone)}</Typography>
              </Box>
              <Field label="Address">{customer.address || EMPTY_VALUE}</Field>
              {customer?.notes && <Field label="Notes">{customer.notes}</Field>}
            </Box>
          </Box>
          <Divider orientation="vertical" flexItem sx={{ display: { xs: 'none', md: 'block' } }} />
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0,1fr))', sm: 'repeat(3, max-content)' }, columnGap: { xs: 2.5, sm: 5 }, rowGap: 2 }}>
            <Stat label="Customer since" value={formatDate(customer?.createdAt)} />
            <Stat label="Last bill" value={formatDate(customer?.lastBillAt)} />
            <Stat label="Bills" value={formatNumber(stats.billCount)} />
          </Box>
        </Box>
      </Card>

      <Box sx={{ display: 'grid', gap: { xs: 1.5, sm: 2 }, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(4, 1fr)' }, mb: 3 }}>
        <StatCard label="Total billed" value={formatCurrency(stats.totalBilled)} icon={ReceiptText} />
        <StatCard label="Total paid" value={formatCurrency(stats.totalPaid)} icon={CircleDollarSign} tone="success" />
        <StatCard label="Due" value={formatCurrency(outstanding)} icon={HandCoins} tone="error" helper={outstanding > 0 ? 'Still to collect' : 'Nothing due'} />
        <StatCard label="Advance balance" value={formatCurrency(advance)} icon={WalletCards} tone="secondary" helper={advance > 0 ? 'Used on the next bill' : 'No credit held'} />
      </Box>

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }} textColor="primary" indicatorColor="secondary">
        <Tab value="bills" label="Bills" />
        <Tab value="payments" label="Payment history" />
      </Tabs>
      {tab === 'bills' ? <BillsTab customerId={id} /> : <LedgerTab customerId={id} />}

      <CustomerFormDialog open={dialog === 'edit'} customer={customer} onClose={() => setDialog(null)} />

      <PaymentDialog
        open={dialog === 'pay'}
        onClose={() => setDialog(null)}
        title="Record payment"
        subtitle={customer?.name}
        due={outstanding > 0 ? outstanding : undefined}
        toggle={{ name: 'applyToBills', label: 'Settle unpaid bills first (oldest first)', default: true, help: 'Anything left becomes advance' }}
        note={outstanding > 0 ? undefined : 'No bills are due, so this amount is kept as advance for the next bill.'}
        onSubmit={(body) => pay.mutateAsync(body)}
      />

      <PaymentDialog
        open={dialog === 'refund'}
        onClose={() => setDialog(null)}
        title="Refund advance"
        subtitle={`${customer?.name ?? ''} · ${formatCurrency(advance)} available`}
        max={advance}
        confirmLabel="Refund"
        onSubmit={(body) => refund.mutateAsync(body)}
      />

      <ConfirmDialog
        open={dialog === 'apply'}
        title="Use advance on dues?"
        message={`Up to ${formatCurrency(Math.min(advance, outstanding))} of the advance will settle unpaid bills, oldest first.`}
        confirmLabel="Apply advance"
        tone="secondary"
        icon={RotateCcw}
        loading={apply.isPending}
        onConfirm={() => apply.mutate()}
        onClose={() => setDialog(null)}
      />

      <ConfirmDialog
        open={dialog === 'delete'}
        title="Delete customer?"
        message={customer && `${customer.name} will be permanently removed. Customers with bills or payments cannot be deleted.`}
        confirmLabel="Delete customer"
        loading={remove.isPending}
        onConfirm={() => remove.mutate(undefined, { onError: () => setDialog(null) })}
        onClose={() => setDialog(null)}
      />
    </>
  );
}
