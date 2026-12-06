import { roundMoney } from '../../utils/format';

const num = (v) => Number(v) || 0;

/** qty × rate less the row discount, to the paisa (same rule as the server). */
export const lineAmount = (qty, rate, discountPercent) => roundMoney(num(qty) * num(rate) * (1 - num(discountPercent) / 100));

/** Units sold by weight or volume take three decimals; pieces are whole numbers. */
export const isFractionalUnit = (unit) => unit === 'L' || unit === 'KG';

/** Subtotal (before discounts), row discounts, extra discount and the bill total. */
export function computeTotals(items = [], extraDiscount = 0) {
  let subtotal = 0;
  let net = 0;
  for (const item of items) {
    subtotal += roundMoney(num(item.qty) * num(item.rate));
    net += lineAmount(item.qty, item.rate, item.discountPercent);
  }
  subtotal = roundMoney(subtotal);
  net = roundMoney(net);
  const extra = roundMoney(num(extraDiscount));
  return {
    subtotal,
    itemDiscount: roundMoney(subtotal - net),
    net,
    extraDiscount: extra,
    total: roundMoney(Math.max(0, net - extra)),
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
