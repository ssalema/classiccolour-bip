/**
 * Sample recycle-bin data, for development and demos only.
 *
 *   NODE_ENV=development npm run seed:bin          Moves a few existing sample bills to the recycle bin.
 *
 * Bills go through the same delete service the API uses (payments kept as the customer's advance),
 * so balances stay consistent. Deletion times are then spread
 * over the last few weeks so the "time left" column shows a range, always inside the retention window.
 */
import { pathToFileURL } from 'node:url';
import { env } from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { User } from '../models/User.js';
import { Bill } from '../models/Bill.js';
import { BILL_RETENTION_DAYS, PAYMENT_STATUS } from '../constants/index.js';
import { deleteBillSchema } from '../modules/bills/bill.validation.js';
import * as bills from '../modules/bills/bill.service.js';

const DAY = 24 * 60 * 60 * 1000;
// Days since deletion, one per binned bill; the last few land in the "less than 3 days left" warning.
const DELETED_DAYS_AGO = [0.1, 1, 3, 6, 11, 17, 22, 27.5, 28.6];

/** Bins up to `count` live sample bills as `ctx`: a mix of paid, partial and unpaid. */
export async function binSampleBills(ctx, count = DELETED_DAYS_AGO.length) {
  const live = { deletedAt: null };
  const pickFrom = (filter, n) => Bill.find({ ...live, ...filter }).sort({ date: 1, _id: 1 }).limit(n).select('_id').lean();
  const third = Math.floor(count / 3);
  const candidates = [
    ...(await pickFrom({ paymentStatus: PAYMENT_STATUS.PAID }, count - 2 * third)),
    ...(await pickFrom({ paymentStatus: PAYMENT_STATUS.PARTIAL }, third)),
    ...(await pickFrom({ paymentStatus: PAYMENT_STATUS.UNPAID }, third)),
  ].slice(0, count);

  const binned = [];
  for (const [i, { _id }] of candidates.entries()) {
    const body = deleteBillSchema.parse({ refundTo: 'advance' });
    const bill = await bills.deleteBill(String(_id), body, ctx);
    const daysAgo = Math.min(DELETED_DAYS_AGO[i % DELETED_DAYS_AGO.length], BILL_RETENTION_DAYS - 1);
    const at = new Date(Date.now() - daysAgo * DAY);
    await Bill.updateOne(
      { _id },
      { $set: { deletedAt: at, 'history.$[h].at': at } },
      { arrayFilters: [{ 'h.action': 'delete' }], timestamps: false },
    );
    binned.push(bill.billNo);
  }
  return binned;
}

async function main() {
  if (!['development', 'test'].includes(env.NODE_ENV)) {
    throw new Error('Refusing to run: set NODE_ENV=development. Sample data must never reach a real database.');
  }
  await connectDatabase();
  const owner = await User.findOne({ isActive: true }).sort({ createdAt: 1 }).lean();
  if (!owner) throw new Error('No active user. Create one with "npm run admin:create" first.');
  const ctx = { user: { id: owner._id, username: owner.username, name: owner.fullName || owner.username }, ip: 'seed' };

  const binned = await binSampleBills(ctx);
  if (!binned.length) console.log('No bills to move. Seed sample data first with "npm run seed".');
  else console.log(`✅ Moved ${binned.length} bills to the recycle bin: ${binned.join(', ')}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .catch((err) => {
      console.error(`❌ ${err.message}`);
      if (!err.message?.startsWith('Refusing')) console.error(err.stack);
      process.exitCode = 1;
    })
    .finally(disconnectDatabase);
}
