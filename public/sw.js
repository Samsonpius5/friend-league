// Runs in the background on a player's device. It opens the site quickly, even with bad network, and shows reminders and notices.

// The site's own files, with a fingerprint of each one. scripts/stamp.js writes the fingerprints. Nothing about a player is kept here.
const FILES = {
  '/': 'eecd28d79e65dff4', '/style.css': '0f88b1c12d3d7c5c', '/app.js': '2877a5b8b88815a4', '/words.js': '1ee7426d70c142a3', '/game.js': 'd015bd631143fcef', '/play.js': '6e76eec8caa3164a', '/card.js': '445f0d8afe9df0cc', '/password.js': '79500b3dd30eee5b',
  '/manifest.json': '663de207c6b98caf', '/logo-wide.svg': '1607bda248bb68cf', '/start.js': '03b2fdc5bd81ec5f', '/logo-word.svg': 'cb186513104a0100', '/logo-symbol.svg': 'ccf97f50ca3f0e3d', '/fonts/barlow-condensed-bold.woff2': '785c420c896bdf91', '/fonts/barlow-condensed-bold-italic.woff2': '2c9331da16038635', '/fonts/dm-sans-regular.woff2': 'de6d7edb27175c67',
  '/fonts/dm-sans-bold.woff2': '03cc6dcae019b442', '/fonts/dm-mono-regular.woff2': 'a6ae6eed82e693ae', '/logo.svg': '027189d3aec3a794', '/icon.svg': '783f05e925877577', '/pitch.svg': 'd4e7481c85f91f9c', '/icon-180.png': '45a1dea6a9563dc4', '/icon-512.png': 'df3673b032e07f2a',
};
const COPY = 'site-' + Object.values(FILES).join('');
// While someone changes the site on their own computer, always show the newest files.
const EDITING = self.location.hostname === 'localhost';

// Keeps a copy only if every file belongs to this version. Just after an update the internet can still hand out a few old files.
let saving;
const save = () => (saving ??= (async () => {
  const cache = await caches.open(COPY);
  if (EDITING || await cache.match('/')) return;
  const files = await Promise.all(Object.entries(FILES).map(async ([path, expected]) => {
    const reply = await fetch(path, { cache: 'reload' }), body = await reply.arrayBuffer();
    const print = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(body).filter((byte) => byte !== 13)));
    if (!reply.ok || [...print].map((n) => n.toString(16).padStart(2, '0')).join('').slice(0, 16) !== expected) throw new Error('Not this version yet: ' + path);
    return [path, new Response(body, { headers: reply.headers })];
  }));
  // The page itself goes last: once it is there, the copy is complete.
  for (const [path, reply] of files.reverse()) await cache.put(path, reply);
  for (const name of await caches.keys()) if (name !== COPY) await caches.delete(name);
})().catch(() => {}).finally(() => { saving = null; }));

self.addEventListener('install', (event) => { self.skipWaiting(); event.waitUntil(save()); });
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const { pathname, origin } = new URL(event.request.url);
  // Scores, log-ins and everything else always come from the internet.
  if (EDITING || event.request.method !== 'GET' || origin !== self.location.origin || !Object.hasOwn(FILES, pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(COPY);
    const complete = await cache.match('/');
    if (complete) return pathname === '/' ? complete : await cache.match(pathname) ?? fetch(event.request);
    if (pathname === '/') event.waitUntil(save());
    return fetch(event.request);
  })());
});

self.addEventListener('push', (event) => event.waitUntil((async () => {
  let left = 0, news = [], national = 0;
  const read = async (path) => { const reply = await fetch(path); return reply.ok ? reply.json() : []; };
  try {
    const [leagues, notices, { matches = [] }] = await Promise.all([read('/api/leagues'), read('/api/news'), read('/api/national')]);
    left = leagues.reduce((n, league) => n + league.todo, 0);
    news = notices.filter((n) => n.fresh);
    // The National League speaks up only when one of its missing matches is about to start, and only to people who play in it.
    // Before the weekend's first match it speaks to everyone, as an invitation.
    const missing = matches.filter((m) => m.open && !m.mine), first = Math.min(...matches.map((m) => m.kickoff));
    if (missing.some((m) => m.kickoff < Date.now() + 3_660_000) && (first > Date.now() || matches.some((m) => m.mine))) national = missing.length;
  } catch { /* offline: show the general words below */ }
  const todo = `You have ${left} ${left === 1 ? 'match' : 'matches'} left to predict`;
  const show = (title, body, tag, page = '/') => self.registration.showNotification(title, { body, icon: '/icon-512.png', tag, data: page });
  if (national) await show(`National League: ${national} ${national === 1 ? 'match' : 'matches'} left`, `Kick-off is close. Tap to add your scores.${left && !news.length ? ` You also have ${left} left in your leagues.` : ''}`, 'national', '/#/top');
  if (news.length) await Promise.all(news.slice(0, 3).map((n) => show(n.title, n.text + (left && n.type !== 'todo' ? ` ${todo}.` : ''), 'news-' + n.id)));
  else if (!national) await show(left ? todo : 'Comeboard', left ? 'Kick-off is close. Tap to add your scores.' : 'Reminders are on. We’ll tell you before kick-off.', 'reminder');
})()));
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' });
    const page = event.notification.data ?? '/';
    if (!open) return self.clients.openWindow(page);
    if (page !== '/') open.postMessage({ page });
    await open.focus();
  })());
});
