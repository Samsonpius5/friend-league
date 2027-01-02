// Starts the website on this computer, or on any host that runs Node.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createApp } from './src/app.js';
import { openDatabase } from './src/db.js';
import { createSignIn } from './src/signin.js';
import { createMail } from './src/email.js';
import { tick } from './src/tick.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const KEY = process.env.FOOTBALL_DATA_KEY?.trim();

const PAGES = {
  '/': ['index.html', 'text/html'], '/style.css': ['style.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'], '/words.js': ['words.js', 'text/javascript'],
  '/privacy': ['privacy.html', 'text/html'],
  '/national': ['national.html', 'text/html'], '/national.js': ['national.js', 'text/javascript'], '/share-national.jpg': ['share-national.jpg', 'image/jpeg'],
  '/game.js': ['game.js', 'text/javascript'],
  '/play.js': ['play.js', 'text/javascript'], '/owner.js': ['owner.js', 'text/javascript'],
  '/card.js': ['card.js', 'text/javascript'],
  '/sw.js': ['sw.js', 'text/javascript'], '/manifest.json': ['manifest.json', 'application/manifest+json'],
  '/icon-180.png': ['icon-180.png', 'image/png'], '/icon-512.png': ['icon-512.png', 'image/png'],
  '/logo.svg': ['logo.svg', 'image/svg+xml'], '/logo-wide.svg': ['logo-wide.svg', 'image/svg+xml'], '/logo-symbol.svg': ['logo-symbol.svg', 'image/svg+xml'], '/logo-word.svg': ['logo-word.svg', 'image/svg+xml'], '/start.js': ['start.js', 'text/javascript'],
  '/ozibaba.webp': ['ozibaba.webp', 'image/webp'], '/ozibaba-doubt.webp': ['ozibaba-doubt.webp', 'image/webp'], '/ozibaba-laugh.webp': ['ozibaba-laugh.webp', 'image/webp'],
  '/ozibaba-hero-360.webp': ['ozibaba-hero-360.webp', 'image/webp'], '/ozibaba-hero-760.webp': ['ozibaba-hero-760.webp', 'image/webp'],
  '/ozibaba-hero.webp': ['ozibaba-hero.webp', 'image/webp'], '/ozibaba-hero-small.webp': ['ozibaba-hero-small.webp', 'image/webp'], '/ozibaba-hero.png': ['ozibaba-hero.png', 'image/png'], '/ozibaba-welcome.webp': ['ozibaba-welcome.webp', 'image/webp'],
  '/share.jpg': ['share.jpg', 'image/jpeg'], '/fonts/OFL.txt': ['fonts/OFL.txt', 'text/plain'],
  ...Object.fromEntries(['barlow-condensed-bold', 'barlow-condensed-bold-italic', 'dm-sans-regular', 'dm-sans-bold', 'dm-mono-regular'].map((name) => [`/fonts/${name}.woff2`, [`fonts/${name}.woff2`, 'font/woff2']])),
  '/icon-full.png': ['icon-full.png', 'image/png'],
  '/pitch.svg': ['pitch.svg', 'image/svg+xml'],
  '/password.js': ['password.js', 'text/javascript'], '/icon.svg': ['icon.svg', 'image/svg+xml'],
};
const SAFETY = {
  'content-security-policy': "default-src 'self'; img-src 'self' https://crests.football-data.org https://upload.wikimedia.org; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
};

const db = openDatabase(process.env.DATABASE || fileURLToPath(new URL('./data/league.db', import.meta.url)));
const app = createApp({ db, useSamples: !KEY, signIn: createSignIn(process.env), siteOwner: process.env.SITE_OWNER, support: process.env.SUPPORT_CONTACT, mail: createMail(process.env) });

const server = createServer(async (req, res) => {
  try {
    const path = req.url.split('?')[0];
    if (!path.startsWith('/api/')) {
      const page = Object.hasOwn(PAGES, path) && PAGES[path];
      if (!page) return res.writeHead(404, SAFETY).end('Not found');
      const file = await readFile(new URL('./public/' + page[0], import.meta.url));
      return res.writeHead(200, { ...SAFETY, 'content-type': page[1] + (/^(image|font)/.test(page[1]) ? '' : '; charset=utf-8'), 'cache-control': 'no-cache' }).end(file);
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
  console.log(`Comeboard is running at http://localhost:${PORT}`);
  console.log(KEY ? 'Using real matches from football-data.org.' : 'Using sample matches (no football-data.org key yet).');
});

let minute = 0;
const everyMinute = async () => {
  try {
    const updated = await tick(db, KEY, minute++, Date.now(), fetch, { mail: createMail(process.env), address: process.env.ADDRESS || `http://localhost:${PORT}` });
    if (updated !== null) console.log(`Updated ${updated} matches.`);
  } catch (error) { console.error('The every-minute job failed:', error.message); }
  setTimeout(everyMinute, 60_000);
};
everyMinute();
