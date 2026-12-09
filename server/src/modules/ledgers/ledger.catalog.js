import { PAYMENT_MODES } from '../../constants/index.js';

/** Bank/UPI ledger covers every non-cash way money moves. */
export const BANK_MODES = Object.freeze(['upi', 'card', 'bank']);

export const MODE_LABELS = Object.freeze({
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  bank: 'Bank transfer',
  advance: 'Advance',
  adjustment: 'Adjustment',
});

const MONEY_COLUMNS = { debit: 'Debit', credit: 'Credit', balance: 'Balance' };

/**
 * Every ledger the panel can generate. Reports are computed from the transaction collections on
 * each request (nothing is copied into a separate ledger table), so they always match the books.
 *
 * - party:   what can be picked (customer | company | product | null), or 'partyType' for outstanding
 * - opening: 'all' = balance brought forward from all earlier entries; 'fy' = from the start of the
 *            financial year only (nominal accounts such as sales and purchases reset every year)
 * - modes:   payment modes the report can be narrowed to
 * - types:   transaction types, in display order
 */
export const LEDGERS = Object.freeze({
  customer: {
    label: 'Customer Ledger',
    description: 'Opening balance, bills, payments, advances, refunds and what each customer owes.',
    party: 'customer',
    unit: 'money',
    opening: 'all',
    modes: PAYMENT_MODES,
    cancellable: true,
    adjustments: true,
    columns: MONEY_COLUMNS,
    types: {
      opening: 'Opening balance',
      bill: 'Bill',
      bill_edit: 'Bill edited',
      bill_cancel: 'Bill cancelled',
      bill_restore: 'Bill restored',
      payment: 'Payment received',
      advance: 'Advance deposit',
      adjustment: 'Advance adjusted',
      refund: 'Refund paid',
    },
  },
  supplier: {
    label: 'Supplier Ledger',
    description: 'Purchase invoices, payments made and the amount pending to each supplier.',
    party: 'company',
    unit: 'money',
    opening: 'all',
    modes: PAYMENT_MODES,
    cancellable: true,
    columns: MONEY_COLUMNS,
    types: {
      purchase: 'Purchase invoice',
      purchase_edit: 'Invoice edited',
      payment: 'Payment made',
      payment_void: 'Payment voided',
    },
  },
  cash: {
    label: 'Cash Ledger',
    description: 'Cash received from customers and cash paid to suppliers or refunded.',
    party: null,
    unit: 'money',
    opening: 'all',
    modes: [],
    cancellable: true,
    columns: { debit: 'Received', credit: 'Paid', balance: 'Balance' },
    types: {
      payment: 'Customer payment',
      advance: 'Advance deposit',
      refund: 'Refund to customer',
      supplier_payment: 'Supplier payment',
      payment_void: 'Supplier payment voided',
    },
  },
  bank: {
    label: 'Bank / UPI Ledger',
    description: 'Money received and paid through UPI, card and bank transfer.',
    party: null,
    unit: 'money',
    opening: 'all',
    modes: BANK_MODES,
    cancellable: true,
    columns: { debit: 'Received', credit: 'Paid', balance: 'Balance' },
    types: {
      payment: 'Customer payment',
      advance: 'Advance deposit',
      refund: 'Refund to customer',
      supplier_payment: 'Supplier payment',
      payment_void: 'Supplier payment voided',
    },
  },
  sales: {
    label: 'Sales Ledger',
    description: 'Every sale bill with edits and cancellations, for one customer or all.',
    party: 'customer',
    unit: 'money',
    opening: 'fy',
    modes: [],
    cancellable: true,
    columns: MONEY_COLUMNS,
    types: {
      bill: 'Sale bill',
      bill_edit: 'Bill edited',
      bill_cancel: 'Bill cancelled',
      bill_restore: 'Bill restored',
    },
  },
  purchase: {
    label: 'Purchase Ledger',
    description: 'Every purchase invoice with edits, for one supplier or all.',
    party: 'company',
    unit: 'money',
    opening: 'fy',
    modes: [],
    columns: MONEY_COLUMNS,
    types: {
      purchase: 'Purchase invoice',
      purchase_edit: 'Invoice edited',
    },
  },
  stock: {
    label: 'Stock Ledger',
    description: 'Opening stock, purchases, sales, bill edits, cancellations and manual adjustments with running quantity.',
    party: 'product',
    unit: 'qty',
    opening: 'all',
    modes: [],
    columns: { debit: 'In', credit: 'Out', balance: 'Balance qty' },
    types: {
      opening: 'Opening stock',
      purchase: 'Purchase',
      purchase_edit: 'Purchase edited',
      purchase_delete: 'Purchase cancelled',
      sale: 'Sale',
      sale_edit: 'Bill edited',
      adjustment: 'Manual adjustment',
    },
  },
  outstanding: {
    label: 'Pending Ledger',
    description: 'Unpaid bills or purchase invoices with what is pending and how old it is.',
    party: 'partyType',
    unit: 'money',
    opening: 'none',
    modes: [],
    columns: { debit: 'Amount', credit: 'Settled', balance: 'Pending' },
    types: {
      opening: 'Opening balance',
      bill: 'Bill',
      purchase: 'Purchase invoice',
    },
  },
  advance: {
    label: 'Advance Ledger',
    description: 'Advance deposits, adjustments against bills, returns and refunds per customer.',
    party: 'customer',
    unit: 'money',
    opening: 'all',
    modes: PAYMENT_MODES,
    adjustments: false,
    columns: MONEY_COLUMNS,
    types: {
      advance: 'Advance deposit',
      transfer: 'Credited to advance',
      adjustment: 'Advance adjusted',
      returned: 'Advance returned',
      refund: 'Advance refunded',
    },
  },
});

export const LEDGER_TYPES = Object.freeze(Object.keys(LEDGERS));

/** Every transaction type code used by any ledger (for validation). */
export const TXN_TYPES = Object.freeze([...new Set(Object.values(LEDGERS).flatMap((l) => Object.keys(l.types)))]);

/** Public catalog for the panel: labels, filters and column names, so screens and exports agree. */
export const ledgerCatalog = () =>
  LEDGER_TYPES.map((key) => {
    const l = LEDGERS[key];
    return {
      key,
      label: l.label,
      description: l.description,
      party: l.party,
      unit: l.unit,
      opening: l.opening,
      modes: l.modes.map((m) => ({ value: m, label: MODE_LABELS[m] })),
      cancellable: Boolean(l.cancellable),
      adjustments: Boolean(l.adjustments),
      columns: l.columns,
      types: Object.entries(l.types).map(([value, label]) => ({ value, label })),
    };
  });
