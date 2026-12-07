import { useState } from 'react';
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Alert, Box, Button, Card, CircularProgress, Divider, Link, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
  Typography,
} from '@mui/material';
import { ArchiveRestore, CircleDollarSign, Pencil, Printer, Trash2 } from 'lucide-react';
import { billApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { useApiMutation } from '../../hooks/useApiMutation';
import { useBillActions } from '../../hooks/useBillActions';
import { usePermission } from '../../hooks/usePermission';
import { formatCurrency, formatDate, formatDateTime, formatNumber, formatPhone } from '../../utils/format';
import { getErrorMessage } from '../../utils/errors';
import { ROUTES } from '../../config/constants';
import { P } from '../../config/permissions';
import { cardPadding, radius } from '../../theme/theme';
import { PageHeader } from '../../components/common/PageHeader';
import { SectionHeader } from '../../components/common/SectionHeader';
import { PaymentDialog } from '../../components/common/PaymentDialog';
import { PaymentStatusChip } from '../../components/common/StatusChip';
import { ErrorState } from '../../components/common/TableStates';
import { ScaledBillPreview } from '../../components/bill/ScaledBillPreview';
import { DeleteBillDialog } from './DeleteBillDialog';
import { BillExportMenu } from '../../components/bill/BillRowActions';
import { ModificationHistory, PaymentHistory } from './BillHistory';

function Field({ label, children }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <Typography variant="body2" component="div" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{children || 'NA'}</Typography>
    </Box>
  );
}

function Row({ label, value, strong, tone }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
      <Typography variant="body2" color={strong ? 'text.primary' : 'text.secondary'} sx={{ fontWeight: strong ? 700 : 400 }}>{label}</Typography>
      <Typography variant="body2" color={tone} sx={{ fontWeight: strong ? 700 : 600, fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
    </Box>
  );
}

function ItemsCard({ bill }) {
  return (
    <Card>
      <Box sx={{ p: cardPadding, pb: 0 }}>
        <SectionHeader title="Items" subtitle={`${bill.items.length} ${bill.items.length === 1 ? 'item' : 'items'}`} />
      </Box>
      <TableContainer>
        <Table size="small" aria-label="Bill items" sx={{ minWidth: 560 }}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: { xs: 56, sm: 76 }, whiteSpace: 'nowrap' }}>Sr. No.</TableCell>
              <TableCell>Description</TableCell>
              <TableCell align="right">Qty</TableCell>
              <TableCell align="right">Rate</TableCell>
              <TableCell align="right">Disc %</TableCell>
              <TableCell align="right">Amount</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {bill.items.map((item, i) => (
              <TableRow key={item._id ?? i}>
                <TableCell>{i + 1}</TableCell>
                <TableCell sx={{ minWidth: 160 }}>
                  {item.description}
                  {!item.product && <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Free text</Typography>}
                </TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{formatNumber(item.qty)}{item.unit ? ` ${item.unit}` : ''}</TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{formatCurrency(item.rate)}</TableCell>
                <TableCell align="right">{item.discountPercent ? formatNumber(item.discountPercent) : 'NA'}</TableCell>
                <TableCell align="right" sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{formatCurrency(item.amount)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <Box sx={{ p: cardPadding, display: 'grid', gap: 0.75, maxWidth: { sm: 360 }, ml: 'auto' }}>
        <Row label="Subtotal" value={formatCurrency(bill.subtotal)} />
        {bill.itemDiscount > 0 && <Row label="Item discount" value={`− ${formatCurrency(bill.itemDiscount)}`} />}
        {bill.extraDiscount > 0 && <Row label="Extra discount" value={`− ${formatCurrency(bill.extraDiscount)}`} />}
        <Divider sx={{ my: 0.5 }} />
        <Row label="Total" value={formatCurrency(bill.total)} strong />
      </Box>
    </Card>
  );
}

function PaymentSummary({ bill }) {
  const account = bill.customerAccount;
  return (
    <Card sx={{ p: cardPadding }}>
      <SectionHeader title="Payment" action={<PaymentStatusChip status={bill.paymentStatus} />} />
      <Stack spacing={0.75}>
        <Row label="Bill total" value={formatCurrency(bill.total)} />
        <Row label="Paid (cash)" value={formatCurrency(bill.paidAmount)} />
        {bill.advanceApplied > 0 && <Row label="Advance applied" value={formatCurrency(bill.advanceApplied)} />}
        <Divider sx={{ my: 0.5 }} />
        <Row
          label="Balance due"
          value={formatCurrency(bill.balanceDue)}
          strong
          tone={bill.balanceDue > 0 ? 'error.main' : 'success.main'}
        />
      </Stack>
      {account && (
        <Box
          sx={{
            mt: 2,
            p: 1.5,
            borderRadius: radius.md,
            bgcolor: 'surface.muted',
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 1.5,
          }}
        >
          <Field label="Customer advance">
            <Box component="span" sx={{ color: account.advanceBalance > 0 ? 'success.main' : 'text.primary' }}>{formatCurrency(account.advanceBalance)}</Box>
          </Field>
          <Field label="Total outstanding">
            <Box component="span" sx={{ color: account.stats?.outstanding > 0 ? 'error.main' : 'text.primary' }}>{formatCurrency(account.stats?.outstanding)}</Box>
          </Field>
        </Box>
      )}
    </Card>
  );
}

export default function BillDetailPage() {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { can } = usePermission();
  const actions = useBillActions();
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const navigate = useNavigate();

  const { data: bill, isLoading, error, refetch } = useQuery({
    queryKey: queryKeys.bills.detail(id),
    queryFn: () => billApi.get(id).then((r) => r.data),
  });

  const payMutation = useApiMutation((body) => billApi.addPayment(id, body));
  const restoreMutation = useApiMutation(() => billApi.restore(id));

  const justSaved = searchParams.get('print') === '1';
  const dismissSaved = () =>
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('print');
      return next;
    }, { replace: true });

  const crumbs = [{ label: 'Bills', to: ROUTES.BILLS }, { label: bill?.billNo ?? 'Bill' }];

  if (error) {
    return (
      <>
        <PageHeader title="Bill" breadcrumbs={crumbs} />
        <Card><ErrorState message={getErrorMessage(error)} onRetry={refetch} /></Card>
      </>
    );
  }
  if (isLoading || !bill) {
    return (
      <>
        <PageHeader title="Bill" breadcrumbs={crumbs} />
        <Box sx={{ display: 'grid', placeItems: 'center', py: 10 }}><CircularProgress /></Box>
      </>
    );
  }

  const deleted = Boolean(bill.deletedAt);
  const advance = bill.customerAccount?.advanceBalance ?? 0;
  const printing = actions.isBusy(bill, 'print');

  // A fragment, so PageHeader lays out (and wraps) each button itself. A single wrapper here is held to its
  // full one-line width on phones, which pushed Delete off-screen and made the whole page wider than the screen.
  // The Print / PDF button warms the bill's PDF on hover by itself.
  const headerActions = (
    <>
      <BillExportMenu bill={bill} actions={actions} variant="button" />
      {can(P.BILLS_EDIT) && !deleted && (
        <Button variant="outlined" component={RouterLink} to={ROUTES.billEdit(bill._id)} startIcon={<Pencil size={18} />}>
          Edit
        </Button>
      )}
      {can(P.PAYMENTS_RECORD) && !deleted && bill.balanceDue > 0 && (
        <Button variant="contained" startIcon={<CircleDollarSign size={18} />} onClick={() => setPaymentOpen(true)}>
          Record payment
        </Button>
      )}
      {can(P.BILLS_DELETE) && !deleted && (
        <Button variant="outlined" color="error" startIcon={<Trash2 size={18} />} onClick={() => setDeleteOpen(true)}>
          Delete
        </Button>
      )}
    </>
  );

  return (
    <>
      <PageHeader title={`Bill ${bill.billNo}`} subtitle={`${bill.customerName} · ${formatDate(bill.date)}`} breadcrumbs={crumbs} actions={headerActions} />

      {justSaved && !deleted && (
        <Alert
          severity="success"
          onClose={dismissSaved}
          sx={{ mb: 2.5, alignItems: 'center' }}
          action={(
            <Stack direction="row" spacing={1} sx={{ mr: 1 }}>
              <Button color="inherit" size="small" startIcon={<Printer size={16} />} disabled={printing} onClick={() => { actions.print(bill); dismissSaved(); }}>
                Print now
              </Button>
              <Button color="inherit" size="small" onClick={dismissSaved}>Later</Button>
            </Stack>
          )}
        >
          Bill {bill.billNo} saved. Print a copy for the customer?
        </Alert>
      )}

      {deleted && (
        <Alert
          severity="warning"
          sx={{ mb: 2.5, alignItems: 'center' }}
          action={can(P.BILLS_DELETE) && (
            <Button
              color="inherit"
              size="small"
              startIcon={restoreMutation.isPending ? <CircularProgress size={16} color="inherit" /> : <ArchiveRestore size={16} />}
              disabled={restoreMutation.isPending}
              onClick={() => restoreMutation.mutate()}
              sx={{ mr: 1 }}
            >
              Restore
            </Button>
          )}
        >
          In the recycle bin since {formatDateTime(bill.deletedAt)}{bill.deletedByName ? ` (deleted by ${bill.deletedByName})` : ''}.
        </Alert>
      )}

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 420px' }, gap: 2.5, alignItems: 'start' }}>
        <Stack spacing={2.5} sx={{ minWidth: 0 }}>
          <Card sx={{ p: cardPadding }}>
            <SectionHeader title="Bill details" />
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(3, 1fr)' }, gap: 2 }}>
              <Field label="Bill No">{bill.billNo}</Field>
              <Field label="Date">{formatDate(bill.date)}</Field>
              <Field label="Customer">
                {bill.customer ? (
                  <Link component={RouterLink} to={ROUTES.customerDetail(bill.customer?._id ?? bill.customer)} underline="hover">{bill.customerName}</Link>
                ) : bill.customerName}
              </Field>
              <Field label="Contact">{formatPhone(bill.customerPhone)}</Field>
              <Field label="Delivery person">{bill.deliveryPerson?.name}</Field>
              <Field label="Delivery contact">{bill.deliveryPerson?.phone && formatPhone(bill.deliveryPerson.phone)}</Field>
              <Field label="Address">{bill.customerAddress}</Field>
              <Field label="Created by">{bill.createdByName}</Field>
              {bill.notes && <Box sx={{ gridColumn: '1 / -1' }}><Field label="Notes">{bill.notes}</Field></Box>}
            </Box>
          </Card>

          <ItemsCard bill={bill} />
          <PaymentSummary bill={bill} />
          <PaymentHistory payments={bill.payments} />
          <ModificationHistory history={bill.history} />
        </Stack>

        <Box sx={{ display: { xs: 'none', lg: 'block' }, position: 'sticky', top: 88 }}>
          <ScaledBillPreview bill={bill} />
        </Box>
      </Box>

      <PaymentDialog
        open={paymentOpen}
        onClose={() => setPaymentOpen(false)}
        title="Record payment"
        subtitle={`${bill.billNo} · ${bill.customerName}`}
        due={bill.balanceDue}
        toggle={advance > 0 ? { name: 'useAdvance', label: `Use customer's advance first (${formatCurrency(advance)})`, allowZero: true, default: true } : undefined}
        note="Anything paid over the balance due is added to the customer's advance."
        onSubmit={(values) => payMutation.mutateAsync(values)}
      />

      <DeleteBillDialog
        bill={deleteOpen ? bill : null}
        onClose={() => setDeleteOpen(false)}
        onDeleted={() => navigate(ROUTES.BILLS, { replace: true })}
      />
    </>
  );
}
