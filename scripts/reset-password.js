// For a friend who forgot their password and can't use their email any more. They log in with their username and
// the new password, and can then add an email again:
//   npm run reset-password -- theirname            (the copy on this computer)
//   npm run reset-password -- theirname --online   (the site on Cloudflare)
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { passwordKey } from '../public/password.js';
import { hashKey, newCode } from '../src/auth.js';

const [name = '', where] = process.argv.slice(2);
if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) {
  console.log('Use it like this: npm run reset-password -- theirname');
  process.exit(1);
}
const password = newCode(10);
const hash = await hashKey(await passwordKey(name, password));
let found;
if (where === '--online') {
  // name and hash can only hold letters, numbers, _ and $, so they are safe inside the quotes.
  const sql = `DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE username = '${name}');
    DELETE FROM emails WHERE user_id = (SELECT id FROM users WHERE username = '${name}');
    UPDATE users SET password = '${hash}' WHERE username = '${name}' RETURNING id`;
  const root = fileURLToPath(new URL('..', import.meta.url));
  const r = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'd1', 'execute', 'DB', '--remote',
    '--yes', '--json', '--command', sql], { cwd: root, encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'] });
  if (r.status !== 0) { console.log(r.stdout); process.exit(1); }
  found = JSON.parse(r.stdout).at(-1).results.length > 0;
} else {
  const { openDatabase } = await import('../src/db.js');
  const db = openDatabase(process.env.DATABASE || fileURLToPath(new URL('../data/league.db', import.meta.url)));
  const [, , updated] = await db.batch([
    ['DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE username = ?)', name],
    ['DELETE FROM emails WHERE user_id = (SELECT id FROM users WHERE username = ?)', name],
    ['UPDATE users SET password = ? WHERE username = ?', hash, name],
  ]);
  found = updated.changes > 0;
}
console.log(found ? `New password for ${name}: ${password}` : 'No player has that username.');
