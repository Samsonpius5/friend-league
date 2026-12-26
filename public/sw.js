// Runs in the background on a player's device, only to show reminders.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('push', (event) => event.waitUntil((async () => {
  let left = 0;
  try {
    const reply = await fetch('/api/leagues');
    if (reply.ok) left = (await reply.json()).reduce((n, league) => n + league.todo, 0);
  } catch { /* offline: show the general words below */ }
  await self.registration.showNotification(left ? `You have ${left} ${left === 1 ? 'match' : 'matches'} left to predict` : 'Friend League', {
    body: left ? 'Kick-off is close. Tap to lock in your scores.' : 'Reminders are on. We’ll tell you before kick-off.',
    icon: '/icon-512.png', tag: 'reminder' });
})()));
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' });
    if (open) await open.focus(); else await self.clients.openWindow('/');
  })());
});
