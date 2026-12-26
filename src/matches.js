// Where matches come from: football-data.org if there is a key, otherwise samples.
// To use a different score provider, change syncMatches().
const DAY = 86_400_000;
const isoDay = (time) => new Date(time).toISOString().slice(0, 10);

// Saves a whole list of matches in one go, and only writes the ones that changed.
const SAVE = `INSERT INTO matches (id, competition, home, away, kickoff, status, home_score, away_score, sample)
  SELECT value->>0, value->>1, value->>2, value->>3, value->>4, value->>5, value->>6, value->>7, value->>8
  FROM json_each(?) WHERE true
  ON CONFLICT(id) DO UPDATE SET competition = excluded.competition, home = excluded.home,
    away = excluded.away, kickoff = excluded.kickoff, status = excluded.status,
    home_score = excluded.home_score, away_score = excluded.away_score
  WHERE (kickoff, status, home, away) != (excluded.kickoff, excluded.status, excluded.home, excluded.away)
    OR home_score IS NOT excluded.home_score OR away_score IS NOT excluded.away_score`;

export function readMatch(m) {
  // Cup games that go to extra time are scored on the 90-minute result.
  const extra = m.score?.duration && m.score.duration !== 'REGULAR';
  const result = (extra && m.score.regularTime) || m.score?.fullTime || {};
  return ['fd-' + m.id, m.competition.name, m.homeTeam?.shortName || m.homeTeam?.name,
    m.awayTeam?.shortName || m.awayTeam?.name, Date.parse(m.utcDate), m.status,
    result.home ?? null, result.away ?? null, 0];
}

export async function syncMatches(db, key, now = Date.now(), get = fetch) {
  const ask = async (query) => {
    const reply = await get('https://api.football-data.org/v4/matches?' + query, {
      headers: { 'X-Auth-Token': key }, signal: AbortSignal.timeout(20_000),
    });
    if (!reply.ok) throw new Error(`football-data.org answered ${reply.status}`);
    return (await reply.json()).matches ?? [];
  };
  const found = await ask(`dateFrom=${isoDay(now - 2 * DAY)}&dateTo=${isoDay(now + 7 * DAY)}`);

  // Catch up on league matches that finished while the site was switched off.
  const old = await db.all(`SELECT DISTINCT m.id FROM matches m JOIN league_matches l ON l.match_id = m.id
    WHERE m.sample = 0 AND m.kickoff < ? AND m.status NOT IN ('FINISHED','CANCELLED','AWARDED')
    ORDER BY m.kickoff DESC LIMIT 20`, now - 2 * DAY);
  if (old.length) found.push(...await ask('ids=' + old.map((m) => m.id.slice(3)).join(',')));

  // Knockout games appear before the teams are known: skip those until they are.
  const rows = found.map(readMatch).filter((r) => r[2] && r[3]);
  await db.run(SAVE, JSON.stringify(rows));
  return rows.length;
}

// Is a real match being played now, or about to start?
export const matchesOn = async (db, now = Date.now()) => !!await db.get(`SELECT 1 FROM matches
  WHERE sample = 0 AND kickoff > ? AND kickoff <= ?
    AND status NOT IN ('FINISHED','CANCELLED','AWARDED','POSTPONED') LIMIT 1`, now - 4 * 3_600_000, now + 60_000);

const SAMPLES = [
  ['Premier League', 'Chelsea', 'Man United'], ['Premier League', 'Arsenal', 'Liverpool'],
  ['Premier League', 'Man City', 'Tottenham'], ['Premier League', 'Newcastle', 'Aston Villa'],
  ['Premier League', 'Everton', 'Brighton'], ['La Liga', 'Barcelona', 'Real Madrid'],
  ['La Liga', 'Atlético Madrid', 'Sevilla'], ['La Liga', 'Valencia', 'Villarreal'],
  ['Serie A', 'Napoli', 'Juventus'], ['Serie A', 'Inter', 'Milan'],
  ['Bundesliga', 'Bayern', 'Dortmund'], ['Ligue 1', 'PSG', 'Marseille'],
];

// Keeps some made-up matches available to play with.
export async function addSamples(db, now = Date.now()) {
  const { n } = await db.get(
    `SELECT COUNT(*) n FROM matches WHERE sample = 1 AND status = 'TIMED' AND kickoff > ?`, now);
  if (n >= 10) return;
  const firstHour = Math.ceil(now / 3_600_000) * 3_600_000 + DAY;
  await db.run(SAVE, JSON.stringify(SAMPLES.map(([competition, home, away], i) => [`sample-${now}-${i}`, competition,
    home, away, firstHour + Math.floor(i / 4) * DAY + (i % 4) * 2 * 3_600_000, 'TIMED', null, null, 1])));
}

export const randomGoals = () => [0, 0, 1, 1, 1, 2, 2, 3, 4][Math.floor(Math.random() * 9)];
