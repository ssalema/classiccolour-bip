import { Box, Typography } from '@mui/material';
import { PaymentStatusChip } from '../../components/common/StatusChip';
import { EMPTY_VALUE, formatDate } from '../../utils/format';
import { Money } from '../customers/ui';

const itemsLabel = (p) => {
  const names = (p.items ?? []).map((i) => i.productName);
  if (!names.length) return EMPTY_VALUE;
  return names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0];
};

const due = (p) => (p.status === 'cancelled' ? 0 : p.balanceDue);

/** Purchase list columns; `withCompany` false hides the company column (company page). */
export function purchaseColumns({ withCompany = true } = {}) {
  return [
    { key: 'no', label: 'Purchase No', render: (p) => <Typography variant="body2" sx={{ fontWeight: 600, color: 'primary.main', whiteSpace: 'nowrap' }}>{p.purchaseNo}</Typography> },
    { key: 'date', label: 'Date', render: (p) => formatDate(p.date), sx: { whiteSpace: 'nowrap' } },
    ...(withCompany ? [{ key: 'company', label: 'Company', render: (p) => p.companyName, sx: { maxWidth: 220 } }] : []),
    { key: 'invoice', label: 'Invoice No', render: (p) => p.invoiceNo || EMPTY_VALUE, sx: { color: 'text.secondary', whiteSpace: 'nowrap' } },
    { key: 'items', label: 'Items', render: itemsLabel, sx: { color: 'text.secondary', maxWidth: 240 } },
    { key: 'total', label: 'Total', align: 'right', render: (p) => <Money value={p.total} strong /> },
    { key: 'paid', label: 'Paid', align: 'right', render: (p) => <Money value={p.paidAmount} /> },
    { key: 'due', label: 'Due', align: 'right', render: (p) => <Money value={due(p)} tone="due" /> },
    { key: 'status', label: 'Status', render: (p) => <PaymentStatusChip status={p.paymentStatus} cancelled={p.status === 'cancelled'} /> },
  ];
}

export function PurchaseMobileRow({ p, withCompany = true }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1.5 }}>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 600, color: 'primary.main' }}>{p.purchaseNo}</Typography>
        {withCompany && <Typography variant="body2" noWrap>{p.companyName}</Typography>}
        <Typography variant="caption" color="text.secondary" component="div" noWrap>
          {formatDate(p.date)}{p.invoiceNo ? ` · Inv ${p.invoiceNo}` : ''} · {itemsLabel(p)}
        </Typography>
      </Box>
      <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
        <Money value={p.total} strong />
        {due(p) > 0 && <Typography variant="caption" component="div">Due <Money value={due(p)} tone="due" /></Typography>}
        <Box sx={{ mt: 0.5 }}><PaymentStatusChip status={p.paymentStatus} cancelled={p.status === 'cancelled'} /></Box>
      </Box>
    </Box>
  );
}
