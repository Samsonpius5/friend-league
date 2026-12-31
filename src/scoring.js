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

// How many of each kind a player got. The four numbers in POINTS must stay different from each other.
export const COUNTS_SQL = ['exact', 'difference', 'winner'].map((kind) => `COALESCE(SUM(${SCORE_SQL} = ${POINTS[kind]}), 0) ${kind}`).join(', ');

// Who is higher: most points, then most exact scores, then most right goal differences, then most right winners.
// spot is the number in the tables: always 1, 2, 3, 4, 5, never the same twice. Players who are equal on everything stand A to Z.
// position is the place they earned. Players who are equal on everything share it, so money and trophies stay fair.
const ORDER = ['points', 'exact', 'difference', 'winner'];
const compare = (a, b) => ORDER.map((key) => (b[key] ?? 0) - (a[key] ?? 0)).find(Boolean) ?? 0;
export function rank(players) {
  const sorted = [...players].sort((a, b) => compare(a, b) || (a.username.toLowerCase() < b.username.toLowerCase() ? -1 : 1));
  sorted.forEach((p, i) => {
    p.spot = i + 1;
    p.position = i && !compare(sorted[i - 1], p) ? sorted[i - 1].position : i + 1;
  });
  return sorted;
}
