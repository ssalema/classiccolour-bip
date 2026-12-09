/** Rounds a monetary value to 2 decimals without floating point drift. */
export function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

/** Rounds a quantity to 3 decimals. */
export function roundQty(value) {
  return Math.round((Number(value) + Number.EPSILON) * 1000) / 1000;
}

/** Line amount after a percentage discount: qty × rate × (1 − discount%). */
export function lineAmount(qty, rate, discountPercent = 0) {
  return roundMoney(Number(qty) * Number(rate) * (1 - Number(discountPercent || 0) / 100));
}

/**
 * Paise to add (mode 'up') or take off (mode 'down', negative) so `exact` becomes whole rupees.
 * 0 for 'none' or a total that is already whole. Used by bills and purchases.
 */
export function roundOffOf(exact, mode = 'none') {
  if (mode === 'down') return roundMoney(Math.floor(exact + 1e-9) - exact);
  if (mode === 'up') return roundMoney(Math.ceil(exact - 1e-9) - exact);
  return 0;
}

/** The round-off direction a saved document used, read back from its stored round-off. */
export const roundOffModeOf = (roundOff) => (roundOff < 0 ? 'down' : roundOff > 0 ? 'up' : 'none');

export const sumMoney =(values) => roundMoney(values.reduce((sum, v) => sum + (Number(v) || 0), 0));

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
