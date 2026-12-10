import { useState } from 'react';
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Alert, Box, Button, Card, CircularProgress, Divider, Link, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
  Typography,
} from '@mui/material';
import { History as RestoreIcon, Banknote, Pencil, Printer, Trash2 } from 'lucide-react';
import { billApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { useApiMutation } from '../../hooks/useApiMutation';
import { useBillActions } from '../../hooks/useBillActions';
import { usePermission } from '../../hooks/usePermission';
import { formatCurrency, formatDate, formatDateTime, formatNumber, formatPhone, roundMoney } from '../../utils/format';
import { ROUTES } from '../../config/constants';
import { P } from '../../config/permissions';
import { cardPadding } from '../../theme/theme';
import { PageHeader } from '../../components/common/PageHeader';
import { DetailPageSkeleton } from '../../components/common/Skeletons';
import { PageError } from '../../components/common/PageError';
import { SectionHeader } from '../../components/common/SectionHeader';
import { formatRoundOff } from '../../components/common/RoundOffBox';
import { PaymentDialog } from '../../components/common/PaymentDialog';
import { PaymentStatusChip } from '../../components/common/StatusChip';
import { GstChip } from '../../components/common/DocNumberCell';
import { ScaledBillPreview } from '../../components/bill/ScaledBillPreview';
import { DeleteBillDialog } from './DeleteBillDialog';
import { BillExportMenu } from '../../components/bill/BillRowActions';
import { MoreActionsMenu } from '../../components/common/MoreActionsMenu';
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
      <Box sx={{ px: cardPadding, pt: 1.5 }}>
        <SectionHeader title="Items" subtitle={`${bill.items.length} ${bill.items.length === 1 ? 'item' : 'items'}`} sx={{ mb: 1 }} />
      </Box>
      <TableContainer>
        <Table size="small" aria-label="Bill items" sx={{ minWidth: 640 }}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: { xs: 56, sm: 76 }, whiteSpace: 'nowrap' }}>Sr. No.</TableCell>
              <TableCell>Description</TableCell>
              <TableCell sx={{ whiteSpace: 'nowrap' }}>Shade no.</TableCell>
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
                <TableCell sx={{ overflowWrap: 'anywhere' }}>{item.shadeNo || 'NA'}</TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{formatNumber(item.qty)}</TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{formatCurrency(item.rate)}</TableCell>
                <TableCell align="right">{item.discountPercent ? formatNumber(item.discountPercent) : 'NA'}</TableCell>
                <TableCell align="right" sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{formatCurrency(item.amount)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <Box sx={{ p: cardPadding, pt: 0.5, display: 'grid', gap: 0.75, maxWidth: { sm: 360 }, ml: 'auto' }}>
        <Row label="Subtotal" value={formatCurrency(bill.subtotal)} />
        {bill.itemDiscount > 0 && <Row label="Item discount" value={`− ${formatCurrency(bill.itemDiscount)}`} />}
        {bill.extraDiscount > 0 && <Row label="Extra discount" value={`− ${formatCurrency(bill.extraDiscount)}`} />}
        {bill.gst?.enabled && <Row label={`CGST (${formatNumber(bill.gst.cgstPercent)}%)`} value={formatCurrency(bill.gst.cgst)} />}
        {bill.gst?.enabled && <Row label={`SGST (${formatNumber(bill.gst.sgstPercent)}%)`} value={formatCurrency(bill.gst.sgst)} />}
        {bill.roundOff ? <Row label="Round off" value={formatRoundOff(bill.roundOff)} /> : null}
        <Divider sx={{ my: 0.5 }} />
        <Row label="Total" value={formatCurrency(bill.total)} strong />
      </Box>
    </Card>
  );
}

function PaymentSummary({ bill }) {
  // Retained as a completed sale: what was still pending stopped being owed.
  const cancelled = Boolean(bill.retainedAt) && bill.balanceDue > 0;
  return (
    <Card sx={{ p: cardPadding }}>
      <SectionHeader title="Payment" action={<PaymentStatusChip status={bill.paymentStatus} />} />
      <Stack spacing={0.75}>
        <Row label="Bill total" value={formatCurrency(bill.total)} />
        <Row label="Paid (cash)" value={formatCurrency(bill.paidAmount)} />
        {bill.advanceApplied > 0 && <Row label="Advance applied" value={formatCurrency(bill.advanceApplied)} />}
        <Divider sx={{ my: 0.5 }} />
        <Row
          label={cancelled ? 'Pending cancelled' : 'Pending on this bill'}
          value={formatCurrency(bill.balanceDue)}
          strong
          tone={cancelled ? 'text.secondary' : bill.balanceDue > 0 ? 'error.main' : 'success.main'}
        />
      </Stack>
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

  if (error) return <PageError title="Bill" breadcrumbs={crumbs} error={error} onRetry={refetch} backTo={ROUTES.BILLS} backLabel="Back to bills" />;
  if (isLoading || !bill) return <DetailPageSkeleton />;

  // Deleted, or retained as a completed sale: off the active list either way. Restorable only while in the bin.
  const deleted = Boolean(bill.deletedAt || bill.retainedAt);
  const restorable = Boolean(bill.deletedAt || bill.inBin);
  const removedOn = formatDateTime(bill.deletedAt ?? bill.retainedAt);
  const removedBy = bill.deletedByName ? ` by ${bill.deletedByName}` : '';
  const advance = bill.customerAccount?.advanceBalance ?? 0;
  const printing = actions.isBusy(bill, 'print');

  // A fragment, not a wrapper, so PageHeader can wrap each button.
  // A single wrapper pushed buttons off-screen on phones.
  const headerActions = (
    <>
      <BillExportMenu bill={bill} actions={actions} variant="button" />
      {can(P.PAYMENTS_RECORD) && !deleted && bill.balanceDue > 0 && (
        <Button variant="contained" startIcon={<Banknote size={18} />} onClick={() => setPaymentOpen(true)}>
          Record payment
        </Button>
      )}
      {/* Secondary actions go in the ⋮ menu at the far right. */}
      {!deleted && (
        <MoreActionsMenu
          ariaLabel={`More actions for ${bill.billNo}`}
          items={[
            can(P.BILLS_EDIT) && {
              label: 'Edit',
              icon: <Pencil size={18} />,
              component: RouterLink,
              to: ROUTES.billEdit(bill._id),
            },
            can(P.BILLS_DELETE) && {
              label: 'Delete',
              icon: <Trash2 size={18} />,
              color: 'error',
              onClick: () => setDeleteOpen(true),
            },
          ]}
        />
      )}
    </>
  );

  return (
    <>
      <PageHeader title={`Bill ${bill.billNo}`} breadcrumbs={crumbs} actions={headerActions} />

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
          severity={restorable ? 'warning' : 'info'}
          sx={{ mb: 2.5, alignItems: 'center' }}
          action={can(P.BILLS_DELETE) && restorable && (
            <Button
              color="inherit"
              size="small"
              startIcon={restoreMutation.isPending ? <CircularProgress size={16} color="inherit" /> : <RestoreIcon size={16} />}
              disabled={restoreMutation.isPending}
              onClick={() => restoreMutation.mutate()}
              sx={{ mr: 1 }}
            >
              Restore
            </Button>
          )}
        >
          {!bill.retainedAt && `In the recycle bin since ${removedOn}${bill.deletedByName ? ` (deleted by ${bill.deletedByName})` : ''}.`}
          {bill.retainedAt && restorable && `Retained as a completed sale and in the recycle bin since ${removedOn}${removedBy}. Its payments stay as recorded.`}
          {bill.retainedAt && !restorable && `Retained as a completed sale on ${removedOn}${removedBy}. It is off the bills list; its payments and sale stay in the books.`}
        </Alert>
      )}

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 420px' }, gap: 2.5, alignItems: 'start' }}>
        <Stack spacing={2.5} sx={{ minWidth: 0 }}>
          <Card sx={{ p: cardPadding }}>
            <SectionHeader title="Bill details" action={<GstChip gst={bill.gst} />} />
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(3, 1fr)' }, columnGap: 2, rowGap: 1.25 }}>
              <Field label="Bill no.">{bill.billNo}</Field>
              <Field label="Date">{formatDate(bill.date)}</Field>
              <Field label="Customer">
                {bill.customer ? (
                  <Link component={RouterLink} to={ROUTES.customerDetail(bill.customer?._id ?? bill.customer)} underline="hover">{bill.customerName}</Link>
                ) : bill.customerName}
              </Field>
              <Field label="Contact">{formatPhone(bill.customerPhone)}</Field>
              <Field label="Delivery person">{bill.deliveryPerson?.name}</Field>
              <Field label="Delivery contact">{bill.deliveryPerson?.phone && formatPhone(bill.deliveryPerson.phone)}</Field>
              <Field label="Site address">{bill.siteAddress}</Field>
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
        dueLabel="Pending on this bill"
        minDate={bill.date}
        toggle={advance > 0 ? { name: 'useAdvance', label: `Use customer's advance first (${formatCurrency(advance)})`, allowZero: true, default: true, dueWhenOn: Math.max(0, roundMoney(bill.balanceDue - advance)) } : undefined}
        note="Anything paid over the balance pending is added to the customer's advance."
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
