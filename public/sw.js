// Runs in the background on a player's device. It opens the site quickly, even with bad network, and shows reminders and notices.

// The site's own files, with a fingerprint of each one. scripts/stamp.js writes the fingerprints. Nothing about a player is kept here.
const FILES = {
  '/': '3ade1149ef2d2b4e', '/style.css': '1714ccf351a634a5', '/app.js': '99a6918a557a9069', '/words.js': '4ac217a06a04b060', '/card.js': '7b6302d3ed4d6b6c', '/password.js': '79500b3dd30eee5b',
  '/manifest.json': 'dca65ae4cab76918', '/icon.svg': 'b54cb10062cb57e4', '/pitch.svg': 'd4e7481c85f91f9c', '/icon-180.png': '9b652d45d0160b36', '/icon-512.png': 'a0a77ecba604083b',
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
  let left = 0, news = [];
  const read = async (path) => { const reply = await fetch(path); return reply.ok ? reply.json() : []; };
  try {
    const [leagues, notices] = await Promise.all([read('/api/leagues'), read('/api/news')]);
    left = leagues.reduce((n, league) => n + league.todo, 0);
    news = notices.filter((n) => n.fresh);
  } catch { /* offline: show the general words below */ }
  const todo = `You have ${left} ${left === 1 ? 'match' : 'matches'} left to predict`;
  const show = (title, body, tag) => self.registration.showNotification(title, { body, icon: '/icon-512.png', tag });
  if (news.length) await Promise.all(news.slice(0, 3).map((n) => show(n.title, n.text + (left && n.type !== 'todo' ? ` ${todo}.` : ''), 'news-' + n.id)));
  else await show(left ? todo : 'Comeboard', left ? 'Kick-off is close. Tap to add your scores.' : 'Reminders are on. We’ll tell you before kick-off.', 'reminder');
})()));
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' });
    if (open) await open.focus(); else await self.clients.openWindow('/');
  })());
});
