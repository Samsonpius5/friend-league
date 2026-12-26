// Passwords and random codes. Uses standard web crypto, available on every host.
const ROUNDS = 600_000;
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
const text = (value) => new TextEncoder().encode(value);

async function scramble(password, salt, rounds) {
  const key = await crypto.subtle.importKey('raw', text(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: text(salt), iterations: rounds }, key, 256));
}

export async function hashPassword(password) {
  const salt = newToken();
  return `${ROUNDS}$${salt}$${await scramble(password, salt, ROUNDS)}`;
}

export async function checkPassword(password, stored) {
  const [rounds, salt, expected] = stored.split('$');
  const actual = await scramble(password, salt, Number(rounds));
  let different = actual.length ^ expected.length;
  for (let i = 0; i < actual.length; i++) different |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return different === 0;
}

export const newToken = () => hex(crypto.getRandomValues(new Uint8Array(24)));
export const hashToken = async (token) => hex(await crypto.subtle.digest('SHA-256', text(token)));

// No 0/O or 1/I/L, so codes are easy to read out loud.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newCode(length = 6) {
  let code = '';
  while (code.length < length) {
    const n = crypto.getRandomValues(new Uint8Array(1))[0] & 31;
    if (n < LETTERS.length) code += LETTERS[n];
  }
  return code;
}
