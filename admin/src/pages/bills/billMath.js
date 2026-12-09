import { roundMoney } from '../../utils/format';

const num = (v) => Number(v) || 0;

/** qty × rate less the row discount, to the paisa (same rule as the server). */
export const lineAmount = (qty, rate, discountPercent) => roundMoney(num(qty) * num(rate) * (1 - num(discountPercent) / 100));

/**
 * Round `exact` to whole rupees, same rule as the server: 'down' drops the paise, 'up' goes to the
 * next rupee, anything else keeps it exact. `down`/`up` are what each choice would give.
 */
export function applyRoundOff(exact, mode = 'none') {
  const down = Math.floor(exact + 1e-9);
  const up = Math.ceil(exact - 1e-9);
  const roundOff = mode === 'down' ? roundMoney(down - exact) : mode === 'up' ? roundMoney(up - exact) : 0;
  return { exact, down, up, hasPaise: down !== up, roundOff, total: roundMoney(exact + roundOff) };
}

/**
 * Subtotal (before discounts), row discounts, extra discount, GST and the bill total.
 * GST (half CGST, half SGST) is charged on the amount after all discounts, same as the server.
 */
export function computeTotals(items = [], extraDiscount = 0, { gstEnabled = false, gstPercent = 0, roundOff = 'none' } = {}) {
  let subtotal = 0;
  let net = 0;
  for (const item of items) {
    subtotal += roundMoney(num(item.qty) * num(item.rate));
    net += lineAmount(item.qty, item.rate, item.discountPercent);
  }
  subtotal = roundMoney(subtotal);
  net = roundMoney(net);
  const extra = roundMoney(num(extraDiscount));
  const taxable = roundMoney(Math.max(0, net - extra));
  const gstHalf = gstEnabled ? num(gstPercent) / 2 : 0;
  const cgst = roundMoney((taxable * gstHalf) / 100);
  const rounding = applyRoundOff(roundMoney(taxable + 2 * cgst), roundOff);
  return {
    rounding,
    roundOff: rounding.roundOff,
    subtotal,
    itemDiscount: roundMoney(subtotal - net),
    net,
    extraDiscount: extra,
    gstHalf,
    cgst,
    sgst: cgst,
    total: rounding.total,
  };
}

/**
 * How a new bill is settled: the customer's advance first (when chosen), then the cash received.
 * Cash beyond what is due goes to the customer's advance.
 */
export function paymentBreakdown({ total, received, advanceBalance, useAdvance }) {
  const advanceApplied = useAdvance ? roundMoney(Math.min(num(advanceBalance), total)) : 0;
  const remaining = roundMoney(total - advanceApplied);
  const cash = roundMoney(num(received));
  const cashApplied = roundMoney(Math.min(cash, remaining));
  return {
    advanceApplied,
    cashApplied,
    balanceDue: roundMoney(remaining - cashApplied),
    toAdvance: roundMoney(cash - cashApplied),
  };
}
