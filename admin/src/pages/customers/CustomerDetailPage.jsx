import { useState } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Avatar, Box, Button, Card, Divider, Link, ListItemIcon, Menu, MenuItem, Tab, Tabs, TextField, Typography,
} from '@mui/material';
import {
  Banknote, BookOpenText, CircleDollarSign, EllipsisVertical, HandCoins, Pencil, Plus, ReceiptText, RotateCcw, Trash2, Undo2, Wallet,
  WalletCards,
} from 'lucide-react';
import { billApi, customerApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { DocNumberCell } from '../../components/common/DocNumberCell';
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
import { BILL_STATUS_FILTERS, LEDGER_KIND_LABELS, PAYMENT_MODE_LABELS, ROUTES } from '../../config/constants';
import { cardPadding } from '../../theme/theme';
import { EMPTY_VALUE, formatCurrency, formatDate, formatNumber, formatPhone, initials } from '../../utils/format';
import { useBillActions } from '../../hooks/useBillActions';
import { BillRowActions } from '../../components/bill/BillRowActions';
import { DeleteBillDialog } from '../bills/DeleteBillDialog';
import { CustomerFormDialog } from './CustomerFormDialog';
import { DataTable, ListToolbar, Money, ResetFiltersButton } from '../../components/common/DataTable';
import { SearchField } from '../../components/common/SearchField';
import { Field, Stat } from '../../components/common/DetailParts';
import { useQueryParam } from '../../hooks/useUrlState';

const PAGE_SIZE = 10;

const LEDGER_KIND_FILTERS = [{ value: 'all', label: 'All entries' }, ...Object.entries(LEDGER_KIND_LABELS).map(([value, label]) => ({ value, label }))];
const LEDGER_MODE_FILTERS = [{ value: 'all', label: 'All modes' }, ...Object.entries(PAYMENT_MODE_LABELS).map(([value, label]) => ({ value, label }))];

/** Search, page and filter state for a tab's table; filters reset the page. */
function useTabList(defaults) {
  const [state, setState] = useState({ search: '', page: 1, limit: PAGE_SIZE, ...defaults });
  const isFiltered = Boolean(state.search) || Object.keys(defaults).some((k) => state[k] !== defaults[k]);
  return {
    ...state,
    isFiltered,
    setFilter: (changes) => setState((s) => ({ ...s, ...changes, page: 1 })),
    setPage: (page) => setState((s) => ({ ...s, page })),
    setLimit: (limit) => setState((s) => ({ ...s, limit, page: 1 })),
    reset: () => setState((s) => ({ ...s, search: '', page: 1, ...defaults })),
  };
}

function FilterSelect({ label, value, options, onChange }) {
  return (
    <TextField select size="small" label={label} value={value} onChange={(e) => onChange(e.target.value)} sx={{ minWidth: 160, flex: 1 }}>
      {options.map((opt) => <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>)}
    </TextField>
  );
}

function BillsTab({ customerId }) {
  const navigate = useNavigate();
  const list = useTabList({ status: 'all' });
  const actions = useBillActions();
  const [toDelete, setToDelete] = useState(null);
  const params = { customer: customerId, page: list.page, limit: list.limit, search: list.search, status: list.status, sort: 'date', order: 'desc' };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.bills.list(params),
    queryFn: () => billApi.list(params),
    placeholderData: keepPreviousData,
  });
  const rows = data?.data ?? [];
  const columns = [
    { key: 'billNo', label: 'Bill no.', render: (b) => <DocNumberCell number={b.billNo} gst={b.gst} /> },
    { key: 'date', label: 'Date', render: (b) => formatDate(b.date), sx: { whiteSpace: 'nowrap' } },
    { key: 'total', label: 'Total', align: 'right', render: (b) => <Money value={b.total} strong /> },
    { key: 'paid', label: 'Paid', align: 'right', render: (b) => <Money value={b.paidAmount} /> },
    { key: 'advance', label: 'Advance', align: 'right', render: (b) => <Money value={b.advanceApplied ?? 0} tone="credit" /> },
    { key: 'due', label: 'Pending', align: 'right', render: (b) => <Money value={b.balanceDue} tone="due" /> },
    { key: 'status', label: 'Status', align: 'center', render: (b) => <PaymentStatusChip status={b.paymentStatus} /> },
    { key: 'actions', label: 'Actions', align: 'right', render: (b) => <BillRowActions bill={b} actions={actions} onDelete={setToDelete} /> },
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
        minWidth={900}
        toolbar={
          <ListToolbar>
            <SearchField value={list.search} onSearch={(search) => list.setFilter({ search })} placeholder="Bill no." sx={{ maxWidth: { md: 380 } }} />
            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
              <FilterSelect label="Status" value={list.status} options={BILL_STATUS_FILTERS} onChange={(status) => list.setFilter({ status })} />
              {list.isFiltered && <ResetFiltersButton onClick={list.reset} />}
            </Box>
          </ListToolbar>
        }
        empty={
          list.isFiltered
            ? <EmptyState icon={ReceiptText} title="No bills match" description="Try another bill number or status." action={<Button variant="outlined" startIcon={<RotateCcw size={18} />} onClick={list.reset}>Reset filters</Button>} />
            : <EmptyState icon={ReceiptText} title="No bills yet" description="Bills for this customer will appear here." />
        }
        footer={
          <PaginationBar page={list.page} limit={list.limit} total={data?.meta?.total ?? 0} onPageChange={list.setPage} onLimitChange={list.setLimit} disabled={isFetching} />
        }
      />
      <DeleteBillDialog bill={toDelete} onClose={() => setToDelete(null)} />
    </>
  );
}

function LedgerTab({ customerId }) {
  const list = useTabList({ kind: 'all', mode: 'all' });
  const params = { page: list.page, limit: list.limit, search: list.search, kind: list.kind, mode: list.mode };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.customers.ledger(customerId, params),
    queryFn: () => customerApi.ledger(customerId, params),
    placeholderData: keepPreviousData,
  });
  const rows = data?.data ?? [];
  // Rows without a bill settle the opening balance; they carry its label as the bill number.
  // A bill deleted for good from the recycle bin keeps its number here, as plain text.
  const billLink = (r) => {
    if (r.billPurged) {
      return (
        <Box component="span" sx={{ whiteSpace: 'nowrap', color: 'text.secondary' }} title="This bill was deleted permanently">
          {r.billNo} (deleted)
        </Box>
      );
    }
    return r.bill ? (
      <Link component={RouterLink} to={ROUTES.billDetail(r.bill)} onClick={(e) => e.stopPropagation()} sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
        {r.billNo}
      </Link>
    ) : (r.billNo || EMPTY_VALUE);
  };
  const columns = [
    { key: 'date', label: 'Date', render: (r) => formatDate(r.date), sx: { whiteSpace: 'nowrap' } },
    { key: 'kind', label: 'Entry', render: (r) => LEDGER_KIND_LABELS[r.kind] ?? r.kind },
    { key: 'bill', label: 'Bill', render: billLink },
    { key: 'mode', label: 'Mode', render: (r) => PAYMENT_MODE_LABELS[r.mode] ?? r.mode },
    { key: 'amount', label: 'Amount', align: 'right', render: (r) => <Money value={r.amount} tone="signed" strong /> },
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
      minWidth={900}
      toolbar={
        <ListToolbar>
          <SearchField value={list.search} onSearch={(search) => list.setFilter({ search })} placeholder="Bill no. or note" sx={{ maxWidth: { md: 380 } }} />
          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
            <FilterSelect label="Entry" value={list.kind} options={LEDGER_KIND_FILTERS} onChange={(kind) => list.setFilter({ kind })} />
            <FilterSelect label="Mode" value={list.mode} options={LEDGER_MODE_FILTERS} onChange={(mode) => list.setFilter({ mode })} />
            {list.isFiltered && <ResetFiltersButton onClick={list.reset} />}
          </Box>
        </ListToolbar>
      }
      empty={
        list.isFiltered
          ? <EmptyState icon={Wallet} title="No payments match" description="Try another bill number, entry or mode." action={<Button variant="outlined" startIcon={<RotateCcw size={18} />} onClick={list.reset}>Reset filters</Button>} />
          : <EmptyState icon={Wallet} title="No payments yet" description="Payments, advances and refunds will appear here." />
      }
      footer={
        <PaginationBar page={list.page} limit={list.limit} total={data?.meta?.total ?? 0} onPageChange={list.setPage} onLimitChange={list.setLimit} disabled={isFetching} />
      }
    />
  );
}

export default function CustomerDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = usePermission();
  const [tab, setTab] = useQueryParam('tab', ['bills', 'payments'], 'bills');
  const [dialog, setDialog] = useState(null); // edit | pay | refund | apply | delete | cannotDelete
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
  const openingBalance = customer?.openingBalance ?? 0;
  const openingDue = customer?.openingDue ?? 0;
  const pendingHelper = openingDue > 0 ? `All bills + ${formatCurrency(openingDue)} opening balance` : outstanding > 0 ? 'Across all bills' : 'Nothing pending';
  const canPay = can(P.PAYMENTS_RECORD);
  const canManage = can(P.CUSTOMERS_MANAGE);
  const closeMenu = () => setMenuAnchor(null);
  const billCount = stats.billCount ?? 0;
  const hasBills = billCount > 0;

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Customers', to: ROUTES.CUSTOMERS }, { label: customer.name }]}
        actions={
          <>
            {can(P.BILLS_CREATE) && (
              <Button variant="contained" startIcon={<Plus size={18} />} disabled={!customer} onClick={() => navigate(`${ROUTES.BILL_CREATE}?phone=${customer.phone}`)}>
                New bill
              </Button>
            )}
            {canPay && (
              <Button variant="outlined" startIcon={<Banknote size={18} />} disabled={!customer} onClick={() => setDialog('pay')}>
                Record payment
              </Button>
            )}
            {can(P.LEDGERS_VIEW) && (
              <Button variant="outlined" startIcon={<BookOpenText size={18} />} component={RouterLink} to={ROUTES.ledgerFor('customer', id)}>
                Ledger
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
            <ListItemIcon><RotateCcw size={18} /></ListItemIcon>Use advance on pending
          </MenuItem>
        )}
        {canPay && advance > 0 && (
          <MenuItem onClick={() => { closeMenu(); setDialog('refund'); }}>
            <ListItemIcon><Undo2 size={18} /></ListItemIcon>Refund advance
          </MenuItem>
        )}
        {canManage && (
          <MenuItem onClick={() => { closeMenu(); setDialog('edit'); }}>
            <ListItemIcon><Pencil size={18} /></ListItemIcon>Edit
          </MenuItem>
        )}
        {canManage && (
          // Always clickable: a customer with bills gets an explanation instead of a greyed-out item.
          <MenuItem onClick={() => { closeMenu(); setDialog(hasBills ? 'cannotDelete' : 'delete'); }} sx={{ color: 'error.main' }}>
            <ListItemIcon sx={{ color: 'inherit' }}><Trash2 size={18} /></ListItemIcon>Delete
          </MenuItem>
        )}
      </Menu>

      <Card sx={{ p: cardPadding, mb: 3 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: { xs: 2, md: 3 }, flexWrap: 'wrap' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, minWidth: 0, flex: '1 1 260px' }}>
            <Avatar sx={{ width: 52, height: 52, bgcolor: 'primary.main', fontWeight: 700 }}>{initials(customer?.name)}</Avatar>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', flexWrap: 'wrap', columnGap: { xs: 3, sm: 5 }, rowGap: 1.5, minWidth: 0 }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="h6" component="h1" sx={{ fontWeight: 700, lineHeight: 1.25, overflowWrap: 'anywhere' }}>{customer.name}</Typography>
                <Typography variant="body2" color="text.secondary">{formatPhone(customer.phone)}</Typography>
              </Box>
              {customer?.notes && <Field label="Notes">{customer.notes}</Field>}
            </Box>
          </Box>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: { xs: 2.5, sm: 5 }, rowGap: 2, minWidth: 0 }}>
            <Box sx={{ minWidth: 0, maxWidth: 320 }}>
              <Stat label="Address" value={customer.address || EMPTY_VALUE} />
            </Box>
            <Stat label="GSTIN" value={customer.gstin || EMPTY_VALUE} />
          </Box>
          <Divider orientation="vertical" flexItem sx={{ display: { xs: 'none', md: 'block' } }} />
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0,1fr))', sm: 'repeat(3, max-content)' }, columnGap: { xs: 2.5, sm: 5 }, rowGap: 2 }}>
            <Stat label="Customer since" value={formatDate(customer?.createdAt)} />
            <Stat label="Last bill" value={formatDate(customer?.lastBillAt)} />
            <Stat label="Bills" value={formatNumber(stats.billCount)} />
            {openingBalance > 0 && <Stat label="Opening balance" value={formatCurrency(openingBalance)} />}
          </Box>
        </Box>
      </Card>

      <Box sx={{ display: 'grid', gap: { xs: 1.5, sm: 2 }, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(4, 1fr)' }, mb: 3 }}>
        <StatCard label="Total billed" value={formatCurrency(stats.totalBilled)} icon={ReceiptText} />
        <StatCard label="Total paid" value={formatCurrency(stats.totalPaid)} icon={CircleDollarSign} tone="success" />
        <StatCard label="Total pending" value={formatCurrency(outstanding)} icon={HandCoins} tone="error" helper={pendingHelper} />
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
        dueLabel="Customer total pending"
        toggle={{ name: 'applyToBills', label: openingDue > 0 ? 'Settle pending first (opening balance, then bills)' : 'Settle unpaid bills first (oldest first)', default: true, help: 'Anything left becomes advance' }}
        note={outstanding > 0 ? undefined : 'No bills are pending, so this amount is kept as advance for the next bill.'}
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
        title="Use advance on pending?"
        message={`Up to ${formatCurrency(Math.min(advance, outstanding))} of the advance will settle ${openingDue > 0 ? 'the opening balance first, then unpaid bills' : 'unpaid bills'}, oldest first.`}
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

      <ConfirmDialog
        open={dialog === 'cannotDelete'}
        title="Can't delete customer"
        message={customer && `${customer.name} has ${formatNumber(billCount)} ${billCount === 1 ? 'bill' : 'bills'}, so they can't be deleted. Customers with bills or payments are kept for your records.`}
        confirmLabel="Got it"
        tone="warning"
        onConfirm={() => setDialog(null)}
        onClose={() => setDialog(null)}
      />
    </>
  );
}
