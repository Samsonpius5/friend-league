// Writes a fingerprint of every page file into public/sw.js, so phones keep only a complete copy of the newest version.
// "npm test" and put-online.bat run this by themselves.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const file = (name) => new URL('../public/' + name, import.meta.url);
// Line endings can differ between computers, so they don't count.
export const fingerprint = (name) => createHash('sha256').update(readFileSync(file(name)).filter((byte) => byte !== 13)).digest('hex').slice(0, 16);

export function stamp() {
  const before = readFileSync(file('sw.js'), 'utf8');
  const after = before.replace(/'(\/[^']*)': '[0-9a-f]*'/g, (_, path) => `'${path}': '${fingerprint(path === '/' ? 'index.html' : path.slice(1))}'`);
  if (after !== before) writeFileSync(file('sw.js'), after);
}
if (process.argv[1]?.endsWith('stamp.js')) stamp();
