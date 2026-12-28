// Turns a password into a long key, inside the visitor's own browser. The site never
// sees the real password. The many rounds make a stolen database very slow to guess.
const ROUNDS = 600_000;

export async function passwordKey(username, password) {
  if (!globalThis.crypto?.subtle) throw new Error('Open the site with an https:// address, or on localhost, to log in.');
  const text = (value) => new TextEncoder().encode(value);
  const key = await crypto.subtle.importKey('raw', text(password), 'PBKDF2', false, ['deriveBits']);
  // Never change these words, even if the site's name changes: every password would stop working.
  const salt = text('friend-league:' + username.trim().toLowerCase());
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, key, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
