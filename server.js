// Starts the website on this computer, or on any host that runs Node.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createApp } from './src/app.js';
import { openDatabase } from './src/db.js';
import { syncMatches } from './src/matches.js';
import { createSignIn } from './src/signin.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const KEY = process.env.FOOTBALL_DATA_KEY?.trim();
const REFRESH_MINUTES = 5;

const PAGES = {
  '/': ['index.html', 'text/html'], '/style.css': ['style.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'], '/words.js': ['words.js', 'text/javascript'],
  '/card.js': ['card.js', 'text/javascript'],
  '/pitch.svg': ['pitch.svg', 'image/svg+xml'],
  '/password.js': ['password.js', 'text/javascript'], '/icon.svg': ['icon.svg', 'image/svg+xml'],
};
const SAFETY = {
  'content-security-policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
};

const db = openDatabase(process.env.DATABASE || fileURLToPath(new URL('./data/league.db', import.meta.url)));
const app = createApp({ db, useSamples: !KEY, signIn: createSignIn(process.env), siteOwner: process.env.SITE_OWNER });

const server = createServer(async (req, res) => {
  try {
    const path = req.url.split('?')[0];
    if (!path.startsWith('/api/')) {
      const page = Object.hasOwn(PAGES, path) && PAGES[path];
      if (!page) return res.writeHead(404, SAFETY).end('Not found');
      const file = await readFile(new URL('./public/' + page[0], import.meta.url));
      return res.writeHead(200, { ...SAFETY, 'content-type': page[1] + '; charset=utf-8', 'cache-control': 'no-cache' }).end(file);
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 64_000) return res.writeHead(413, { connection: 'close' }).end();
      chunks.push(chunk);
    }
    const scheme = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
    const reply = await app(new Request(`${scheme}://${req.headers.host || 'localhost'}${req.url}`, {
      method: req.method, headers: req.headers,
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks),
    }));
    res.writeHead(reply.status, { ...SAFETY, ...Object.fromEntries(reply.headers) });
    res.end(Buffer.from(await reply.arrayBuffer()));
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});

server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE'
    ? `Port ${PORT} is busy. The site may already be running, or change PORT in the .env file.` : error);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  console.log(`Friend League is running at http://localhost:${PORT}`);
  console.log(KEY ? 'Using real matches from football-data.org.' : 'Using sample matches (no football-data.org key yet).');
});

if (KEY) {
  const refresh = async () => {
    try { console.log(`Updated ${await syncMatches(db, KEY)} matches.`); }
    catch (error) { console.error('Could not update matches:', error.message); }
    setTimeout(refresh, REFRESH_MINUTES * 60_000);
  };
  refresh();
}
