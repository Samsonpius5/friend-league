// Short notices for players: someone joined or left, someone hasn't finished predicting, a league has a new name, was deleted, or everyone is locked in.
// They show under the bell at the top, the newest one also on Home until it is seen, and on phones that turned reminders on.
import { sendPush } from './push.js';
import { MONEY } from '../public/words.js';

export const LOCK = 30 * 60_000; // from this long before the first kick-off, nobody can join, leave or delete a league
const HOUR = 3_600_000, DAY = 24 * HOUR;
// When to say that someone hasn't finished predicting: this long after they join, and this long before the league's first match.
const AFTER_JOINING = 30 * 60_000;
const BEFORE_FIRST = [[DAY, 'Less than a day'], [3 * HOUR, 'Less than 3 hours'], [HOUR, 'Less than an hour']];
const LATE = 15 * 60_000;        // if the site was asleep, a notice can still go out this much later
const PEOPLE_AT_ONCE = 8;        // with the match reminders, this stays inside Cloudflare's free limits; the rest go a minute later
const count = (n) => `${n} ${n === 1 ? 'player' : 'players'}`;

const several = (names, more) => (more ? `${names.join(', ')} and ${more} more` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]);
const countdown = (n) => { const text = BEFORE_FIRST.find(([before]) => before === n.about.before)?.[1]; return text ? ` ${text} to the first match.` : ''; };
const amount = (p) => (p.todo === p.total ? 'none yet' : `${p.total - p.todo} of ${p.total}`);

// The words. Change them here. n: name = the league, who = the player it is about, players = how many are in it.
const WORDS = {
  joined: (n) => (n.kind === 'duel' ? [`${n.who} accepted your challenge.`, `“${n.name}” is on.`]
    : [`${n.who} joined “${n.name}”.`, `${count(n.players)} are in now.`]),
  todo: (n) => ['You haven’t finished your predictions.', `${n.about.todo} ${n.about.todo === 1 ? 'match' : 'matches'} left in “${n.name}”.${countdown(n)}`],
  behind: (n) => {
    const { people, more } = n.about, [p] = people;
    if (people.length > 1) return [`${people.length + more} players haven’t finished predicting.`, `${several(people.map((x) => `${x.name} (${amount(x)})`), more)} in “${n.name}”.${countdown(n)}`];
    return p.todo === p.total ? [`${p.name} hasn’t picked any match yet.`, `${p.total} to predict in “${n.name}”.${countdown(n)}`]
      : [`${p.name} hasn’t finished predicting.`, `${p.total - p.todo} of ${p.total} matches picked in “${n.name}”.${countdown(n)}`];
  },
  left: (n) => [`${n.who} left “${n.name}”.`, n.players === 1 ? 'You’re the only one in it now.' : `${count(n.players)} are still in.`],
  renamed: (n) => [`${n.mine ? 'You' : n.who} changed a league’s name.`, `“${n.old}” is now “${n.name}”.`],
  deleted: (n) => [`“${n.name}” was deleted.`, MONEY ? 'If your stake was still in it, it went back to your wallet.' : 'There’s nothing you need to do.'],
  locked: (n) => (n.kind === 'duel' ? ['It’s on! You’re both locked in.', `“${n.name}” is official. May the better predictions win.`]
    : ['Everyone is locked in. Game on!', `${count(n.players)} are officially in “${n.name}”. May the best predictions win.`]),
};

// Tells the person who made the league. Joining again and again gives one notice, and only one buzz.
export const someoneJoined = (league, user, now) => [
  [`INSERT INTO notices (user_id, league_id, type, who, players, time, pushed)
    SELECT l.owner_id, l.id, 'joined', ?, (SELECT COUNT(*) FROM members WHERE league_id = l.id), ?,
      COALESCE((SELECT MAX(pushed) FROM notices WHERE league_id = l.id AND type = 'joined' AND who = ?), 0)
    FROM leagues l WHERE l.id = ? AND l.owner_id != ?`, user, now, user, league, user],
  [`DELETE FROM notices WHERE league_id = ? AND type = 'joined' AND who = ?
    AND id < (SELECT MAX(id) FROM notices WHERE league_id = ? AND type = 'joined' AND who = ?)`, league, user, league, user],
];

// A match in m that a member in me can still predict, and hasn't.
const UNPREDICTED = `m.kickoff > ? AND m.status IN ('TIMED','SCHEDULED') AND NOT EXISTS
  (SELECT 1 FROM predictions p WHERE p.league_id = me.league_id AND p.user_id = me.user_id AND p.match_id = m.id)`;

// After someone saves scores: takes away their own reminder, and the creator's once the players it names have finished.
export const someonePredicted = (league, user, now) => [
  ["UPDATE notices SET seen = 1 WHERE user_id = ? AND league_id = ? AND type = 'todo' AND seen = 0", user, league],
  [`UPDATE notices SET seen = 1 WHERE league_id = ? AND type = 'behind' AND seen = 0 AND NOT EXISTS (SELECT 1 FROM members me
    JOIN league_matches x ON x.league_id = me.league_id JOIN matches m ON m.id = x.match_id
    WHERE me.league_id = notices.league_id AND me.user_id != notices.user_id AND (notices.who IS NULL OR me.user_id = notices.who) AND ${UNPREDICTED})`, league, now],
];

// Tells the person who made the league. Leaving again and again gives one notice, and only one buzz.
export const someoneLeft = (league, user, now) => [
  [`INSERT INTO notices (user_id, league_id, type, who, players, time, pushed)
    SELECT l.owner_id, l.id, 'left', ?, (SELECT COUNT(*) FROM members WHERE league_id = l.id), ?,
      COALESCE((SELECT MAX(pushed) FROM notices WHERE league_id = l.id AND type = 'left' AND who = ?), 0)
    FROM leagues l WHERE l.id = ?`, user, now, user, league],
  [`DELETE FROM notices WHERE league_id = ? AND type = 'left' AND who = ?
    AND id < (SELECT MAX(id) FROM notices WHERE league_id = ? AND type = 'left' AND who = ?)`, league, user, league, user],
];

// Someone who is out of a league, also when the creator removed them: what was said about them no longer counts.
export const isGone = (league, user) => ["UPDATE notices SET seen = 1 WHERE league_id = ? AND who = ? AND type IN ('joined', 'behind') AND seen = 0", league, user];

// Tells everyone in it. The person who changed it finds it under the bell too, but their phone doesn't buzz. Someone who hasn't seen the last change yet keeps that notice, so it still says the name they know.
export const newName = (league, user, old, now) => [`INSERT INTO notices (user_id, league_id, type, who, old, time, pushed)
  SELECT user_id, league_id, 'renamed', ?, ?, ?, user_id = ? FROM members x WHERE league_id = ?
    AND NOT EXISTS (SELECT 1 FROM notices WHERE user_id = x.user_id AND league_id = x.league_id AND type = 'renamed' AND seen = 0)`, user, old, now, user, league];

// Tells everyone else in it. Goes in before the players are taken out.
export const wasDeleted = (league, user, now) => [`INSERT INTO notices (user_id, league_id, type, time)
  SELECT user_id, league_id, 'deleted', ? FROM members WHERE league_id = ? AND user_id != ?`, now, league, user];

// What a player hasn't seen yet, or with all: everything from the last 60 days. fresh: it was sent to their phone a moment ago.
export async function newsFor(db, user, now, all = false) {
  // A reminder to predict is no longer new once the league's first match has started.
  const list = await db.all(`SELECT l.code, n.id, n.league_id league, n.type, n.old, n.players, n.pushed, n.time, n.seen, me.user_id inside, l.name, COALESCE(i.kind, 'league') kind, u.username who, n.who = n.user_id mine
    FROM notices n LEFT JOIN members me ON me.league_id = n.league_id AND me.user_id = n.user_id JOIN leagues l ON l.id = n.league_id
      LEFT JOIN league_info i ON i.league_id = l.id LEFT JOIN users u ON u.id = n.who
    WHERE n.user_id = ? AND n.seen < 2 AND (me.user_id IS NOT NULL OR n.type = 'deleted') AND (? OR (n.seen = 0 AND CASE WHEN n.type IN ('todo', 'behind') THEN n.old->>'first' > ? ELSE 1 END)) AND n.time > ?
    ORDER BY n.id DESC LIMIT ?`, user, all ? 1 : 0, now, now - 60 * DAY, all ? 50 : 10);
  return list.map((n) => {
    if (n.type === 'todo' || n.type === 'behind') n.about = JSON.parse(n.old);
    const [title, text] = WORDS[n.type](n);
    // remind: what the creator needs for a WhatsApp message to the players who haven't finished.
    const remind = n.type === 'behind' && n.about.first > now ? { names: several(n.about.people.map((p) => p.name), n.about.more), name: n.name, code: n.code } : undefined;
    return { id: n.id, type: n.type, remind, league: n.inside ? n.league : null, time: n.time, seen: !!n.seen, title, text, fresh: n.pushed > now - 5 * 60_000 };
  });
}

// Finds players who should have finished by now. Each one gets a notice, and the creator gets one for the whole league.
async function tellUnfinished(db, now) {
  const near = BEFORE_FIRST.map(() => '(k.kickoff > ? AND k.kickoff <= ?)').join(' OR ');
  const found = await db.all(`SELECT * FROM (SELECT me.league_id league, me.user_id user, me.joined, u.username name, l.owner_id owner,
      (SELECT MIN(m.kickoff) FROM league_matches x JOIN matches m ON m.id = x.match_id WHERE x.league_id = me.league_id) first,
      (SELECT COUNT(*) FROM league_matches WHERE league_id = me.league_id) total,
      (SELECT COUNT(*) FROM league_matches x JOIN matches m ON m.id = x.match_id WHERE x.league_id = me.league_id AND ${UNPREDICTED}) todo,
      COALESCE((SELECT MAX(time) FROM notices WHERE user_id = me.user_id AND league_id = me.league_id AND type = 'todo'), 0) told
    FROM members me JOIN users u ON u.id = me.user_id JOIN leagues l ON l.id = me.league_id
    WHERE ((me.joined > ? AND me.joined <= ?) OR me.league_id IN (SELECT y.league_id FROM matches k JOIN league_matches y ON y.match_id = k.id WHERE ${near}))
      AND NOT EXISTS (SELECT 1 FROM paid_leagues WHERE league_id = me.league_id) AND NOT EXISTS (SELECT 1 FROM suspended WHERE user_id = me.user_id))
    WHERE todo > 0 AND first > ? AND told <= ? ORDER BY league, name LIMIT 300`,
  now, now - AFTER_JOINING - LATE, now - AFTER_JOINING, ...BEFORE_FIRST.flatMap(([before]) => [now + before - LATE, now + before]), now, now - LATE);

  const rows = [], leagues = new Map();
  for (const p of found) {
    const due = BEFORE_FIRST.map(([before]) => before).find((before) => p.first - before <= now && p.first - before > now - LATE);
    // Someone who has only just joined gets their 30 minutes first.
    const counting = due && p.joined <= p.first - due - AFTER_JOINING;
    // If a countdown notice is about to come anyway, that one is enough.
    const settled = p.joined > now - AFTER_JOINING - LATE && p.joined <= now - AFTER_JOINING && p.told < p.joined
      && !BEFORE_FIRST.some(([before]) => p.first - before > now && p.first - before <= now + AFTER_JOINING);
    if (!counting && !settled) continue;
    const before = counting ? due : null;
    // In the last hour their phone already gets the reminder in src/push.js, so this one doesn't buzz too.
    rows.push({ user: p.user, league: p.league, type: 'todo', about: { first: p.first, before, todo: p.todo }, pushed: p.first - now <= HOUR ? 1 : 0 });
    if (p.user === p.owner) continue;
    if (!leagues.has(p.league)) leagues.set(p.league, { ...p, before, people: [] });
    leagues.get(p.league).people.push(p);
  }
  for (const [league, { owner, first, before, people }] of leagues) {
    rows.push({ user: owner, league, type: 'behind', who: people.length === 1 ? people[0].user : null, pushed: 0,
      about: { first, before, people: people.slice(0, 3).map(({ name, todo, total }) => ({ name, todo, total })), more: Math.max(0, people.length - 3) } });
  }
  if (!rows.length) return;
  const json = JSON.stringify(rows);
  await db.batch([
    // The newest one says it all, so older ones that weren't opened go away. After joining, each notice names other players, so those stay.
    [`DELETE FROM notices WHERE seen = 0 AND type IN ('todo', 'behind') AND EXISTS (SELECT 1 FROM json_each(?) r WHERE r.value->>'user' = notices.user_id
      AND r.value->>'league' = notices.league_id AND r.value->>'type' = notices.type AND (notices.type = 'todo' OR r.value->'about'->>'before' IS NOT NULL))`, json],
    [`INSERT INTO notices (user_id, league_id, type, who, old, time, pushed)
      SELECT value->>'user', value->>'league', value->>'type', value->>'who', value->>'about', ?, value->>'pushed' FROM json_each(?)`, now, json],
  ]);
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

  await tellUnfinished(db, now);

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
