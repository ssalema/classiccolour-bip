import { Chip, Typography } from '@mui/material';

/**
 * GST rate of a bill or purchase, or null when GST is off. Older purchases store only the CGST/SGST halves.
 * 0 for a purchase whose products carry different rates (product-wise GST).
 */
export function gstRateOf(gst) {
  if (!gst?.enabled) return null;
  const percent = gst.percent ?? (Number(gst.cgstPercent) || 0) + (Number(gst.sgstPercent) || 0);
  return Number(percent) || 0;
}

/** "GST 18%", or just "GST" when products carry different rates. */
const gstLabel = (rate) => (rate ? `GST ${rate}%` : 'GST');

/** "GST 18%" tag for bill and purchase detail pages; nothing when GST is off. */
export function GstChip({ gst, size = 'small' }) {
  const rate = gstRateOf(gst);
  if (rate === null) return null;
  return <Chip size={size} variant="outlined" label={gstLabel(rate)} sx={{ fontWeight: 600 }} />;
}

/**
 * Bill / purchase number for list tables, with a "GST 18%" line under it when GST was charged,
 * so GST documents stand out at a glance. Same two-line style as the customer column.
 */
export function DocNumberCell({ number, gst }) {
  const rate = gstRateOf(gst);
  return (
    <>
      <Typography variant="body2" sx={{ fontWeight: 600, color: 'primary.main', whiteSpace: 'nowrap' }}>{number}</Typography>
      {rate !== null && (
        <Typography variant="caption" color="text.secondary" component="div" sx={{ whiteSpace: 'nowrap', fontWeight: 600 }}>
          {gstLabel(rate)}
        </Typography>
      )}
    </>
  );
}
