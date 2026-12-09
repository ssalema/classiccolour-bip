import { Box, Card, Chip, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import { History, ReceiptIndianRupee } from 'lucide-react';
import { LEDGER_KIND_LABELS, PAYMENT_MODE_LABELS } from '../../config/constants';
import { formatCurrency, formatDateTime, formatNumber, formatPhone } from '../../utils/format';
import { cardPadding, radius } from '../../theme/theme';
import { SectionHeader } from '../../components/common/SectionHeader';
import { EmptyState } from '../../components/common/TableStates';

const MONEY_LABEL = /discount|total|amount|paid|due|pending|rate|advance/i;

const describeItem = (i) => {
  const qty = formatNumber(i.qty);
  const disc = (Number(i.discountPercent) ? ` less ${formatNumber(i.discountPercent)}%` : '')
    + (Number(i.discountAmount) ? ` less ${formatCurrency(i.discountAmount)}` : '');
  // Purchase rows with product-wise GST also record their GST % and tax.
  const gst = Number(i.gstPercent) ? ` + GST ${formatNumber(i.gstPercent)}% (${formatCurrency(i.taxAmount ?? 0)})` : '';
  return `${i.description}: ${qty} × ${formatCurrency(i.rate)}${disc} = ${formatCurrency(i.amount)}${gst}`;
};

/**
 * Older purchase entries saved an added item as "Name × 70 @ ₹84" and a removed one as
 * "70 @ ₹84" under the label "Name removed". Read that text back into an item. The text has
 * no discount, so it is taken from the row if the purchase still has it.
 */
const parseLegacyItem = (text, change, items) => {
  const m = /^(?:(.+) × )?([\d.]+) @ ₹([\d.]+)$/.exec(String(text).trim());
  if (!m) return null;
  const description = m[1] ?? change.label.replace(/ removed$/, '');
  const qty = Number(m[2]);
  const rate = Number(m[3]);
  const id = change.field?.split('.')[1];
  const discountPercent = Number(items.find((i) => String(i._id) === id)?.discountPercent) || 0;
  const amount = Math.round(qty * rate * (1 - discountPercent / 100) * 100) / 100;
  return { description, qty, rate, discountPercent, amount };
};

/** Readable text for a history value: item snapshots, delivery person, money or plain text. */
function ChangeValue({ value, label }) {
  if (value === null || value === undefined || value === '') return <Box component="span" sx={{ color: 'text.disabled' }}>NA</Box>;
  if (Array.isArray(value)) {
    if (!value.length) return <Box component="span" sx={{ color: 'text.disabled' }}>none</Box>;
    return (
      <Box component="ul" sx={{ m: 0, pl: 2.25 }}>
        {value.map((v, i) => (
          // eslint-disable-next-line react/no-array-index-key
          <li key={i}><ChangeValue value={v} label={label} /></li>
        ))}
      </Box>
    );
  }
  if (typeof value === 'object') {
    if ('description' in value) return describeItem(value);
    if ('name' in value || 'phone' in value) return [value.name, value.phone && formatPhone(value.phone)].filter(Boolean).join(' · ') || 'NA';
    return Object.entries(value).map(([k, v]) => `${k}: ${v}`).join(', ');
  }
  if (typeof value === 'number') return MONEY_LABEL.test(label) && !label.includes('%') ? formatCurrency(value) : formatNumber(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (/^\d{4}-\d{2}-\d{2}T/.test(value)) return formatDateTime(value);
  return String(value);
}

/** Money in and out on this bill, newest first. */
export function PaymentHistory({ payments = [] }) {
  return (
    <Card>
      <Box sx={{ p: cardPadding, pb: 0 }}>
        <SectionHeader title="Payment history" subtitle="Cash received, advance used and refunds on this bill." />
      </Box>
      {payments.length === 0 ? (
        <EmptyState icon={ReceiptIndianRupee} title="No payments yet" description="Payments recorded on this bill appear here." />
      ) : (
        <TableContainer>
          <Table size="small" aria-label="Payment history">
            <TableHead>
              <TableRow>
                <TableCell>Date</TableCell>
                <TableCell>Type</TableCell>
                <TableCell>Mode</TableCell>
                <TableCell align="right">Amount</TableCell>
                <TableCell>Note</TableCell>
                <TableCell>By</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {payments.map((p) => {
                const amount = Number(p.amount) || 0;
                return (
                  <TableRow key={p._id}>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDateTime(p.date ?? p.createdAt)}</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{LEDGER_KIND_LABELS[p.kind] ?? p.kind}</TableCell>
                    <TableCell>{PAYMENT_MODE_LABELS[p.mode] ?? p.mode ?? 'NA'}</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: amount < 0 ? 'error.main' : 'success.main' }}>
                      {amount < 0 ? '− ' : '+ '}{formatCurrency(Math.abs(amount))}
                    </TableCell>
                    <TableCell sx={{ color: 'text.secondary', minWidth: 140 }}>{p.note || 'NA'}</TableCell>
                    <TableCell sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>{p.createdByName || 'NA'}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Card>
  );
}

const HISTORY_ACTIONS = {
  edit: { label: 'Edited', color: 'secondary' },
  delete: { label: 'Deleted', color: 'error' },
  restore: { label: 'Restored', color: 'primary' },
};

/** Edits, deletes and restores, with what changed in each. */
export function ModificationHistory({ history = [], noun = 'bill', items = [] }) {
  const entries = [...history].sort((a, b) => new Date(b.at) - new Date(a.at));
  return (
    <Card sx={{ p: cardPadding }}>
      <SectionHeader title="Modification history" subtitle={`Every change made after the ${noun} was saved.`} />
      {entries.length === 0 ? (
        <EmptyState icon={History} title="No changes" description={`This ${noun} hasn't been edited since it was saved.`} />
      ) : (
        <Stack spacing={1.5}>
          {entries.map((h, idx) => (
            // eslint-disable-next-line react/no-array-index-key
            <Box key={h._id ?? idx} sx={{ border: 1, borderColor: 'divider', borderRadius: radius.lg, p: 1.5 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: h.changes?.length || h.note ? 1 : 0 }}>
                <Chip size="small" label={(HISTORY_ACTIONS[h.action] ?? HISTORY_ACTIONS.edit).label} color={(HISTORY_ACTIONS[h.action] ?? HISTORY_ACTIONS.edit).color} variant="outlined" />
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{h.byName || 'Someone'}</Typography>
                <Typography variant="caption" color="text.secondary">{formatDateTime(h.at)}</Typography>
              </Box>
              {h.note && <Typography variant="body2" color="text.secondary" sx={{ mb: h.changes?.length ? 1 : 0 }}>{h.note}</Typography>}
              {h.changes?.length > 0 && (
                <Box sx={{ display: 'grid', gap: 1 }}>
                  {h.changes.map((c, i) => {
                    // An added or removed line item has only one side: show it as a single line, not old → new.
                    const lone = c.from == null ? c.to : c.to == null ? c.from : null;
                    // Older purchase entries saved the item as plain text.
                    const isItem = lone && (typeof lone === 'object' ? 'description' in lone : / (added|removed)$/.test(c.label));
                    if (isItem) {
                      return (
                        // eslint-disable-next-line react/no-array-index-key
                        <Box key={i} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '140px 1fr' }, gap: { xs: 0.25, sm: 1.5 }, typography: 'body2' }}>
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>{c.label}</Typography>
                          <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>{typeof lone === 'object' ? describeItem(lone) : (() => { const it = parseLegacyItem(lone, c, items); return it ? describeItem(it) : lone; })()}</Box>
                        </Box>
                      );
                    }
                    return (
                    // eslint-disable-next-line react/no-array-index-key
                    <Box key={i} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '140px 1fr 1fr' }, gap: { xs: 0.25, sm: 1.5 }, typography: 'body2' }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{c.label}</Typography>
                      <Box sx={{ color: 'text.secondary', textDecoration: Array.isArray(c.from) ? 'none' : 'line-through', minWidth: 0, overflowWrap: 'anywhere' }}>
                        <Box component="span" sx={{ display: { sm: 'none' } }}>From: </Box>
                        <ChangeValue value={c.from} label={c.label} />
                      </Box>
                      <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                        <Box component="span" sx={{ display: { sm: 'none' }, color: 'text.secondary' }}>To: </Box>
                        <ChangeValue value={c.to} label={c.label} />
                      </Box>
                    </Box>
                    );
                  })}
                </Box>
              )}
            </Box>
          ))}
        </Stack>
      )}
    </Card>
  );
}
