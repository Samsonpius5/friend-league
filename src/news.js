// Short notices for players: someone left, a league has a new name, was deleted, or everyone is locked in.
// They show under the bell at the top, the newest one also on Home until it is seen, and on phones that turned reminders on.
import { sendPush } from './push.js';

export const LOCK = 30 * 60_000; // from this long before the first kick-off, nobody can join, leave or delete a league
const DAY = 86_400_000;
const PEOPLE_AT_ONCE = 8;        // with the match reminders, this stays inside Cloudflare's free limits; the rest go a minute later
const count = (n) => `${n} ${n === 1 ? 'player' : 'players'}`;

// The words. Change them here. n: name = the league, who = the player it is about, players = how many are in it.
const WORDS = {
  left: (n) => [`${n.who} left “${n.name}”.`, n.players === 1 ? 'You’re the only one in it now.' : `${count(n.players)} are still in.`],
  renamed: (n) => [`${n.mine ? 'You' : n.who} changed a league’s name.`, `“${n.old}” is now “${n.name}”.`],
  deleted: (n) => [`“${n.name}” was deleted.`, 'If your stake was still in it, it went back to your wallet.'],
  locked: (n) => (n.kind === 'duel' ? ['It’s on! You’re both locked in.', `“${n.name}” is official. May the better predictions win.`]
    : ['Everyone is locked in. Game on!', `${count(n.players)} are officially in “${n.name}”. May the best predictions win.`]),
};

// Tells the person who made the league. Leaving again and again gives one notice, and only one buzz.
export const someoneLeft = (league, user, now) => [
  [`INSERT INTO notices (user_id, league_id, type, who, players, time, pushed)
    SELECT l.owner_id, l.id, 'left', ?, (SELECT COUNT(*) FROM members WHERE league_id = l.id), ?,
      COALESCE((SELECT MAX(pushed) FROM notices WHERE league_id = l.id AND type = 'left' AND who = ?), 0)
    FROM leagues l WHERE l.id = ?`, user, now, user, league],
  [`DELETE FROM notices WHERE league_id = ? AND type = 'left' AND who = ?
    AND id < (SELECT MAX(id) FROM notices WHERE league_id = ? AND type = 'left' AND who = ?)`, league, user, league, user],
];

// Tells everyone in it. The person who changed it finds it under the bell too, but their phone doesn't buzz. Someone who hasn't seen the last change yet keeps that notice, so it still says the name they know.
export const newName = (league, user, old, now) => [`INSERT INTO notices (user_id, league_id, type, who, old, time, pushed)
  SELECT user_id, league_id, 'renamed', ?, ?, ?, user_id = ? FROM members x WHERE league_id = ?
    AND NOT EXISTS (SELECT 1 FROM notices WHERE user_id = x.user_id AND league_id = x.league_id AND type = 'renamed' AND seen = 0)`, user, old, now, user, league];

// Tells everyone else in it. Goes in before the players are taken out.
export const wasDeleted = (league, user, now) => [`INSERT INTO notices (user_id, league_id, type, time)
  SELECT user_id, league_id, 'deleted', ? FROM members WHERE league_id = ? AND user_id != ?`, now, league, user];

// What a player hasn't seen yet, or with all: everything from the last 60 days. fresh: it was sent to their phone a moment ago.
export async function newsFor(db, user, now, all = false) {
  const list = await db.all(`SELECT n.id, n.league_id league, n.type, n.old, n.players, n.pushed, n.time, n.seen, me.user_id inside, l.name, COALESCE(i.kind, 'league') kind, u.username who, n.who = n.user_id mine
    FROM notices n LEFT JOIN members me ON me.league_id = n.league_id AND me.user_id = n.user_id JOIN leagues l ON l.id = n.league_id
      LEFT JOIN league_info i ON i.league_id = l.id LEFT JOIN users u ON u.id = n.who
    WHERE n.user_id = ? AND (me.user_id IS NOT NULL OR n.type = 'deleted') AND (? OR n.seen = 0) AND n.time > ?
    ORDER BY n.id DESC LIMIT ?`, user, all ? 1 : 0, now - 60 * DAY, all ? 50 : 10);
  return list.map((n) => {
    const [title, text] = WORDS[n.type](n);
    return { id: n.id, league: n.inside ? n.league : null, time: n.time, seen: !!n.seen, title, text, fresh: n.pushed > now - 5 * 60_000 };
  });
}

// Runs every minute. Announces leagues that have just locked, then sends waiting notices to phones.
export async function sendNews(db, now = Date.now(), get = fetch) {
  const ready = await db.all(`SELECT l.id, (SELECT COUNT(*) FROM members WHERE league_id = l.id) players
    FROM (SELECT x.league_id id, MIN(m.kickoff) first FROM league_matches x JOIN matches m ON m.id = x.match_id
      WHERE x.league_id IN (SELECT y.league_id FROM matches k JOIN league_matches y ON y.match_id = k.id WHERE k.kickoff > ? AND k.kickoff <= ?)
      GROUP BY x.league_id) l
    WHERE first > ? AND players > 1 AND NOT EXISTS (SELECT 1 FROM notices WHERE league_id = l.id AND type = 'locked') LIMIT 20`, now, now + LOCK, now);
  await db.batch(ready.map((l) => [`INSERT INTO notices (user_id, league_id, type, players, time)
    SELECT user_id, league_id, 'locked', ?, ? FROM members WHERE league_id = ?`, l.players, now, l.id]));

  const people = await db.all(`SELECT DISTINCT n.user_id id FROM notices n WHERE n.pushed = 0 AND n.seen = 0 AND n.time > ?
    AND EXISTS (SELECT 1 FROM devices WHERE user_id = n.user_id)
    AND NOT EXISTS (SELECT 1 FROM suspended WHERE user_id = n.user_id) LIMIT ${PEOPLE_AT_ONCE}`, now - LOCK);
  if (!people.length) return 0;
  const marks = people.map(() => '?').join(), ids = people.map((p) => p.id);
  await db.run(`UPDATE notices SET pushed = ? WHERE pushed = 0 AND user_id IN (${marks})`, now, ...ids);
  const devices = await db.all(`SELECT endpoint, site FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY rowid DESC) n
    FROM devices WHERE user_id IN (${marks})) WHERE n <= 2`, ...ids);
  return sendPush(db, devices, now, get);
}
