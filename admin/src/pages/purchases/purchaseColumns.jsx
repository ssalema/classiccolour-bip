import { Typography } from '@mui/material';
import { PaymentStatusChip } from '../../components/common/StatusChip';
import { EMPTY_VALUE, formatDate } from '../../utils/format';
import { Money } from '../../components/common/DataTable';

const itemsLabel = (p) => {
  const names = (p.items ?? []).map((i) => i.productName);
  if (!names.length) return EMPTY_VALUE;
  return names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0];
};

/** Purchase list columns; `withCompany` false hides the company column (company page). */
export function purchaseColumns({ withCompany = true } = {}) {
  return [
    { key: 'no', label: 'Purchase no.', render: (p) => <Typography variant="body2" sx={{ fontWeight: 600, color: 'primary.main', whiteSpace: 'nowrap' }}>{p.purchaseNo}</Typography> },
    { key: 'date', label: 'Date', render: (p) => formatDate(p.date), sx: { whiteSpace: 'nowrap' } },
    ...(withCompany ? [{ key: 'company', label: 'Company', render: (p) => p.companyName, sx: { minWidth: 150, maxWidth: 220 } }] : []),
    { key: 'invoice', label: 'Invoice no.', render: (p) => p.invoiceNo || EMPTY_VALUE, sx: { color: 'text.secondary', whiteSpace: 'nowrap' } },
    { key: 'items', label: 'Items', render: itemsLabel, sx: { color: 'text.secondary', minWidth: 150, maxWidth: 240 } },
    { key: 'total', label: 'Total', align: 'right', render: (p) => <Money value={p.total} strong /> },
    { key: 'paid', label: 'Paid', align: 'right', render: (p) => <Money value={p.paidAmount} /> },
    { key: 'due', label: 'Due', align: 'right', render: (p) => <Money value={p.balanceDue} tone="due" /> },
    { key: 'status', label: 'Status', render: (p) => <PaymentStatusChip status={p.paymentStatus} /> },
  ];
}
