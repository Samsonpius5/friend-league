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

// Most points first, then most exact scores. A full tie shares the same position.
export function rank(players) {
  const sorted = [...players].sort((a, b) =>
    b.points - a.points || b.exact - a.exact || a.username.localeCompare(b.username));
  sorted.forEach((p, i) => {
    const above = sorted[i - 1];
    p.position = above && above.points === p.points && above.exact === p.exact ? above.position : i + 1;
  });
  return sorted;
}
