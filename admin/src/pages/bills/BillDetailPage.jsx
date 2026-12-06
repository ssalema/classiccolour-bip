import { useState } from 'react';
import { Link as RouterLink, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Alert, Box, Button, Card, CircularProgress, Divider, Link, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
  Typography,
} from '@mui/material';
import { Ban, CircleDollarSign, Download, Pencil, Printer } from 'lucide-react';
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
import { CancelBillDialog } from './CancelBillDialog';
import { ModificationHistory, PaymentHistory } from './BillHistory';

function Field({ label, children }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <Typography variant="body2" component="div" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{children || '—'}</Typography>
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
        <Table size="small" aria-label="Bill items">
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: 40 }}>Sr</TableCell>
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
                <TableCell align="right">{item.discountPercent ? formatNumber(item.discountPercent) : '—'}</TableCell>
                <TableCell align="right" sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{formatCurrency(item.amount)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <Box sx={{ p: cardPadding, display: 'grid', gap: 0.75, maxWidth: 360, ml: 'auto' }}>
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
  const cancelled = bill.status === 'cancelled';
  const account = bill.customerAccount;
  return (
    <Card sx={{ p: cardPadding }}>
      <SectionHeader title="Payment" action={<PaymentStatusChip status={bill.paymentStatus} cancelled={cancelled} />} />
      <Stack spacing={0.75}>
        <Row label="Bill total" value={formatCurrency(bill.total)} />
        <Row label="Paid (cash)" value={formatCurrency(bill.paidAmount)} />
        {bill.advanceApplied > 0 && <Row label="Advance applied" value={formatCurrency(bill.advanceApplied)} />}
        <Divider sx={{ my: 0.5 }} />
        <Row
          label="Balance due"
          value={cancelled ? '—' : formatCurrency(bill.balanceDue)}
          strong
          tone={!cancelled && bill.balanceDue > 0 ? 'error.main' : 'success.main'}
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
  const [cancelOpen, setCancelOpen] = useState(false);

  const { data: bill, isLoading, error, refetch } = useQuery({
    queryKey: queryKeys.bills.detail(id),
    queryFn: () => billApi.get(id).then((r) => r.data),
  });

  const payMutation = useApiMutation((body) => billApi.addPayment(id, body));
  const cancelMutation = useApiMutation((body) => billApi.cancel(id, body));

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

  const cancelled = bill.status === 'cancelled';
  const advance = bill.customerAccount?.advanceBalance ?? 0;
  const printing = actions.isBusy(bill, 'print');
  const downloading = actions.isBusy(bill, 'pdf');

  const headerActions = (
    <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1, justifyContent: { sm: 'flex-end' } }} onMouseEnter={() => actions.prefetch(bill)}>
      <Button variant="outlined" startIcon={printing ? <CircularProgress size={16} /> : <Printer size={18} />} disabled={printing} onClick={() => actions.print(bill)}>
        Print
      </Button>
      <Button variant="outlined" startIcon={downloading ? <CircularProgress size={16} /> : <Download size={18} />} disabled={downloading} onClick={() => actions.downloadPdf(bill)}>
        PDF
      </Button>
      {can(P.BILLS_EDIT) && !cancelled && (
        <Button variant="outlined" component={RouterLink} to={ROUTES.billEdit(bill._id)} startIcon={<Pencil size={18} />}>
          Edit
        </Button>
      )}
      {can(P.PAYMENTS_RECORD) && !cancelled && bill.balanceDue > 0 && (
        <Button variant="contained" startIcon={<CircleDollarSign size={18} />} onClick={() => setPaymentOpen(true)}>
          Record payment
        </Button>
      )}
      {can(P.BILLS_CANCEL) && !cancelled && (
        <Button variant="outlined" color="error" startIcon={<Ban size={18} />} onClick={() => setCancelOpen(true)}>
          Cancel bill
        </Button>
      )}
    </Stack>
  );

  return (
    <>
      <PageHeader title={`Bill ${bill.billNo}`} subtitle={`${bill.customerName} · ${formatDate(bill.date)}`} breadcrumbs={crumbs} actions={headerActions} />

      {justSaved && !cancelled && (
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

      {cancelled && (
        <Alert severity="error" variant="outlined" sx={{ mb: 2.5 }}>
          Cancelled {bill.cancelledAt ? `on ${formatDateTime(bill.cancelledAt)}` : ''}{bill.cancelledByName ? ` by ${bill.cancelledByName}` : ''}.
          {bill.cancelReason && <> Reason: {bill.cancelReason}</>}
        </Alert>
      )}

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 420px' }, gap: 2.5, alignItems: 'start' }}>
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
              <Field label="Mobile">{formatPhone(bill.customerPhone)}</Field>
              <Field label="Delivery person">
                {[bill.deliveryPerson?.name, bill.deliveryPerson?.phone && formatPhone(bill.deliveryPerson.phone)].filter(Boolean).join(' · ')}
              </Field>
              <Field label="Created by">{bill.createdByName}</Field>
              {bill.customerAddress && <Box sx={{ gridColumn: '1 / -1' }}><Field label="Address">{bill.customerAddress}</Field></Box>}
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

      <CancelBillDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        bill={bill}
        onSubmit={(values) => cancelMutation.mutateAsync(values)}
      />
    </>
  );
}
