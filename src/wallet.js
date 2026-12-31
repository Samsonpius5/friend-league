// The play-money wallet. No real money goes in or out.
// Every movement is a new line in the wallet table, and lines are never changed or deleted.
// A player's balance is START plus all their lines.
import { COUNTS_SQL, nearSql, rank, SCORE_SQL } from './scoring.js';
import { wasDeleted } from './news.js';
import { payouts, sharesOf } from '../public/words.js';

export const START = 10_000;           // what everyone begins with
export const MAX_BALANCE = 10_000_000; // nobody can add more than this
const TOTAL = 'COALESCE((SELECT SUM(amount) FROM wallet WHERE user_id = ?), 0)';

export const balanceOf = async (db, user) => START + (await db.get(`SELECT ${TOTAL} n`, user)).n;

// Takes money out. If there isn't enough, the amount is empty, the database refuses the line,
// and everything saved together with it is undone.
const ENOUGH = `CASE WHEN ${START} + ${TOTAL} >= ? THEN -? END`;
export const isShort = (error) => /NOT NULL constraint failed: wallet\.amount/.test(error?.message);
export const withdraw = (user, amount, now) => [`INSERT INTO wallet (user_id, league_id, kind, amount, time)
  SELECT ?, NULL, 'withdraw', ${ENOUGH}, ?`, user, user, amount, amount, now];

// Puts a player's stake into a league they are in, unless it is already there.
export const stake = (user, code, amount, now) => [`INSERT INTO wallet (user_id, league_id, kind, amount, time)
  SELECT x.user_id, x.league_id, 'stake', ${ENOUGH}, ? FROM members x JOIN leagues l ON l.id = x.league_id
  WHERE x.user_id = ? AND l.code = ?
    AND COALESCE((SELECT SUM(amount) FROM wallet WHERE user_id = x.user_id AND league_id = x.league_id), 0) = 0`,
  user, amount, amount, now, user, code];

// Gives a stake back to someone who leaves before the first match.
export const giveBack = (user, league, now) => [`INSERT INTO wallet (user_id, league_id, kind, amount, time)
  SELECT user_id, league_id, 'back', -SUM(amount), ? FROM wallet WHERE user_id = ? AND league_id = ?
  GROUP BY user_id, league_id HAVING SUM(amount) < 0`, now, user, league];

// Calls off a one-on-one bet: everyone gets their stake back, and the bet disappears for both people.
// The line in paid_leagues also stops anyone from accepting it later.
export const callOff = (league, now) => [
  ['INSERT INTO paid_leagues VALUES (?) ON CONFLICT DO NOTHING', league],
  [`INSERT INTO wallet (user_id, league_id, kind, amount, time)
    SELECT user_id, league_id, 'cancel', -SUM(amount), ? FROM wallet WHERE league_id = ?
    GROUP BY user_id, league_id HAVING SUM(amount) < 0`, now, league],
  ['DELETE FROM predictions WHERE league_id = ?', league],
  ['DELETE FROM members WHERE league_id = ?', league],
];

// Deletes a league. Unless the winners were already paid, everyone gets their stake back.
// Everything is copied into deleted_leagues first, so the site owner can bring it back.
// If the winners are paid at the very same moment, the second line fails and nothing at all happens.
export const deleteLeague = (league, by, paid, now) => {
  const [, refund, ...clear] = callOff(league, now);
  return [
    [`INSERT INTO deleted_leagues SELECT l.id, ?, ?, COALESCE((SELECT public FROM league_info WHERE league_id = l.id), 0), ?,
        EXISTS (SELECT 1 FROM settled_leagues WHERE league_id = l.id),
        CASE WHEN ? THEN '[]' ELSE (SELECT json_group_array(json_array(user_id, n)) FROM
          (SELECT user_id, -SUM(amount) n FROM wallet WHERE league_id = l.id GROUP BY user_id HAVING SUM(amount) < 0)) END,
        (SELECT json_group_array(json_array(user_id, joined)) FROM members WHERE league_id = l.id),
        (SELECT json_group_array(json_array(user_id, match_id, home, away, created)) FROM predictions WHERE league_id = l.id)
      FROM leagues l WHERE l.id = ?`, now, by, paid ? 1 : 0, paid ? 1 : 0, league],
    wasDeleted(league, by, now),
    ...(paid ? [] : [['INSERT INTO paid_leagues VALUES (?)', league], refund]),
    ...clear,
    ['UPDATE league_info SET public = 0 WHERE league_id = ?', league],
    ['UPDATE reports SET handled = 1 WHERE league_id = ? AND user_id = 0', league],
  ];
};

// Brings a deleted league back exactly as it was. The stakes leave the wallets again,
// and if one player no longer has enough, nothing changes for anyone.
export const restoreLeague = (d, now) => [
  ...JSON.parse(d.stakes).map(([user, amount]) => [`INSERT INTO wallet (user_id, league_id, kind, amount, time)
    SELECT ?, ?, 'stake', ${ENOUGH}, ?`, user, d.league_id, user, amount, amount, now]),
  ['INSERT INTO members SELECT league_id, m.value->>0, m.value->>1 FROM deleted_leagues d, json_each(d.members) m WHERE league_id = ?', d.league_id],
  [`INSERT INTO predictions (league_id, user_id, match_id, home, away, created)
    SELECT league_id, p.value->>0, p.value->>1, p.value->>2, p.value->>3, p.value->>4
    FROM deleted_leagues d, json_each(d.predictions) p WHERE league_id = ?`, d.league_id],
  ['UPDATE league_info SET public = ? WHERE league_id = ?', d.public, d.league_id],
  ...(d.paid ? [] : [['DELETE FROM paid_leagues WHERE league_id = ?', d.league_id]]),
  ...(d.settled ? [] : [['DELETE FROM settled_leagues WHERE league_id = ?', d.league_id]]),
  ["DELETE FROM notices WHERE league_id = ? AND type = 'deleted'", d.league_id],
  ['DELETE FROM deleted_leagues WHERE league_id = ?', d.league_id],
];

// staked: does this league use wallets? Leagues made before wallets existed don't.
export const stateOf = async (db, league) => {
  const s = await db.get(`SELECT EXISTS (SELECT 1 FROM wallet WHERE league_id = ?) staked,
    EXISTS (SELECT 1 FROM paid_leagues WHERE league_id = ?) paid`, league, league);
  return { staked: !!s.staked, paid: !!s.paid };
};

// While money is switched off: gives back every stake that is still in a league with matches to come.
// Leagues that are over are paid by payWinners as usual, so nobody loses anything either way.
export const returnStakes = (db, now = Date.now()) => db.run(`INSERT INTO wallet (user_id, league_id, kind, amount, time)
  SELECT w.user_id, w.league_id, 'back', -SUM(w.amount), ? FROM wallet w WHERE w.league_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM paid_leagues WHERE league_id = w.league_id)
    AND EXISTS (SELECT 1 FROM league_matches x JOIN matches m ON m.id = x.match_id
      WHERE x.league_id = w.league_id AND m.status NOT IN ('FINISHED','CANCELLED','AWARDED'))
  GROUP BY w.user_id, w.league_id HAVING SUM(w.amount) < 0`, now);

// Pays every league whose matches are all over. The line in paid_leagues means it can only happen once.
export async function payWinners(db, now = Date.now()) {
  const leagues = await db.all(`SELECT a.league_id id, a.first amount, r.format FROM league_amounts a
    LEFT JOIN league_rules r ON r.league_id = a.league_id
    WHERE NOT EXISTS (SELECT 1 FROM paid_leagues WHERE league_id = a.league_id)
      AND (SELECT SUM(amount) FROM wallet WHERE league_id = a.league_id) < 0
      AND NOT EXISTS (SELECT 1 FROM league_matches x JOIN matches m ON m.id = x.match_id
        WHERE x.league_id = a.league_id AND m.status NOT IN ('FINISHED','CANCELLED','AWARDED')) LIMIT 5`);
  for (const l of leagues) {
    // The same table as the league page, including people who never predicted.
    const table = rank(await db.all(`SELECT u.id, u.username, COALESCE(SUM(CASE WHEN m.id IS NOT NULL THEN ${SCORE_SQL} END), 0) points,
        ${COUNTS_SQL}, ${nearSql('x.league_id')}
      FROM members x JOIN users u ON u.id = x.user_id
        LEFT JOIN predictions p ON p.league_id = x.league_id AND p.user_id = x.user_id
        LEFT JOIN matches m ON m.id = p.match_id AND m.status = 'FINISHED' AND m.home_score IS NOT NULL AND m.away_score IS NOT NULL
      WHERE x.league_id = ? GROUP BY u.id`, l.id));
    const stakes = new Map((await db.all(`SELECT user_id id, -SUM(amount) n FROM wallet WHERE league_id = ?
      GROUP BY user_id HAVING SUM(amount) != 0`, l.id)).map((s) => [s.id, s.n]));
    // Only share out what was really put in. If anything doesn't add up, everyone gets their own money back.
    const fair = stakes.size === table.length && table.every((p) => stakes.get(p.id) === l.amount);
    const gets = fair ? payouts(l.format, table, l.amount).map((g) => [table.find((p) => p.username === g.username).id, g.gets])
      : [...stakes].filter(([, n]) => n > 0);
    const lines = gets.filter(([, n]) => n > 0).map(([id, n]) => [id, l.id, fair && (n > l.amount || (n < l.amount && sharesOf(l.format))) ? 'win' : 'back', n, now]);
    await db.batch([
      ['INSERT INTO paid_leagues VALUES (?)', l.id],
      [`INSERT INTO wallet (user_id, league_id, kind, amount, time)
        SELECT value->>0, value->>1, value->>2, value->>3, value->>4 FROM json_each(?)`, JSON.stringify(lines)],
    ]);
  }
  return leagues.length;
}
