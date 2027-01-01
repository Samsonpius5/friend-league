// Reminder emails, for players who gave their email and didn't turn them off. At most one a day each, and only
// when they still have something to predict. Phones get their own reminder nearer to kick-off, in src/push.js.
import { unpredicted } from './push.js';
import { newToken } from './auth.js';

const HOUR = 3_600_000;
const BEFORE = 3 * HOUR;        // how long before kick-off the email goes
const PEOPLE_AT_ONCE = 4;       // keeps each run inside Cloudflare's free limits; the rest go a minute later
const A_DAY = 200;              // of Brevo's free 300 a day, so codes always have room

export const turnOn = (userId) => ['INSERT INTO mail_on VALUES (?, ?, 0) ON CONFLICT DO NOTHING', userId, newToken()];
const count = (n) => `${n} ${n === 1 ? 'match' : 'matches'}`;
const clockOf = (time) => new Date(time).toLocaleTimeString('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit' });

export async function sendMailReminders(db, mail, address, now = Date.now()) {
  if (!mail || !address) return 0;
  const { n: used } = await db.get("SELECT COUNT(*) n FROM email_sends WHERE source = 'reminder' AND time > ?", now - 24 * HOUR);
  const room = Math.min(PEOPLE_AT_ONCE, A_DAY - used);
  if (room <= 0) return 0;
  const people = await db.all(`SELECT r.user_id id, r.token, e.email, u.username FROM mail_on r JOIN emails e ON e.user_id = r.user_id JOIN users u ON u.id = r.user_id
    WHERE r.last < ? AND r.user_id IN (${unpredicted('mail_on', false)}) LIMIT ?`, now - 20 * HOUR, now, now + BEFORE, now, now + BEFORE, room);
  if (!people.length) return 0;
  const missing = await db.all(`SELECT me.user_id id, l.id league, l.name, COUNT(*) n, MIN(m.kickoff) first
    FROM members me JOIN leagues l ON l.id = me.league_id JOIN league_matches x ON x.league_id = l.id JOIN matches m ON m.id = x.match_id
    WHERE me.user_id IN (${people.map(() => '?')}) AND m.kickoff > ? AND m.kickoff <= ? AND m.status IN ('TIMED','SCHEDULED')
      AND NOT EXISTS (SELECT 1 FROM predictions p WHERE p.league_id = l.id AND p.user_id = me.user_id AND p.match_id = m.id)
    GROUP BY me.user_id, l.id ORDER BY first, l.id`, ...people.map((p) => p.id), now, now + 24 * HOUR);
  // Written down before sending, so a slow email service never makes anyone get two.
  await db.batch(people.flatMap((p) => [['UPDATE mail_on SET last = ? WHERE user_id = ?', now, p.id], ["INSERT INTO email_sends VALUES ('', 'reminder', ?)", now]]));
  const sent = await Promise.all(people.map(async (p) => {
    const mine = missing.filter((l) => l.id === p.id), total = mine.reduce((n, l) => n + l.n, 0);
    const soon = mine.length && mine[0].first <= now + BEFORE; // otherwise it is the National League that starts soon
    const stop = `${address}/#/stop/${p.token}`;
    try {
      await mail({ to: p.email, stop,
        subject: soon ? `You have ${count(total)} to predict` : 'Your National League scores are not in yet',
        lines: soon ? [`${p.username}, kick-off is at ${clockOf(mine[0].first)}, Nigerian time. You still have:`, ...mine.slice(0, 5).map((l) => `${l.name}: ${count(l.n)}`),
          ...(mine.length > 5 ? [`And ${mine.length - 5} more.`] : [])]
          : [`${p.username}, National League matches start in the next 3 hours, and you still have scores to put in.`],
        button: { text: 'Predict now', url: !soon ? `${address}/#/top` : mine.length === 1 ? `${address}/#/league/${mine[0].league}/finish` : `${address}/#/` } });
      return true;
    } catch (error) { console.error('A reminder email failed:', error.message); return false; }
  }));
  return sent.filter(Boolean).length;
}
