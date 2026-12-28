// Downloads everything from the online site into data/, then checks that the copy really opens. Run it with back-up.bat.
// To keep a second copy somewhere else, put a folder in .env after BACKUP_FOLDER= (a memory stick, for example).
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const tool = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
const stop = (text) => { console.error('\n' + text); process.exit(1); };

mkdirSync(join(root, 'data'), { recursive: true });
const file = join(root, 'data', `online-backup-${new Date().toISOString().slice(0, 19).replace('T', '-').replaceAll(':', '')}.sql`);
console.log('Downloading your players, leagues and scores...');
const r = spawnSync(process.execPath, [tool, 'd1', 'export', 'DB', '--remote', '--output', file], { cwd: root, encoding: 'utf8' });
if (r.status !== 0) stop(`The backup did not finish. Show this to Claude:\n${r.stderr || r.stdout}`);

// A backup only counts if it opens. This loads it into memory, away from the real site.
let count;
try {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec(readFileSync(file, 'utf8'));
  if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' || db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('some rows do not match');
  count = (table) => db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n;
  if (!count('users')) throw new Error('it has no players in it');
  console.log(`\nBacked up and checked: ${count('users')} players, ${count('leagues')} leagues, ${count('predictions')} predictions, ${count('wallet')} wallet lines.`);
} catch (error) { stop(`The backup was saved but could not be opened (${error.message}). Show this to Claude.`); }
console.log(`Saved as data\\${basename(file)} (${Math.ceil(statSync(file).size / 1024)} KB)`);

const second = process.env.BACKUP_FOLDER?.trim();
if (second) {
  try {
    mkdirSync(second, { recursive: true });
    copyFileSync(file, join(second, basename(file)));
    console.log(`Second copy saved in ${second}`);
  } catch (error) { stop(`The backup is safe in data, but the second copy failed: ${error.message}`); }
} else console.log('This copy is only on this computer. Copy it to a memory stick or private online folder too.');
