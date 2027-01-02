// The Comeboard National League: every weekend, everyone predicts the same matches.
// A season is 4 weekends, and a player's best 3 count. Whatever happened in the one left out, goals off too, doesn't count.
// Nothing here is linked to friends' leagues or to money.
import { COMPETITIONS } from './matches.js';
import { COUNTS_NOW, COUNTS_SQL, dayOf, LIVE, MOST_OFF, SCORE_SQL } from './scoring.js';

const HOUR = 3_600_000, DAY = 24 * HOUR, WEEK = 7 * DAY;
const START = Date.UTC(2027, 0, 1); // the Friday of season 1, weekend 1
export const WEEKENDS = 4, BEST = 3, MATCHES = 10;
const FEWEST = 5;           // no National League on a weekend with fewer matches than this, such as in the summer
const MIN_FOR_TROPHIES = 10; // a season needs this many players before its top 3 get trophies
const LISTED = 10, LISTED_FULL = 100; // on the page, and on the full-screen table

// How many matches to take from each competition. If there are not enough, more come from these, then from EXTRA.
const TAKE = { PL: 3, PD: 2, SA: 2, BL1: 2, FL1: 1 };
const EXTRA = ['ELC', 'PPL', 'DED', 'BSA'];
// Matches with these teams are chosen first.
const BIG = new Set(['Arsenal', 'Chelsea', 'Liverpool', 'Man United', 'Man City', 'Tottenham', 'Newcastle', 'Real Madrid', 'Barça', 'Barcelona', 'Atleti', 'Atlético Madrid',
  'Juventus', 'Inter', 'Milan', 'Napoli', 'Roma', 'Bayern', 'Dortmund', 'Leverkusen', 'RB Leipzig', 'PSG', 'Marseille', 'Monaco', 'Olympique Lyon']);

// The Friday this moment belongs to. A new weekend begins on the Tuesday before it, so there is time to predict.
export const fridayOf = (time) => START + Math.floor((time + 3 * DAY - START) / WEEK) * WEEK;
const placeInSeason = (friday) => { const n = Math.round((friday - START) / WEEK); return { season: Math.floor(n / WEEKENDS) + 1, week: (n % WEEKENDS) + 1 }; };

export function choose(matches) {
  const big = (m) => BIG.has(m.home) + BIG.has(m.away);
  const best = [...matches].sort((a, b) => big(b) - big(a) || a.kickoff - b.kickoff || (a.id < b.id ? -1 : 1));
  const from = (codes) => { const names = codes.map((c) => COMPETITIONS[c][1]); return best.filter((m) => names.includes(m.competition)); };
  const picked = new Set(Object.entries(TAKE).flatMap(([code, n]) => from([code]).slice(0, n)));
  for (const m of [...from(Object.keys(TAKE)), ...from(EXTRA)]) if (picked.size < MATCHES) picked.add(m);
  return [...picked];
}

// Runs every 5 minutes.
export async function runNational(db, now = Date.now()) {
  await makeRound(db, now);
  await countPoints(db, now);
  await endSeason(db, now);
}

async function makeRound(db, now) {
  const friday = fridayOf(now), { season, week } = placeInSeason(friday);
  if (season < 1 || await db.get('SELECT 1 FROM national_rounds WHERE friday = ?', friday)) return;
  // From Friday noon until the last Sunday night games. Only matches with a confirmed time.
  const matches = choose(await db.all(`SELECT id, competition, home, away, kickoff FROM matches m WHERE kickoff > ? AND kickoff < ? AND status = 'TIMED'
    AND NOT EXISTS (SELECT 1 FROM national_matches WHERE match_id = m.id)`, Math.max(friday + 12 * HOUR, now + 2 * HOUR), friday + 3 * DAY + 3 * HOUR));
  if (matches.length < FEWEST || (matches.length < MATCHES && now < friday - DAY)) return; // more may still arrive
  await db.batch([
    ['INSERT INTO national_rounds VALUES (?, ?, ?) ON CONFLICT DO NOTHING', friday, season, week],
    ['INSERT INTO national_matches (match_id, friday) SELECT value, ? FROM json_each(?) WHERE true ON CONFLICT DO NOTHING', friday, JSON.stringify(matches.map((m) => m.id))],
  ]);
}

// Every score counts, also while the match is being played, unless the match was moved to another week.
const DONE = `${COUNTS_NOW} AND m.kickoff < n.friday + 4 * 86400000`;
const RESULT = `CASE WHEN ${DONE} THEN m.home_score || '-' || m.away_score END`;
const BETTER = 'points DESC, exact DESC, difference DESC, winner DESC, off ASC';
// The most goals off a weekend can give so far, which is what someone who predicted nothing gets. friday is where the weekend is.
const ALL_MISSED = (friday) => `(SELECT COUNT(*) * ${MOST_OFF} FROM national_matches n JOIN matches m ON m.id = n.match_id WHERE n.friday = ${friday} AND ${DONE})`;
const OFF_SAVED = `COALESCE(SUM(${MOST_OFF} - MIN(${MOST_OFF}, ABS(p.home - m.home_score) + ABS(p.away - m.away_score))), 0)`;
const PLAYING = 'NOT EXISTS (SELECT 1 FROM suspended WHERE user_id = u.id)';

// The tables are read by everyone who opens the page, and again every 30 seconds while a match is played.
// So each one is kept as a single row, in order, and made again only when something in it changes.
const PARTS = ['id', 'username', 'position', 'spot', 'points', 'exact', 'difference', 'winner', 'off', 'played', 'before'];
const keepTable = (period) => [`INSERT INTO national_tables SELECT ?, json_group_array(json_array(${PARTS.join(', ')}) ORDER BY spot) FROM (
    SELECT u.id, u.username, RANK() OVER (ORDER BY ${BETTER}) position, ROW_NUMBER() OVER (ORDER BY ${BETTER}, u.username) spot, n.points, n.exact, n.difference, n.winner, n.off, n.played, b.position before
    FROM national_scores n JOIN users u ON u.id = n.user_id LEFT JOIN national_before b ON b.period = n.period AND b.user_id = n.user_id WHERE n.period = ? AND ${PLAYING})
  WHERE true ON CONFLICT(period) DO UPDATE SET list = excluded.list WHERE list != excluded.list`, period, period];
const keepCount = (friday) => [`INSERT INTO national_tables SELECT ?, COUNT(DISTINCT p.user_id) FROM national_matches n JOIN national_picks p ON p.match_id = n.match_id WHERE n.friday = ?
  ON CONFLICT(period) DO UPDATE SET list = excluded.list`, `in:${friday}`, friday];
// Everything is made again after someone is locked out, let back in or deletes their account.
export const FORGET_TABLES = ['DELETE FROM national_tables'];

async function kept(db, period, make) {
  const read = () => db.get('SELECT list FROM national_tables WHERE period = ?', period);
  const row = await read() ?? (await db.run(...make), await read());
  return JSON.parse(row?.list ?? '[]');
}
const everyone = async (db, period) => (await kept(db, period, keepTable(period))).map((row) => Object.fromEntries(PARTS.map((part, i) => [part, row[i]])));
const playersIn = async (db, friday) => Number(await kept(db, `in:${friday}`, keepCount(friday)));
const fridaysOf = async (db, matches) => (await db.all('SELECT DISTINCT friday FROM national_matches WHERE match_id IN (SELECT value FROM json_each(?))', JSON.stringify(matches))).map((n) => n.friday);
// Put around a change to someone's picks: takes them out of the count before it, and back in after it if they have one.
const countAgain = (user, friday, by) => [`UPDATE national_tables SET list = list + ? WHERE period = ?
  AND EXISTS (SELECT 1 FROM national_matches n JOIN national_picks p ON p.match_id = n.match_id AND p.user_id = ? WHERE n.friday = ?)`, by, `in:${friday}`, user, friday];

export async function countPoints(db, now = Date.now()) {
  // What everyone said, once a match has started. Before that, nobody can see it.
  await db.run(`UPDATE national_matches SET crowd = (SELECT json_array(COALESCE(SUM(home > away), 0), COALESCE(SUM(home = away), 0), COALESCE(SUM(home < away), 0))
      FROM national_picks WHERE match_id = national_matches.match_id)
    WHERE friday >= ? AND crowd IS NULL AND (SELECT kickoff FROM matches WHERE id = match_id) <= ?`, now - 10 * DAY, now);

  await rememberPlaces(db, now);

  // A weekend is added up again whenever one of its scores is new, changed or taken back.
  const round = await db.get(`SELECT r.friday, r.season FROM national_matches n JOIN national_rounds r ON r.friday = n.friday JOIN matches m ON m.id = n.match_id
    WHERE (n.friday >= ? AND n.counted IS NOT ${RESULT}) OR (n.friday >= ? AND n.counted IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM national_scores WHERE period = 'week:' || n.friday)
      AND EXISTS (SELECT 1 FROM national_matches x JOIN national_picks p ON p.match_id = x.match_id WHERE x.friday = n.friday AND p.user_id NOT IN (SELECT user_id FROM suspended)))
    ORDER BY n.friday LIMIT 1`, now - 14 * DAY, now - 40 * DAY); // the second part is for a weekend that was counted before goals off were
  if (!round) return;
  // Only the rows that changed are written. left: who still belongs in it, so anyone else is taken out.
  const add = (period, left, of, from, ...values) => [
    [`INSERT INTO national_scores (period, user_id, points, exact, difference, winner, off, played) ${from}
      ON CONFLICT(period, user_id) DO UPDATE SET points = excluded.points, exact = excluded.exact, difference = excluded.difference, winner = excluded.winner, off = excluded.off, played = excluded.played
      WHERE (points, exact, difference, winner, off, played) != (excluded.points, excluded.exact, excluded.difference, excluded.winner, excluded.off, excluded.played)`, period, ...values],
    [`DELETE FROM national_scores WHERE period = ? AND user_id NOT IN (${left})`, period, of],
    keepTable(period),
  ];
  await db.batch([
    ...add(`week:${round.friday}`, `SELECT p.user_id FROM national_matches n JOIN national_picks p ON p.match_id = n.match_id WHERE n.friday = ? AND NOT EXISTS (SELECT 1 FROM suspended WHERE user_id = p.user_id)`, round.friday, `SELECT ?, p.user_id, SUM(${SCORE_SQL}), ${COUNTS_SQL}, ${ALL_MISSED('?')} - ${OFF_SAVED}, COUNT(*) >= (SELECT COUNT(*) FROM national_matches WHERE friday = ?)
      FROM national_picks p JOIN (SELECT n.friday, n.match_id id, CASE WHEN ${DONE} THEN m.home_score END home_score, CASE WHEN ${DONE} THEN m.away_score END away_score
        FROM national_matches n JOIN matches m ON m.id = n.match_id WHERE n.friday = ?) m ON m.id = p.match_id
      WHERE NOT EXISTS (SELECT 1 FROM suspended WHERE user_id = p.user_id) GROUP BY p.user_id`, round.friday, round.friday, round.friday),
    // Every weekend is there for everyone who played in the season. One they skipped has no points and every match missed.
    ...add(`season:${round.season}`, `SELECT s.user_id FROM national_rounds o JOIN national_scores s ON s.period = 'week:' || o.friday WHERE o.season = ?`, round.season, `SELECT ?, user_id, SUM(points), SUM(exact), SUM(difference), SUM(winner), SUM(off), MAX(weeks) FROM (
        SELECT a.*, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY ${BETTER}) n, SUM(came) OVER (PARTITION BY user_id) weeks FROM (
          SELECT u.user_id, COALESCE(w.points, 0) points, COALESCE(w.exact, 0) exact, COALESCE(w.difference, 0) difference, COALESCE(w.winner, 0) winner,
            COALESCE(w.off, ${ALL_MISSED('r.friday')}) off, w.user_id IS NOT NULL came
          FROM national_rounds r CROSS JOIN (SELECT DISTINCT s.user_id FROM national_scores s JOIN national_rounds o ON s.period = 'week:' || o.friday WHERE o.season = ?) u
            LEFT JOIN national_scores w ON w.period = 'week:' || r.friday AND w.user_id = u.user_id WHERE r.season = ?) a)
      WHERE n <= ${BEST} GROUP BY user_id`, round.season, round.season),
    [`UPDATE national_matches AS n SET counted = (SELECT ${RESULT} FROM matches m WHERE m.id = n.match_id) WHERE friday = ?`, round.friday],
  ]);
}

// On each day with matches, just before the first one counts, everyone's place is noted down. The arrows compare with it.
async function rememberPlaces(db, now) {
  const last = await db.get(`SELECT m.kickoff, r.friday, r.season FROM national_matches n JOIN matches m ON m.id = n.match_id JOIN national_rounds r ON r.friday = n.friday
    WHERE n.friday >= ? AND ${DONE} ORDER BY m.kickoff DESC LIMIT 1`, now - 10 * DAY);
  if (!last) return;
  const day = String(dayOf(last.kickoff));
  if ((await db.get("SELECT value FROM settings WHERE name = 'national-day'"))?.value === day) return;
  await db.batch([
    ['DELETE FROM national_before'],
    [`INSERT INTO national_before SELECT n.period, n.user_id, ROW_NUMBER() OVER (PARTITION BY n.period ORDER BY ${BETTER}, u.username) FROM national_scores n JOIN users u ON u.id = n.user_id
      WHERE n.period IN (?, ?) AND ${PLAYING}`, `week:${last.friday}`, `season:${last.season}`],
    FORGET_TABLES, // the arrows are in them
    ["INSERT INTO settings VALUES ('national-day', ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value", day],
  ]);
}

// On the Wednesday after a season's last weekend, everyone's place is written down for good and the top 3 get trophies.
async function endSeason(db, now) {
  // The newest season whose last Friday is at least 5 days ago.
  const season = Math.floor((now - 5 * DAY - START + WEEK) / (WEEKENDS * WEEK));
  const done = await db.get("SELECT value FROM settings WHERE name = 'national-season'");
  if (season < 1 || Number(done?.value ?? 0) >= season) return;
  await db.batch([
    ["INSERT INTO settings VALUES ('national-season', ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value", String(season)],
    [`INSERT INTO national_finishes SELECT ?, user_id, RANK() OVER (ORDER BY ${BETTER}), COUNT(*) OVER () FROM national_scores WHERE period = ? ON CONFLICT DO NOTHING`, season, `season:${season}`],
    [`INSERT INTO trophies SELECT f.user_id, 'national:' || f.season, f.position, 'Season ' || f.season, ? FROM national_finishes f JOIN national_scores p ON p.period = 'season:' || f.season AND p.user_id = f.user_id
      WHERE f.season = ? AND f.position <= 3 AND f.players >= ${MIN_FOR_TROPHIES} AND p.points > 0 ON CONFLICT DO NOTHING`, now, season],
    [`INSERT INTO trophy_stories SELECT f.user_id, 'national:' || f.season, f.players, p.points, NULL FROM national_finishes f JOIN national_scores p ON p.period = 'season:' || f.season AND p.user_id = f.user_id
      JOIN trophies t ON t.user_id = f.user_id AND t.source = 'national:' || f.season WHERE f.season = ? ON CONFLICT DO NOTHING`, season],
  ]);
}

const placeOf = (list, user) => {
  const p = user && list.find((x) => x.id === user);
  return p ? { position: p.position, spot: p.spot, players: list.length, points: p.points, exact: p.exact, difference: p.difference, winner: p.winner, off: p.off, played: p.played } : null;
};
// One player's place in a weekend or a season, or null.
export const standing = async (db, period, user) => (user ? placeOf(await everyone(db, period), user) : null);

async function table(db, period, user, listed) {
  const list = await everyone(db, period), you = placeOf(list, user);
  const moved = (p) => (p.before ? p.before - p.spot : null);
  return { list: list.slice(0, listed).map((p) => ({ username: p.username, position: p.position, spot: p.spot, points: p.points, exact: p.exact, difference: p.difference, winner: p.winner, off: p.off, moved: moved(p), you: p.id === user })),
    you: you && { ...you, moved: moved(list[you.spot - 1]) } };
}

const POSSIBLE = ['TIMED', 'SCHEDULED'];
// The newest season that is over: who came first, for the celebration. Null until a season had enough players.
async function lastSeason(db, user) {
  const top = await db.all(`SELECT f.season, f.position, f.players, u.id, u.username, p.points, p.exact, p.difference, p.winner, p.off FROM national_finishes f JOIN users u ON u.id = f.user_id
    JOIN national_scores p ON p.period = 'season:' || f.season AND p.user_id = f.user_id JOIN trophies t ON t.user_id = f.user_id AND t.source = 'national:' || f.season
    WHERE f.season = (SELECT MAX(season) FROM national_finishes) ORDER BY f.position, u.username LIMIT 5`);
  if (!top.length) return null;
  return { season: top[0].season, players: top[0].players, table: top.map(({ id, season, players, ...p }, i) => ({ ...p, spot: i + 1, you: id === user })) };
}

// Each weekend of a player's season, and whether it is one of the best that count. The same order as in the season's table.
async function weeksOf(db, season, user) {
  const list = await db.all(`SELECT r.week, COALESCE(w.points, 0) points, COALESCE(w.exact, 0) exact, COALESCE(w.difference, 0) difference, COALESCE(w.winner, 0) winner,
      COALESCE(w.off, ${ALL_MISSED('r.friday')}) off, w.user_id IS NOT NULL came FROM national_rounds r
    LEFT JOIN national_scores w ON w.period = 'week:' || r.friday AND w.user_id = ? WHERE r.season = ? ORDER BY ${BETTER}`, user, season);
  return list.map((w, i) => ({ ...w, came: !!w.came, counts: i < BEST })).sort((a, b) => a.week - b.week);
}

export async function showNational(db, user, now, editStop, full = false) {
  const friday = fridayOf(now), next = { ...placeInSeason(friday), friday, opens: friday + WEEK - 3 * DAY };
  const round = await db.get('SELECT * FROM national_rounds ORDER BY friday DESC LIMIT 1');
  if (!round) return { ...next, ready: false, matches: [], players: 0, weekend: null, all: null, last: null, live: false };
  const listed = full ? LISTED_FULL : LISTED;
  const [matches, picks, players, weekend, all, last] = await Promise.all([
    db.all('SELECT m.*, n.crowd FROM national_matches n JOIN matches m ON m.id = n.match_id WHERE n.friday = ? ORDER BY m.kickoff, m.home', round.friday),
    db.all(`SELECT p.* FROM national_picks p JOIN national_matches n ON n.match_id = p.match_id WHERE n.friday = ? AND p.user_id = ?`, round.friday, user ?? 0),
    playersIn(db, round.friday),
    table(db, `week:${round.friday}`, user, listed), table(db, `season:${round.season}`, user, listed), lastSeason(db, user)]);
  const weeks = user && weekend.you || all.you ? await weeksOf(db, round.season, user) : [];
  const points = new Map((await db.all(`SELECT p.match_id id, ${SCORE_SQL} points FROM national_matches n JOIN national_picks p ON p.match_id = n.match_id JOIN matches m ON m.id = n.match_id
    WHERE n.friday = ? AND p.user_id = ? AND ${DONE}`, round.friday, user ?? 0)).map((p) => [p.id, p.points]));
  return { season: round.season, week: round.week, friday: round.friday, ready: round.friday === friday, opens: next.opens, players, weekend, all, last, weeks,
    live: matches.some((m) => LIVE.includes(m.status)),
    matches: matches.map((m) => {
      const mine = picks.find((p) => p.match_id === m.id), started = m.kickoff <= now;
      return { id: m.id, competition: m.competition, home: m.home, away: m.away, kickoff: m.kickoff, status: m.status, homeScore: m.home_score, awayScore: m.away_score,
        open: !started && POSSIBLE.includes(m.status) && m.kickoff < round.friday + 4 * DAY, editUntil: m.kickoff - editStop, crowd: started && m.crowd ? JSON.parse(m.crowd) : null, others: [],
        mine: mine ? { home: mine.home, away: mine.away, points: points.get(m.id) ?? null, you: true } : null };
    }) };
}

// A save only replaces the score the page knew about. lastKnown gives the three values NOT_NEWER asks for. An older page that doesn't say what it knew saves as before.
export const NOT_NEWER = (table) => `(? = 0 OR (${table}.home = ? AND ${table}.away = ?) OR (${table}.home = excluded.home AND ${table}.away = excluded.away))`;
export const lastKnown = (p) => [p.was === undefined ? 0 : 1, p.was?.home ?? null, p.was?.away ?? null];

// The database checks the times as it saves, like in friends' leagues: new scores until kick-off, changes until editStop before.
export async function savePicks(db, user, list, now, editStop) {
  const fridays = await fridaysOf(db, list.map((p) => String(p.match)));
  const results = (await db.batch([...fridays.map((f) => countAgain(user, f, -1)), ...list.map((p) => [`INSERT INTO national_picks SELECT ?, m.id, ?, ?, ? FROM national_matches n JOIN matches m ON m.id = n.match_id
    WHERE m.id = ? AND m.kickoff > ? AND m.kickoff < n.friday + 4 * 86400000 AND m.status IN ('TIMED','SCHEDULED')
    ON CONFLICT DO UPDATE SET home = excluded.home, away = excluded.away WHERE (SELECT kickoff FROM matches WHERE id = excluded.match_id) > ? AND ${NOT_NEWER('national_picks')}`,
  user, p.home, p.away, now, String(p.match), now, now + editStop, ...lastKnown(p)]), ...fridays.map((f) => countAgain(user, f, 1))])).slice(fridays.length);
  return list.filter((p, i) => results[i].changes).map((p) => String(p.match)); // the matches that were saved
}

// Takes a saved score away again, only while it could still be changed.
export async function removePick(db, user, match, now, editStop) {
  const fridays = await fridaysOf(db, [match]);
  const results = await db.batch([...fridays.map((f) => countAgain(user, f, -1)), [`DELETE FROM national_picks WHERE user_id = ? AND match_id = ?
    AND (SELECT kickoff FROM matches WHERE id = national_picks.match_id AND status IN ('TIMED','SCHEDULED')) > ?`, user, match, now + editStop], ...fridays.map((f) => countAgain(user, f, 1))]);
  return results[fridays.length].changes > 0;
}
