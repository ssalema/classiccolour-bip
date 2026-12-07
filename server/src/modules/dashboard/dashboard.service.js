import { Bill } from '../../models/Bill.js';
import { Customer } from '../../models/Customer.js';
import { Payment } from '../../models/Payment.js';
import { Purchase } from '../../models/Purchase.js';
import { Company } from '../../models/Company.js';
import { Product } from '../../models/Product.js';
import { SupplierPayment } from '../../models/SupplierPayment.js';
import { env } from '../../config/env.js';
import { PAYMENT_KIND, PAYMENT_MODES, STOCK_LEVEL } from '../../constants/index.js';
import { roundMoney } from '../../utils/money.js';
import { dateRange } from '../../utils/query.js';
import { monthRange, todayRange, zonedMidnight } from '../../utils/timezone.js';
import { cached, TAGS } from '../../services/cache.js';
import { lowStockProducts } from '../products/product.service.js';

const TZ = env.APP_TIMEZONE;
// Live bills: binned ones are already settled and never count. Purchases have no bin.
const LIVE_BILLS = { deletedAt: null };
const ALL = {};
const r2 = (v) => roundMoney(v ?? 0);

const withDate = (base, from, to, field = 'date') => {
  const range = dateRange(from, to);
  return range ? { ...base, [field]: range } : { ...base };
};

/** Real money in from customers (cash/upi/card/bank). Internal transfers never count as collection. */
const REAL_IN = { mode: { $in: PAYMENT_MODES }, kind: { $in: [PAYMENT_KIND.BILL_PAYMENT, PAYMENT_KIND.ADVANCE_DEPOSIT] } };

const yearBounds = (year) => ({ from: zonedMidnight(year, 1, 1), to: new Date(zonedMidnight(year + 1, 1, 1).getTime() - 1) });

/** Fills 12 months from grouped rows keyed by month number. */
function twelveMonths(rows, fields) {
  const byMonth = new Map(rows.map((r) => [r._id, r]));
  return Array.from({ length: 12 }, (_, i) => {
    const row = byMonth.get(i + 1) ?? {};
    return { month: i + 1, ...Object.fromEntries(fields.map((f) => [f, r2(row[f])])) };
  });
}

// One-pass helpers

/** Expression: `$date` lies in [from, to] (either end may be open). */
function inRange({ from, to }) {
  const conds = [];
  if (from) conds.push({ $gte: ['$date', from] });
  if (to) conds.push({ $lte: ['$date', to] });
  if (!conds.length) return true;
  return conds.length === 1 ? conds[0] : { $and: conds };
}

/**
 * Matches `base` dated inside any of `ranges`, so period, month and today are read in one pass.
 * An open range means no date filter.
 */
function anyRange(base, ranges) {
  if (ranges.some((r) => !r.from && !r.to)) return { ...base };
  return { $or: ranges.map((r) => withDate(base, r.from, r.to)) };
}

const all = (...conds) => ({ $and: conds });
const sumIf = (cond, value) => ({ $sum: { $cond: [cond, value, 0] } });

// Billing

const BILL_STATUSES = ['paid', 'partial', 'unpaid'];

/** Period, today and month totals plus the period's status split, from one pass over the bills. */
async function billFigures(period, today, month) {
  const inP = inRange(period);
  const inT = inRange(today);
  const inM = inRange(month);
  const isStatus = (s) => all(inP, { $eq: ['$paymentStatus', s] });
  const [row = {}] = await Bill.aggregate([
    { $match: anyRange(LIVE_BILLS, [period, today, month]) },
    {
      $group: {
        _id: null,
        pSales: sumIf(inP, '$total'), pBills: sumIf(inP, 1), pDue: sumIf(inP, '$balanceDue'),
        tSales: sumIf(inT, '$total'), tBills: sumIf(inT, 1), tDue: sumIf(inT, '$balanceDue'),
        mSales: sumIf(inM, '$total'), mBills: sumIf(inM, 1), mDue: sumIf(inM, '$balanceDue'),
        ...Object.fromEntries(BILL_STATUSES.flatMap((s) => [
          [`${s}Count`, sumIf(isStatus(s), 1)],
          [`${s}Amount`, sumIf(isStatus(s), '$total')],
          [`${s}Due`, sumIf(isStatus(s), '$balanceDue')],
        ])),
      },
    },
  ]);
  const totals = (p) => ({ sales: r2(row[`${p}Sales`]), bills: row[`${p}Bills`] ?? 0, due: r2(row[`${p}Due`]) });
  return {
    period: totals('p'),
    today: totals('t'),
    month: totals('m'),
    status: Object.fromEntries(BILL_STATUSES.map((s) => [s, { count: row[`${s}Count`] ?? 0, amount: r2(row[`${s}Amount`]), due: r2(row[`${s}Due`]) }])),
  };
}

/** Collected (period and today), refunds and the payment-mode split, from one pass over the ledger. */
async function paymentFigures(period, today) {
  const isIn = { $in: ['$kind', REAL_IN.kind.$in] };
  const inPeriod = all(inRange(period), isIn);
  const rows = await Payment.aggregate([
    { $match: anyRange({ mode: REAL_IN.mode, kind: { $in: [...REAL_IN.kind.$in, PAYMENT_KIND.ADVANCE_REFUND] } }, [period, today]) },
    {
      $group: {
        _id: '$mode',
        amount: sumIf(inPeriod, '$amount'),
        count: sumIf(inPeriod, 1),
        today: sumIf(all(inRange(today), isIn), '$amount'),
        refunded: sumIf(all(inRange(period), { $eq: ['$kind', PAYMENT_KIND.ADVANCE_REFUND] }), '$amount'),
      },
    },
  ]);
  const total = (field) => r2(rows.reduce((t, r) => t + r[field], 0));
  return {
    collected: total('amount'),
    collectedToday: total('today'),
    refunded: total('refunded'),
    modes: PAYMENT_MODES.map((m) => {
      const row = rows.find((x) => x._id === m);
      return { mode: m, amount: r2(row?.amount), count: row?.count ?? 0 };
    }),
  };
}

const TOP_DUE = 5;

/** Current customer balances, straight from the running totals on each customer. */
async function currentBalances() {
  const [[row], topDue] = await Promise.all([
    Customer.aggregate([
      {
        $group: {
          _id: null,
          outstanding: { $sum: '$stats.outstanding' },
          advance: { $sum: '$advanceBalance' },
          customers: { $sum: 1 },
          withDue: { $sum: { $cond: [{ $gt: ['$stats.outstanding', 0] }, 1, 0] } },
          withAdvance: { $sum: { $cond: [{ $gt: ['$advanceBalance', 0] }, 1, 0] } },
        },
      },
    ]),
    Customer.find({ 'stats.outstanding': { $gt: 0 } }).sort({ 'stats.outstanding': -1, _id: -1 }).limit(TOP_DUE).select('name phone stats.outstanding advanceBalance').lean(),
  ]);
  return { totals: row ?? {}, topDue };
}

/**
 * Customer balances as they stood at `at`, rebuilt from bills and the payment ledger.
 * A bill edited after `at` counts at its current total (old totals are not kept).
 */
async function balancesAsOf(at) {
  const [billed, ledger, customers] = await Promise.all([
    Bill.aggregate([
      { $match: { date: { $lte: at }, $or: [{ deletedAt: null }, { deletedAt: { $gt: at } }] } },
      { $group: { _id: '$customer', total: { $sum: '$total' } } },
    ]),
    Payment.aggregate([
      { $match: { date: { $lte: at } } },
      {
        $group: {
          _id: '$customer',
          settled: { $sum: { $cond: [{ $in: ['$kind', [PAYMENT_KIND.BILL_PAYMENT, PAYMENT_KIND.ADVANCE_APPLIED]] }, '$amount', 0] } },
          advance: {
            $sum: {
              $switch: {
                branches: [
                  { case: { $eq: ['$kind', PAYMENT_KIND.ADVANCE_DEPOSIT] }, then: '$amount' },
                  { case: { $in: ['$kind', [PAYMENT_KIND.ADVANCE_APPLIED, PAYMENT_KIND.ADVANCE_REFUND]] }, then: { $multiply: ['$amount', -1] } },
                ],
                default: 0,
              },
            },
          },
        },
      },
    ]),
    Customer.countDocuments(),
  ]);

  const byCustomer = new Map();
  const entry = (id) => {
    const key = String(id);
    if (!byCustomer.has(key)) byCustomer.set(key, { total: 0, settled: 0, advance: 0 });
    return byCustomer.get(key);
  };
  for (const b of billed) entry(b._id).total += b.total;
  for (const p of ledger) Object.assign(entry(p._id), { settled: p.settled, advance: p.advance });

  const totals = { outstanding: 0, advance: 0, customers, withDue: 0, withAdvance: 0 };
  const owing = [];
  for (const [id, c] of byCustomer) {
    const due = r2(c.total - c.settled);
    const advance = r2(c.advance);
    if (due > 0) { totals.outstanding += due; totals.withDue += 1; owing.push({ id, due, advance }); }
    if (advance > 0) { totals.advance += advance; totals.withAdvance += 1; }
  }

  // Same shape as the live list: name, phone, stats.outstanding and advanceBalance as of `at`.
  owing.sort((a, b) => b.due - a.due || (a.id < b.id ? 1 : -1));
  const top = owing.slice(0, TOP_DUE);
  const info = new Map((await Customer.find({ _id: { $in: top.map((t) => t.id) } }).select('name phone').lean()).map((c) => [String(c._id), c]));
  const topDue = top
    .filter((t) => info.has(t.id))
    .map((t) => ({ ...info.get(t.id), stats: { outstanding: t.due }, advanceBalance: t.advance }));
  return { totals, topDue };
}

export function billingDashboard({ from, to }) {
  return cached(`dash:billing:${from?.toISOString()}:${to?.toISOString()}`, async () => {
    const today = todayRange();
    const month = monthRange();
    const billMatch = withDate(LIVE_BILLS, from, to);

    const [bills, money, balances, topProducts, recentBills, lowStock] =
      await Promise.all([
        billFigures({ from, to }, today, month),
        paymentFigures({ from, to }, today),
        // A period that has already ended shows balances as they stood at its end.
        to && to < new Date() ? balancesAsOf(to) : currentBalances(),
        Bill.aggregate([
          { $match: billMatch },
          { $unwind: '$items' },
          {
            $group: {
              _id: { $ifNull: ['$items.product', { $toLower: '$items.description' }] },
              name: { $first: '$items.description' },
              product: { $first: '$items.product' },
              unit: { $first: '$items.unit' },
              qty: { $sum: '$items.qty' },
              amount: { $sum: '$items.amount' },
              bills: { $sum: 1 },
            },
          },
          { $sort: { amount: -1 } },
          { $limit: 6 },
        ]),
        Bill.find(LIVE_BILLS).sort({ date: -1, _id: -1 }).limit(6).select('billNo date customerName total balanceDue paymentStatus').lean(),
        lowStockProducts(8),
      ]);

    // Product rows show the product's current name; free-text rows keep their description.
    const productIds = topProducts.filter((p) => p.product).map((p) => p.product);
    const names = new Map((await Product.find({ _id: { $in: productIds } }).select('name').lean()).map((p) => [String(p._id), p.name]));

    const { totals: bal, topDue } = balances;
    const { period, status } = bills;

    return {
      period: { ...period, collected: money.collected, refunded: money.refunded, averageBill: period.bills ? r2(period.sales / period.bills) : 0 },
      today: { ...bills.today, collected: money.collectedToday },
      month: bills.month,
      balances: {
        outstanding: r2(bal.outstanding),
        advance: r2(bal.advance),
        customers: bal.customers ?? 0,
        customersWithDue: bal.withDue ?? 0,
        customersWithAdvance: bal.withAdvance ?? 0,
      },
      status,
      paymentModes: money.modes,
      topProducts: topProducts.map((p) => ({
        product: p.product ?? null,
        name: (p.product && names.get(String(p.product))) || p.name,
        unit: p.unit,
        qty: Math.round(p.qty * 1000) / 1000,
        amount: r2(p.amount),
        bills: p.bills,
      })),
      recentBills,
      topDue,
      lowStock,
    };
  }, [TAGS.SALES, TAGS.STOCK]);
}

export function billingMonthly(year) {
  return cached(`dash:billing:monthly:${year}`, async () => {
    const { from, to } = yearBounds(year);
    const month = { $month: { date: '$date', timezone: TZ } };
    const [bills, money] = await Promise.all([
      Bill.aggregate([
        { $match: withDate(LIVE_BILLS, from, to) },
        { $group: { _id: month, sales: { $sum: '$total' }, bills: { $sum: 1 }, due: { $sum: '$balanceDue' } } },
      ]),
      Payment.aggregate([{ $match: withDate(REAL_IN, from, to) }, { $group: { _id: month, collected: { $sum: '$amount' } } }]),
    ]);
    const moneyBy = new Map(money.map((m) => [m._id, m.collected]));
    const rows = twelveMonths(bills, ['sales', 'due']).map((row) => ({
      ...row,
      bills: bills.find((b) => b._id === row.month)?.bills ?? 0,
      collected: r2(moneyBy.get(row.month)),
    }));
    const totals = rows.reduce((t, r) => ({ sales: t.sales + r.sales, bills: t.bills + r.bills, collected: t.collected + r.collected, due: t.due + r.due }), { sales: 0, bills: 0, collected: 0, due: 0 });
    return { year, months: rows, totals: { ...totals, sales: r2(totals.sales), collected: r2(totals.collected), due: r2(totals.due) } };
  }, [TAGS.SALES]);
}

export function billingYearly() {
  return cached('dash:billing:yearly', async () => {
    const year = { $year: { date: '$date', timezone: TZ } };
    const [bills, money] = await Promise.all([
      Bill.aggregate([{ $match: LIVE_BILLS }, { $group: { _id: year, sales: { $sum: '$total' }, bills: { $sum: 1 }, due: { $sum: '$balanceDue' } } }, { $sort: { _id: 1 } }]),
      Payment.aggregate([{ $match: REAL_IN }, { $group: { _id: year, collected: { $sum: '$amount' } } }]),
    ]);
    const moneyBy = new Map(money.map((m) => [m._id, m.collected]));
    return bills.map((b) => ({ year: b._id, sales: r2(b.sales), bills: b.bills, due: r2(b.due), collected: r2(moneyBy.get(b._id)) }));
  }, [TAGS.SALES]);
}

// Purchase

export function purchaseDashboard({ from, to }) {
  return cached(`dash:purchase:${from?.toISOString()}:${to?.toISOString()}`, async () => {
    const month = monthRange();
    const match = withDate(ALL, from, to);
    const paidMatch = withDate({ voidedAt: null }, from, to);

    const inP = inRange({ from, to });
    const inM = inRange(month);

    const [[totals = {}], paid, suppliers, byCompany, products, recent, pending, stock, lowStock] = await Promise.all([
      // Period and this month in one pass.
      Purchase.aggregate([
        { $match: anyRange(ALL, [{ from, to }, month]) },
        {
          $group: {
            _id: null,
            amount: sumIf(inP, '$total'), count: sumIf(inP, 1), due: sumIf(inP, '$balanceDue'),
            monthAmount: sumIf(inM, '$total'), monthCount: sumIf(inM, 1),
          },
        },
      ]),
      SupplierPayment.aggregate([
        { $match: paidMatch },
        { $group: { _id: '$mode', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
      ]),
      Company.aggregate([
        {
          $group: {
            _id: null,
            outstanding: { $sum: '$stats.outstanding' },
            companies: { $sum: 1 },
            withDue: { $sum: { $cond: [{ $gt: ['$stats.outstanding', 0] }, 1, 0] } },
          },
        },
      ]),
      Purchase.aggregate([
        { $match: match },
        { $group: { _id: '$company', name: { $last: '$companyName' }, amount: { $sum: '$total' }, due: { $sum: '$balanceDue' }, count: { $sum: 1 } } },
        { $sort: { amount: -1 } },
        { $limit: 8 },
      ]),
      Purchase.aggregate([
        { $match: match },
        { $unwind: '$items' },
        { $group: { _id: '$items.product', name: { $last: '$items.productName' }, unit: { $first: '$items.unit' }, qty: { $sum: '$items.qty' }, amount: { $sum: '$items.amount' }, lastRate: { $last: '$items.rate' } } },
        { $sort: { amount: -1 } },
        { $limit: 6 },
      ]),
      Purchase.find(ALL).sort({ date: -1, _id: -1 }).limit(6).select('purchaseNo invoiceNo date companyName total balanceDue paymentStatus').lean(),
      Company.find({ 'stats.outstanding': { $gt: 0 } }).sort({ 'stats.outstanding': -1, _id: -1 }).limit(6).select('name stats.outstanding lastPurchaseAt').lean(),
      Product.aggregate([
        { $match: { isActive: true } },
        {
          $group: {
            _id: null,
            value: { $sum: { $multiply: [{ $max: ['$stock', 0] }, '$purchasePrice'] } },
            products: { $sum: 1 },
            low: { $sum: { $cond: [{ $eq: ['$stockLevel', STOCK_LEVEL.LOW] }, 1, 0] } },
            out: { $sum: { $cond: [{ $eq: ['$stockLevel', STOCK_LEVEL.OUT] }, 1, 0] } },
          },
        },
      ]),
      lowStockProducts(8),
    ]);

    const s = suppliers[0] ?? {};
    const st = stock[0] ?? {};
    return {
      period: { amount: r2(totals.amount), count: totals.count ?? 0, due: r2(totals.due), paid: r2(paid.reduce((t, x) => t + x.amount, 0)) },
      month: { amount: r2(totals.monthAmount), count: totals.monthCount ?? 0 },
      suppliers: { outstanding: r2(s.outstanding), companies: s.companies ?? 0, withDue: s.withDue ?? 0 },
      stock: { value: r2(st.value), products: st.products ?? 0, low: st.low ?? 0, out: st.out ?? 0 },
      paymentModes: PAYMENT_MODES.map((m) => {
        const row = paid.find((x) => x._id === m);
        return { mode: m, amount: r2(row?.amount), count: row?.count ?? 0 };
      }),
      byCompany: byCompany.map((c) => ({ company: c._id, name: c.name, amount: r2(c.amount), due: r2(c.due), count: c.count })),
      topProducts: products.map((x) => ({ product: x._id, name: x.name, unit: x.unit, qty: Math.round(x.qty * 1000) / 1000, amount: r2(x.amount), lastRate: x.lastRate })),
      recentPurchases: recent,
      pendingSuppliers: pending,
      lowStock,
    };
  }, [TAGS.PURCHASES, TAGS.STOCK]);
}

export function purchaseMonthly(year) {
  return cached(`dash:purchase:monthly:${year}`, async () => {
    const { from, to } = yearBounds(year);
    const month = { $month: { date: '$date', timezone: TZ } };
    const [rows, paid] = await Promise.all([
      Purchase.aggregate([
        { $match: withDate(ALL, from, to) },
        { $group: { _id: month, amount: { $sum: '$total' }, count: { $sum: 1 }, due: { $sum: '$balanceDue' } } },
      ]),
      SupplierPayment.aggregate([{ $match: withDate({ voidedAt: null }, from, to) }, { $group: { _id: month, paid: { $sum: '$amount' } } }]),
    ]);
    const paidBy = new Map(paid.map((x) => [x._id, x.paid]));
    const months = twelveMonths(rows, ['amount', 'due']).map((row) => ({
      ...row,
      count: rows.find((x) => x._id === row.month)?.count ?? 0,
      paid: r2(paidBy.get(row.month)),
    }));
    const totals = months.reduce((t, m) => ({ amount: t.amount + m.amount, count: t.count + m.count, paid: t.paid + m.paid, due: t.due + m.due }), { amount: 0, count: 0, paid: 0, due: 0 });
    return { year, months, totals: { ...totals, amount: r2(totals.amount), paid: r2(totals.paid), due: r2(totals.due) } };
  }, [TAGS.PURCHASES]);
}

export function purchaseYearly() {
  return cached('dash:purchase:yearly', async () => {
    const year = { $year: { date: '$date', timezone: TZ } };
    const [rows, paid] = await Promise.all([
      Purchase.aggregate([{ $match: ALL }, { $group: { _id: year, amount: { $sum: '$total' }, count: { $sum: 1 }, due: { $sum: '$balanceDue' } } }, { $sort: { _id: 1 } }]),
      SupplierPayment.aggregate([{ $match: { voidedAt: null } }, { $group: { _id: year, paid: { $sum: '$amount' } } }]),
    ]);
    const paidBy = new Map(paid.map((x) => [x._id, x.paid]));
    return rows.map((x) => ({ year: x._id, amount: r2(x.amount), count: x.count, due: r2(x.due), paid: r2(paidBy.get(x._id)) }));
  }, [TAGS.PURCHASES]);
}
