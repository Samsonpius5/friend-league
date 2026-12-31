// Runs in the background on a player's device. It opens the site quickly, even with bad network, and shows reminders and notices.

// The site's own files, with a fingerprint of each one. scripts/stamp.js writes the fingerprints. Nothing about a player is kept here.
const FILES = {
  '/': '7db5bbc3a74d8af7', '/style.css': '349c80979cd09119', '/app.js': '3d6ed7eafa81aa8e', '/words.js': '6a27e1ae4263b176', '/game.js': 'e42748bc5d78ffb9', '/play.js': '295046c864ec0a11', '/card.js': 'af3963fb44a0ed00', '/password.js': '79500b3dd30eee5b',
  '/manifest.json': 'dca65ae4cab76918', '/logo.svg': 'a20f7386fc7658d4', '/icon.svg': '73ea4111752859a7', '/pitch.svg': 'd4e7481c85f91f9c', '/icon-180.png': '87dcb5c32f91d620', '/icon-512.png': '46c9843e73423e3f',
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
