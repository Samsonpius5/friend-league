// Where matches come from: football-data.org if there is a key, otherwise samples.
// More competitions come from OpenLigaDB, which is free and needs no key.
// To use a different score provider, change syncMatches().
import { badges, isBadge, NAMES } from './teams.js';

const DAY = 86_400_000;

// The competitions people can pick, grouped by country, in the order they are shown. Add or remove a line to change them.
// The short codes are football-data.org's: these are all the ones its free plan has.
// Lines with "ol" come from OpenLigaDB: its own name for the competition, and how many rounds a season can have.
export const COMPETITIONS = {
  PL: ['England', 'Premier League'],
  ELC: ['England', 'Championship'],
  PD: ['Spain', 'La Liga'],
  SA: ['Italy', 'Serie A'],
  BL1: ['Germany', 'Bundesliga'],
  BL2: ['Germany', '2. Bundesliga', { ol: 'bl2', rounds: 34 }],
  BL3: ['Germany', '3. Liga', { ol: 'bl3', rounds: 38 }],
  DFB: ['Germany', 'DFB-Pokal', { ol: 'dfb', rounds: 6 }],
  FFB: ['Germany', 'Bundesliga Women', { ol: 'ffb1', rounds: 26 }],
  DFBW: ['Germany', 'DFB-Pokal Women', { ol: 'dfbf', rounds: 6 }],
  FL1: ['France', 'Ligue 1'],
  DED: ['Netherlands', 'Eredivisie'],
  PPL: ['Portugal', 'Primeira Liga'],
  BSA: ['Brazil', 'Brasileirão'],
  CL: ['Europe', 'Champions League'],
  EL: ['Europe', 'Europa League', { ol: 'uel', yearInName: true, rounds: 13 }],
  UECL: ['Europe', 'Conference League', { ol: 'uecl', yearInName: true, rounds: 11 }],
  WC: ['National teams', 'World Cup'],
  EC: ['National teams', 'Euros'],
  UNL: ['National teams', 'Nations League', { ol: 'nla', rounds: 8 }],
};
const PLACES = new Map(Object.values(COMPETITIONS).map(([country, name], rank) => [name, { country, rank }]));
export const placeOf = (name) => PLACES.get(name);
const isoDay = (time) => new Date(time).toISOString().slice(0, 10);

// Saves a whole list of matches in one go, and only writes the ones that changed.
// The score service sometimes sends a blank or an older answer for a moment. A finished match never goes back to
// unfinished, and once a match has started a score is only replaced by another score, never by a blank.
const KEEP = (side) => `CASE WHEN excluded.status IN ('TIMED','SCHEDULED','POSTPONED') THEN excluded.${side} ELSE COALESCE(excluded.${side}, matches.${side}) END`;
const SAVE = `INSERT INTO matches (id, competition, home, away, kickoff, status, home_score, away_score, sample)
  SELECT value->>0, value->>1, value->>2, value->>3, value->>4, value->>5, value->>6, value->>7, value->>8
  FROM json_each(?) WHERE true
  ON CONFLICT(id) DO UPDATE SET competition = excluded.competition, home = excluded.home,
    away = excluded.away, kickoff = excluded.kickoff, status = excluded.status,
    home_score = ${KEEP('home_score')}, away_score = ${KEEP('away_score')}
  WHERE NOT (matches.status = 'FINISHED' AND excluded.status NOT IN ('FINISHED','AWARDED','CANCELLED')) AND ((kickoff, status, home, away, competition) != (excluded.kickoff, excluded.status, excluded.home, excluded.away, excluded.competition)
    OR home_score IS NOT ${KEEP('home_score')} OR away_score IS NOT ${KEEP('away_score')})`;

export function readMatch(m) {
  // Cup games that go to extra time are scored on the 90-minute result.
  const extra = m.score?.duration && m.score.duration !== 'REGULAR';
  const result = (extra && m.score.regularTime) || m.score?.fullTime || {};
  return ['fd-' + m.id, COMPETITIONS[m.competition.code]?.[1] ?? m.competition.name, m.homeTeam?.shortName || m.homeTeam?.name,
    m.awayTeam?.shortName || m.awayTeam?.name, Date.parse(m.utcDate), m.status,
    result.home ?? null, result.away ?? null, 0];
}

async function askFootballData(path, key, get) {
  const reply = await get('https://api.football-data.org/v4' + path, {
    headers: { 'X-Auth-Token': key }, signal: AbortSignal.timeout(20_000),
  });
  if (!reply.ok) throw new Error(`football-data.org answered ${reply.status}`);
  return (await reply.json()).matches ?? [];
}

// Knockout games appear before the teams are known: skip those until they are.
async function save(db, rows) {
  // "Finished" without a score is not a result yet. Waiting for the score stops a league from ending at zero.
  const known = rows.filter((r) => r[2] && r[3] && !(r[5] === 'FINISHED' && (r[6] === null || r[7] === null)));
  if (known.length) await db.run(SAVE, JSON.stringify(known));
  return known.length;
}

// Remembers the badge of every team that comes with one.
async function saveBadges(db, found) {
  const teams = new Map(found.flatMap((m) => [m.homeTeam, m.awayTeam]).filter((t) => isBadge(t?.crest)).map((t) => [t.shortName || t.name, t.crest]));
  if (teams.size) await db.run(`INSERT INTO badges (team, url) SELECT value->>0, value->>1 FROM json_each(?) WHERE true
    ON CONFLICT(team) DO UPDATE SET url = excluded.url WHERE url != excluded.url`, JSON.stringify([...teams]));
}
export const allBadges = async (db) => ({ ...badges, ...Object.fromEntries((await db.all('SELECT team, url FROM badges')).map((b) => [b.team, b.url])) });

// Matches in a league or the National League that started at least 10 minutes ago. They are late when the service still says "not started", or after 2 hours without a result.
const LATE = `m.id LIKE 'fd-%' AND (EXISTS (SELECT 1 FROM league_matches WHERE match_id = m.id) OR EXISTS (SELECT 1 FROM national_matches WHERE match_id = m.id))
  AND m.kickoff > ? AND m.kickoff < ? AND m.status IN ('TIMED','IN_PLAY','PAUSED')`;
const OVER = ['FINISHED', 'AWARDED', 'CANCELLED', 'POSTPONED', 'SUSPENDED'];

// The score service sometimes repeats an old answer for hours, and the same question keeps getting the same old answer.
// So late matches are asked about again in another way: by number one time, and by their day the next.
async function askAgain(db, found, now, ask) {
  const late = (await db.all(`SELECT m.id, m.kickoff FROM matches m WHERE ${LATE} ORDER BY m.kickoff DESC LIMIT 20`, now - 2 * DAY, now - 10 * 60_000))
    .filter((l) => { const m = found.find((x) => 'fd-' + x.id === l.id); return !m || !OVER.includes(m.status) && (m.status === 'TIMED' || l.kickoff < now - 130 * 60_000); });
  if (!late.length) return found;
  const first = Math.min(...late.map((l) => l.kickoff)), byNumber = Math.floor(now / 60_000) % 2 === 0;
  let more = [];
  try { more = await ask(byNumber ? 'ids=' + late.map((l) => l.id.slice(3)).join(',') : `dateFrom=${isoDay(first)}&dateTo=${isoDay(Math.max(first + DAY, now))}`); }
  catch (error) { console.error('Could not ask again about late matches:', error.message); }
  // When the two answers differ, the one the service changed last is right.
  const newest = new Map(found.map((m) => [m.id, m]));
  for (const m of more) if (!newest.has(m.id) || (m.lastUpdated ?? '') >= (newest.get(m.id).lastUpdated ?? '')) newest.set(m.id, m);
  return [...newest.values()];
}

// The matches around today, with their scores.
export async function syncMatches(db, key, now = Date.now(), get = fetch) {
  const ask = (query) => askFootballData('/matches?' + query, key, get);
  const found = await askAgain(db, await ask(`dateFrom=${isoDay(now - 2 * DAY)}&dateTo=${isoDay(now + 7 * DAY)}`), now, ask);

  // Catch up on league matches that finished while the site was switched off.
  // The index matches_open holds only the matches that aren't over. Without it, every old match is read each time.
  const old = await db.all(`SELECT m.id FROM matches m WHERE (EXISTS (SELECT 1 FROM league_matches WHERE match_id = m.id) OR EXISTS (SELECT 1 FROM national_matches WHERE match_id = m.id))
    AND m.id LIKE 'fd-%' AND m.kickoff < ? AND m.status NOT IN ('FINISHED','CANCELLED','AWARDED')
    ORDER BY m.kickoff DESC LIMIT 20`, now - 2 * DAY);
  if (old.length) found.push(...await ask('ids=' + old.map((m) => m.id.slice(3)).join(',')));

  // Other competitions are ignored, except for matches saved before: a league may be using them.
  // Only those are looked up: reading every saved match here used almost half of the free daily allowance.
  const others = found.filter((m) => !COMPETITIONS[m.competition.code]).map((m) => 'fd-' + m.id);
  const saved = new Set(others.length ? (await db.all('SELECT id FROM matches WHERE id IN (SELECT value FROM json_each(?)) AND kickoff > ?', JSON.stringify(others), now - 4 * DAY)).map((m) => m.id) : []);
  const ours = found.filter((m) => COMPETITIONS[m.competition.code] || saved.has('fd-' + m.id));
  await saveBadges(db, ours);
  return save(db, ours.map(readMatch));
}

// The rest of the season, a small piece at a time: one competition and 60 days per visit.
const LATER = Object.keys(COMPETITIONS).filter((c) => !COMPETITIONS[c][2]).flatMap((code) => [0, 1, 2].map((part) => [code, part]));
export async function syncLater(db, key, turn, now = Date.now(), get = fetch) {
  const [code, part] = LATER[turn % LATER.length];
  const from = now + (7 + part * 60) * DAY;
  const found = await askFootballData(`/competitions/${code}/matches?dateFrom=${isoDay(from)}&dateTo=${isoDay(from + 60 * DAY)}`, key, get);
  await saveBadges(db, found);
  return save(db, found.map(readMatch));
}

export function readOpenMatch(m, competition, now) {
  // Result type 2 is the score after 90 minutes. Extra time and penalties are separate.
  const result = m.matchResults?.find((r) => r.resultTypeID === 2);
  const kickoff = Date.parse(m.matchDateTimeUTC), done = m.matchIsFinished && result;
  const name = (team) => NAMES[team?.teamName] ?? (team?.shortName?.length > 3 ? team.shortName : team?.teamName)?.trim();
  return ['ol-' + m.matchID, competition, name(m.team1), name(m.team2), kickoff,
    done ? 'FINISHED' : kickoff <= now ? 'IN_PLAY' : 'TIMED', done ? result.pointsTeam1 : null, done ? result.pointsTeam2 : null, 0];
}

// OpenLigaDB asks sites not to fetch too much at once, so each visit reads one round of one competition.
const OPEN = Object.values(COMPETITIONS).filter((c) => c[2]);
const ROUNDS = OPEN.flatMap((c) => Array.from({ length: c[2].rounds }, (_, i) => [c, i + 1]));
async function askOpenLiga([, competition, { ol, yearInName }], round, db, now, get) {
  const day = new Date(now), season = day.getUTCFullYear() - (day.getUTCMonth() < 6 ? 1 : 0); // seasons start in July
  const reply = await get(`https://api.openligadb.de/getmatchdata/${ol}${yearInName ? season : ''}${round ? `/${season}/${round}` : ''}`, { signal: AbortSignal.timeout(20_000) });
  if (!reply.ok) throw new Error(`OpenLigaDB answered ${reply.status}`);
  return save(db, (await reply.json()).map((m) => readOpenMatch(m, competition, now)));
}
export const syncRound = (db, turn, now = Date.now(), get = fetch) => askOpenLiga(...ROUNDS[turn % ROUNDS.length], db, now, get);

// Scores first: if matches have started or should be over, read that competition's current round. Otherwise read the next round in turn.
export async function syncOpenScores(db, turn, now = Date.now(), get = fetch) {
  const waiting = (await db.all(`SELECT DISTINCT competition FROM matches WHERE id LIKE 'ol-%' AND kickoff > ? AND kickoff <= ?
    AND (status = 'TIMED' OR (status = 'IN_PLAY' AND kickoff < ?)) ORDER BY competition`, now - DAY / 2, now, now - 105 * 60_000)).map((m) => m.competition);
  const due = OPEN.filter((c) => waiting.includes(c[1]));
  return due.length ? askOpenLiga(due[turn % due.length], null, db, now, get) : syncRound(db, turn, now, get);
}

// Is a match from football-data.org being played now, or about to start?
export const matchesOn = async (db, now = Date.now()) => !!await db.get(`SELECT 1 FROM matches
  WHERE id LIKE 'fd-%' AND kickoff > ? AND kickoff <= ?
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
