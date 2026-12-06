import { RateLimit } from '../models/RateLimit.js';

/** MongoDB rate-limit store, so limits hold across instances and restarts. */
export class MongoRateLimitStore {
  localKeys = false;

  constructor(prefix) {
    this.prefix = `${prefix}:`;
  }

  init(options) {
    this.windowMs = options.windowMs;
  }

  async increment(key) {
    const id = this.prefix + key;
    const now = new Date();
    const freshReset = new Date(now.getTime() + this.windowMs);
    const active = { $gt: ['$resetAt', now] };
    // One atomic write: start a new window if the old one has ended, otherwise count the hit.
    const update = [
      {
        $set: {
          hits: { $cond: [active, { $add: ['$hits', 1] }, 1] },
          resetAt: { $cond: [active, '$resetAt', freshReset] },
        },
      },
    ];

    const run = () =>
      RateLimit.findOneAndUpdate({ _id: id }, update, { upsert: true, returnDocument: 'after', updatePipeline: true }).lean();
    let doc;
    try {
      doc = await run();
    } catch (err) {
      // Two first hits raced to insert the key; the loser retries as an update.
      if (err?.code !== 11000) throw err;
      doc = await run();
    }
    return { totalHits: doc.hits, resetTime: doc.resetAt };
  }

  async decrement(key) {
    await RateLimit.updateOne({ _id: this.prefix + key, resetAt: { $gt: new Date() } }, { $inc: { hits: -1 } });
  }

  async resetKey(key) {
    await RateLimit.deleteOne({ _id: this.prefix + key });
  }
}
