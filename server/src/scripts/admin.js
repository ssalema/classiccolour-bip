/**
 * Usage: npm run admin:create (first account only) | npm run admin:reset-password [email]
 * Owner account CLI. The password is typed at a hidden prompt; only its bcrypt hash is stored.
 * Non-interactive: set ADMIN_EMAIL, ADMIN_USERNAME, ADMIN_PASSWORD for that one run only.
 */
import readline from 'node:readline';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { User } from '../models/User.js';
import { RefreshToken } from '../models/RefreshToken.js';
import { clearAccountLoginLimit } from '../middlewares/rateLimiters.js';
import { weaknessOf } from '../utils/weakPassword.js';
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

/** `account` is the email and full name, so a password built from them is refused too. */
function validatePassword(value, username, account = {}) {
  const password = check(passwordRule, value);
  if (password.toLowerCase().includes(username)) throw new CliError('Password must not contain the username');
  const weakness = weaknessOf(password, account);
  if (weakness) throw new CliError(weakness);
  return password;
}

async function readPassword(username, account) {
  if (process.env.ADMIN_PASSWORD) {
    console.warn('⚠️  Using ADMIN_PASSWORD from the environment. Remove it once this command is done.');
    return validatePassword(process.env.ADMIN_PASSWORD, username, account);
  }
  if (!process.stdin.isTTY) {
    throw new CliError(
      'No interactive terminal to type the password in. Run this in PowerShell, cmd or a normal terminal, ' +
        'or set ADMIN_PASSWORD for this one command.',
    );
  }
  console.log('Password: at least 8 characters, with a lowercase letter, an uppercase letter and a number.');
  const first = await ask('New password (hidden): ', { hidden: true });
  const password = validatePassword(first, username, account);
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
  const password = await readPassword(username, { email, name: fullName });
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
  const password = await readPassword(username, { email: user.email, name: user.fullName });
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
