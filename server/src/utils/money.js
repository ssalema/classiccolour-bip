/** Rounds a monetary value to 2 decimals without floating point drift. */
export function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

/** Rounds a quantity to 3 decimals (litres / kilograms). */
export function roundQty(value) {
  return Math.round((Number(value) + Number.EPSILON) * 1000) / 1000;
}

/** Line amount after a percentage discount: qty × rate × (1 − discount%). */
export function lineAmount(qty, rate, discountPercent = 0) {
  return roundMoney(Number(qty) * Number(rate) * (1 - Number(discountPercent || 0) / 100));
}

export const sumMoney = (values) => roundMoney(values.reduce((sum, v) => sum + (Number(v) || 0), 0));

/**
 * Pipeline `$set` stage that adds `deltas` ({ 'stats.totalPaid': 120.5, … }) to numeric fields and
 * rounds the result, so running totals never drift however many times they are changed.
 */
export function incrementStage(deltas, places = 2) {
  const set = {};
  for (const [field, delta] of Object.entries(deltas)) {
    if (!delta) continue;
    set[field] = { $round: [{ $add: [{ $ifNull: [`$${field}`, 0] }, delta] }, places] };
  }
  return Object.keys(set).length ? { $set: set } : null;
}

/** Paid / partial / unpaid from what is still owed. */
export function paymentStatusOf(total, balanceDue) {
  if (balanceDue <= 0.004) return 'paid';
  if (balanceDue < total - 0.004) return 'partial';
  return 'unpaid';
}
