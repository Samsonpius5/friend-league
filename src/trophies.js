// Gives out trophies. Runs every 5 minutes. The National League's trophies are in national.js.
import { COUNTS_SQL, nearSql, rank, SCORE_SQL } from './scoring.js';

const DAY = 86_400_000;
const MIN_FOR_WINNER = 3;  // a league needs this many people predicting before its winner gets a trophy
const MIN_FOR_TOP3 = 5;    // and this many before second and third do
const OVER = "('FINISHED','CANCELLED','AWARDED')";

export async function giveTrophies(db, now = Date.now()) {
  // Trophies for leagues and one-on-ones that have finished.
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
        ${COUNTS_SQL}, ${nearSql('x.league_id')}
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
      story(l.id, `${duel ? 'duel' : 'league'}:${l.id}`),
    ]);
  }

  // Trophies from before stories existed get theirs too, a few at a time.
  if (await db.get("SELECT 1 FROM settings WHERE name = 'old-stories'")) return;
  const old = await db.all(`SELECT DISTINCT source FROM trophies t WHERE (source LIKE 'league:%' OR source LIKE 'duel:%')
    AND NOT EXISTS (SELECT 1 FROM trophy_stories s WHERE s.user_id = t.user_id AND s.source = t.source) LIMIT 4`);
  await db.batch(old.length ? old.map(({ source }) => story(Number(source.split(':')[1]), source)) : [["INSERT INTO settings VALUES ('old-stories', 'done') ON CONFLICT DO NOTHING"]]);
}

// How many players it was won against, and with how many points. A deleted league has nothing left to count, so it says 0 players.
const story = (league, source) => [`INSERT INTO trophy_stories SELECT t.user_id, t.source,
    (SELECT COUNT(DISTINCT p.user_id) FROM predictions p JOIN members x ON x.league_id = p.league_id AND x.user_id = p.user_id JOIN matches m ON m.id = p.match_id
      WHERE p.league_id = ? AND m.status = 'FINISHED'),
    (SELECT SUM(${SCORE_SQL}) FROM predictions p JOIN matches m ON m.id = p.match_id WHERE p.league_id = ? AND p.user_id = t.user_id AND m.status = 'FINISHED'),
    (SELECT COUNT(*) FROM predictions p WHERE p.league_id = ? AND p.user_id = t.user_id)
  FROM trophies t WHERE t.source = ? ON CONFLICT DO NOTHING`, league, league, league, source];

const save = (rows) => [`INSERT INTO trophies SELECT value->>0, value->>1, value->>2, value->>3, value->>4
  FROM json_each(?) WHERE true ON CONFLICT DO NOTHING`, JSON.stringify(rows)];
