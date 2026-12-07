import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { User } from '../../models/User.js';
import { RefreshToken } from '../../models/RefreshToken.js';
import { ApiError } from '../../utils/ApiError.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { assertStorageEnabled, destroyImage, uploadImage } from '../../utils/cloudinaryAssets.js';
import { hashToken, signAccessToken, signRefreshToken, verifyRefreshToken } from '../../utils/tokens.js';
import { invalidateAuthCache } from '../../middlewares/auth.js';

/** A refresh token reused within this window (parallel tabs, lost response) is not treated as theft. */
const ROTATION_GRACE_MS = 2 * 60 * 1000;
/**
 * On a flaky connection the refreshed cookie can be lost. Until this long after rotation, a replay
 * is accepted if no newer token of the session has been used since (the browser never got it).
 */
const LOST_RESPONSE_GRACE_MS = 30 * 60 * 1000;
/** More replays than this is not tabs racing or a flaky link: treat it as theft. */
const MAX_GRACE_USES = 10;

// Dummy hash keeps login timing constant when the user does not exist.
const dummyHash = bcrypt.hash(crypto.randomUUID(), env.bcryptSaltRounds);

const clientUserAgent = (meta) => meta.userAgent?.slice(0, 300) ?? '';
const clientIp = (meta) => meta.ip?.slice(0, 60) ?? '';

function saveSession(user, meta, family, refreshToken, startedAt, { viaGrace = false } = {}) {
  return RefreshToken.create({
    viaGrace,
    user: user._id,
    tokenHash: hashToken(refreshToken),
    family,
    sessionStartedAt: startedAt,
    // Rotation never extends a session past the session cap.
    expiresAt: new Date(Math.min(Date.now() + env.refreshTokenMs, startedAt.getTime() + env.sessionMaxAgeMs)),
    userAgent: clientUserAgent(meta),
    ip: clientIp(meta),
  });
}

async function createSession(user, meta, family = crypto.randomUUID()) {
  const refreshToken = signRefreshToken(user._id, family);
  await saveSession(user, meta, family, refreshToken, new Date());
  return { refreshToken, family };
}

export async function login({ email, password }, meta) {
  // No "@" means a legacy username, accepted only for accounts with no email yet.
  const query = email.includes('@') ? { email } : { username: email, email: { $in: [null, ''] } };
  const user = await User.findOne(query).select('+password');
  const valid = user ? await user.comparePassword(password) : await bcrypt.compare(password, await dummyHash);

  if (!user || !valid) {
    // Never log the submitted email: users often type their password into that field.
    logger.warn('Failed login attempt', { knownAccount: Boolean(user), ip: meta.ip });
    throw ApiError.unauthorized('Invalid email or password');
  }
  // Checked only after the password, so a deactivated account can't be discovered by guessing.
  if (!user.isActive) throw ApiError.unauthorized('This account has been deactivated. Contact the owner.');

  user.lastLoginAt = new Date();
  user.lastSeenAt = user.lastLoginAt;
  const [, { refreshToken, family }] = await Promise.all([user.save({ validateModifiedOnly: true }), createSession(user, meta)]);

  // A password change that finished during this login signed out every session except, possibly, this one.
  const latest = await User.findById(user._id).select('passwordChangedAt').lean();
  if (latest?.passwordChangedAt?.getTime() !== user.passwordChangedAt?.getTime()) {
    await RefreshToken.updateMany({ family, revokedAt: null }, { revokedAt: new Date() });
    throw ApiError.unauthorized('Invalid email or password');
  }
  return { user: user.toJSON(), accessToken: signAccessToken(user, family), refreshToken };
}

/**
 * Grace replays must come from the same browser; a stolen copy used elsewhere trips reuse detection.
 * IP is not compared: it changes when a phone switches Wi-Fi/mobile data, exactly when responses get lost.
 */
async function sameClientAsRotation(stored, meta) {
  const successor = await RefreshToken.findOne({ tokenHash: stored.replacedBy }).select('userAgent').lean();
  return Boolean(successor) && (successor.userAgent ?? '') === clientUserAgent(meta);
}

/** Whether a newer token of this session was used (rotated) after `stored` was: proof the browser got it. */
const usedSinceRotation = (stored) =>
  RefreshToken.exists({ family: stored.family, _id: { $ne: stored._id }, revokedAt: { $gt: stored.revokedAt }, replacedBy: { $ne: null } });

/** Atomically counts one grace use; false once the token has used up its allowance. */
async function claimGraceUse(stored) {
  const { modifiedCount } = await RefreshToken.updateOne(
    { _id: stored._id, graceUses: { $not: { $gte: MAX_GRACE_USES } } },
    { $inc: { graceUses: 1 } },
  );
  return modifiedCount === 1;
}

export async function refresh(rawToken, meta) {
  if (!rawToken) throw ApiError.unauthorized('No active session');

  let payload;
  try {
    payload = verifyRefreshToken(rawToken);
  } catch {
    throw ApiError.unauthorized('Session expired. Please sign in again');
  }

  const [found, user] = await Promise.all([
    RefreshToken.findOne({ tokenHash: hashToken(rawToken) }),
    User.findById(payload.sub),
  ]);
  let stored = found;
  let lostRace = false;
  // Sessions created before sessionStartedAt existed are capped from their latest rotation.
  const startedAt = stored?.sessionStartedAt ?? stored?.createdAt;
  if (!stored || stored.expiresAt < new Date() || Date.now() - startedAt.getTime() >= env.sessionMaxAgeMs) {
    throw ApiError.unauthorized('Session expired. Please sign in again');
  }
  if (!user) throw ApiError.unauthorized('Account no longer exists');
  if (!user.isActive) {
    await RefreshToken.updateMany({ family: stored.family, revokedAt: null }, { revokedAt: new Date() });
    throw ApiError.unauthorized('This account has been deactivated. Contact the owner.');
  }

  if (!stored.revokedAt) {
    const rotated = await rotate(stored, user, meta, startedAt);
    if (rotated) return rotated;
    // Another request rotated or revoked this token first.
    stored = await RefreshToken.findById(stored._id);
    // Revoked by a sign-out or password change, not a rotation: the session is over.
    if (!stored?.replacedBy) throw ApiError.unauthorized('Session is no longer valid. Please sign in again');
    lostRace = true;
  }

  // A request that lost the rotation race (tabs restoring at once) doesn't use up the grace allowance.
  const sinceRotation = Date.now() - stored.revokedAt.getTime();
  const withinGrace =
    stored.replacedBy &&
    sinceRotation < LOST_RESPONSE_GRACE_MS &&
    (sinceRotation < ROTATION_GRACE_MS || !(await usedSinceRotation(stored))) &&
    (await sameClientAsRotation(stored, meta)) &&
    (lostRace || (await claimGraceUse(stored)));
  if (withinGrace) {
    // Another tab refreshed first, or the new cookie was lost: issue a fresh token, not a theft.
    const issued = await issueInActiveFamily(stored, user, meta, startedAt);
    if (issued) return issued;
  }
  // Reuse of a rotated token => likely stolen. Kill the whole session family.
  await RefreshToken.updateMany({ family: stored.family, revokedAt: null }, { revokedAt: new Date() });
  invalidateAuthCache();
  logger.warn('Refresh token reuse detected', { userId: String(user._id), ip: meta.ip });
  throw ApiError.unauthorized('Session is no longer valid. Please sign in again');
}

const sessionResult = (user, family, refreshToken) => ({ user: user.toJSON(), accessToken: signAccessToken(user, family), refreshToken });

/**
 * Replaces `stored` with a new token; null if another request rotated or revoked it first.
 * The new token is saved before the old is revoked, so racing tabs and sign-outs always see it.
 */
async function rotate(stored, user, meta, startedAt) {
  const refreshToken = signRefreshToken(user._id, stored.family);
  const successor = await saveSession(user, meta, stored.family, refreshToken, startedAt);
  const { modifiedCount } = await RefreshToken.updateOne(
    { _id: stored._id, revokedAt: null },
    { $set: { revokedAt: new Date(), replacedBy: hashToken(refreshToken) } },
  );
  if (modifiedCount === 1) return sessionResult(user, stored.family, refreshToken);
  await RefreshToken.deleteOne({ _id: successor._id });
  return null;
}

/**
 * Issues a grace token, kept only if the family still has a live non-grace token (no sign-out raced it).
 * Saved before the check, so a sign-out landing in between still revokes it.
 */
async function issueInActiveFamily(stored, user, meta, startedAt) {
  const refreshToken = signRefreshToken(user._id, stored.family);
  const issued = await saveSession(user, meta, stored.family, refreshToken, startedAt, { viaGrace: true });
  if (await RefreshToken.exists({ family: stored.family, revokedAt: null, viaGrace: { $ne: true }, _id: { $ne: issued._id } })) {
    return sessionResult(user, stored.family, refreshToken);
  }
  await RefreshToken.deleteOne({ _id: issued._id });
  return null;
}

/** Ends the whole session family, which also invalidates access tokens issued to it. */
export async function logout(rawToken) {
  if (!rawToken) return;
  const stored = await RefreshToken.findOne({ tokenHash: hashToken(rawToken) }).select('family').lean();
  if (!stored) return;
  await RefreshToken.updateMany({ family: stored.family, revokedAt: null }, { revokedAt: new Date() });
  invalidateAuthCache();
}

/** Atomic swap: the image deleted is the one actually replaced, even when two saves overlap. */
async function swapAvatar(userId, avatar) {
  const before = await User.findByIdAndUpdate(userId, { $set: { avatar } }, { returnDocument: 'before' }).select('avatar').lean();
  if (!before) throw ApiError.notFound('User not found');
  await destroyImage(before.avatar?.publicId);
  const user = await User.findById(userId);
  if (!user) throw ApiError.notFound('User not found');
  return { user: user.toJSON() };
}

export async function uploadAvatar(userId, file) {
  assertStorageEnabled();

  if (!(await User.exists({ _id: userId }))) throw ApiError.notFound('User not found');

  const result = await uploadImage(file.buffer, {
    folder: `${env.CLOUDINARY_FOLDER}/avatars`,
    transformation: [{ width: 256, height: 256, crop: 'fill', gravity: 'face' }, { quality: 'auto', fetch_format: 'webp' }],
  });

  return swapAvatar(userId, { url: result.secure_url, publicId: result.public_id });
}

export function removeAvatar(userId) {
  return swapAvatar(userId, { url: '', publicId: '' });
}
