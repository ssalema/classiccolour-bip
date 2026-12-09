import { useState } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Box, Button, Card, Chip, Divider, IconButton, Link, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography,
} from '@mui/material';
import { Banknote, Building2, CalendarDays, FileText, History, Pencil, ReceiptText, Trash2, Undo2, Wallet } from 'lucide-react';
import { purchaseApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { PageHeader } from '../../components/common/PageHeader';
import { MoreActionsMenu } from '../../components/common/MoreActionsMenu';
import { PageError } from '../../components/common/PageError';
import { SectionHeader } from '../../components/common/SectionHeader';
import { formatRoundOff } from '../../components/common/RoundOffBox';
import { PaymentDialog } from '../../components/common/PaymentDialog';
import { PaymentStatusChip } from '../../components/common/StatusChip';
import { GstChip } from '../../components/common/DocNumberCell';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { DetailPageSkeleton } from '../../components/common/Skeletons';
import { EmptyState } from '../../components/common/TableStates';
import { useApiMutation } from '../../hooks/useApiMutation';
import { usePermission } from '../../hooks/usePermission';
import { P } from '../../config/permissions';
import { PAYMENT_MODE_LABELS, ROUTES } from '../../config/constants';
import { cardPadding } from '../../theme/theme';
import { EMPTY_VALUE, formatCurrency, formatDate, formatDateTime, formatNumber, roundMoney } from '../../utils/format';
import { Field, ReasonDialog } from '../../components/common/DetailParts';
import { ModificationHistory } from '../bills/BillHistory';
import { Money } from '../../components/common/DataTable';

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
  const gst = purchase.gst?.enabled ? purchase.gst : null;
  // Rupees taken off each row: works for older % rows and newer rupee rows alike.
  const rowDiscount = (i) => Math.max(0, roundMoney(roundMoney(i.qty * i.rate) - i.amount));
  const hasDiscount = purchase.items.some((i) => rowDiscount(i) > 0);
  // Older purchases have no subtotal: their total is the plain sum of rows.
  const subtotal = purchase.subtotal ?? purchase.total;
  // Product-wise GST: every row has its own rate and tax. Older GST purchases charged one rate on the whole amount.
  const itemWise = Boolean(gst?.itemWise);
  const taxable = roundMoney(purchase.items.reduce((t, i) => t + i.amount, 0));
  const pct = (p) => `${formatNumber(p)}%`;
  return (
    <Card>
      <Box sx={{ p: cardPadding, pb: 0 }}>
        <SectionHeader title="Items" subtitle={`${formatNumber(purchase.items.length)} product${purchase.items.length === 1 ? '' : 's'}`} />
      </Box>
      <TableContainer>
        <Table size="small" aria-label="Purchase items" sx={{ minWidth: itemWise ? 820 : 480 }}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: { xs: 56, sm: 76 }, whiteSpace: 'nowrap' }}>Sr. No.</TableCell>
              <TableCell sx={{ minWidth: 160 }}>Product</TableCell>
              <TableCell align="right">Qty</TableCell>
              <TableCell align="right">Rate</TableCell>
              {hasDiscount && <TableCell align="right">Discount</TableCell>}
              {itemWise && (
                <>
                  <TableCell align="right">Taxable</TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>GST %</TableCell>
                  <TableCell align="right">CGST</TableCell>
                  <TableCell align="right">SGST</TableCell>
                </>
              )}
              <TableCell align="right">Amount</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {purchase.items.map((i, n) => (
              <TableRow key={i._id ?? n}>
                <TableCell sx={{ color: 'text.secondary' }}>{n + 1}</TableCell>
                <TableCell sx={{ fontWeight: 600 }}>{i.productName}</TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{formatNumber(i.qty)}</TableCell>
                <TableCell align="right"><Money value={i.rate} /></TableCell>
                {hasDiscount && <TableCell align="right" sx={{ color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{rowDiscount(i) > 0 ? formatCurrency(rowDiscount(i)) : '—'}</TableCell>}
                {itemWise && (
                  <>
                    <TableCell align="right"><Money value={i.amount} /></TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{pct(i.gstPercent ?? 0)}</TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                      <Money value={i.cgst ?? 0} />
                      <Typography variant="caption" color="text.secondary" component="div">{pct((i.gstPercent ?? 0) / 2)}</Typography>
                    </TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                      <Money value={i.sgst ?? 0} />
                      <Typography variant="caption" color="text.secondary" component="div">{pct((i.gstPercent ?? 0) / 2)}</Typography>
                    </TableCell>
                  </>
                )}
                <TableCell align="right"><Money value={itemWise ? roundMoney(i.amount + (i.taxAmount ?? 0)) : i.amount} strong /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <Box sx={{ p: cardPadding, display: 'flex', justifyContent: 'flex-end' }}>
        <Box sx={{ width: { xs: '100%', sm: 320 } }}>
          {(purchase.discount > 0 || gst || purchase.roundOff) && (
            <>
              <TotalLine label="Subtotal"><Money value={subtotal} /></TotalLine>
              {purchase.discount > 0 && <TotalLine label="Discount"><Typography variant="body2" sx={{ color: 'success.main', fontVariantNumeric: 'tabular-nums' }}>− {formatCurrency(purchase.discount)}</Typography></TotalLine>}
              {itemWise && <TotalLine label="Taxable amount"><Money value={taxable} /></TotalLine>}
              {gst && <TotalLine label={itemWise ? 'CGST' : `CGST (${gst.cgstPercent}%)`}><Money value={gst.cgst} /></TotalLine>}
              {gst && <TotalLine label={itemWise ? 'SGST' : `SGST (${gst.sgstPercent}%)`}><Money value={gst.sgst} /></TotalLine>}
              {itemWise && <TotalLine label="Total GST"><Money value={roundMoney(gst.cgst + gst.sgst)} /></TotalLine>}
              {purchase.roundOff ? (
                <TotalLine label="Round off">
                  <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{formatRoundOff(purchase.roundOff)}</Typography>
                </TotalLine>
              ) : null}
              <Divider sx={{ my: 0.75 }} />
            </>
          )}
          <TotalLine label="Total" strong><Typography variant="kpi" color="primary.main">{formatCurrency(purchase.total)}</Typography></TotalLine>
          <TotalLine label="Paid"><Money value={purchase.paidAmount} /></TotalLine>
          <Divider sx={{ my: 0.75 }} />
          <TotalLine label="Pending on this purchase"><Money value={purchase.balanceDue} tone="due" strong /></TotalLine>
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
                {canManage && !voided && (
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
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [voiding, setVoiding] = useState(null);

  const { data: purchase, isLoading, error, refetch } = useQuery({
    queryKey: queryKeys.purchases.detail(id),
    queryFn: () => purchaseApi.get(id).then((r) => r.data),
  });

  const pay = useApiMutation((body) => purchaseApi.addPayment(id, body), { successMessage: 'Payment recorded' });
  const remove = useApiMutation(() => purchaseApi.remove(id), { onSuccess: () => navigate(ROUTES.PURCHASES, { replace: true }) });
  const voidPayment = useApiMutation(({ paymentId, reason }) => purchaseApi.voidPayment(id, paymentId, { reason }), { successMessage: 'Payment voided' });

  if (isLoading) return <DetailPageSkeleton />;
  if (error) {
    return <PageError title="Purchase" breadcrumbs={[{ label: 'Purchases', to: ROUTES.PURCHASES }]} error={error} onRetry={refetch} backTo={ROUTES.PURCHASES} backLabel="Back to purchases" />;
  }

  const hasPaid = purchase.paidAmount > 0;

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Purchases', to: ROUTES.PURCHASES }, { label: purchase.purchaseNo }]}
        title={purchase.purchaseNo}
        subtitle={`${purchase.companyName} · ${formatDate(purchase.date)}`}
        actions={canManage && (
          <>
            {purchase.balanceDue > 0 && (
              <Button variant="contained" startIcon={<Banknote size={18} />} onClick={() => setPayOpen(true)}>Record payment</Button>
            )}
            {/* Secondary actions go in the ⋮ menu at the far right, as on the bill page. */}
            <MoreActionsMenu
              ariaLabel={`More actions for ${purchase.purchaseNo}`}
              items={[
                { label: 'Edit', icon: <Pencil size={18} />, onClick: () => navigate(ROUTES.purchaseEdit(id)) },
                { label: 'Delete', icon: <Trash2 size={18} />, color: 'error', onClick: () => setDeleteOpen(true) },
              ]}
            />
          </>
        )}
      />

      <Box sx={{ display: 'grid', gap: { xs: 2, sm: 2.5 }, gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: 'minmax(0, 8fr) minmax(0, 4fr)' }, alignItems: 'start' }}>
        <Box sx={{ display: 'grid', gap: { xs: 2, sm: 2.5 } }}>
          <Card sx={{ p: cardPadding }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, mb: 2 }}>
              <Typography variant="subtitle1">Purchase details</Typography>
              <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                <GstChip gst={purchase.gst} />
                <PaymentStatusChip status={purchase.paymentStatus} />
              </Box>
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
          <ModificationHistory history={purchase.history} noun="purchase" items={purchase.items} />
        </Box>
      </Box>

      <PaymentDialog
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title="Record payment"
        subtitle={`${purchase.purchaseNo} · ${purchase.companyName}`}
        due={purchase.balanceDue}
        dueLabel="Pending on this purchase"
        max={purchase.balanceDue}
        minDate={purchase.date}
        confirmLabel="Record payment"
        withReference
        onSubmit={(values) => pay.mutateAsync(values)}
      />

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title={`Delete ${purchase.purchaseNo}?`}
        message={hasPaid
          ? `${formatCurrency(purchase.paidAmount)} has been paid against this purchase. Void those payments first, then delete it.`
          : 'This removes these quantities from stock and deletes the purchase for good. This cannot be undone.'}
        confirmLabel="Delete purchase"
        loading={remove.isPending}
        onConfirm={hasPaid ? undefined : () => remove.mutate()}
      />

      <ReasonDialog
        open={Boolean(voiding)}
        onClose={() => setVoiding(null)}
        title="Void this payment?"
        message={voiding ? `${formatCurrency(voiding.amount)} paid on ${formatDate(voiding.date)} will no longer count. The amount pending to ${purchase.companyName} goes up by the same amount.` : ''}
        confirmLabel="Void payment"
        onConfirm={(reason) => voidPayment.mutateAsync({ paymentId: voiding._id, reason })}
      />
    </>
  );
}
