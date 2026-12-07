import { Bill } from '../models/Bill.js';
import { Purchase } from '../models/Purchase.js';
import { logger } from '../config/logger.js';
import { purchaseWords } from '../modules/purchases/purchase.service.js';

const BATCH = 500;

/** Bills saved before `seq` existed: take it from the number's last part ("CC/26-27/0012" -> 12). */
async function backfillBillSeq() {
  // Native driver: seq is immutable in the schema, which Mongoose would strip from an update.
  const { modifiedCount } = await Bill.collection.updateMany(
    { seq: null },
    [
      {
        $set: {
          // -1 marks a number with no digits at the end, so it is not picked up again.
          seq: { $convert: { input: { $arrayElemAt: [{ $split: ['$billNo', '/'] }, -1] }, to: 'int', onError: -1, onNull: -1 } },
        },
      },
    ],
  );
  return modifiedCount;
}

/** Purchases saved before `searchWords` existed. */
async function backfillPurchaseWords() {
  let done = 0;
  for (;;) {
    const rows = await Purchase.find({ searchWords: null }).select('companyName invoiceNo items.productName').limit(BATCH).lean();
    if (!rows.length) return done;
    await Purchase.bulkWrite(
      rows.map((p) => ({ updateOne: { filter: { _id: p._id }, update: { $set: { searchWords: purchaseWords(p) } }, timestamps: false } })),
    );
    done += rows.length;
  }
}

/** Fills search fields missing on older documents, in the background so start-up never waits. */
export function backfillSearchFields() {
  Promise.all([backfillBillSeq(), backfillPurchaseWords()])
    .then(([bills, purchases]) => {
      if (bills || purchases) logger.info('Search fields backfilled', { bills, purchases });
    })
    .catch((err) => logger.error('Search field backfill failed', { error: err.message }));
}
