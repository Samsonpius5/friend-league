// For a friend who forgot their password:  npm run reset-password -- theirname
import { fileURLToPath } from 'node:url';
import { hashPassword, newCode } from '../src/auth.js';
import { openDatabase } from '../src/db.js';

const db = openDatabase(process.env.DATABASE || fileURLToPath(new URL('../data/league.db', import.meta.url)));
const user = await db.get('SELECT id, username FROM users WHERE username = ?', process.argv[2] ?? '');
if (!user) {
  console.log('No player has that username. Use it like this: npm run reset-password -- theirname');
} else {
  const password = newCode(10);
  await db.batch([
    ['UPDATE users SET password = ? WHERE id = ?', await hashPassword(password), user.id],
    ['DELETE FROM sessions WHERE user_id = ?', user.id],
  ]);
  console.log(`New password for ${user.username}: ${password}`);
}
