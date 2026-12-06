import mongoose from 'mongoose';

/** One document per login session. Only the token's SHA-256 hash is stored; tokens rotate on refresh. */
const refreshTokenSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    family: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    replacedBy: { type: String, default: null },
    // Login time of the session, carried through rotations to enforce SESSION_MAX_AGE.
    sessionStartedAt: { type: Date },
    // Times this revoked token was accepted in the rotation grace window (racing tabs).
    graceUses: { type: Number, default: 0 },
    userAgent: { type: String, maxlength: 300 },
    ip: { type: String, maxlength: 60 },
  },
  { timestamps: true },
);

// Every rotation leaves a revoked token behind, so the per-request session check
// ({ family, revokedAt: null, expiresAt }) must seek straight to the live one.
refreshTokenSchema.index({ family: 1, revokedAt: 1, expiresAt: 1 });
// TTL index: MongoDB removes expired sessions.
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshToken = mongoose.model('RefreshToken', refreshTokenSchema);
