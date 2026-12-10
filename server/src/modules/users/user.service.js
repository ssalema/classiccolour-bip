import { User } from '../../models/User.js';
import { RefreshToken } from '../../models/RefreshToken.js';
import { ApiError } from '../../utils/ApiError.js';
import { invalidateAuthCache } from '../../middlewares/auth.js';
import { audit } from '../../services/audit.js';
import { removeAvatar, uploadAvatar } from '../auth/auth.service.js';
import { signAccessToken } from '../../utils/tokens.js';
import { weaknessOf } from '../../utils/weakPassword.js';

const LIST_FIELDS = 'username email fullName isActive avatar lastLoginAt lastSeenAt createdAt updatedAt';

export async function listUsers() {
  const users = await User.find().select(LIST_FIELDS).sort({ createdAt: 1, _id: 1 });
  return users.map((u) => u.toJSON());
}

const emailTaken = () =>
  ApiError.conflict('Email is already in use', [{ field: 'email', message: 'Email is already in use' }]);

/** Internal username (audit log, sessions) from the email's local part, e.g. "ravi.k2". Never typed to sign in. */
async function usernameFromEmail(email) {
  const base = (email.split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '') || 'user').padEnd(3, '0').slice(0, 44);
  for (let n = 1; n < 1000; n += 1) {
    const candidate = n === 1 ? base : `${base}${n}`;
    if (!(await User.exists({ username: candidate }))) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}

/** Turns a duplicate-key race on email into the same 409 the pre-check gives. */
function rethrowDuplicate(err) {
  if (err?.code === 11000 && err.keyPattern?.email) throw emailTaken();
  throw err;
}

export async function createUser(body, ctx) {
  if (await User.exists({ email: body.email })) throw emailTaken();
  // Two people added at once with the same email name (ravi@a.com, ravi@b.com) can derive the same
  // free username; the slower save then picks the next one instead of failing.
  let user;
  for (let attempt = 1; !user; attempt += 1) {
    try {
      user = await User.create({ ...body, username: await usernameFromEmail(body.email) });
    } catch (err) {
      if (!(err?.code === 11000 && err.keyPattern?.username) || attempt >= 5) rethrowDuplicate(err);
    }
  }
  await audit(ctx, { action: 'user.create', entity: 'User', entityId: user._id, label: user.email, summary: `Added ${user.fullName} (${user.email})` });
  return user.toJSON();
}

async function revokeSessions(userId) {
  await RefreshToken.updateMany({ user: userId, revokedAt: null }, { revokedAt: new Date() });
}

export async function updateUser(id, body, ctx) {
  const user = await User.findById(id);
  if (!user) throw ApiError.notFound('User not found');

  const self = String(user._id) === ctx.user.id;
  // You can never deactivate or delete yourself, so at least one active user always remains.
  if (self && !body.isActive) throw ApiError.badRequest('You cannot deactivate yourself.');
  if (body.email !== user.email && (await User.exists({ email: body.email, _id: { $ne: user._id } }))) {
    throw emailTaken();
  }

  const changes = ['email', 'fullName', 'isActive'].filter((k) => user[k] !== body[k]);
  if (!changes.length) return user.toJSON();
  Object.assign(user, body);
  await user.save().catch(rethrowDuplicate);
  if (!body.isActive) await revokeSessions(user._id);
  invalidateAuthCache();
  await audit(ctx, {
    action: 'user.update',
    entity: 'User',
    entityId: user._id,
    label: user.username,
    summary: `Updated ${changes.join(', ')}`,
  });
  return user.toJSON();
}

/** Admin sets another user's photo; same storage and atomic swap as the self-service profile photo. */
export async function setUserAvatar(id, file, ctx) {
  if (!file) throw ApiError.badRequest('Choose an image to upload');
  const data = await uploadAvatar(id, file);
  invalidateAuthCache();
  await audit(ctx, { action: 'user.avatar', entity: 'User', entityId: id, label: data.user.username, summary: 'Profile photo updated' });
  return data;
}

export async function removeUserAvatar(id, ctx) {
  const data = await removeAvatar(id);
  invalidateAuthCache();
  await audit(ctx, { action: 'user.avatar', entity: 'User', entityId: id, label: data.user.username, summary: 'Profile photo removed' });
  return data;
}

/**
 * Sets a new password and signs the user out everywhere. Resetting your own keeps your current
 * session and returns a fresh access token (older tokens are rejected).
 */
export async function resetUserPassword(id, { currentPassword, password }, ctx) {
  // Re-authenticate the person making the change, whoever's password it is.
  const actor = await User.findById(ctx.user?.id).select('+password');
  if (!actor || !(await actor.comparePassword(currentPassword))) {
    throw ApiError.badRequest('Your current password is incorrect', [
      { field: 'currentPassword', message: 'Your current password is incorrect' },
    ]);
  }
  if (currentPassword === password && String(actor._id) === id) {
    throw ApiError.badRequest('Choose a password different from the current one', [
      { field: 'password', message: 'Choose a password different from the current one' },
    ]);
  }

  const user = await User.findById(id).select('+password');
  if (!user) throw ApiError.notFound('User not found');
  // Only now is the account known, so its own name and email can be ruled out.
  const weakness = weaknessOf(password, { email: user.email, name: user.fullName });
  if (weakness) throw ApiError.badRequest(weakness, [{ field: 'password', message: weakness }]);
  const keepSession = String(user._id) === ctx.user?.id ? ctx.sessionId : null;
  user.password = password;
  await user.save();
  await RefreshToken.updateMany(
    { user: user._id, revokedAt: null, ...(keepSession ? { family: { $ne: keepSession } } : {}) },
    { revokedAt: new Date() },
  );
  invalidateAuthCache();
  await audit(ctx, {
    action: 'user.reset_password',
    entity: 'User',
    entityId: user._id,
    label: user.username,
    summary: keepSession ? 'Own password reset; other sessions signed out' : 'Password reset; all sessions signed out',
  });
  return keepSession ? { user: user.toJSON(), accessToken: signAccessToken(user, keepSession) } : null;
}

export async function deleteUser(id, ctx) {
  const user = await User.findById(id);
  if (!user) throw ApiError.notFound('User not found');
  if (String(user._id) === ctx.user.id) throw ApiError.badRequest('You cannot delete your own account.');
  await revokeSessions(user._id);
  await user.deleteOne();
  invalidateAuthCache();
  await audit(ctx, { action: 'user.delete', entity: 'User', entityId: user._id, label: user.username, summary: `Removed ${user.username}` });
  return user;
}
