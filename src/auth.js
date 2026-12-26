// Keys, sessions and random codes. Uses standard web crypto, available on every host.
// The slow password work happens in public/password.js; here the key is hashed once more,
// so what is stored cannot be used to log in.
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (value) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));

export async function hashKey(key) {
  const salt = newToken();
  return `${salt}$${await sha256(salt + key)}`;
}

export async function checkKey(key, stored) {
  const [salt, expected] = stored.split('$');
  const actual = await sha256(salt + key);
  let different = actual.length ^ expected.length;
  for (let i = 0; i < actual.length; i++) different |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return different === 0;
}

export const newToken = () => hex(crypto.getRandomValues(new Uint8Array(24)));
export const hashToken = sha256;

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
