// Puts the site on Cloudflare, or updates it. Run it with put-online.bat.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EMAIL_SETTINGS } from '../src/email.js';
import { SIGN_IN_SETTINGS } from '../src/signin.js';
import { stamp } from './stamp.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const tool = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));

function cloudflare(args, input) {
  const r = spawnSync(process.execPath, [tool, ...args], {
    cwd: root, input, stdio: [input === undefined ? 'inherit' : 'pipe', 'inherit', 'inherit'] });
  if (r.status !== 0) {
    console.error('\nThat step did not finish. Copy the message above and show it to Claude.');
    process.exit(1);
  }
}

const key = process.env.FOOTBALL_DATA_KEY?.trim();
if (!key) {
  console.error('Your football-data.org key is missing. Paste it into the .env file after FOOTBALL_DATA_KEY= and save.');
  process.exit(1);
}
console.log('Checking your Cloudflare sign-in. This can take half a minute...');
const known = spawnSync(process.execPath, [tool, 'whoami', '--json'], { cwd: root, stdio: 'ignore' });
if (known.status !== 0) {
  console.log('Your browser will open. Sign in to Cloudflare and approve.\n');
  cloudflare(['login']);
}
const prepare = () => cloudflare(['d1', 'execute', 'DB', '--remote', '--yes', '--file', 'schema.sql']);
// The very first upload creates the database. After that, prepare it first so the new pages never miss a table.
const exists = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').includes('"database_id"');
// Nothing is changed online until a checked backup is on this computer.
if (exists && spawnSync(process.execPath, [fileURLToPath(new URL('back-up.js', import.meta.url))], { cwd: root, stdio: 'inherit' }).status !== 0) {
  console.error('\nNothing was changed online, because the backup did not work.');
  process.exit(1);
}
console.log('\n1 of 2: preparing the database and uploading the site');
if (exists) prepare();
stamp();
cloudflare(['deploy']);
if (!exists) prepare();
console.log('\n2 of 2: saving your keys privately');
for (const name of ['FOOTBALL_DATA_KEY', 'SITE_OWNER', 'SUPPORT_CONTACT', ...EMAIL_SETTINGS, ...SIGN_IN_SETTINGS]) {
  const value = process.env[name]?.trim();
  if (value) cloudflare(['secret', 'put', name], value);
}
console.log('\nDone. Your address is the ADDRESS in wrangler.jsonc, or the workers.dev link shown above if there is none. Matches can take about 15 minutes to appear.');
