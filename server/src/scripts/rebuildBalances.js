/**
 * Usage: npm run db:rebuild [-- --fix]  (stop the app before using --fix)
 * Checks customer, company and stock totals against their source records; --fix writes them.
 */
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { Bill } from '../models/Bill.js';
import { Customer } from '../models/Customer.js';
import { Payment } from '../models/Payment.js';
import { Purchase } from '../models/Purchase.js';
import { Company } from '../models/Company.js';
import { Product, stockLevelOf } from '../models/Product.js';
import { StockMovement } from '../models/StockMovement.js';
import { PAYMENT_KIND } from '../constants/index.js';
import { roundMoney, roundQty } from '../utils/money.js';

const FIX = process.argv.includes('--fix');
const differs = (a, b, eps = 0.005) => Math.abs((a ?? 0) - (b ?? 0)) >= eps;

async function customers() {
  const [billRows, ledgerRows] = await Promise.all([
    Bill.aggregate([
      // Deleted bills were settled and count for nothing. A bill retained as a completed sale stays
      // billed and paid for what was settled, off the bill count, with nothing pending.
      { $match: { deletedAt: null } },
      { $addFields: { retained: { $ne: [{ $ifNull: ['$retainedAt', null] }, null] } } },
      {
        $group: {
          _id: '$customer',
          billCount: { $sum: { $cond: ['$retained', 0, 1] } },
          totalBilled: { $sum: { $cond: ['$retained', { $add: ['$paidAmount', '$advanceApplied'] }, '$total'] } },
          totalPaid: { $sum: { $add: ['$paidAmount', '$advanceApplied'] } },
          outstanding: { $sum: { $cond: ['$retained', 0, '$balanceDue'] } },
          lastBillAt: { $max: '$date' },
        },
      },
    ]),
    Payment.aggregate([
      {
        $group: {
          _id: '$customer',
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
          // Money and advance settled against the opening balance: the only ledger rows without a bill.
          openingSettled: {
            $sum: {
              $cond: [{ $and: [{ $eq: ['$bill', null] }, { $in: ['$kind', [PAYMENT_KIND.BILL_PAYMENT, PAYMENT_KIND.ADVANCE_APPLIED]] }] }, '$amount', 0],
            },
          },
        },
      },
    ]),
  ]);
  const bills = new Map(billRows.map((r) => [String(r._id), r]));
  const ledger = new Map(ledgerRows.map((r) => [String(r._id), r]));

  let wrong = 0;
  for await (const c of Customer.find().select('name advanceBalance openingBalance openingDue stats lastBillAt').lean().cursor()) {
    const b = bills.get(String(c._id)) ?? {};
    const l = ledger.get(String(c._id)) ?? {};
    const openingDue = roundMoney(Math.max(0, (c.openingBalance ?? 0) - (l.openingSettled ?? 0)));
    const want = {
      advanceBalance: roundMoney(l.advance ?? 0),
      openingDue,
      'stats.billCount': b.billCount ?? 0,
      'stats.totalBilled': roundMoney(b.totalBilled ?? 0),
      'stats.totalPaid': roundMoney(b.totalPaid ?? 0),
      'stats.outstanding': roundMoney((b.outstanding ?? 0) + openingDue),
    };
    const have = {
      advanceBalance: c.advanceBalance,
      openingDue: c.openingDue,
      'stats.billCount': c.stats?.billCount,
      'stats.totalBilled': c.stats?.totalBilled,
      'stats.totalPaid': c.stats?.totalPaid,
      'stats.outstanding': c.stats?.outstanding,
    };
    const bad = Object.keys(want).filter((k) => differs(have[k], want[k]));
    if (!bad.length) continue;
    wrong += 1;
    console.log(`  customer ${c.name}: ${bad.map((k) => `${k} ${have[k]} → ${want[k]}`).join(', ')}`);
    if (want.advanceBalance < 0) console.warn(`  ⚠️  ${c.name}: ledger gives a negative advance (${want.advanceBalance}). Check the ledger by hand.`);
    if (FIX) await Customer.updateOne({ _id: c._id }, { $set: { ...want, advanceBalance: Math.max(0, want.advanceBalance), lastBillAt: b.lastBillAt ?? null } });
  }
  return wrong;
}

async function companies() {
  const rows = await Purchase.aggregate([
    {
      $group: {
        _id: '$company',
        purchaseCount: { $sum: 1 },
        totalPurchased: { $sum: '$total' },
        totalPaid: { $sum: '$paidAmount' },
        outstanding: { $sum: '$balanceDue' },
        lastPurchaseAt: { $max: '$date' },
      },
    },
  ]);
  const byId = new Map(rows.map((r) => [String(r._id), r]));
  let wrong = 0;
  for await (const c of Company.find().select('name stats').lean().cursor()) {
    const r = byId.get(String(c._id)) ?? {};
    const want = {
      purchaseCount: r.purchaseCount ?? 0,
      totalPurchased: roundMoney(r.totalPurchased ?? 0),
      totalPaid: roundMoney(r.totalPaid ?? 0),
      outstanding: roundMoney(r.outstanding ?? 0),
    };
    const bad = Object.keys(want).filter((k) => differs(c.stats?.[k], want[k]));
    if (!bad.length) continue;
    wrong += 1;
    console.log(`  company ${c.name}: ${bad.map((k) => `${k} ${c.stats?.[k]} → ${want[k]}`).join(', ')}`);
    if (FIX) await Company.updateOne({ _id: c._id }, { $set: { stats: want, lastPurchaseAt: r.lastPurchaseAt ?? null } });
  }
  return wrong;
}

async function products() {
  const rows = await StockMovement.aggregate([{ $group: { _id: '$product', stock: { $sum: '$qty' } } }]);
  const byId = new Map(rows.map((r) => [String(r._id), roundQty(r.stock)]));
  let wrong = 0;
  for await (const p of Product.find().select('name stock lowStockThreshold').lean().cursor()) {
    const want = byId.get(String(p._id)) ?? 0;
    if (!differs(p.stock, want, 0.0005)) continue;
    wrong += 1;
    console.log(`  product ${p.name}: stock ${p.stock} → ${want}`);
    if (FIX) await Product.updateOne({ _id: p._id }, { $set: { stock: want, stockLevel: stockLevelOf(want, p.lowStockThreshold) } });
  }
  return wrong;
}

async function main() {
  await connectDatabase();
  console.log(FIX ? 'Rebuilding running totals…' : 'Checking running totals (read-only; add -- --fix to repair)…');
  const results = { customers: await customers(), companies: await companies(), products: await products() };
  const total = Object.values(results).reduce((a, b) => a + b, 0);
  console.log(
    total
      ? `${FIX ? '✅ Fixed' : '⚠️  Found'} ${results.customers} customer(s), ${results.companies} company(ies), ${results.products} product(s) out of step.`
      : '✅ Every running total matches its records.',
  );
}

main()
  .catch((err) => {
    console.error('Rebuild failed:', err);
    process.exitCode = 1;
  })
  .finally(disconnectDatabase);
