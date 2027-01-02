// The site owner's dashboard: how many people visit, what they do, and what to improve.
// Visits are saved only as totals for each day, like "12 people came from WhatsApp". Nothing says who did what.
import { hashToken } from './auth.js';

const DAY = 86_400_000, HOUR = 3_600_000;
export const dayOfVisit = (time) => Math.floor((time + HOUR) / DAY); // days in Nigeria, one hour ahead of UTC
const FROM = ['direct', 'invite', 'national', 'result', 'app', 'whatsapp', 'instagram', 'facebook', 'tiktok', 'x', 'telegram', 'youtube', 'search', 'flyer', 'other'];
const PAGES = ['front', 'home', 'invite', 'join', 'result', 'explore', 'top', 'play', 'signup', 'login', 'forgot', 'lost-code', 'forgot-username', 'new', 'league', 'account', 'history', 'notifications', 'player'];
const DEVICES = ['phone', 'tablet', 'computer'];
const ROBOTS = /bot|crawl|spider|headless|preview|lighthouse|facebookexternalhit|whatsapp\/|curl|python/i;
const MOST_A_DAY = 20_000; // after this many visits in a day it stops counting, so the free database is never used up
const MOST_A_MINUTE = 30; // from one internet address

// Kept in memory for a minute only, and never saved.
let minute = 0, recent = new Map();
async function tooFast(request, now) {
  const m = Math.floor(now / 60_000);
  if (m !== minute || recent.size > 5000) { minute = m; recent = new Map(); }
  const key = await hashToken('visit:' + (request.headers.get('cf-connecting-ip') ?? 'here'));
  recent.set(key, (recent.get(key) ?? 0) + 1);
  return recent.get(key) > MOST_A_MINUTE;
}

// body: { page } the first time a page is opened in a visit. The first message of a visit also has { start, who, from, device }.
export async function countVisit(db, request, body, now) {
  if (ROBOTS.test(request.headers.get('user-agent') ?? '') || await tooFast(request, now)) return;
  const day = dayOfVisit(now), add = [];
  if (body.start === true) {
    const today = await db.get(`SELECT count FROM traffic WHERE day = ? AND kind = 'visits' AND name = 'all'`, day);
    if ((today?.count ?? 0) >= MOST_A_DAY) return;
    add.push(['visits', 'all'], ['from', FROM.includes(body.from) ? body.from : 'other'], ['device', DEVICES.includes(body.device) ? body.device : 'computer'],
      ['hour', String(Math.floor((now + HOUR) % DAY / HOUR))]);
    const country = request.cf?.country ?? '';
    if (/^[A-Z]{2}$/.test(country)) add.push(['country', country]);
    if (['new', 'back'].includes(body.who)) add.push(['people', body.who]);
  }
  if (PAGES.includes(body.page)) add.push([body.trouble === true ? 'trouble' : 'page', body.page]);
  await db.batch(add.map(([kind, name]) => ['INSERT INTO traffic VALUES (?, ?, ?, 1) ON CONFLICT DO UPDATE SET count = count + 1', day, kind, name]));
}

// Everything a player does that shows they are playing.
const ACTS = `(SELECT user_id, created time FROM predictions UNION ALL SELECT user_id, created FROM national_picks UNION ALL SELECT user_id, joined FROM members)`;
const REAL = `u.username NOT LIKE 'deleted-%'`; // people who deleted their account are not counted
const LEAGUES = `leagues l LEFT JOIN league_info i ON i.league_id = l.id WHERE COALESCE(i.kind, 'league') = 'league' AND EXISTS (SELECT 1 FROM members WHERE league_id = l.id)`;

export async function insights(db, days, now) {
  const today = dayOfVisit(now), first = today - days + 1, start = first * DAY - HOUR, before = start - days * DAY;
  const one = async (sql, ...values) => Object.values(await db.get(sql, ...values))[0] ?? 0;
  const pair = async (sql) => [await one(sql, start, now + DAY), await one(sql, before, start)]; // this period, and the same length of time before it
  const [traffic, earlier, since, joined, players, made, funnel, leagues, competitions, reminders, people, late] = await Promise.all([
    db.all('SELECT day, kind, name, count FROM traffic WHERE day >= ? ORDER BY day', first),
    db.all(`SELECT kind, SUM(count) count FROM traffic WHERE day >= ? AND day < ? AND kind IN ('people', 'visits') GROUP BY kind`, first - days, first),
    db.get('SELECT MIN(day) day FROM traffic'),
    db.all(`SELECT CAST((u.created + ${HOUR}) / ${DAY} AS INTEGER) day, COUNT(*) count FROM users u WHERE u.created >= ? AND ${REAL} GROUP BY 1`, start),
    pair(`SELECT COUNT(DISTINCT a.user_id) FROM ${ACTS} a JOIN users u ON u.id = a.user_id WHERE a.time >= ? AND a.time < ? AND ${REAL}`),
    pair(`SELECT COUNT(*) FROM ${LEAGUES} AND l.created >= ? AND l.created < ?`),
    db.get(`SELECT COUNT(*) accounts,
      COALESCE(SUM(EXISTS (SELECT 1 FROM members WHERE user_id = u.id)), 0) joined,
      COALESCE(SUM(EXISTS (SELECT 1 FROM predictions WHERE user_id = u.id) OR EXISTS (SELECT 1 FROM national_picks WHERE user_id = u.id)), 0) predicted,
      COALESCE(SUM((SELECT COUNT(DISTINCT (time + ${HOUR}) / ${7 * DAY}) FROM (SELECT created time FROM predictions WHERE user_id = u.id UNION ALL SELECT created FROM national_picks WHERE user_id = u.id)) > 1), 0) again
      FROM users u WHERE ${REAL}`),
    db.get(`SELECT COUNT(*) total, COALESCE(SUM(public), 0) public, COALESCE(AVG(size), 0) average, COALESCE(SUM(size = 1 AND first > ?), 0) alone, COALESCE(SUM(first > ?), 0) waiting FROM (SELECT COALESCE(i.public, 0) public,
      (SELECT COUNT(*) FROM members WHERE league_id = l.id) size, (SELECT MIN(m.kickoff) FROM league_matches x JOIN matches m ON m.id = x.match_id WHERE x.league_id = l.id) first FROM ${LEAGUES})`, now, now),
    db.all(`SELECT m.competition name, COUNT(*) count FROM league_matches x JOIN matches m ON m.id = x.match_id JOIN leagues l ON l.id = x.league_id
      WHERE l.created >= ? AND m.sample = 0 AND EXISTS (SELECT 1 FROM members WHERE league_id = l.id) GROUP BY 1 ORDER BY 2 DESC LIMIT 6`, start),
    one(`SELECT COUNT(*) FROM (SELECT user_id FROM devices UNION SELECT user_id FROM mail_on) d JOIN users u ON u.id = d.user_id WHERE ${REAL}`),
    db.all(`SELECT u.username, u.created, (SELECT COUNT(*) FROM members WHERE user_id = u.id) leagues,
      (SELECT COUNT(*) FROM predictions WHERE user_id = u.id) + (SELECT COUNT(*) FROM national_picks WHERE user_id = u.id) scores,
      (SELECT MAX(time) FROM (SELECT created time FROM predictions WHERE user_id = u.id UNION ALL SELECT created FROM national_picks WHERE user_id = u.id UNION ALL SELECT joined FROM members WHERE user_id = u.id)) last
      FROM users u WHERE ${REAL} ORDER BY u.created DESC LIMIT 200`),
    db.all(`SELECT m.home, m.away FROM matches m WHERE m.kickoff > ? AND m.kickoff < ? AND m.status IN ('TIMED','IN_PLAY','PAUSED') AND m.sample = 0
      AND (EXISTS (SELECT 1 FROM league_matches WHERE match_id = m.id) OR EXISTS (SELECT 1 FROM national_matches WHERE match_id = m.id)) ORDER BY m.kickoff LIMIT 20`, now - 14 * DAY, now - 3 * HOUR),
  ]);
  const daily = Array.from({ length: days }, (_, i) => ({ day: first + i, visitors: 0, visits: 0, accounts: 0 }));
  const groups = { from: {}, device: {}, country: {}, hour: {}, page: {}, trouble: {}, people: {} };
  for (const { day, kind, name, count } of traffic) {
    const d = daily[day - first];
    if (kind === 'visits') { if (d) d.visits += count; continue; }
    if (kind === 'people' && d) d.visitors += count;
    if (groups[kind]) groups[kind][name] = (groups[kind][name] ?? 0) + count;
  }
  for (const { day, count } of joined) if (daily[day - first]) daily[day - first].accounts = count;
  const sum = (key) => daily.reduce((n, d) => n + d[key], 0), old = (kind) => earlier.find((e) => e.kind === kind)?.count ?? 0;
  const data = {
    days, since: since?.day ?? null, today, daily, groups, funnel, leagues, competitions, reminders, people, late,
    // The time before only compares fairly when visits were already being counted for all of it.
    totals: { visitors: [sum('visitors'), since?.day != null && since.day <= first - days ? old('people') : null], visits: [sum('visits'), null],
      accounts: [sum('accounts'), await one(`SELECT COUNT(*) FROM users u WHERE u.created >= ? AND u.created < ? AND ${REAL}`, before, start)], players, leagues: made },
  };
  return { ...data, advice: advise(data, now) };
}

const some = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const clock12 = (h) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
export const PLACES = { direct: 'typing the address', invite: 'a friend\u2019s league invite', result: 'a shared result', app: 'the app on their phone', whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Facebook',
  tiktok: 'TikTok', x: 'X (Twitter)', telegram: 'Telegram', youtube: 'YouTube', national: 'the National League link', search: 'a search, like Google', flyer: 'your flyer', other: 'another website' };

// What to do next, in plain words. Each one comes from the numbers, and stays quiet when there are too few to be sure.
export function advise({ totals, groups, funnel, leagues, reminders, people, late = [], since, today, days }, now) {
  const list = [], add = (tone, title, text) => list.push({ tone, title, text });
  const [visitors, visitorsBefore] = totals.visitors, trouble = Object.values(groups.trouble).reduce((a, b) => a + b, 0);
  if (late.length) add('fix', `${some(late.length, 'match is', 'matches are')} still waiting for a result`, `${late.slice(0, 3).map((m) => `${m.home} v ${m.away}`).join(', ')}${late.length > 3 ? ' and more' : ''}. The results service is slow, and the site keeps asking by itself. If it lasts more than a day, tell whoever looks after your site.`);
  if (trouble >= 3) add('fix', `The site had a problem ${trouble} times`, 'Something didn\u2019t work for some visitors. \u201CPages with problems\u201D below shows where. Tell whoever looks after your site.');
  if (leagues.alone) add('fix', `${some(leagues.alone, 'league has', 'leagues have')} only one person in ${leagues.alone === 1 ? 'it' : 'them'}`, 'The person who made it hasn\u2019t brought anyone yet. If you know them, remind them to share the invite on WhatsApp before the first match.');
  const idle = funnel.accounts - funnel.joined;
  if (idle > 0 && idle / funnel.accounts >= 0.2) add('fix', `${idle} of ${some(funnel.accounts, 'player')} never joined a league`, 'They signed up and stopped there. Start a public league every week, so a new person always finds something to join on Discover.');
  const silent = funnel.joined - funnel.predicted;
  if (silent > 0 && silent / funnel.joined >= 0.2) add('fix', `${some(silent, 'player')} joined a league but never predicted`, 'Remind them on match day. On a league\u2019s page, \u201CStill to predict\u201D has a WhatsApp button for each person.');
  const quiet = people.filter((p) => p.last && now - p.last > 14 * DAY).length;
  if (quiet >= 3) add('fix', `${some(quiet, 'player has', 'players have')} been quiet for 2 weeks`, 'Bring them back with something new, like a big-match league. You can see who they are under Players, in \u201CGone quiet\u201D.');
  if (funnel.accounts >= 5 && reminders / funnel.accounts < 0.3) add('fix', `Only ${reminders} of ${funnel.accounts} players turned on reminders`, 'People forget kick-off times. Ask players in your WhatsApp groups to tap \u201CTurn on reminders\u201D on Home.');
  if (visitors >= 50) {
    const rate = Math.round(totals.accounts[0] / visitors * 100);
    if (rate < 5) add('fix', `Few visitors sign up (about ${rate} in every 100)`, 'People look and leave. Send them straight to a league invite instead of the front page, so they have a reason to join.');
    else if (rate >= 15) add('good', `Visitors like what they see (about ${rate} in every 100 sign up)`, 'The front page is doing its job. Now bring more people to it.');
  }
  if (visitorsBefore >= 20) {
    const change = Math.round((visitors / visitorsBefore - 1) * 100);
    if (change >= 20) add('good', `Visitors are up ${change}%`, `That\u2019s compared with the ${days} days before. Look at \u201CWhere they come from\u201D and do more of what worked.`);
    if (change <= -20) add('fix', `Visitors are down ${-change}%`, `That\u2019s compared with the ${days} days before. Share a fresh league or a champion\u2019s result to bring people back.`);
  }
  const top = (group) => Object.entries(group).sort((a, b) => b[1] - a[1])[0], visits = totals.visits[0];
  if (visits >= 30) {
    const hour = top(groups.hour), from = top(Object.fromEntries(Object.entries(groups.from).filter(([k]) => !['direct', 'app', 'other'].includes(k))));
    if (hour) add('good', `Your busiest time is around ${clock12(Number(hour[0]))}`, 'Post and share invites a little before then, when people are already on their phones.');
    if (from && from[1] / visits >= 0.15) add('good', `Many people come from ${PLACES[from[0]]}`, 'This is working. Put more of your effort there.');
  }
  if (since === null || today - since < 7) add('wait', 'Visitor numbers are still new', since === null ? 'Counting starts with the first visit. Accounts, leagues and scores below already go back to the beginning.' : 'Give it a week before you trust the visitor numbers. Accounts, leagues and scores already go back to the beginning.');
  if (!list.some((a) => a.tone === 'fix')) add('good', 'Nothing needs fixing right now', 'Keep inviting people and check again in a few days.');
  return list.sort((a, b) => ['fix', 'good', 'wait'].indexOf(a.tone) - ['fix', 'good', 'wait'].indexOf(b.tone));
}
