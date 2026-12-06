import mongoose from 'mongoose';

/** Rate-limit hit counters, shared by every server instance. `_id` is the prefixed client key. */
const rateLimitSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    hits: { type: Number, default: 0 },
    resetAt: { type: Date, required: true },
  },
  { versionKey: false },
);

// TTL index: MongoDB removes windows that have ended.
rateLimitSchema.index({ resetAt: 1 }, { expireAfterSeconds: 0 });

export const RateLimit = mongoose.model('RateLimit', rateLimitSchema);
