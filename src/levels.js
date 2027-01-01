// Levels show experience: how much someone has played, not how good they are. Nothing here can be bought.
export const EARN = { match: 10, league: 20, weekend: 30 };
const TOP = 100;
const TITLES = [[1, 'Rookie'], [11, 'Regular'], [26, 'Veteran'], [51, 'All-Star'], [76, 'Legend']];
const needed = (level) => 5 * level * (level - 1); // level 2 after one match, 11 after 55, 26 after 325

export function levelOf(earned) {
  let level = 1;
  while (level < TOP && earned >= needed(level + 1)) level++;
  const from = needed(level), to = needed(level + 1);
  return { level, title: TITLES.findLast(([start]) => level >= start)[1], done: level === TOP ? 1 : (earned - from) / (to - from), left: level === TOP ? 0 : to - earned };
}

// What someone has done so far. A match counts once, however many leagues it is in, using their first prediction.
// Leagues they are alone in don't count, so nobody can climb by playing against nobody.
export async function careerOf(db, user) {
  const [picks, leagues, weekends, made] = await Promise.all([
    db.get(`SELECT COUNT(*) matches, COALESCE(SUM(p.home = m.home_score AND p.away = m.away_score), 0) exact FROM (
        SELECT match_id, home, away, ROW_NUMBER() OVER (PARTITION BY match_id ORDER BY created) n FROM (
          SELECT p.match_id, p.home, p.away, p.created FROM members x JOIN predictions p ON p.league_id = x.league_id AND p.user_id = x.user_id
            WHERE x.user_id = ? AND EXISTS (SELECT 1 FROM members o WHERE o.league_id = x.league_id AND o.user_id != x.user_id)
          UNION ALL SELECT match_id, home, away, created FROM national_picks WHERE user_id = ?)) p
      JOIN matches m ON m.id = p.match_id WHERE p.n = 1 AND m.status = 'FINISHED' AND m.home_score IS NOT NULL AND m.away_score IS NOT NULL`, user, user),
    // The same size as for trophies: at least 3 players.
    db.get(`SELECT COUNT(*) n, COALESCE(SUM(EXISTS (SELECT 1 FROM trophies t WHERE t.user_id = x.user_id AND t.source = 'league:' || x.league_id AND t.place = 1)), 0) won
      FROM members x JOIN settled_leagues s ON s.league_id = x.league_id LEFT JOIN league_info i ON i.league_id = x.league_id
      WHERE x.user_id = ? AND COALESCE(i.kind, 'league') = 'league' AND (SELECT COUNT(*) FROM members WHERE league_id = x.league_id) >= 3
        AND EXISTS (SELECT 1 FROM predictions p WHERE p.league_id = x.league_id AND p.user_id = x.user_id)`, user),
    // Weekends of the National League with every match predicted.
    db.get(`SELECT COUNT(*) n FROM national_rounds r JOIN national_scores p ON p.period = 'week:' || r.friday AND p.user_id = ? WHERE p.played = 1`, user),
    // Every match they saved a score for, and how many of those have a final score.
    db.get(`SELECT COUNT(*) saved, COALESCE(SUM(m.status = 'FINISHED' AND m.home_score IS NOT NULL AND m.away_score IS NOT NULL), 0) settled,
        COALESCE(SUM(m.status NOT IN ('FINISHED','CANCELLED','AWARDED')), 0) waiting FROM matches m WHERE m.id IN (
          SELECT p.match_id FROM members x JOIN predictions p ON p.league_id = x.league_id AND p.user_id = x.user_id WHERE x.user_id = ?
          UNION SELECT match_id FROM national_picks WHERE user_id = ?)`, user, user),
  ]);
  return { ...picks, ...made, leagues: leagues.n, won: leagues.won, weekends: weekends.n,
    ...levelOf(picks.matches * EARN.match + leagues.n * EARN.league + weekends.n * EARN.weekend) };
}
