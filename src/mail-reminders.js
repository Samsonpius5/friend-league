// The emails players get, when they gave their email and didn't turn these off. As few as possible:
// 1. The National League, if they play it: the evening before (EVENING), and again 3 hours before kick-off.
// 2. Their own leagues: 3 hours before kick-off, at most once a week, naming everything that is left.
// 3. When a league has ended: who won, and where they came.
// 1 and 2 only go while something is still unpredicted, and never more than one a day: if both are close, it is one email.
// Phones get their own reminder nearer to kick-off, in src/push.js.
// Ozibaba speaks here, as the brand book says: "I", the player's own name, Pidgin for the talk. Times, numbers and results stay in clear
// English, in the box (facts), so nobody has to get the joke to know what to do. The winner gets praise, never a joke.
import { national, own } from './push.js';
import { newToken } from './auth.js';
import { COUNTS_SQL, nearSql, rank, SCORE_SQL } from './scoring.js';

const HOUR = 3_600_000, DAY = 24 * HOUR;
const BEFORE = 3 * HOUR;
const EVENING = [19, 22];       // the evening reminder goes between these hours, Nigerian time
const DAYTIME = [8, 22];        // so does the one about a league that ended, so it never comes at night
const QUIET = { leagues: 6 * DAY, national: 4 * DAY, eve: 4 * DAY }; // no second one of the same kind for this long
const COVERS = 7 * DAY;         // everything left in their own leagues for this long is named, because it is the only email
const NEWS = 3 * DAY;           // a league that ended longer ago than this is no longer news
const PEOPLE_AT_ONCE = 4;       // keeps each run inside Cloudflare's free limits; the rest go a minute later
const A_DAY = 200;              // of Brevo's free 300 a day, so codes always have room

export const turnOn = (userId) => ['INSERT INTO mail_on VALUES (?, ?, 0) ON CONFLICT DO NOTHING', userId, newToken()];
const count = (n, what = 'match', many = `${what}es`) => `${n} ${n === 1 ? what : many}`;
const th = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th');
const names = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0]);
// Nigeria is one hour ahead of UTC all year.
const startOfDay = (time) => Math.floor((time + HOUR) / DAY) * DAY - HOUR;
const clockOf = (time) => new Date(time).toLocaleTimeString('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit' });
const between = (now, [from, to]) => now >= startOfDay(now) + from * HOUR && now < startOfDay(now) + to * HOUR;
const quiet = (kind) => `NOT EXISTS (SELECT 1 FROM mail_told t WHERE t.user_id = r.user_id AND t.kind = '${kind}' AND t.time > ?)`;
const told = (user, kind, now) => ['INSERT INTO mail_told VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET time = excluded.time', user, kind, now];
const written = (now) => ["INSERT INTO email_sends VALUES ('', 'reminder', ?)", now];

async function roomFor(db, now) {
  const { n } = await db.get("SELECT COUNT(*) n FROM email_sends WHERE source = 'reminder' AND time > ?", now - DAY);
  return Math.min(PEOPLE_AT_ONCE, A_DAY - n);
}
// letters: [person, letter]. Everything is written down before this, so a slow email service never makes anyone get two.
async function deliver(mail, address, letters) {
  const sent = await Promise.all(letters.map(async ([p, letter]) => {
    try { await mail({ to: p.email, host: true, stop: `${address}/#/stop/${p.token}`, ...letter }); return true; }
    catch (error) { console.error('An email to a player failed:', error.message); return false; }
  }));
  return sent.filter(Boolean).length;
}

export async function sendMailReminders(db, mail, address, now = Date.now()) {
  if (!mail || !address) return 0;
  const room = await roomFor(db, now);
  if (room <= 0) return 0;
  const today = startOfDay(now), tomorrow = today + DAY, after = tomorrow + DAY;
  const inLeagues = `r.user_id IN (${own('mail_on')})`, inNational = `r.user_id IN (${national('mail_on', false)})`;
  const people = await db.all(`SELECT r.user_id id, r.token, e.email, u.username, (${quiet('leagues')}) fresh, (${inLeagues}) leagues, (${inNational}) national
    FROM mail_on r JOIN emails e ON e.user_id = r.user_id JOIN users u ON u.id = r.user_id
    WHERE r.last < ? AND ((${quiet('leagues')} AND ${inLeagues}) OR (${quiet('national')} AND ${inNational})
      OR (? AND ${quiet('eve')} AND ${quiet('national')} AND ${inNational})) LIMIT ?`,
  now - QUIET.leagues, now, after, now, after,
  today, now - QUIET.leagues, now, now + BEFORE, now - QUIET.national, now, now + BEFORE,
  between(now, EVENING) ? 1 : 0, now - QUIET.eve, now - QUIET.national, tomorrow, after, room);
  if (!people.length) return 0;
  const ids = people.map((p) => p.id), list = ids.map(() => '?');
  const missing = await db.all(`SELECT me.user_id id, l.id league, l.name, COUNT(*) n, MIN(m.kickoff) first,
      (SELECT COUNT(*) FROM predictions p WHERE p.league_id = l.id AND p.user_id = me.user_id) done
    FROM members me JOIN leagues l ON l.id = me.league_id JOIN league_matches x ON x.league_id = l.id JOIN matches m ON m.id = x.match_id
    WHERE me.user_id IN (${list}) AND m.kickoff > ? AND m.kickoff <= ? AND m.status IN ('TIMED','SCHEDULED')
      AND NOT EXISTS (SELECT 1 FROM predictions p WHERE p.league_id = l.id AND p.user_id = me.user_id AND p.match_id = m.id)
    GROUP BY me.user_id, l.id ORDER BY first, l.id`, ...ids, now, now + COVERS);
  const weekends = await db.all(`SELECT r.user_id id, 'National League' name, COUNT(*) n, MIN(m.kickoff) first,
      (SELECT COUNT(*) FROM national_picks p JOIN national_matches k ON k.match_id = p.match_id WHERE k.friday = x.friday AND p.user_id = r.user_id) done
    FROM mail_on r CROSS JOIN national_matches x JOIN matches m ON m.id = x.match_id
    WHERE r.user_id IN (${list}) AND m.kickoff > ? AND m.kickoff < x.friday + ? AND x.friday < ? AND m.status IN ('TIMED','SCHEDULED')
      AND NOT EXISTS (SELECT 1 FROM national_picks p WHERE p.user_id = r.user_id AND p.match_id = m.id)
    GROUP BY r.user_id, x.friday ORDER BY x.friday`, ...ids, now, 4 * DAY, after);

  const letters = [], notes = [];
  for (const p of people) {
    const big = p.national ? weekends.find((w) => w.id === p.id) : null, mine = p.leagues ? missing.filter((l) => l.id === p.id) : [];
    const all = [...(big ? [big] : []), ...mine]; // the National League stands first
    if (!all.length) continue; // they predicted in the meantime
    const first = Math.min(...all.map((l) => l.first)), total = all.reduce((n, l) => n + l.n, 0), done = all.reduce((n, l) => n + l.done, 0);
    const started = (n, ...what) => `${p.username}, you don predict ${count(n, ...what)}, but you never predict finish. Wetin dey sup?`;
    const eve = !!big && big.first >= tomorrow && big.first > now + BEFORE; // otherwise it is the last one before the National League
    notes.push(['UPDATE mail_on SET last = ? WHERE user_id = ?', now, p.id], written(now),
      ...(mine.length && p.fresh ? [told(p.id, 'leagues', now)] : []), ...(big ? [told(p.id, eve ? 'eve' : 'national', now)] : []));
    letters.push([p, {
      subject: eve && first >= tomorrow ? `${p.username}, National League is tomorrow: ${count(big.n)} left`
        : `${p.username}, you still have ${mine.length ? count(total) : count(total, 'National League match', 'National League matches')} to predict`,
      facts: [`First kick-off: ${clockOf(first)} ${first >= tomorrow ? 'tomorrow' : 'today'}, Nigerian time`,
        ...all.slice(0, 5).map((l) => `${l.name}: ${count(l.n)} left`),
        ...(all.length > 5 ? [`And ${count(all.length - 5, 'more league', 'more leagues')}`] : [])],
      lines: eve ? [big.done ? started(big.done, 'National League match', 'National League matches') : `How far, ${p.username}? You never predict National League o, you dey dull o!`,
        `${big.first < after && first >= tomorrow ? 'Tomorrow na National League. ' : ''}Try ${big.done ? 'complete am' : 'predict'}, make you know your ground. Finish am tonight, and I won’t remind you again this weekend.`]
        : mine.length ? [done ? started(done) : `${p.username}, you don accept to enter league, but to predict come dey tire you. Wetin dey sup? You dey dull o!`,
          done ? 'Oya, complete your predictions before kick-off.' : 'Oya, drop score before kick-off.']
          : [big.done ? started(big.done, 'National League match', 'National League matches') : `How far, ${p.username}? National League don reach, and you never predict o!`,
            `Oya, ${big.done ? 'complete am' : 'drop score'} before kick-off. Make we see who sabi ball pass!`],
      button: { text: 'Predict now', url: !mine.length ? `${address}/#/top/finish` : all.length === 1 ? `${address}/#/league/${mine[0].league}/finish` : `${address}/#/` },
    }]);
  }
  await db.batch(notes);
  return deliver(mail, address, letters);
}

// One email when a whole league is over, never after each match. Leagues that end on the same day wait for each other until the next morning.
export async function sendResults(db, mail, address, now = Date.now()) {
  if (!mail || !address || !between(now, DAYTIME)) return 0;
  const room = await roomFor(db, now);
  if (room <= 0) return 0;
  const OVER = "('FINISHED','CANCELLED','AWARDED')";
  const found = await db.all(`SELECT r.user_id id, r.token, e.email, u.username, l.id league, l.name
    FROM (SELECT DISTINCT x.league_id id FROM matches m JOIN league_matches x ON x.match_id = m.id WHERE m.kickoff > ? AND m.status = 'FINISHED') recent
    JOIN leagues l ON l.id = recent.id JOIN members me ON me.league_id = l.id JOIN mail_on r ON r.user_id = me.user_id
    JOIN emails e ON e.user_id = r.user_id JOIN users u ON u.id = r.user_id
    WHERE NOT EXISTS (SELECT 1 FROM league_matches x JOIN matches m ON m.id = x.match_id WHERE x.league_id = l.id AND m.status NOT IN ${OVER})
      AND (SELECT COUNT(*) FROM members WHERE league_id = l.id) > 1
      AND NOT EXISTS (SELECT 1 FROM suspended s WHERE s.user_id = r.user_id)
      AND NOT EXISTS (SELECT 1 FROM mail_told t WHERE t.user_id = r.user_id AND t.kind = 'ended:' || l.id)
      AND NOT EXISTS (SELECT 1 FROM mail_told t WHERE t.user_id = r.user_id AND t.kind = 'results' AND t.time >= ?)
    ORDER BY r.user_id, l.id LIMIT 40`, now - NEWS, startOfDay(now));
  const ids = [...new Set(found.map((f) => f.id))].slice(0, room);
  if (!ids.length) return 0;
  const mine = found.filter((f) => ids.includes(f.id)), leagues = [...new Set(mine.map((f) => f.league))];
  const players = await db.all(`SELECT x.league_id league, u.id, u.username, COALESCE(SUM(${SCORE_SQL}), 0) points, ${COUNTS_SQL}, ${nearSql('x.league_id')}
    FROM members x JOIN users u ON u.id = x.user_id LEFT JOIN predictions p ON p.league_id = x.league_id AND p.user_id = x.user_id
      LEFT JOIN matches m ON m.id = p.match_id AND m.status = 'FINISHED'
    WHERE x.league_id IN (${leagues.map(() => '?')}) GROUP BY x.league_id, u.id`, ...leagues);
  const tables = new Map(leagues.map((id) => [id, rank(players.filter((p) => p.league === id))]));
  const letters = [], notes = [];
  for (const id of ids) {
    const ended = mine.filter((f) => f.id === id), [p] = ended;
    const results = ended.map((l) => {
      const table = tables.get(l.league), me = table.find((x) => x.id === id), top = table.filter((x) => x.position === 1);
      const shared = table.filter((x) => x.position === me?.position).length > 1;
      return { ...l, me, of: table.length, won: me?.position === 1, place: me && (shared ? `shared ${th(me.position)} place` : `came ${th(me.position)}`), top };
    }).filter((l) => l.me);
    notes.push(...ended.map((l) => told(id, `ended:${l.league}`, now)));
    if (!results.length) continue;
    notes.push(told(id, 'results', now), written(now));
    const [one] = results, points = (n) => count(n, 'point', 'points');
    const alone = one.won && one.top.length === 1, clap = (top) => `Make we clap for ${names(top.map((x) => x.username))}!`;
    letters.push([p, results.length === 1 ? {
      subject: alone ? `${p.username}, you won “${one.name}”!` : `“${one.name}” has ended: you ${one.place}`,
      facts: [`You ${one.place} out of ${one.of}, with ${points(one.me.points)}`,
        ...(alone ? [] : [`${one.top.length > 1 ? 'Winners' : 'Winner'}: ${names(one.top.map((x) => x.username))}, with ${points(one.top[0].points)}`])],
      lines: alone ? [`${p.username}, you sabi ball! “${one.name}” don finish, and na you top am.`, `Boarders, make una clap for ${p.username}!`]
        : [`${p.username}, “${one.name}” don finish.`, one.won ? 'You dey for top. Well done!' : clap(one.top)],
      button: { text: 'See the final table', url: `${address}/#/league/${one.league}/table` },
    } : {
      subject: `${p.username}, ${results.length} of your leagues have ended`,
      facts: [...results.slice(0, 5).map((l) => (l.won && l.top.length === 1 ? `${l.name}: you won!` : `${l.name}: you ${l.place} out of ${l.of}. ${l.top.length > 1 ? 'Winners' : 'Winner'}: ${names(l.top.map((x) => x.username))}`)),
        ...(results.length > 5 ? [`And ${results.length - 5} more`] : [])],
      lines: [`${p.username}, your leagues don finish. See how you do:`, 'Well played, Boarder.'],
      button: { text: 'See My Record', url: `${address}/#/history` },
    }]);
  }
  await db.batch(notes);
  return deliver(mail, address, letters);
}
