// Puts the site on Cloudflare, or updates it. Run it with put-online.bat.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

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
console.log('\n1 of 3: uploading the site');
cloudflare(['deploy']);
console.log('\n2 of 3: preparing the database');
cloudflare(['d1', 'execute', 'DB', '--remote', '--yes', '--file', 'schema.sql']);
console.log('\n3 of 3: saving your football key privately');
cloudflare(['secret', 'put', 'FOOTBALL_DATA_KEY'], key);
console.log('\nDone. Your address is the workers.dev link shown above. Matches can take about 15 minutes to appear.');
