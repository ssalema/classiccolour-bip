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
    // Login time of the session, carried through rotations to enforce the session cap.
    sessionStartedAt: { type: Date },
    // Times this revoked token was accepted in the rotation grace window (racing tabs).
    graceUses: { type: Number, default: 0 },
    // Issued to a grace replay. Such tokens never count as proof that the session is still live,
    // so two replays racing after a sign-out cannot vouch for each other.
    viaGrace: { type: Boolean, default: false },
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
