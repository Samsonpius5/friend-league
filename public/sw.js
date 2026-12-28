// Runs in the background on a player's device, only to show reminders and notices.
self.addEventListener('install', () => self.skipWaiting());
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
