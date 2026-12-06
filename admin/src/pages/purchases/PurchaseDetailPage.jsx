import { useState } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Alert, Box, Button, Card, Chip, Divider, IconButton, Link, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography,
} from '@mui/material';
import { Ban, Building2, CalendarDays, FileText, HandCoins, History, Pencil, ReceiptText, Undo2, Wallet } from 'lucide-react';
import { purchaseApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { PageHeader } from '../../components/common/PageHeader';
import { SectionHeader } from '../../components/common/SectionHeader';
import { PaymentDialog } from '../../components/common/PaymentDialog';
import { PaymentStatusChip } from '../../components/common/StatusChip';
import { DetailPageSkeleton } from '../../components/common/Skeletons';
import { EmptyState, ErrorState } from '../../components/common/TableStates';
import { useApiMutation } from '../../hooks/useApiMutation';
import { usePermission } from '../../hooks/usePermission';
import { P } from '../../config/permissions';
import { PAYMENT_MODE_LABELS, ROUTES } from '../../config/constants';
import { cardPadding } from '../../theme/theme';
import { EMPTY_VALUE, formatCurrency, formatDate, formatDateTime, formatNumber } from '../../utils/format';
import { getErrorMessage } from '../../utils/errors';
import { Field, HistoryList, Money, ReasonDialog } from '../customers/ui';

function InfoItem({ icon: Icon, label, children }) {
  return (
    <Box sx={{ display: 'flex', gap: 1.25, minWidth: 0 }}>
      <Box sx={{ color: 'text.secondary', pt: 0.25, flexShrink: 0 }}><Icon size={18} /></Box>
      <Field label={label}>{children}</Field>
    </Box>
  );
}

function TotalLine({ label, children, strong }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 2, py: 0.5 }}>
      <Typography variant={strong ? 'subtitle1' : 'body2'} color={strong ? 'text.primary' : 'text.secondary'}>{label}</Typography>
      {children}
    </Box>
  );
}

function ItemsCard({ purchase }) {
  return (
    <Card>
      <Box sx={{ p: cardPadding, pb: 0 }}>
        <SectionHeader title="Items" subtitle={`${formatNumber(purchase.items.length)} product${purchase.items.length === 1 ? '' : 's'}`} />
      </Box>
      {/* Phones: stacked rows. */}
      <Box sx={{ display: { xs: 'block', sm: 'none' } }}>
        {purchase.items.map((i, n) => (
          <Box key={i._id ?? n} sx={{ px: 2, py: 1.5, borderTop: 1, borderColor: 'divider', display: 'flex', justifyContent: 'space-between', gap: 1.5 }}>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>{i.productName}</Typography>
              <Typography variant="caption" color="text.secondary">{formatNumber(i.qty)} {i.unit} × {formatCurrency(i.rate)}</Typography>
            </Box>
            <Money value={i.amount} strong />
          </Box>
        ))}
      </Box>
      <TableContainer sx={{ display: { xs: 'none', sm: 'block' } }}>
        <Table size="small" aria-label="Purchase items">
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: 48 }}>#</TableCell>
              <TableCell>Product</TableCell>
              <TableCell align="right">Qty</TableCell>
              <TableCell align="right">Rate</TableCell>
              <TableCell align="right">Amount</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {purchase.items.map((i, n) => (
              <TableRow key={i._id ?? n}>
                <TableCell sx={{ color: 'text.secondary' }}>{n + 1}</TableCell>
                <TableCell sx={{ fontWeight: 600 }}>{i.productName}</TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{formatNumber(i.qty)} {i.unit}</TableCell>
                <TableCell align="right"><Money value={i.rate} /></TableCell>
                <TableCell align="right"><Money value={i.amount} strong /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <Box sx={{ p: cardPadding, display: 'flex', justifyContent: 'flex-end' }}>
        <Box sx={{ width: { xs: '100%', sm: 320 } }}>
          <TotalLine label="Total" strong><Typography variant="kpi" color="primary.main">{formatCurrency(purchase.total)}</Typography></TotalLine>
          <TotalLine label="Paid"><Money value={purchase.paidAmount} /></TotalLine>
          <Divider sx={{ my: 0.75 }} />
          <TotalLine label="Due to supplier"><Money value={purchase.status === 'cancelled' ? 0 : purchase.balanceDue} tone="due" strong /></TotalLine>
        </Box>
      </Box>
    </Card>
  );
}

function PaymentsCard({ purchase, canManage, onVoid }) {
  const payments = purchase.payments ?? [];
  return (
    <Card>
      <Box sx={{ p: cardPadding, pb: payments.length ? 0 : undefined }}>
        <SectionHeader title="Payments" subtitle="Money paid to the supplier against this purchase." />
      </Box>
      {!payments.length ? (
        <EmptyState icon={Wallet} title="No payments yet" description="Payments recorded here or from the company page show up in this list." />
      ) : (
        <Box>
          {payments.map((p) => {
            const voided = Boolean(p.voidedAt);
            return (
              <Box key={p._id} sx={{ px: cardPadding, py: 1.5, borderTop: 1, borderColor: 'divider', display: 'flex', gap: 1.5, alignItems: 'center', opacity: voided ? 0.7 : 1 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                    <Typography sx={{ fontWeight: 600, textDecoration: voided ? 'line-through' : 'none', fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(p.amount)}</Typography>
                    <Chip size="small" variant="outlined" label={PAYMENT_MODE_LABELS[p.mode] ?? p.mode} />
                    {voided && <Chip size="small" color="error" label="Voided" />}
                  </Box>
                  <Typography variant="caption" color="text.secondary" component="div">
                    {formatDate(p.date)}{p.reference ? ` · Ref ${p.reference}` : ''}{p.createdByName ? ` · by ${p.createdByName}` : ''}
                  </Typography>
                  {p.note && <Typography variant="caption" color="text.secondary" component="div">{p.note}</Typography>}
                  {voided && (
                    <Typography variant="caption" color="error.main" component="div">
                      Voided {formatDateTime(p.voidedAt)}{p.voidedByName ? ` by ${p.voidedByName}` : ''}
                    </Typography>
                  )}
                </Box>
                {canManage && !voided && purchase.status !== 'cancelled' && (
                  <Tooltip title="Void payment">
                    <IconButton aria-label={`Void payment of ${formatCurrency(p.amount)}`} color="error" onClick={() => onVoid(p)}>
                      <Undo2 size={18} />
                    </IconButton>
                  </Tooltip>
                )}
              </Box>
            );
          })}
        </Box>
      )}
    </Card>
  );
}

export default function PurchaseDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = usePermission();
  const canManage = can(P.PURCHASES_MANAGE);
  const [payOpen, setPayOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [voiding, setVoiding] = useState(null);

  const { data: purchase, isLoading, error, refetch } = useQuery({
    queryKey: queryKeys.purchases.detail(id),
    queryFn: () => purchaseApi.get(id).then((r) => r.data),
  });

  const pay = useApiMutation((body) => purchaseApi.addPayment(id, body), { successMessage: 'Payment recorded' });
  const cancel = useApiMutation((reason) => purchaseApi.cancel(id, { reason }), { successMessage: 'Purchase cancelled and stock removed' });
  const voidPayment = useApiMutation(({ paymentId, reason }) => purchaseApi.voidPayment(id, paymentId, { reason }), { successMessage: 'Payment voided' });

  if (isLoading) return <DetailPageSkeleton />;
  if (error) return <Card><ErrorState message={getErrorMessage(error)} onRetry={refetch} /></Card>;

  const active = purchase.status !== 'cancelled';
  const hasPaid = purchase.paidAmount > 0;

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Purchases', to: ROUTES.PURCHASES }, { label: purchase.purchaseNo }]}
        title={purchase.purchaseNo}
        subtitle={`${purchase.companyName} · ${formatDate(purchase.date)}`}
        actions={canManage && active && (
          <>
            <Button variant="outlined" color="error" startIcon={<Ban size={18} />} onClick={() => setCancelOpen(true)}>Cancel</Button>
            <Button variant="outlined" startIcon={<Pencil size={18} />} onClick={() => navigate(ROUTES.purchaseEdit(id))}>Edit</Button>
            {purchase.balanceDue > 0 && (
              <Button variant="contained" startIcon={<HandCoins size={18} />} onClick={() => setPayOpen(true)}>Record payment</Button>
            )}
          </>
        )}
      />

      {!active && (
        <Alert severity="error" variant="outlined" sx={{ mb: 2.5, bgcolor: 'background.paper' }}>
          This purchase was cancelled{purchase.cancelledAt ? ` on ${formatDateTime(purchase.cancelledAt)}` : ''}
          {purchase.cancelledByName ? ` by ${purchase.cancelledByName}` : ''}. Its stock has been removed.
          {purchase.cancelReason ? ` Reason: ${purchase.cancelReason}` : ''}
        </Alert>
      )}

      <Box sx={{ display: 'grid', gap: { xs: 2, sm: 2.5 }, gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: 'minmax(0, 8fr) minmax(0, 4fr)' }, alignItems: 'start' }}>
        <Box sx={{ display: 'grid', gap: { xs: 2, sm: 2.5 } }}>
          <Card sx={{ p: cardPadding }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, mb: 2 }}>
              <Typography variant="subtitle1">Purchase details</Typography>
              <PaymentStatusChip status={purchase.paymentStatus} cancelled={!active} />
            </Box>
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(4, 1fr)' } }}>
              <InfoItem icon={Building2} label="Company">
                <Link component={RouterLink} to={ROUTES.companyDetail(purchase.company)} underline="hover" sx={{ fontWeight: 600 }}>{purchase.companyName}</Link>
              </InfoItem>
              <InfoItem icon={ReceiptText} label="Supplier invoice">{purchase.invoiceNo || EMPTY_VALUE}</InfoItem>
              <InfoItem icon={CalendarDays} label="Purchase date">{formatDate(purchase.date)}</InfoItem>
              <InfoItem icon={History} label="Last updated">
                {formatDateTime(purchase.updatedAt)}
                {purchase.createdByName && <Typography variant="caption" color="text.secondary" component="div">Created by {purchase.createdByName}</Typography>}
              </InfoItem>
            </Box>
            {purchase.notes && (
              <Box sx={{ mt: 2, pt: 2, borderTop: 1, borderColor: 'divider', display: 'flex', gap: 1.25 }}>
                <Box sx={{ color: 'text.secondary', pt: 0.25 }}><FileText size={18} /></Box>
                <Field label="Notes"><Box component="span" sx={{ whiteSpace: 'pre-wrap' }}>{purchase.notes}</Box></Field>
              </Box>
            )}
          </Card>
          <ItemsCard purchase={purchase} />
        </Box>

        <Box sx={{ display: 'grid', gap: { xs: 2, sm: 2.5 } }}>
          <PaymentsCard purchase={purchase} canManage={canManage} onVoid={setVoiding} />
          <Card sx={{ p: cardPadding }}>
            <SectionHeader title="History" />
            <HistoryList history={purchase.history} />
          </Card>
        </Box>
      </Box>

      <PaymentDialog
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title="Record payment"
        subtitle={`${purchase.purchaseNo} · ${purchase.companyName}`}
        due={purchase.balanceDue}
        max={purchase.balanceDue}
        confirmLabel="Record payment"
        withReference
        note
        onSubmit={(values) => pay.mutateAsync(values)}
      />

      <ReasonDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title={`Cancel ${purchase.purchaseNo}?`}
        message="Cancelling removes these quantities from stock. The purchase stays on record, marked cancelled. This cannot be undone."
        confirmLabel="Cancel purchase"
        onConfirm={(reason) => cancel.mutateAsync(reason)}
      >
        {hasPaid && (
          <Alert severity="warning" variant="outlined" sx={{ mb: 2 }}>
            {formatCurrency(purchase.paidAmount)} has been paid against this purchase. Void those payments first, then cancel.
          </Alert>
        )}
      </ReasonDialog>

      <ReasonDialog
        open={Boolean(voiding)}
        onClose={() => setVoiding(null)}
        title="Void this payment?"
        message={voiding ? `${formatCurrency(voiding.amount)} paid on ${formatDate(voiding.date)} will no longer count. The amount due to ${purchase.companyName} goes up by the same amount.` : ''}
        confirmLabel="Void payment"
        onConfirm={(reason) => voidPayment.mutateAsync({ paymentId: voiding._id, reason })}
      />
    </>
  );
}
