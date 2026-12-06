import { Chip } from '@mui/material';
import { PAYMENT_STATUS_META, STOCK_LEVEL_META } from '../../config/constants';

/** Paid / Partial / Unpaid (or Cancelled when `cancelled`). */
export function PaymentStatusChip({ status, cancelled = false, size = 'small' }) {
  const meta = PAYMENT_STATUS_META[cancelled ? 'cancelled' : status] ?? { label: status, color: 'default' };
  return <Chip size={size} label={meta.label} color={meta.color} variant={cancelled ? 'outlined' : 'filled'} sx={{ minWidth: 72 }} />;
}

/** In stock / Low stock / Out of stock. */
export function StockChip({ level, size = 'small' }) {
  const meta = STOCK_LEVEL_META[level] ?? STOCK_LEVEL_META.ok;
  return <Chip size={size} label={meta.label} color={meta.color} variant={level === 'ok' ? 'outlined' : 'filled'} />;
}
