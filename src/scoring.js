// THE POINTS RULES. Change these numbers to change the game.
export const POINTS = { exact: 5, difference: 3, winner: 1, wrong: 0 };

// Both arguments look like { home: 2, away: 0 }.
export function score(prediction, result) {
  const guessed = prediction.home - prediction.away;
  const actual = result.home - result.away;
  if (prediction.home === result.home && prediction.away === result.away) return POINTS.exact;
  if (guessed === actual) return POINTS.difference; // also covers a draw with the wrong score
  if (Math.sign(guessed) === Math.sign(actual)) return POINTS.winner;
  return POINTS.wrong;
}

// The same rules for the database to use (p is the prediction, m the match). It follows the numbers above.
export const SCORE_SQL = `(CASE WHEN p.home = m.home_score AND p.away = m.away_score THEN ${POINTS.exact}
  WHEN p.home - p.away = m.home_score - m.away_score THEN ${POINTS.difference}
  WHEN (p.home > p.away) = (m.home_score > m.away_score) AND (p.home < p.away) = (m.home_score < m.away_score) THEN ${POINTS.winner}
  ELSE ${POINTS.wrong} END)`;

// A match counts in the tables as soon as it has a score, so they move live. m is the match.
export const LIVE = ['IN_PLAY', 'PAUSED'];
export const counts = (m) => ['FINISHED', ...LIVE].includes(m.status) && m.home_score !== null && m.away_score !== null;
export const COUNTS_NOW = "m.status IN ('FINISHED','IN_PLAY','PAUSED') AND m.home_score IS NOT NULL AND m.away_score IS NOT NULL";
export const dayOf = (time) => Math.floor(time / 86_400_000);

// CLOSEST SCORES settle what is still equal. A guess of 2-0 when it ends 3-1 is 2 goals off: 1 for each team.
// One match is never more than MOST_OFF goals off, and a match nobody guessed is exactly that, so skipping one never helps.
// near counts the other way round, how much closer than MOST_OFF someone was, so that more is better and a missed match adds nothing.
export const MOST_OFF = 10;
export const near = (prediction, result) => MOST_OFF - Math.min(MOST_OFF, Math.abs(prediction.home - result.home) + Math.abs(prediction.away - result.away));
// Only leagues made since this rule began use it (closest_leagues), so nobody's rules changed halfway. league is where the league's ID is.
export const nearSql = (league) => `CASE WHEN EXISTS (SELECT 1 FROM closest_leagues WHERE league_id = ${league})
  THEN COALESCE(SUM(${MOST_OFF} - MIN(${MOST_OFF}, ABS(p.home - m.home_score) + ABS(p.away - m.away_score))), 0) ELSE 0 END near`;

// How many of each kind a player got. The four numbers in POINTS must stay different from each other.
export const COUNTS_SQL = ['exact', 'difference', 'winner'].map((kind) => `COALESCE(SUM(${SCORE_SQL} = ${POINTS[kind]}), 0) ${kind}`).join(', ');

// Who is higher: most points, then most exact scores, then most right goal differences, then most right winners,
// then the closest scores.
// spot is the number in the tables: always 1, 2, 3, 4, 5, never the same twice. Players who are equal on everything stand A to Z.
// position is the place they earned. Players who are equal on everything share it, so money and trophies stay fair.
const ORDER = ['points', 'exact', 'difference', 'winner', 'near'];
const compare = (a, b) => ORDER.map((key) => (b[key] ?? 0) - (a[key] ?? 0)).find(Boolean) ?? 0;
export function rank(players) {
  const sorted = [...players].sort((a, b) => compare(a, b) || (a.username.toLowerCase() < b.username.toLowerCase() ? -1 : 1));
  sorted.forEach((p, i) => {
    p.spot = i + 1;
    p.position = i && !compare(sorted[i - 1], p) ? sorted[i - 1].position : i + 1;
  });
  return sorted;
}
