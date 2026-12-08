import { Link as RouterLink } from 'react-router';
import { Pencil, Trash2 } from 'lucide-react';
import { purchaseApi } from '../../api/services';
import { ActionIconButton, RowActions } from '../../components/common/ActionIconButton';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { useApiMutation } from '../../hooks/useApiMutation';
import { ROUTES } from '../../config/constants';
import { PaymentStatusChip } from '../../components/common/StatusChip';
import { EMPTY_VALUE, formatDate } from '../../utils/format';
import { Money } from '../../components/common/DataTable';
import { DocNumberCell } from '../../components/common/DocNumberCell';

const itemsLabel = (p) => {
  const names = (p.items ?? []).map((i) => i.productName);
  if (!names.length) return EMPTY_VALUE;
  return names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0];
};

/** Purchase list columns; `withCompany` false hides the company column (company page). */
export function purchaseColumns({ withCompany = true } = {}) {
  return [
    { key: 'no', label: 'Purchase no.', render: (p) => <DocNumberCell number={p.purchaseNo} gst={p.gst} /> },
    { key: 'date', label: 'Date', render: (p) => formatDate(p.date), sx: { whiteSpace: 'nowrap' } },
    ...(withCompany ? [{ key: 'company', label: 'Company', render: (p) => p.companyName, sx: { minWidth: 150, maxWidth: 220 } }] : []),
    { key: 'invoice', label: 'Invoice no.', render: (p) => p.invoiceNo || EMPTY_VALUE, sx: { color: 'text.secondary', whiteSpace: 'nowrap' } },
    { key: 'items', label: 'Items', render: itemsLabel, sx: { color: 'text.secondary', minWidth: 150, maxWidth: 240 } },
    { key: 'total', label: 'Total', align: 'right', render: (p) => <Money value={p.total} strong /> },
    { key: 'paid', label: 'Paid', align: 'right', render: (p) => <Money value={p.paidAmount} /> },
    { key: 'due', label: 'Pending', align: 'right', render: (p) => <Money value={p.balanceDue} tone="due" /> },
    { key: 'status', label: 'Status', render: (p) => <PaymentStatusChip status={p.paymentStatus} /> },
  ];
}

/**
 * Edit / Delete for one purchase row. Delete is held while payments are on the purchase
 * (the server refuses it): void those first.
 */
export function purchaseActionsColumn({ onDelete }) {
  return {
    key: 'actions',
    label: 'Actions',
    align: 'right',
    render: (p) => (
      <RowActions>
        <ActionIconButton title="Edit" ariaLabel={`Edit ${p.purchaseNo}`} component={RouterLink} to={ROUTES.purchaseEdit(p._id)} color="primary">
          <Pencil size={16} />
        </ActionIconButton>
        <ActionIconButton
          title="Delete"
          ariaLabel={`Delete ${p.purchaseNo}`}
          color="error"
          disabled={p.paidAmount > 0}
          disabledReason="Void its payments first, then delete it"
          onClick={() => onDelete(p)}
        >
          <Trash2 size={16} />
        </ActionIconButton>
      </RowActions>
    ),
  };
}

/** Confirms and deletes `purchase` (closed when null). */
export function DeletePurchaseDialog({ purchase, onClose }) {
  const remove = useApiMutation((id) => purchaseApi.remove(id), { onSuccess: onClose });
  return (
    <ConfirmDialog
      open={Boolean(purchase)}
      onClose={onClose}
      title={purchase ? `Delete ${purchase.purchaseNo}?` : ''}
      message="This removes these quantities from stock and deletes the purchase for good. This cannot be undone."
      confirmLabel="Delete purchase"
      loading={remove.isPending}
      onConfirm={() => remove.mutate(purchase._id)}
    />
  );
}
