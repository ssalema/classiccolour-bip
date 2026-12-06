/**
 * Owner account CLI. The password is typed at a hidden prompt (twice) and only its bcrypt hash is
 * stored: it never lives in the repo, an env file or a log, and it is never printed.
 *
 *   npm run admin:create                   First account. Refuses once any user exists,
 *                                          so it cannot be used to take over the system.
 *   npm run admin:reset-password [email]   Locked out: sets a new password, re-activates the account,
 *                                          signs out every session and lifts the login block.
 *                                          Needs shell access to the server, the right trust level
 *                                          for a recovery path.
 *
 * Non-interactive (CI / containers): set ADMIN_EMAIL, ADMIN_USERNAME, ADMIN_PASSWORD (and optionally
 * ADMIN_FULLNAME) for that one command only, and remove them afterwards. Weak values are rejected.
 */
import readline from 'node:readline';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { User } from '../models/User.js';
import { RefreshToken } from '../models/RefreshToken.js';
import { clearAccountLoginLimit } from '../middlewares/rateLimiters.js';
import { email as emailRule, fullName as fullNameRule, password as passwordRule, username as usernameRule } from '../modules/auth/auth.validation.js';

const [command, usernameArg] = process.argv.slice(2);

class CliError extends Error {}

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer);
    });
    // The prompt is already written; from here keystrokes are not echoed.
    if (hidden) rl._writeToOutput = () => {};
  });
}

/** Parses with a Zod rule, turning the first issue into a readable error. */
function check(rule, value) {
  const result = rule.safeParse(value);
  if (!result.success) throw new CliError(result.error.issues[0].message);
  return result.data;
}

function validatePassword(value, username) {
  const password = check(passwordRule, value);
  if (password.toLowerCase().includes(username)) throw new CliError('Password must not contain the username');
  return password;
}

async function readPassword(username) {
  if (process.env.ADMIN_PASSWORD) {
    console.warn('⚠️  Using ADMIN_PASSWORD from the environment. Remove it once this command is done.');
    return validatePassword(process.env.ADMIN_PASSWORD, username);
  }
  if (!process.stdin.isTTY) {
    throw new CliError(
      'No interactive terminal to type the password in. Run this in PowerShell, cmd or a normal terminal, ' +
        'or set ADMIN_PASSWORD for this one command.',
    );
  }
  console.log('Password: at least 8 characters, with a letter and a number.');
  const first = await ask('New password (hidden): ', { hidden: true });
  const password = validatePassword(first, username);
  const again = await ask('Repeat password: ', { hidden: true });
  if (again !== password) throw new CliError('Passwords do not match');
  return password;
}

async function readUsername(fallback) {
  const given = usernameArg ?? process.env.ADMIN_USERNAME;
  if (given) return check(usernameRule, given);
  if (!process.stdin.isTTY) return check(usernameRule, fallback);
  const answer = await ask(`Username [${fallback}]: `);
  return check(usernameRule, answer.trim() || fallback);
}

async function readEmail() {
  if (process.env.ADMIN_EMAIL) return check(emailRule, process.env.ADMIN_EMAIL);
  if (!process.stdin.isTTY) throw new CliError('Set ADMIN_EMAIL: the email is the login ID.');
  return check(emailRule, await ask('Email (used to sign in): '));
}

async function readFullName() {
  if (process.env.ADMIN_FULLNAME !== undefined) return check(fullNameRule, process.env.ADMIN_FULLNAME);
  if (!process.stdin.isTTY) return '';
  return check(fullNameRule, await ask('Full name (shown on bills, optional): '));
}

async function createOwner() {
  const count = await User.countDocuments();
  if (count) {
    throw new CliError(
      `${count} user account(s) already exist. Add more users from Settings → Users, ` +
        'or use "npm run admin:reset-password" if you are locked out.',
    );
  }
  const email = await readEmail();
  const username = await readUsername('owner');
  const fullName = await readFullName();
  const password = await readPassword(username);
  try {
    await User.create({ username, email, fullName, password });
  } catch (err) {
    // Two runs at once: the unique index lets only one through.
    if (err?.code === 11000) throw new CliError('An account was created at the same moment. Run the command again to check.');
    throw err;
  }
  console.log(`✅ Account "${email}" created. Sign in to the admin panel with this email.`);
}

async function resetPassword() {
  const users = await User.find().select('username email isActive').sort({ createdAt: 1 }).lean();
  if (!users.length) throw new CliError('No account exists yet. Run "npm run admin:create" first.');

  const [first] = users;
  const given = (usernameArg ?? process.env.ADMIN_EMAIL ?? '').trim().toLowerCase();
  let user;
  if (users.length === 1 && !given && !process.env.ADMIN_USERNAME) user = await User.findById(users[0]._id).select('+password');
  else if (given.includes('@')) user = await User.findOne({ email: given }).select('+password');
  else {
    const name = await readUsername(first.username);
    user = await User.findOne({ username: name }).select('+password');
  }
  if (!user) throw new CliError(`No such account. Accounts: ${users.map((u) => u.email || u.username).join(', ')}`);
  const { username } = user;
  const loginId = user.email || username;

  console.log(`Resetting the password for "${loginId}".`);
  const password = await readPassword(username);
  if (await user.comparePassword(password)) throw new CliError('New password must be different from the current one');

  // Saving sets passwordChangedAt, which also rejects access tokens issued before now.
  const wasInactive = !user.isActive;
  user.password = password;
  user.isActive = true;
  await user.save();
  const { modifiedCount } = await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { revokedAt: new Date() });
  await clearAccountLoginLimit(loginId);
  console.log(
    `✅ Password updated${wasInactive ? ' and account re-activated' : ''}. ` +
      `${modifiedCount} active session(s) signed out; any login block on the account is lifted.`,
  );
}

const COMMANDS = { create: createOwner, 'reset-password': resetPassword };

async function main() {
  const run = COMMANDS[command];
  if (!run) throw new CliError('Usage: node src/scripts/admin.js <create | reset-password [email]>');
  await connectDatabase();
  try {
    await run();
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error(err instanceof CliError ? `❌ ${err.message}` : err);
  process.exitCode = 1;
});
