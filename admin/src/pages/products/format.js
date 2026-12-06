/** Quantity with up to 3 decimals (litres / kilograms), e.g. "12.5" or "1,164". */
export const formatQty = (value) => (Number(value) || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
