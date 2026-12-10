/**
 * Live copy of server/src/utils/weakPassword.js, so the password checklist can flag a guessable
 * password while it is typed. The server copy is the one that decides: change both together.
 */

/** Common passwords that survive an 8-char upper/lower/digit rule, compared lower-cased. */
const COMMON = new Set([
  'password1', 'password12', 'password123', 'password1234', 'password@123',
  'passw0rd', 'passw0rd1', 'passw0rd123', 'p@ssword1', 'p@ssw0rd', 'p@ssw0rd1',
  'p@ssw0rd123', 'welcome1', 'welcome123', 'welcome@123', 'qwerty123',
  'qwerty1234', 'qwertyui', 'qwerty@123', 'abcd1234', 'abc12345', 'abcd@1234',
  'a1b2c3d4', 'iloveyou1', 'iloveyou123', 'sunshine1', 'princess1', 'football1',
  'baseball1', 'superman1', 'trustno1', 'letmein1', 'letmein123', 'admin123',
  'admin@123', 'administrator1', 'root1234', 'test1234', 'test@123',
  'user1234', 'login123', 'master123', 'monkey123', 'dragon123', 'shadow123',
  'michael1', 'jennifer1', 'jordan23', 'india@123', 'india123', 'bharat123',
  'krishna1', 'krishna123', 'ganesh123', 'chennai123', 'mumbai123', 'delhi123',
  'summer2024', 'summer2025', 'winter2024', 'winter2025', 'spring2024',
  'spring2025', 'autumn2024', 'autumn2025', 'january2024', 'january2025',
  'changeme1', 'changeme123', 'secret123', 'default123', 'temp1234',
  'newpassword1', 'newpass123', 'mypassword1', 'password!1', 'zaq12wsx',
  '1qaz2wsx', '1q2w3e4r', '1qaz@wsx', 'qazwsx123', 'asdf1234', 'zxcv1234',
  'q1w2e3r4', 'aA123456', 'abc@1234', 'india@2024', 'india@2025',
]);

const REPEATED_RUN = /(.)\1{2,}/;

const SEQUENCES = ['abcdefghijklmnopqrstuvwxyz', '0123456789'].flatMap((alphabet) => [
  alphabet,
  [...alphabet].reverse().join(''),
]);

function hasSequentialRun(lowered) {
  for (let i = 0; i + 4 <= lowered.length; i += 1) {
    const chunk = lowered.slice(i, i + 4);
    if (SEQUENCES.some((seq) => seq.includes(chunk))) return true;
  }
  return false;
}

function personalTokens({ email, name } = {}) {
  const tokens = [];
  if (typeof email === 'string' && email.includes('@')) tokens.push(email.split('@')[0]);
  if (typeof name === 'string') tokens.push(...name.split(/\s+/));
  return tokens
    .map((t) => t.toLowerCase().replace(/[^a-z0-9]/g, ''))
    .filter((t) => t.length >= 4);
}

/**
 * @param {string} password
 * @param {{ email?: string, name?: string }} [context] the account's own email and name, when known.
 * @returns {{ message: string, short: string } | null} why the password is guessable (the server's
 *   wording, and a short form for the checklist), or null if it passes.
 */
export function weaknessOf(password, context = {}) {
  if (typeof password !== 'string' || !password) return null;
  const lowered = password.toLowerCase();

  if (COMMON.has(lowered)) {
    return { message: 'This password is too common. Please choose something less predictable', short: 'Too common a password' };
  }
  if (REPEATED_RUN.test(password)) {
    return { message: 'Password must not repeat the same character three times in a row', short: 'Same character 3 times in a row' };
  }
  if (hasSequentialRun(lowered)) {
    return { message: 'Password must not contain a run like "abcd" or "1234"', short: 'Contains a run like abcd or 1234' };
  }
  if (personalTokens(context).some((token) => lowered.includes(token))) {
    return { message: 'Password must not contain the name or email address', short: 'Contains the name or email' };
  }
  return null;
}
