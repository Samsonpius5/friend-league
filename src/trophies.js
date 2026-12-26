// Gives out trophies and adds up the monthly top players list. Runs every 5 minutes.
import { rank, SCORE_SQL } from './scoring.js';

const DAY = 86_400_000;
const MIN_FOR_WINNER = 3;  // a league needs this many people predicting before its winner gets a trophy
const MIN_FOR_TOP3 = 5;    // and this many before second and third do
const MIN_FOR_MONTH = 10;  // the monthly top 3 needs this many players
export const monthOf = (time) => new Date(time).toISOString().slice(0, 7);
const OVER = "('FINISHED','CANCELLED','AWARDED')";

export async function giveTrophies(db, now = Date.now()) {
  // 1. Monthly points. Only a player's first prediction for a match counts, so joining many leagues gives no advantage.
  const matches = await db.all(`SELECT id, kickoff FROM matches m WHERE kickoff > ? AND status = 'FINISHED'
    AND home_score IS NOT NULL AND away_score IS NOT NULL
    AND EXISTS (SELECT 1 FROM league_matches WHERE match_id = m.id)
    AND NOT EXISTS (SELECT 1 FROM counted_matches WHERE match_id = m.id) ORDER BY kickoff LIMIT 6`, now - 14 * DAY);
  for (const m of matches) {
    await db.batch([
      ['INSERT INTO counted_matches VALUES (?)', m.id],
      [`INSERT INTO monthly SELECT ?, user_id, points, exact FROM (
          SELECT p.user_id, ${SCORE_SQL} points, (p.home = m.home_score AND p.away = m.away_score) exact
          FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created, league_id) n FROM predictions WHERE match_id = ?) p
          JOIN matches m ON m.id = p.match_id WHERE p.n = 1) WHERE points > 0
        ON CONFLICT(month, user_id) DO UPDATE SET points = points + excluded.points, exact = exact + excluded.exact`,
        monthOf(m.kickoff), m.id],
    ]);
  }

  // 2. Trophies for leagues and one-on-ones that have finished.
  const leagues = await db.all(`SELECT l.id, l.name, COALESCE(i.kind, 'league') kind, COALESCE(i.public, 0) public, r.format
    FROM (SELECT DISTINCT x.league_id id FROM matches m JOIN league_matches x ON x.match_id = m.id
      WHERE m.kickoff > ? AND m.status IN ${OVER}) recent
    JOIN leagues l ON l.id = recent.id LEFT JOIN league_info i ON i.league_id = l.id LEFT JOIN league_rules r ON r.league_id = l.id
    WHERE NOT EXISTS (SELECT 1 FROM settled_leagues WHERE league_id = l.id)
      AND NOT EXISTS (SELECT 1 FROM league_matches x JOIN matches m ON m.id = x.match_id
        WHERE x.league_id = l.id AND m.status NOT IN ${OVER})
    LIMIT 4`, now - 14 * DAY);
  for (const l of leagues) {
    const players = rank(await db.all(`SELECT u.id, u.username, COALESCE(SUM(${SCORE_SQL}), 0) points,
        COALESCE(SUM(p.home = m.home_score AND p.away = m.away_score), 0) exact
      FROM members x JOIN users u ON u.id = x.user_id
        JOIN predictions p ON p.league_id = x.league_id AND p.user_id = x.user_id
        JOIN matches m ON m.id = p.match_id
      WHERE x.league_id = ? AND m.status = 'FINISHED' GROUP BY u.id`, l.id));
    const duel = l.kind === 'duel';
    const places = duel ? (players.length === 2 && players[1].position === 2 ? 1 : 0)
      : players.length >= MIN_FOR_TOP3 && l.format !== 'winner' ? 3 : players.length >= MIN_FOR_WINNER ? 1 : 0;
    const won = players.filter((p) => p.position <= places && p.points > 0);
    await db.batch([
      ['INSERT INTO settled_leagues VALUES (?)', l.id],
      save(won.map((p) => [p.id, `${duel ? 'duel' : 'league'}:${l.id}`, p.position, l.public ? l.name : '', now])),
    ]);
  }

  // 3. The best three of last month, a day after it ends so late scores are in.
  const [year, month] = monthOf(now - DAY).split('-').map(Number);
  const last = monthOf(Date.UTC(year, month - 2, 1));
  const done = await db.get("SELECT value FROM settings WHERE name = 'last-month'");
  if (done?.value !== last) {
    const best = await topPlayers(db, last, MIN_FOR_MONTH);
    await db.batch([
      ["INSERT INTO settings VALUES ('last-month', ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value", last],
      save(best.length < MIN_FOR_MONTH ? [] : best.filter((p) => p.position <= 3).map((p) => [p.id, 'month:' + last, p.position, last, now])),
    ]);
  }
}

const save = (rows) => [`INSERT INTO trophies SELECT value->>0, value->>1, value->>2, value->>3, value->>4
  FROM json_each(?) WHERE true ON CONFLICT DO NOTHING`, JSON.stringify(rows)];

export const topPlayers = async (db, month, limit = 10) => rank(await db.all(`SELECT u.id, u.username, b.points, b.exact
  FROM monthly b JOIN users u ON u.id = b.user_id
  WHERE b.month = ? AND NOT EXISTS (SELECT 1 FROM suspended WHERE user_id = u.id)
  ORDER BY b.points DESC, b.exact DESC LIMIT ?`, month, limit));
