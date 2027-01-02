import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/db.js';
import { LOCK, sendNews } from '../src/news.js';
import { allBadges, readMatch, syncMatches, syncOpenScores } from '../src/matches.js';
import { createMail } from '../src/email.js';
import { sendMailReminders, sendResults } from '../src/mail-reminders.js';
import { isPushAddress, sendReminders } from '../src/push.js';
import { tick } from '../src/tick.js';
import worker from '../src/worker.js';
import { MOST_OFF, near, rank, score, SCORE_SQL } from '../src/scoring.js';
import { giveTrophies } from '../src/trophies.js';
import { choose, countPoints, fridayOf, runNational } from '../src/national.js';
import { levelOf } from '../src/levels.js';
import { createSignIn } from '../src/signin.js';
import { emailMeant, aboutMoney, about, dares, DUELS, headline, intro, shout, MONEY, payouts, rules, tieGuide, ties } from '../public/words.js';
import { payWinners, returnStakes } from '../src/wallet.js';

const saves = ({ data: { matches, held, ...rest } }) => { assert.equal(matches.length, rest.saved); return rest; };
const s = (a, b, c, d) => score({ home: a, away: b }, { home: c, away: d });

test('points rules', () => {
  assert.equal(s(2, 0, 2, 0), 5, 'exact score');
  assert.equal(s(3, 1, 2, 0), 3, 'right goal difference');
  assert.equal(s(1, 3, 2, 0), 0, 'the same gap, but the other team won');
  assert.equal(s(1, 1, 2, 2), 3, 'draw with the wrong score');
  assert.equal(s(5, 0, 2, 0), 1, 'winner only');
  assert.equal(s(0, 2, 2, 0), 0, 'wrong winner by the same margin');
  assert.equal(s(1, 1, 2, 0), 0, 'draw predicted, no draw');
});

test('ranking uses exact scores to split ties, and shares full ties', () => {
  const p = (username, points, exact) => ({ username, points, exact });
  assert.deepEqual(rank([p('a', 5, 0), p('b', 5, 1), p('c', 9, 1), p('d', 5, 0)]).map((x) => x.username + x.position),
    ['c1', 'b2', 'a3', 'd3']);
  const q = (username, points, exact, difference, winner) => ({ username, points, exact, difference, winner });
  assert.deepEqual(rank([q('a', 6, 0, 1, 3), q('b', 6, 0, 2, 0), q('c', 6, 1, 0, 1), q('d', 6, 0, 2, 0), q('e', 7, 0, 0, 7)]).map((x) => x.username + x.position),
    ['e1', 'c2', 'b3', 'd3', 'a5'], 'points, exact scores, goal differences, then shared');
  const spots = (list) => rank(list).map((x) => x.username + x.spot);
  assert.deepEqual(spots([p('Zed', 5, 0), p('bola', 5, 0), p('Ada', 5, 0), p('Kemi', 9, 1), p('Tobi', 0, 0)]), ['Kemi1', 'Ada2', 'bola3', 'Zed4', 'Tobi5'], 'the numbers never repeat');
  assert.deepEqual(spots(['d', 'c', 'b', 'a'].map((x) => p(x, 0, 0))), ['a1', 'b2', 'c3', 'd4'], 'even before anyone has a point');
});

test('same points: the page, the wallet and the trophies all follow exact scores, goal differences, then the closest scores', async () => {
  // Six matches that all end 2-0. x: exact, d: goal difference, w: winner only, o: wrong, -: missed.
  const say = { x: [2, 0], d: [3, 1], w: [5, 0], o: [0, 1] };
  // The last value: a league from before the closest scores counted.
  for (const [kind, ada, tobi, money, old] of [['duel', 'xooooo', 'dwwooo', [12000, 8000]], ['duel', 'ddoooo', 'dwwwoo', [12000, 8000]],
    ['duel', 'dwwwoo', 'ddoooo', [8000, 12000]], ['duel', 'xdoooo', 'dxo---', [12000, 8000]], ['duel', 'xdoooo', 'dxo---', [10000, 10000], true],
    ['duel', 'xdoooo', 'dxoooo', [10000, 10000]], ['league', 'dxo---', 'xdoooo', [8000, 12000]], ['league', 'dxo---', 'xdoooo', [10000, 10000], true], ['league', 'xooooo', 'dwwooo', [12000, 8000]]]) {
    const web = site(), a = web.player(), t = web.player();
    await a('POST', '/signup', { username: 'Ada', key: 'a'.repeat(64) });
    await t('POST', '/signup', { username: 'Tobi', key: 'b'.repeat(64) });
    const matches = (await a('GET', '/matches')).data.slice(0, 6).map((m) => m.id);
    assert.equal(matches.length, 6);
    const { id } = (await a('POST', '/leagues', { kind, name: 'Tie', format: 'winner', amounts: [2000], matches })).data;
    if (old) await web.db.run('DELETE FROM closest_leagues WHERE league_id = ?', id);
    await t('POST', '/join', { code: (await a('GET', '/leagues/' + id)).data.code, amount: 2000 });
    for (const [who, picks] of [[a, ada], [t, tobi]]) {
      const predictions = matches.map((match, i) => ({ match, pick: say[picks[i]] })).filter((p) => p.pick).map((p) => ({ match: p.match, home: p.pick[0], away: p.pick[1] }));
      assert.equal((await who('POST', `/leagues/${id}/predictions`, { predictions })).status, 200);
    }
    await web.db.run("UPDATE matches SET status = 'FINISHED', home_score = 2, away_score = 0");
    await payWinners(web.db);
    const { table } = (await a('GET', '/leagues/' + id)).data, label = `${kind} ${ada} ${tobi} ${old}`;
    const off = (picks) => [...picks].reduce((n, x) => n + { x: 0, d: 2, w: 3, o: 3, '-': 10 }[x], 0);
    for (const p of table) assert.equal(p.off, old ? undefined : off(p.username === 'Ada' ? ada : tobi), label);
    const past = (await a('GET', '/history')).data[0];
    assert.equal(past.level, money[0] === money[1] ? 2 : 1, 'My Record agrees: ' + label);
    assert.equal(table[0].points, table[1].points, label);
    for (const p of table) {
      const count = (c) => [...(p.username === 'Ada' ? ada : tobi)].filter((x) => c.includes(x)).length;
      assert.deepEqual([p.exact, p.difference, p.winner, p.wrong], [count('x'), count('d'), count('w'), count('o-')], label);
    }
    assert.deepEqual([(await a('GET', '/wallet')).data.balance, (await t('GET', '/wallet')).data.balance], money, label);
    const top = money[0] === money[1] ? [] : [money[0] > money[1] ? 'Ada' : 'Tobi'];
    assert.deepEqual(table.filter((p) => p.position === 1).map((p) => p.username), top.length ? top : ['Ada', 'Tobi'], label);
    if (kind === 'duel') {
      await giveTrophies(web.db, matches.length && (await web.db.get('SELECT MAX(kickoff) k FROM matches')).k + 3 * 3_600_000);
      assert.deepEqual((await web.db.all("SELECT u.username FROM trophies t JOIN users u ON u.id = t.user_id WHERE t.source LIKE 'duel:%'")).map((x) => x.username), top, label);
    }
  }
});

function site(options = {}) {
  const db = openDatabase(':memory:');
  let now = Date.UTC(2027, 0, 1);
  const open = (more) => createApp({ db, clock: () => now, fewest: 1, money: true, duels: true, deskLogin: false, ...options, ...more });
  let app = open(); // most tests need only a match or two, and many check the play money and one-on-ones that are hidden now
  const player = () => {
    const jar = {};
    return async (method, path, body, type = 'application/json') => {
      // A league needs a player limit. Tests that don't care about it get the highest one.
      if (method === 'POST' && path === '/leagues' && body && !('most' in body)) body = { ...body, most: 100 };
      const r = await app(new Request('http://site/api' + path, {
        method, headers: { cookie: Object.entries(jar).map((c) => c.join('=')).join('; '), 'content-type': type }, body: body && JSON.stringify(body) }));
      if (r.headers.get('set-cookie')) {
        const [name, value] = r.headers.get('set-cookie').split(';')[0].split('=');
        jar[name] = value;
      }
      if (r.status === 302) return { status: 302, to: r.headers.get('location') };
      return { status: r.status, ...(await r.json().then((data) => ({ data }))) };
    };
  };
  return { db, player, forward: (ms) => { now += ms; }, switchDuelsOff: () => { app = open({ duels: false }); } };
}

async function twoPlayers() {
  const web = site();
  const ada = web.player(), tobi = web.player();
  await ada('POST', '/signup', { username: 'Ada', key: 'a'.repeat(64) });
  await tobi('POST', '/signup', { username: 'Tobi', key: 'b'.repeat(64) });
  const matches = (await ada('GET', '/matches')).data.slice(0, 3);
  const { id } = (await ada('POST', '/leagues', { name: 'Lagos Boys', matches: matches.map((m) => m.id) })).data;
  const league = (await ada('GET', '/leagues/' + id)).data;
  return { ...web, ada, tobi, matches, id, code: league.code };
}

test('a full league from invite to final table', async () => {
  const { db, ada, tobi, matches, id, code } = await twoPlayers();
  assert.equal((await tobi('GET', '/leagues/' + id)).status, 404, 'outsiders cannot look');
  assert.equal((await tobi('POST', '/join', { code: code.toLowerCase() })).data.id, id);
  await tobi('POST', '/join', { code });
  const guess = (list) => ({ predictions: list.map(([home, away], i) => ({ match: matches[i].id, home, away })) });
  assert.deepEqual(saves(await ada('POST', `/leagues/${id}/predictions`, guess([[2, 0], [1, 1], [0, 1]]))), { saved: 3, refused: 0 });
  await tobi('POST', `/leagues/${id}/predictions`, guess([[5, 0], [2, 1]]));

  let seen = (await tobi('GET', '/leagues/' + id)).data;
  assert.equal(seen.table.length, 2, 'joining twice adds one player');
  assert.deepEqual([seen.matches[0].others, seen.matches[0].waiting], [[], 1], 'before kick-off only how many are in');
  assert.ok(!JSON.stringify(seen.matches).includes('Ada'), 'nothing to find in the page either');

  for (const [i, h, a] of [[0, 2, 0], [1, 2, 2], [2, 3, 0]]) {
    await db.run("UPDATE matches SET status = 'FINISHED', home_score = ?, away_score = ? WHERE id = ?", h, a, matches[i].id);
  }
  seen = (await tobi('GET', '/leagues/' + id)).data;
  assert.deepEqual(seen.table.map((p) => [p.position, p.username, p.points, p.exact]), [[1, 'Ada', 8, 1], [2, 'Tobi', 1, 0]]);
  assert.equal(seen.matches[0].others[0].home, 2, 'predictions show after the match');
});

test('scores can change until 30 minutes before kick-off, and new ones close at kick-off', async () => {
  const { ada, tobi, matches, id, code, forward } = await twoPlayers();
  await tobi('POST', '/join', { code });
  const send = (who, home) => who('POST', `/leagues/${id}/predictions`, { predictions: [{ match: matches[0].id, home, away: 0 }] });
  await send(ada, 2);
  const mine = async () => (await ada('GET', '/leagues/' + id)).data.matches[0].mine.home;
  assert.deepEqual(saves(await send(ada, 4)), { saved: 1, refused: 0 }, 'people can change their mind');
  assert.equal(await mine(), 4);
  assert.equal((await send(ada, -1)).status, 400);
  assert.equal((await ada('GET', '/leagues/' + id)).data.matches[0].editUntil, matches[0].kickoff - 30 * 60_000);
  forward(matches[0].kickoff - Date.UTC(2027, 0, 1) - 30 * 60_000 - 1000);
  assert.deepEqual(saves(await send(ada, 3)), { saved: 1, refused: 0 }, 'just before the 30 minutes');
  forward(1000);
  assert.deepEqual(saves(await send(ada, 5)), { saved: 0, refused: 1 }, 'closed at 30 minutes');
  assert.equal(await mine(), 3);
  assert.deepEqual(saves(await send(tobi, 1)), { saved: 1, refused: 0 }, 'a first score is still fine');
  assert.deepEqual(saves(await send(tobi, 2)), { saved: 0, refused: 1 });
  const seen = async () => (await tobi('GET', '/leagues/' + id)).data.matches[0].others.map((p) => p.home);
  assert.deepEqual(await seen(), [], 'still secret while someone can add a score');
  forward(30 * 60_000);
  assert.deepEqual(saves(await send(tobi, 1)), { saved: 0, refused: 1 });
  assert.deepEqual(await seen(), [3], 'everyone sees them from kick-off');
});

test('the league table moves live, and shows who moved since the day before', async () => {
  const { db, ada, tobi, matches, id, code } = await twoPlayers();
  await tobi('POST', '/join', { code });
  const pick = (who, scores) => who('POST', `/leagues/${id}/predictions`, { predictions: scores.map(([home, away], i) => ({ match: matches[i].id, home, away })) });
  await pick(ada, [[1, 0], [0, 0]]); await pick(tobi, [[0, 2], [2, 1]]);
  const D = 86_400_000, day = Math.floor(matches[0].kickoff / D) * D + 12 * 3_600_000;
  const play = (i, status, home, away, when) => db.run('UPDATE matches SET status = ?, home_score = ?, away_score = ?, kickoff = ? WHERE id = ?', status, home, away, when, matches[i].id);
  const see = async () => { const l = (await ada('GET', '/leagues/' + id)).data; return [l.live, l.table.map((p) => [p.position, p.username, p.points, p.moved])]; };
  await play(0, 'FINISHED', 1, 0, day);
  assert.deepEqual(await see(), [false, [[1, 'Ada', 5, null], [2, 'Tobi', 0, null]]], 'nothing to compare with on the first day');
  await play(1, 'IN_PLAY', null, null, day + D);
  assert.equal((await see())[1][0][2], 5, 'no score yet');
  await play(1, 'IN_PLAY', 1, 0, day + D);
  assert.deepEqual(await see(), [true, [[1, 'Ada', 5, 0], [2, 'Tobi', 3, 0]]]);
  await play(0, 'FINISHED', 3, 0, day);
  await play(1, 'IN_PLAY', 2, 1, day + D);
  assert.deepEqual(await see(), [true, [[1, 'Tobi', 5, 1], [2, 'Ada', 1, -1]]], 'Tobi went past Ada while it is being played');
  assert.equal((await ada('GET', '/leagues/' + id)).data.over, false);
});

test('only the matches that were really saved are named, and nothing is half saved', async () => {
  const { db, ada, matches, id, forward } = await twoPlayers();
  const send = (list) => ada('POST', `/leagues/${id}/predictions`, { predictions: list.map(([i, home, away]) => ({ match: matches[i].id, home, away })) });
  const mine = async (i) => { const m = (await ada('GET', '/leagues/' + id)).data.matches[i].mine; return m && [m.home, m.away]; };
  assert.deepEqual((await send([[0, 3, 1], [1, 0, 0]])).data.matches, [matches[0].id, matches[1].id]);
  assert.deepEqual([await mine(0), await mine(1), await mine(2)], [[3, 1], [0, 0], null], '0-0 is a real prediction');
  await send([[0, 2, 1]]);
  assert.deepEqual(await mine(0), [2, 1], '3-1 changed to 2-1, and it stays after a refresh');
  for (const bad of [[0, '', 1], [0, null, 1], [0, 1.5, 1], [0, 21, 0], [0, '2', 1]]) assert.equal((await send([[2, 1, 1], bad])).status, 400, JSON.stringify(bad));
  assert.deepEqual([await mine(0), await mine(2)], [[2, 1], null], 'a list with a bad score saves nothing');
  assert.equal((await send([[0, 4, 4], [0, 4, 4]])).status === 200 && (await db.get('SELECT COUNT(*) n FROM predictions')).n, 2, 'pressing Save again and again never makes two');
  // One match closes while the page is open: the others still save.
  forward(matches[0].kickoff - Date.UTC(2027, 0, 1) - 29 * 60_000);
  const late = (await send([[0, 9, 9], [2, 1, 0]])).data;
  assert.deepEqual([late.saved, late.refused, late.matches], [1, 1, [matches[2].id]]);
  assert.deepEqual(await mine(0), [4, 4]);
  // A match that is put off is closed too, and one that is moved opens again by itself.
  await db.run("UPDATE matches SET status = 'POSTPONED' WHERE id = ?", matches[1].id);
  assert.equal((await send([[1, 5, 5]])).data.refused, 1);
  await db.run("UPDATE matches SET status = 'TIMED', kickoff = kickoff + 86400000 WHERE id = ?", matches[1].id);
  assert.equal((await send([[1, 5, 5]])).data.saved, 1);
});

test('a saved score can be removed, but only while it could still be changed, and only by its player', async () => {
  const { db, ada, tobi, matches, id, code, forward } = await twoPlayers();
  await tobi('POST', '/join', { code });
  const predictions = matches.map((m) => ({ match: m.id, home: 1, away: 0 })), at = `/leagues/${id}/predictions`, left = async (who) => (await who('GET', '/leagues')).data[0].todo;
  for (const who of [ada, tobi]) await who('POST', at, { predictions });
  assert.equal(await left(ada), 0);
  assert.deepEqual((await ada('POST', at, { remove: matches[0].id })).data, { removed: true });
  assert.deepEqual([await left(ada), await left(tobi)], [1, 0], 'the other player keeps theirs');
  assert.equal((await ada('GET', '/leagues/' + id)).data.matches[0].mine, null);
  assert.equal((await ada('POST', at, { remove: matches[0].id })).status, 400, 'nothing left to remove');
  const kemi = (await site()).player();
  assert.equal((await kemi('POST', at, { remove: matches[1].id })).status, 401);
  forward(matches[1].kickoff - Date.UTC(2027, 0, 1) - 30 * 60_000);
  assert.equal((await ada('POST', at, { remove: matches[1].id })).status, 400, 'the same 30 minutes as changing it');
  assert.equal((await db.get('SELECT COUNT(*) n FROM predictions')).n, 5);
});

test('what is left to do follows the player’s own open matches', async () => {
  const { db, ada, matches, id, forward } = await twoPlayers();
  const see = async () => { const [l] = (await ada('GET', '/leagues')).data; return [l.todo, l.due]; };
  const save = (i) => ada('POST', `/leagues/${id}/predictions`, { predictions: [{ match: matches[i].id, home: 1, away: 0 }] });
  for (const [i, m] of matches.entries()) { m.kickoff = Date.UTC(2027, 0, 2 + i, 15); await db.run('UPDATE matches SET kickoff = ? WHERE id = ?', m.kickoff, m.id); }
  assert.deepEqual(await see(), [3, matches[0].kickoff]);
  await save(0);
  assert.deepEqual(await see(), [2, matches[1].kickoff], 'not the next match, but the next one without a score');
  await db.run('UPDATE matches SET kickoff = ? WHERE id = ?', matches[2].kickoff + 5, matches[1].id);
  assert.deepEqual(await see(), [2, matches[2].kickoff], 'a match that moved');
  forward(matches[2].kickoff + 1 - Date.UTC(2027, 0, 1));
  assert.deepEqual(await see(), [1, matches[2].kickoff + 5], 'a match that started is no longer something to do');
  await save(1);
  assert.deepEqual(await see(), [0, null]);
});

test('Home shows the same place and points as the league’s own table', async () => {
  const { db, ada, tobi, matches, id, code } = await twoPlayers();
  await tobi('POST', '/join', { code });
  await ada('POST', `/leagues/${id}/predictions`, { predictions: [{ match: matches[0].id, home: 1, away: 0 }, { match: matches[1].id, home: 0, away: 0 }] });
  await tobi('POST', `/leagues/${id}/predictions`, { predictions: [{ match: matches[0].id, home: 2, away: 0 }] });
  const home = async (who) => (await who('GET', '/leagues')).data[0].you;
  assert.equal(await home(ada), null, 'nothing has been played');
  await db.run("UPDATE matches SET status = 'IN_PLAY', home_score = 2, away_score = 0, kickoff = ? WHERE id = ?", Date.UTC(2026, 11, 31), matches[0].id);
  for (const who of [ada, tobi]) {
    const you = (await who('GET', '/leagues/' + id)).data.table.find((p) => p.you);
    assert.deepEqual(await home(who), { spot: you.spot, points: you.points });
  }
  assert.deepEqual(await home(tobi), { spot: 1, points: 5 });
});

test('accounts', async () => {
  const web = site(), a = web.player(), b = web.player();
  assert.equal((await a('GET', '/leagues')).status, 401);
  assert.equal((await a('POST', '/signup', { username: 'Ada', key: 'short' })).status, 400);
  await a('POST', '/signup', { username: 'Ada', key: 'a'.repeat(64) });
  assert.equal((await b('POST', '/signup', { username: 'ADA', key: 'a'.repeat(64) })).status, 400);
  assert.equal((await b('POST', '/login', { username: 'ada', key: 'c'.repeat(64) })).status, 401);
  assert.equal((await b('POST', '/login', { username: 'ada', key: 'a'.repeat(64) })).data.username, 'Ada');
  await b('POST', '/logout', {});
  assert.equal((await b('GET', '/me')).data.username, null);
  assert.equal((await a('GET', '/me')).data.username, 'Ada');
  assert.equal((await b('POST', '/login', { username: 'ada' }, 'text/plain')).status, 415);
});

test('only the owner can play sample matches', async () => {
  const { ada, tobi, id, code } = await twoPlayers();
  await tobi('POST', '/join', { code });
  assert.equal((await tobi('POST', `/leagues/${id}/play-samples`, {})).status, 403);
  assert.equal((await ada('POST', `/leagues/${id}/play-samples`, {})).data.played, 3);
});

test('reading football-data.org matches', async () => {
  const db = openDatabase(':memory:');
  const base = { id: 7, utcDate: '2027-01-02T15:00:00Z', status: 'TIMED', competition: { code: 'PL', name: 'Premier League' },
    homeTeam: { shortName: 'Chelsea' }, awayTeam: { shortName: 'Arsenal' }, score: { duration: 'REGULAR', fullTime: { home: null, away: null } } };
  const reply = (matches) => async () => Response.json({ matches });
  const now = Date.UTC(2027, 0, 1);
  await syncMatches(db, 'key', now, reply([base, { ...base, id: 8, homeTeam: { name: null } }]));
  await syncMatches(db, 'key', now, reply([{ ...base, status: 'FINISHED', score: { duration: 'REGULAR', fullTime: { home: 2, away: 1 } } }]));
  const all = await db.all('SELECT * FROM matches');
  assert.equal(all.length, 1);
  assert.deepEqual([all[0].status, all[0].home_score, all[0].away_score], ['FINISHED', 2, 1]);
  const extra = readMatch({ ...base, score: { duration: 'EXTRA_TIME', fullTime: { home: 2, away: 1 }, regularTime: { home: 1, away: 1 } } });
  assert.deepEqual(extra.slice(6, 8), [1, 1]);
});

test('ten wrong passwords pause that account for 15 minutes', async () => {
  const web = site(), a = web.player(), b = web.player();
  await a('POST', '/signup', { username: 'Ada', key: 'a'.repeat(64) });
  for (let i = 0; i < 10; i++) await b('POST', '/login', { username: 'ada', key: 'c'.repeat(64) });
  const right = () => b('POST', '/login', { username: 'Ada', key: 'a'.repeat(64) });
  assert.equal((await right()).status, 429);
  web.forward(15 * 60_000 + 1);
  assert.equal((await right()).status, 200);
});

test('public leagues can be found, private ones cannot', async () => {
  const { player, ada, tobi, matches, id, code } = await twoPlayers();
  const visitor = player();
  const list = async (who) => (await who('GET', '/explore')).data;
  assert.deepEqual(await list(visitor), [], 'leagues start private');
  assert.equal((await tobi('POST', `/leagues/${id}/public`, { public: true })).status, 404, 'outsiders cannot publish it');
  await ada('POST', `/leagues/${id}/public`, { public: true });
  assert.deepEqual((await list(visitor)).map((l) => [l.name, l.owner, l.members, l.matches]), [['Lagos Boys', 'Ada', 1, 3]]);
  assert.deepEqual((await list(ada)).map((l) => [l.name, l.mine, l.id]), [['Lagos Boys', true, id]], 'your own are marked');
  assert.deepEqual((await list(visitor)).map((l) => [l.mine, l.id]), [[undefined, undefined]]);
  await tobi('POST', '/join', { code });
  assert.equal((await tobi('POST', `/leagues/${id}/public`, { public: false })).status, 403, 'members cannot change it');
  await ada('POST', `/leagues/${id}/public`, { public: false });
  assert.deepEqual(await list(visitor), []);
  await ada('POST', '/leagues', { name: 'Open', public: true, about: 'All welcome', matches: [matches[0].id] });
  assert.equal((await list(visitor))[0].about, 'All welcome');
});

test('one-on-one challenges hold two players and close at the first kick-off', async () => {
  const { player, ada, tobi, matches, forward } = await twoPlayers();
  const kemi = player();
  await kemi('POST', '/signup', { username: 'Kemi', key: 'd'.repeat(64) });
  const make = async () => {
    const { id } = (await ada('POST', '/leagues', { kind: 'duel', public: true, name: 'Face me', about: 'Loser buys suya', amounts: [1000], matches: matches.map((m) => m.id) })).data;
    return (await ada('GET', '/leagues/' + id)).data;
  };
  const first = await make(), second = await make();
  assert.equal((await tobi('GET', '/explore')).data.length, 0, 'never listed, even when asked');
  assert.deepEqual([first.public, first.about, first.amounts], [false, '', [1000, 0]]);
  assert.equal((await ada('POST', `/leagues/${first.id}/public`, { public: true })).status, 400);
  for (const amounts of [undefined, null, [], [0], [-5]]) assert.equal((await ada('POST', '/leagues', { kind: 'duel', name: 'Free', amounts, matches: [matches[0].id] })).status, 400, 'a bet needs an amount');
  assert.equal((await ada('POST', `/leagues/${second.id}/rules`, { amounts: [0] })).status, 400);
  assert.equal((await ada('POST', `/leagues/${second.id}/rules`, { amounts: [2000] })).status, 200);
  assert.equal((await ada('GET', '/wallet')).data.balance, 7000);
  assert.equal((await tobi('POST', '/join', { code: first.code })).status, 200);
  assert.equal((await kemi('POST', '/join', { code: first.code })).status, 400, 'a third player is refused');
  assert.equal((await ada('GET', '/leagues')).data.find((l) => l.id === first.id).opponent, 'Tobi');
  assert.equal((await tobi('GET', '/wallet')).data.balance, 9000);
  assert.equal((await ada('POST', `/leagues/${first.id}/rules`, { amounts: [5000] })).status, 400, 'fixed once accepted');
  forward(matches[0].kickoff - Date.UTC(2027, 0, 1));
  assert.equal((await kemi('POST', '/join', { code: second.code })).status, 400);
  assert.equal((await tobi('POST', '/join', { code: first.code })).status, 200, 'a player can still open their own link');
});

test('a recovery code resets a password once', async () => {
  const web = site(), a = web.player(), b = web.player();
  const { recovery } = (await a('POST', '/signup', { username: 'Ada', key: 'a'.repeat(64) })).data;
  assert.match(recovery, /^(\w{4}-){3}\w{4}$/);
  const reset = (code, username = 'ada') => b('POST', '/reset', { username, code, key: 'e'.repeat(64) });
  assert.equal((await reset('WRONG-CODE')).status, 401);
  assert.equal((await reset(recovery, 'someone')).status, 401);
  const done = await reset(recovery.toLowerCase().replaceAll('-', ' '));
  assert.equal(done.data.username, 'Ada');
  assert.equal((await a('GET', '/me')).data.username, null, 'other devices are logged out');
  assert.equal((await reset(recovery)).status, 401, 'the old code stops working');
  assert.equal((await a('POST', '/login', { username: 'Ada', key: 'a'.repeat(64) })).status, 401);
  assert.equal((await a('POST', '/login', { username: 'Ada', key: 'e'.repeat(64) })).status, 200);
  assert.equal((await a('POST', '/recovery', { key: 'a'.repeat(64) })).status, 403);
  assert.notEqual((await a('POST', '/recovery', { key: 'e'.repeat(64) })).data.recovery, done.data.recovery);
});

test('guessing recovery codes is paused, and the answer never says whether a username exists', async () => {
  const web = site({ support: 'help@example.com' }), a = web.player(), b = web.player();
  const { recovery } = (await a('POST', '/signup', { username: 'Ada', key: 'a'.repeat(64) })).data;
  const reset = (username, code) => b('POST', '/reset', { username, code, key: 'e'.repeat(64) });
  for (const name of ['Ada', 'Nobody']) {
    for (let i = 0; i < 10; i++) assert.deepEqual([(await reset(name, 'WRONG')).status, (await reset(name + 'x' + i, 'WRONG')).data.error], [401, 'That username and recovery code don’t match.']);
    assert.equal((await reset(name, 'WRONG')).status, 429, name);
  }
  assert.equal((await reset('Ada', recovery)).status, 429, 'not even with the right one until the pause is over');
  assert.equal((await a('GET', '/me')).data.username, 'Ada', 'and the player stays logged in');
  web.forward(15 * 60_000 + 1);
  assert.equal((await reset('Ada', recovery)).status, 200);
  // A contact only shows when the owner has set one.
  const shown = async (support) => (await site({ support }).player()('GET', '/me')).data.support;
  assert.deepEqual([await shown('help@example.com'), await shown('https://wa.me/234'), await shown(''), await shown(undefined), await shown('javascript:alert(1)'), await shown('"><b>@x.com')], ['mailto:help@example.com', 'https://wa.me/234', '', '', '', '']);
});

test('signing in with Google and Facebook', async () => {
  const seen = [];
  const get = async (url, options) => {
    seen.push(String(url));
    if (url.includes('googleapis')) {
      const code = options.body.get('code');
      if (code === 'bad') return new Response('no', { status: 400 });
      return Response.json({ id_token: `x.${btoa(JSON.stringify({ aud: 'gid', sub: code }))}.x` });
    }
    return Response.json(url.includes('/me?') ? { id: 'fb1' } : { access_token: 't' });
  };
  const signIn = createSignIn({ GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 's', FACEBOOK_CLIENT_ID: 'fid', FACEBOOK_CLIENT_SECRET: 's' }, get);
  const web = site({ signIn }), a = web.player(), b = web.player(), c = web.player();
  const enter = async (who, name, code) => {
    const to = new URL((await who('GET', '/auth/' + name)).to);
    assert.equal(to.searchParams.get('redirect_uri'), `http://site/api/auth/${name}/back`);
    return (await who('GET', `/auth/${name}/back?code=${code}&state=${to.searchParams.get('state')}`)).to;
  };
  assert.deepEqual((await a('GET', '/me')).data.signIn, ['google', 'facebook']);
  assert.equal((await a('GET', '/auth/google/back?code=g1&state=abc')).to, '/#/signin-failed', 'a forged link is refused');
  assert.equal(await enter(a, 'google', 'bad'), '/#/signin-failed');
  assert.equal(await enter(a, 'google', 'g1'), '/#/username');
  assert.equal((await b('POST', '/username', { username: 'Thief' })).status, 401);
  assert.equal((await a('POST', '/username', { username: 'Ada' })).data.username, 'Ada');
  assert.equal(await enter(b, 'google', 'g1'), '/#/', 'the second time goes straight in');
  assert.equal((await b('GET', '/me')).data.username, 'Ada');
  assert.equal(await enter(a, 'facebook', 'f'), '/#/account', 'connects while logged in');
  assert.deepEqual((await a('GET', '/account')).data, { email: null, mailed: false, hasPassword: false, connected: ['google', 'facebook'], hasCode: false });
  assert.equal((await c('POST', '/login', { username: 'Ada', key: 'a'.repeat(64) })).status, 401, 'no password login without a password');
  await c('POST', '/signup', { username: 'Tobi', key: 'b'.repeat(64) });
  assert.equal(await enter(c, 'google', 'g1'), '/#/signin-used');
  assert.equal((await site().player()('GET', '/auth/google')).status, 404, 'off until the keys are set');
});

// A site that can send emails. The emails land in a list instead of an inbox.
function mailSite(options = {}) {
  const inbox = [], waiting = [];
  const web = site({ mail: async (letter) => { inbox.push(letter); }, background: (work) => waiting.push(work), ...options });
  const codeFor = async (email) => { await Promise.all(waiting); return inbox.findLast((x) => x.to === email)?.code; };
  const join = async (email, username, key) => {
    const who = web.player();
    assert.equal((await who('POST', '/signup', { username, key, email })).data.username, username);
    assert.equal((await who('POST', '/email/code', { email, reason: 'add' })).status, 200);
    assert.equal((await who('POST', '/email/confirm', { email, reason: 'add', code: await codeFor(email) })).status, 200);
    return who;
  };
  return { ...web, inbox, codeFor, join };
}
const A = 'a'.repeat(64), B = 'b'.repeat(64), C = 'c'.repeat(64);

test('an email is optional when signing up, and only a proved one is saved', async () => {
  const web = mailSite(), b = web.player(), c = web.player();
  const a = await web.join('ada@mail.com', 'Ada', A);
  assert.deepEqual((await a('GET', '/account')).data, { email: 'ada@mail.com', mailed: true, hasPassword: true, connected: [], hasCode: false });
  assert.equal((await b('POST', '/login', { username: ' ADA ', key: A })).data.username, 'Ada', 'everyone logs in with their username');
  const byEmail = await b('POST', '/login', { username: 'ada@mail.com', key: A });
  assert.deepEqual([byEmail.status, (await b('POST', '/login', { username: 'nobody@mail.com', key: A })).data.error], [400, byEmail.data.error], 'an email tells a stranger nothing');

  const made = await c('POST', '/signup', { username: 'Kemi', key: B });
  assert.equal(made.status, 200, 'no email needed');
  assert.ok(made.data.recovery);
  for (const email of ['ada', 'a b@c.com', 'a@b', 'a@b.com,c@d.com', '<a@b.com>']) {
    assert.equal((await web.player()('POST', '/signup', { username: 'Wrong', key: B, email })).status, 400, email);
    assert.equal((await c('POST', '/email/code', { email, reason: 'add' })).status, 400, email);
  }
  assert.equal(await web.db.get("SELECT 1 FROM users WHERE username = 'Wrong'"), undefined, 'nothing is half made');

  // A wrong email: the code goes elsewhere, so nothing is saved, and they can fix it or carry on without one.
  await c('POST', '/email/code', { email: 'kemmi@mail.com', reason: 'add' });
  assert.equal((await c('GET', '/account')).data.email, null);
  assert.equal((await c('POST', '/email/confirm', { email: 'kemi@mail.com', reason: 'add', code: await web.codeFor('kemmi@mail.com') })).status, 401, 'a code is only for the email it went to');
  await c('POST', '/email/code', { email: 'kemi@mail.com', reason: 'add' });
  assert.equal((await c('POST', '/email/confirm', { email: 'kemi@mail.com', reason: 'add', code: await web.codeFor('kemi@mail.com') })).status, 200);
  assert.equal((await c('GET', '/account')).data.email, 'kemi@mail.com');

  web.forward(60_000);
  const before = web.inbox.length, d = web.player();
  await d('POST', '/signup', { username: 'Dayo', key: B });
  assert.deepEqual((await d('POST', '/email/code', { email: 'Ada@mail.com', reason: 'add' })).data, {}, 'the answer never says the email is taken');
  assert.equal(web.inbox.length, before + 1);
  assert.equal(web.inbox.at(-1).code, undefined, 'only the owner hears about it, without a code');
  const text = JSON.stringify([(await b('GET', '/national')).data, (await b('GET', '/players/Ada')).data]);
  assert.ok(!text.includes('mail.com'), 'other players never get an email address');
});

test('slips in an email are spotted', () => {
  for (const [typed, meant] of [['ada@gmial.com', 'ada@gmail.com'], ['ada@gmail.con', 'ada@gmail.com'], ['Ada@gamil.com', 'ada@gmail.com'], ['ada@gmail.co', 'ada@gmail.com'], ['ada@yaho.com', 'ada@yahoo.com'],
    ['ada@hotmial.com', 'ada@hotmail.com'], ['ada@outlok.com', 'ada@outlook.com']]) assert.equal(emailMeant(typed), meant, typed);
  for (const real of ['ada@gmail.com', 'ada@ymail.com', 'ada@mail.com', 'ada@yahoo.co.uk', 'ada@unilag.edu.ng', 'ada@comeboardng.com', 'ada']) assert.equal(emailMeant(real), '', real);
});

test('emailed codes are hard to guess and cannot flood an inbox', async () => {
  const web = mailSite(), a = web.player(), email = 'ada@mail.com';
  await a('POST', '/signup', { username: 'Ada', key: A });
  const ask = () => a('POST', '/email/code', { email, reason: 'add', key: A });
  const tryCode = (code) => a('POST', '/email/confirm', { email, reason: 'add', code, key: A });
  await ask();
  const first = await web.codeFor(email), wrong = first === '111111' ? '222222' : '111111';
  assert.match(first, /^\d{6}$/);
  assert.equal((await a('POST', '/email/confirm', { email, reason: 'reset', code: first })).status, 401, 'a code works for one purpose');
  for (let i = 0; i < 5; i++) assert.equal((await tryCode(wrong)).status, 401);
  assert.equal((await tryCode(first)).status, 401, 'after five wrong tries even the right code is dead');
  assert.equal((await ask()).status, 429, 'not twice in a row');
  web.forward(60_000); await ask();
  const second = await web.codeFor(email);
  web.forward(16 * 60_000);
  assert.equal((await tryCode(second)).status, 401, 'too old');
  await ask();
  assert.equal((await tryCode(await web.codeFor(email))).status, 200);
  assert.equal((await tryCode(await web.codeFor(email))).status, 401, 'works once');
  for (let i = 0; i < 2; i++) { web.forward(60_000); assert.equal((await ask()).status, 200); }
  web.forward(60_000);
  assert.equal((await ask()).status, 429, 'five an hour');
});

test('resetting a password by email', async () => {
  const web = mailSite(), a = await web.join('ada@mail.com', 'Ada', A), b = web.player();
  web.forward(60_000);
  const known = await b('POST', '/email/code', { email: 'ada@mail.com', reason: 'reset' });
  const stranger = await b('POST', '/email/code', { email: 'nobody@mail.com', reason: 'reset' });
  assert.deepEqual(known, stranger, 'nobody can find out who has an account');
  assert.equal(await web.codeFor('nobody@mail.com'), undefined);
  const step = (more) => b('POST', '/email/confirm', { email: 'ada@mail.com', ...more });
  const { username, ticket } = (await step({ reason: 'reset', code: await web.codeFor('ada@mail.com') })).data;
  assert.equal(username, 'Ada', 'it shows a forgotten username too');
  assert.equal((await b('GET', '/me')).data.username, null, 'not in yet');
  assert.equal((await step({ reason: 'chosen', ticket: 'x'.repeat(48), key: B })).status, 401);
  assert.equal((await step({ reason: 'chosen', ticket, key: B })).data.username, 'Ada');
  assert.equal((await step({ reason: 'chosen', ticket, key: C })).status, 401, 'works once');
  assert.equal((await b('GET', '/me')).data.username, 'Ada');
  assert.equal((await a('GET', '/me')).data.username, null, 'other devices are logged out');
  assert.equal((await a('POST', '/login', { username: 'Ada', key: A })).status, 401);
  assert.equal((await a('POST', '/login', { username: 'Ada', key: B })).status, 200);
});

test('an older player adds an email, then changes it', async () => {
  const web = mailSite(), a = web.player(), b = await web.join('tobi@mail.com', 'Tobi', B);
  const { hashKey } = await import('../src/auth.js');
  await web.db.run('INSERT INTO users (username, password, created) VALUES (?, ?, 0)', 'Ada', await hashKey(A));
  await a('POST', '/login', { username: 'Ada', key: A });
  assert.equal((await a('GET', '/me')).data.hasEmail, false);
  const add = async (email, key) => {
    web.forward(60_000);
    const asked = await a('POST', '/email/code', { email, reason: 'add', key });
    if (asked.status !== 200) return asked.status;
    return (await a('POST', '/email/confirm', { email, reason: 'add', key, code: await web.codeFor(email) ?? '000000' })).status;
  };
  assert.equal(await add('ada@mail.com', C), 403, 'needs the password');
  assert.equal(await add('ada@mail.com'), 403);
  assert.equal(await add('tobi@mail.com', A), 401, 'someone else’s email');
  assert.equal(await add('ada@mail.com', A), 200);
  assert.equal((await a('POST', '/login', { username: 'Ada', key: A })).status, 200, 'logging in stays the same');
  await a('POST', '/mail-reminders', { on: false });
  assert.equal(await add('ada@new.com', A), 200);
  assert.equal(web.inbox.at(-1).to, 'ada@mail.com', 'the old address is told');
  assert.deepEqual([(await a('GET', '/account')).data.email, (await a('GET', '/account')).data.mailed], ['ada@new.com', false], 'reminders stay off');
  // A new player can skip the password for their first email, but never to change it.
  const d = await web.join('dayo@mail.com', 'Dayo', B);
  web.forward(60_000);
  assert.equal((await d('POST', '/email/code', { email: 'thief@mail.com', reason: 'add' })).status, 403);
  assert.equal((await b('GET', '/me')).data.username, 'Tobi');
});

test('reminder emails go once, only to players with something left, and stop from the link', async () => {
  const web = mailSite(), a = await web.join('ada@mail.com', 'Ada', A), b = await web.join('tobi@mail.com', 'Tobi', B), c = web.player();
  await c('POST', '/signup', { username: 'Kemi', key: C });
  const matches = (await a('GET', '/matches')).data.sort((x, y) => x.kickoff - y.kickoff).slice(0, 2), first = matches[0].kickoff;
  const { id } = (await a('POST', '/leagues', { name: 'Lagos <Boys>', matches: matches.map((m) => m.id) })).data;
  const { code } = (await a('GET', '/leagues/' + id)).data;
  await b('POST', '/join', { code });
  await c('POST', '/join', { code });
  const pick = (who, list) => who('POST', `/leagues/${id}/predictions`, { predictions: list.map((m) => ({ match: m.id, home: 1, away: 0 })) });
  await pick(b, matches);
  web.inbox.length = 0;
  const letters = [], mail = async (x) => { letters.push(x); }, send = (time, by = mail) => sendMailReminders(web.db, by, 'https://site', time);
  const soon = first - 2 * 3_600_000;
  assert.equal(await send(first - 4 * 3_600_000), 0, 'too early');
  assert.equal(await sendMailReminders(web.db, null, 'https://site', soon), 0, 'off until there is an email service');
  assert.equal(await send(soon), 1, 'not Tobi, who finished, or Kemi, who gave no email');
  assert.equal(letters[0].to, 'ada@mail.com');
  assert.match(letters[0].subject, /^Ada, you still have \d match(es)? to predict$/);
  assert.equal(letters[0].button.url, `https://site/#/league/${id}/finish`);
  assert.ok(letters[0].facts.some((line) => line.startsWith('Lagos <Boys>: ')));
  assert.match(letters[0].lines[0], /^Ada, you don accept to enter league, but to predict come dey tire you/);
  assert.equal(await send(soon + 60_000), 0, 'only once');

  const token = letters[0].stop.split('/').at(-1);
  const again = async () => { await web.db.run('UPDATE mail_on SET last = 0'); await web.db.run('DELETE FROM mail_told'); };
  await web.db.run('UPDATE mail_on SET last = 0');
  assert.equal(await send(soon), 0, 'one a week for their own leagues');
  await again();
  assert.equal(await send(soon, async () => { throw new Error('offline'); }), 0);
  assert.equal(await send(soon + 60_000), 0, 'a failed one is not sent again and again');
  await web.player()('POST', '/stop', { token: 'wrong' });
  assert.equal((await a('GET', '/account')).data.mailed, true);
  await web.player()('POST', '/stop', { token });
  assert.equal((await a('GET', '/account')).data.mailed, false, 'stops without logging in');
  await again();
  assert.equal(await send(soon), 0);
  await a('POST', '/mail-reminders', { on: true });
  await web.db.run("INSERT INTO email_sends SELECT '', 'reminder', ? FROM (WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 200) SELECT i FROM n)", soon);
  assert.equal(await send(soon), 0, 'codes always have room in the free daily amount');
  await web.db.run('DELETE FROM email_sends');
  await pick(a, [matches[1]]);
  assert.equal(await send(soon), 1);
  assert.equal(letters.at(-1).lines[0], 'Ada, you don predict 1 match, but you never predict finish. Wetin dey sup?');
  assert.equal((await c('POST', '/mail-reminders', { on: true })).status, 400, 'an email first');

  let sent;
  await createMail({ BREVO_API_KEY: 'k', EMAIL_FROM: 'hi@site' }, async (_, o) => { sent = JSON.parse(o.body); return new Response('{}'); })(letters[0]);
  assert.ok(sent.htmlContent.includes('Lagos &lt;Boys&gt;') && !sent.htmlContent.includes('<Boys>'), 'a league name cannot put code in an email');
  assert.ok(sent.textContent.includes('Stop these emails: https://site/#/stop/' + token));
  assert.equal(sent.headers['List-Unsubscribe'], `<https://site/#/stop/${token}>`);
});

test('National League emails: the evening before, 3 hours before, and none once it is done', async () => {
  const web = mailSite(), H = 3_600_000, D = 24 * H, friday = Date.UTC(2027, 0, 8), ids = {};
  for (const [n, k] of [['Ada', A], ['Tobi', B], ['Kemi', C], ['Bola', A], ['Dayo', B]]) {
    web.forward(60_000);
    await web.join(n.toLowerCase() + '@mail.com', n, k);
    ids[n] = (await web.db.get('SELECT id FROM users WHERE username = ?', n)).id;
  }
  const add = (id, kick) => web.db.run("INSERT INTO matches VALUES (?, 'Premier League', ?, ?, ?, 'TIMED', NULL, NULL, 0)", id, 'H' + id, 'A' + id, kick);
  const pick = async (n, ...list) => { for (const m of list) await web.db.run('INSERT INTO national_picks VALUES (?, ?, 1, 0, 1) ON CONFLICT DO NOTHING', ids[n], m); };
  await web.db.run('DELETE FROM matches');
  for (let i = 0; i < 5; i++) await add('old' + i, friday - 7 * D + (15 + i) * H);
  for (let i = 0; i < 5; i++) await add('w' + i, friday + D + (11 + i * 2) * H + H / 2); // Saturday, from 12:30 in Nigeria
  await runNational(web.db, friday - 8 * D);
  await runNational(web.db, friday - D);
  assert.equal((await web.db.get('SELECT COUNT(*) n FROM national_matches')).n, 10);
  for (const n of ['Ada', 'Tobi', 'Kemi', 'Dayo']) await pick(n, 'old0'); // Bola never played it, so it stays up to Bola
  await pick('Kemi', 'w0', 'w1', 'w2', 'w3', 'w4');
  await pick('Ada', 'w0');
  const letters = [], at = async (time) => { letters.length = 0; await sendMailReminders(web.db, async (x) => { letters.push(x); }, 'https://site', time); return letters.map((x) => x.to.split('@')[0]).sort(); };
  const evening = friday + 18 * H; // Friday 19:00 in Nigeria
  assert.deepEqual(await at(evening - 60_000), [], 'not before 7 in the evening');
  assert.deepEqual(await at(evening - D), [], 'not two days before');
  assert.deepEqual(await at(evening), ['ada', 'dayo', 'tobi'], 'Kemi finished and Bola does not play it');
  const first = Object.fromEntries(letters.map((x) => [x.to, x]));
  assert.equal(first['ada@mail.com'].subject, 'Ada, National League is tomorrow: 4 matches left');
  assert.equal(first['tobi@mail.com'].subject, 'Tobi, National League is tomorrow: 5 matches left');
  assert.deepEqual(first['tobi@mail.com'].facts, ['First kick-off: 12:30 tomorrow, Nigerian time', 'National League: 5 matches left']);
  assert.equal(first['tobi@mail.com'].button.url, 'https://site/#/top/finish');
  assert.equal(first['tobi@mail.com'].lines[0], 'How far, Tobi? You never predict National League o, you dey dull o!');
  assert.equal(first['ada@mail.com'].lines[0], 'Ada, you don predict 1 National League match, but you never predict finish. Wetin dey sup?', 'Ada did some');
  assert.deepEqual(await at(evening + 60_000), [], 'only once');
  await pick('Dayo', 'w0', 'w1', 'w2', 'w3', 'w4');
  const morning = friday + D + 8.5 * H; // 3 hours before the first one
  assert.deepEqual(await at(morning - 60_000), []);
  assert.deepEqual(await at(morning), ['tobi'], 'Dayo finished after the first email, and Ada has the first match');
  assert.equal(letters[0].subject, 'Tobi, you still have 5 National League matches to predict');
  assert.deepEqual(await at(friday + D + 10.5 * H), ['ada'], '3 hours before the first match Ada is missing');
  for (let t = morning + 60_000; t < friday + 3 * D; t += H) assert.deepEqual((await at(t)).filter((n) => n === 'tobi'), [], 'never a third one');
});

test('the National League and their own leagues make one email when both are close', async () => {
  const web = mailSite(), H = 3_600_000, D = 24 * H, friday = Date.UTC(2027, 0, 8), a = await web.join('ada@mail.com', 'Ada', A);
  const id = (await web.db.get("SELECT id FROM users WHERE username = 'Ada'")).id;
  await web.db.run('DELETE FROM matches');
  const add = (m, kick) => web.db.run("INSERT INTO matches VALUES (?, 'Premier League', ?, ?, ?, 'TIMED', NULL, NULL, 0)", m, 'H' + m, 'A' + m, kick);
  for (let i = 0; i < 5; i++) await add('old' + i, friday - 7 * D + (15 + i) * H);
  for (let i = 0; i < 5; i++) await add('w' + i, friday + D + (12 + i) * H);
  await runNational(web.db, friday - 8 * D);
  await runNational(web.db, friday - D);
  await web.db.run("INSERT INTO national_picks VALUES (?, 'old0', 1, 0, 1)", id);
  await add('own1', friday + D + 13 * H);
  await add('own2', friday + 4 * D);
  await web.db.run("INSERT INTO leagues (id, name, code, owner_id, created) VALUES (70, 'Lagos Boys', 'ABCDEF', ?, 1)", id);
  for (const m of ['own1', 'own2']) await web.db.run('INSERT INTO league_matches (league_id, match_id) VALUES (70, ?)', m);
  await web.db.run('INSERT INTO members (league_id, user_id, joined) VALUES (70, ?, 1)', id);
  const letters = [];
  for (let t = friday - D; t < friday + 5 * D; t += H / 2) await sendMailReminders(web.db, async (x) => { letters.push([t, x]); }, 'https://site', t);
  assert.deepEqual(letters.map(([t]) => (t - friday) / H), [18, 33], 'the evening before and 3 hours before, and no separate one for the league');
  assert.deepEqual(letters[0][1].facts.slice(1), ['National League: 5 matches left', 'Lagos Boys: 2 matches left']);
  assert.equal(letters[1][1].subject, 'Ada, you still have 7 matches to predict');
  assert.equal((await a('GET', '/account')).data.mailed, true);
});

test('one email when a league has ended, in the daytime, with the right place and winner', async () => {
  const web = mailSite(), H = 3_600_000, D = 24 * H, day = Date.UTC(2027, 0, 11), ids = {};
  const a = await web.join('ada@mail.com', 'Ada', A);
  web.forward(60_000);
  await web.join('tobi@mail.com', 'Tobi', B);
  await web.player()('POST', '/signup', { username: 'Kemi', key: C });
  for (const u of await web.db.all('SELECT id, username FROM users')) ids[u.username] = u.id;
  await web.db.run('DELETE FROM matches');
  for (const m of ['x1', 'x2', 'y1', 'z1']) await web.db.run("INSERT INTO matches VALUES (?, 'Premier League', ?, ?, ?, 'TIMED', NULL, NULL, 0)", m, 'H' + m, 'A' + m, day + 18 * H);
  const league = async (id, name, matches, people) => {
    await web.db.run('INSERT INTO leagues (id, name, code, owner_id, created) VALUES (?, ?, ?, ?, 1)', id, name, 'CODE' + id, ids.Ada);
    await web.db.run('INSERT INTO closest_leagues VALUES (?)', id);
    for (const m of matches) await web.db.run('INSERT INTO league_matches (league_id, match_id) VALUES (?, ?)', id, m);
    for (const p of people) await web.db.run('INSERT INTO members (league_id, user_id, joined) VALUES (?, ?, 1)', id, ids[p]);
  };
  await league(80, 'Lagos Boys', ['x1', 'x2'], ['Ada', 'Tobi', 'Kemi']);
  await league(81, 'Just me', ['z1'], ['Ada']);
  const say = (l, n, m, h, w) => web.db.run('INSERT INTO predictions (league_id, user_id, match_id, home, away, created) VALUES (?, ?, ?, ?, ?, 1)', l, ids[n], m, h, w);
  await say(80, 'Ada', 'x1', 2, 0); await say(80, 'Ada', 'x2', 1, 0); await say(80, 'Kemi', 'x1', 1, 0); // Tobi never predicted
  const over = (...list) => web.db.run(`UPDATE matches SET status = 'FINISHED', home_score = 2, away_score = 0 WHERE id IN (${list.map((m) => `'${m}'`)})`);
  const letters = [], at = async (time) => { letters.length = 0; await sendResults(web.db, async (x) => { letters.push(x); }, 'https://site', time); return Object.fromEntries(letters.map((x) => [x.to.split('@')[0], x])); };
  await over('x1', 'z1');
  assert.deepEqual(await at(day + 20 * H), {}, 'one match is still to come');
  await over('x2');
  assert.deepEqual(await at(day + 22 * H), {}, 'never at night');
  const sent = await at(day + D + 7 * H); // 8 in the morning in Nigeria
  assert.deepEqual(Object.keys(sent).sort(), ['ada', 'tobi'], 'Kemi has no email');

  assert.deepEqual((await a('GET', '/leagues/80')).data.table.map((p) => [p.username, p.points]), [['Ada', 6], ['Kemi', 1], ['Tobi', 0]], 'the same as the league table');
  assert.equal(sent.ada.subject, 'Ada, you won “Lagos Boys”!');
  assert.deepEqual(sent.ada.facts, ['You came 1st out of 3, with 6 points']);
  assert.equal(sent.tobi.subject, '“Lagos Boys” has ended: you came 3rd');
  assert.deepEqual(sent.tobi.facts, ['You came 3rd out of 3, with 0 points', 'Winner: Ada, with 6 points']);
  assert.equal(sent.tobi.button.url, 'https://site/#/league/80/table');
  assert.deepEqual(await at(day + D + 7 * H + 60_000), {}, 'only once');

  await league(82, 'One', ['y1'], ['Ada', 'Tobi']);
  await league(83, 'Two', ['y1'], ['Ada', 'Tobi']);
  await say(82, 'Tobi', 'y1', 2, 0); await say(83, 'Ada', 'y1', 3, 1); await say(83, 'Tobi', 'y1', 3, 1);
  await over('y1');
  assert.deepEqual(await at(day + D + 10 * H), {}, 'no second one on the same day');
  const both = await at(day + 2 * D + 7 * H);
  assert.equal(both.tobi.subject, 'Tobi, 2 of your leagues have ended');
  assert.deepEqual(both.tobi.facts, ['One: you won!', 'Two: you shared 1st place out of 2. Winners: Ada and Tobi']);
  assert.deepEqual(await at(day + 9 * D), {});
});

test('Google, Facebook and Apple with emails', async () => {
  const people = {
    g1: { sub: 'g1', email: 'Ada@gmail.com', email_verified: true }, g2: { sub: 'g2', email: 'tobi@mail.com', email_verified: true },
    g3: { sub: 'g3', email: 'tobi@gmail.com', email_verified: false }, a1: { sub: 'a1', email: 'ada@icloud.com', email_verified: 'true' },
  };
  let appleSecret;
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pem = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))));
  const get = async (url, options) => {
    if (url.includes('facebook')) return Response.json(url.includes('/me?') ? { id: 'fb1' } : { access_token: 't' });
    if (url.includes('apple')) appleSecret = options.body.get('client_secret');
    const aud = url.includes('apple') ? 'aid' : 'gid';
    return Response.json({ id_token: `x.${btoa(JSON.stringify({ aud, ...people[options.body.get('code')] }))}.x` });
  };
  const signIn = createSignIn({ GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 's', FACEBOOK_CLIENT_ID: 'fid', FACEBOOK_CLIENT_SECRET: 's',
    APPLE_CLIENT_ID: 'aid', APPLE_TEAM_ID: 'team', APPLE_KEY_ID: 'kid', APPLE_PRIVATE_KEY: `-----BEGIN PRIVATE KEY-----\\n${pem}\\n-----END PRIVATE KEY-----` }, get);
  assert.deepEqual(signIn.names, ['google', 'facebook', 'apple']);
  const web = mailSite({ signIn });
  const enter = async (who, name, code) => {
    const to = new URL((await who('GET', '/auth/' + name)).to);
    return (await who('GET', `/auth/${name}/back?code=${code}&state=${to.searchParams.get('state')}`)).to;
  };
  const a = web.player(), b = web.player();
  assert.equal(await enter(a, 'google', 'g1'), '/#/username', 'Google already checked the email');
  await a('POST', '/username', { username: 'Ada' });
  assert.deepEqual((await a('GET', '/account')).data, { email: 'ada@gmail.com', mailed: false, hasPassword: false, connected: ['google'], hasCode: false });
  assert.equal((await b('POST', '/login', { username: 'Ada', key: A })).status, 401);
  await b('POST', '/email/code', { email: 'ada@gmail.com', reason: 'reset' });
  const { ticket } = (await b('POST', '/email/confirm', { email: 'ada@gmail.com', reason: 'reset', code: await web.codeFor('ada@gmail.com') })).data;
  await b('POST', '/email/confirm', { email: 'ada@gmail.com', reason: 'chosen', ticket, key: A });
  assert.equal((await b('POST', '/login', { username: 'Ada', key: A })).data.username, 'Ada', 'a first password, made by email');

  await web.join('tobi@mail.com', 'Tobi', B);
  assert.equal(await enter(web.player(), 'google', 'g2'), '/#/signin-exists', 'Google does not run that mailbox, so it proves nothing');
  await web.join('tobi@gmail.com', 'Tobi2', B);
  assert.equal(await enter(web.player(), 'google', 'g3'), '/#/email', 'an unchecked email is ignored');

  const f = web.player();
  assert.equal(await enter(f, 'facebook', 'x'), '/#/email');
  assert.equal((await f('POST', '/username', { username: 'Face' })).status, 400, 'email first');
  await f('POST', '/email/code', { email: 'face@mail.com', reason: 'link' });
  assert.deepEqual((await f('POST', '/email/confirm', { email: 'face@mail.com', reason: 'link', code: await web.codeFor('face@mail.com') })).data, {});
  assert.equal((await f('POST', '/username', { username: 'Face' })).data.username, 'Face');
  assert.equal((await f('GET', '/account')).data.email, 'face@mail.com');

  const p = web.player(), to = new URL((await p('GET', '/auth/apple')).to);
  assert.equal(to.searchParams.get('response_mode'), 'form_post');
  assert.equal(await enter(p, 'apple', 'a1'), '/#/username');
  const [head, body, signature] = appleSecret.split('.'), bytes = (x) => Uint8Array.from(Buffer.from(x, 'base64url'));
  assert.equal(JSON.parse(Buffer.from(head, 'base64url')).alg, 'ES256');
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, bytes(signature), new TextEncoder().encode(`${head}.${body}`)));
});

test('Apple’s form is turned into an ordinary link', async () => {
  const app = createApp({ db: site().db });
  const r = await app(new Request('https://site/api/auth/apple/back', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'code=a%26b&state=s1&user=x' }));
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/api/auth/apple/back?code=a%26b&state=s1');
});

test('deleting an account', async () => {
  const web = mailSite(), a = await web.join('ada@mail.com', 'Ada', A);
  assert.equal((await a('POST', '/delete-account', { key: B })).status, 403);
  assert.equal((await a('POST', '/delete-account', { key: A })).status, 200);
  assert.equal((await a('GET', '/me')).data.username, null);
  assert.equal((await a('POST', '/login', { username: 'Ada', key: A })).status, 401);
  web.forward(60_000);
  await web.join('ada@mail.com', 'Ada', B);
});

test('removing, leaving and letting a player back in', async () => {
  const { player, db, ada, tobi, matches, id, code } = await twoPlayers();
  const kemi = player();
  await kemi('POST', '/signup', { username: 'Kemi', key: 'd'.repeat(64) });
  await tobi('POST', '/join', { code });
  await kemi('POST', '/join', { code });
  const remove = (who, username) => who('POST', `/leagues/${id}/remove`, { username });
  const guess = (home) => tobi('POST', `/leagues/${id}/predictions`, { predictions: [{ match: matches[0].id, home, away: 0 }] });
  await guess(2);
  assert.equal((await remove(tobi, 'Kemi')).status, 403, 'members cannot remove each other');
  assert.equal((await remove(ada, 'Ada')).status, 400, 'the owner stays');
  assert.equal((await remove(tobi, 'Tobi')).status, 200, 'a player can leave');
  await db.run("UPDATE matches SET status = 'FINISHED', home_score = 2, away_score = 0 WHERE id = ?", matches[0].id);
  const seen = (await ada('GET', '/leagues/' + id)).data;
  assert.deepEqual([seen.table.length, seen.matches[0].others.length], [2, 0], 'they disappear from the league');
  await db.run("UPDATE matches SET status = 'TIMED', home_score = NULL, away_score = NULL WHERE id = ?", matches[0].id);
  await tobi('POST', '/join', { code });
  assert.deepEqual(saves(await guess(4)), { saved: 1, refused: 0 }, 'they can change it after coming back');
  await remove(ada, 'Kemi');
  assert.equal((await kemi('POST', '/join', { code })).status, 403);
  assert.deepEqual((await ada('GET', '/leagues/' + id)).data.removed, ['Kemi']);
  assert.deepEqual((await tobi('GET', '/leagues/' + id)).data.removed, []);
  assert.equal((await tobi('POST', `/leagues/${id}/allow`, { username: 'Kemi' })).status, 403);
  await ada('POST', `/leagues/${id}/allow`, { username: 'Kemi' });
  assert.equal((await kemi('POST', '/join', { code })).status, 200);
});

test('a rematch brings the same players', async () => {
  const { db, ada, tobi, matches, forward } = await twoPlayers();
  const start = async (kind) => {
    const { id } = (await ada('POST', '/leagues', { kind, name: 'One', matches: [matches[0].id], ...(kind === 'duel' ? { amounts: [500] } : {}) })).data;
    await tobi('POST', '/join', { code: (await ada('GET', '/leagues/' + id)).data.code });
    return id;
  };
  const duel = await start('duel'), group = await start('league');
  const again = (who, rematch) => who('POST', '/leagues', { rematch, name: 'Two', matches: [matches[1].id], ...(rematch === duel ? { amounts: [500] } : {}) });
  assert.equal((await again(ada, duel)).status, 400, 'not before it ends');
  assert.equal((await tobi('POST', `/leagues/${duel}/remove`, { username: 'Tobi' })).status, 400, 'a bet is called off, not left');
  forward(matches[0].kickoff - Date.UTC(2027, 0, 1));
  assert.equal((await tobi('POST', `/leagues/${duel}/remove`, { username: 'Tobi' })).status, 400, 'cannot run once it starts');
  await db.run("UPDATE matches SET status = 'FINISHED', home_score = 2, away_score = 0 WHERE id = ?", matches[0].id);
  assert.equal((await again(tobi, group)).status, 403, 'only the owner restarts a league');
  const next = (await tobi('GET', '/leagues/' + (await again(tobi, duel)).data.id)).data;
  assert.deepEqual([next.kind, next.table.map((p) => p.username).sort()], ['duel', ['Tobi']], 'the other player accepts the new bet themselves');
  assert.equal((await ada('GET', '/leagues/' + (await again(ada, group)).data.id)).data.table.length, 2);
});

test('reports reach the site owner, who can act on them', async () => {
  const web = site({ siteOwner: 'boss' });
  const names = ['Boss', 'Rude', 'Pat1', 'Pat2', 'Pat3'];
  const [boss, rude, ...others] = names.map(() => web.player());
  for (const [i, who] of [boss, rude, ...others].entries()) await who('POST', '/signup', { username: names[i], key: 'a'.repeat(64) });
  const match = (await rude('GET', '/matches')).data[0].id;
  const make = async (isPublic) => (await rude('GET', '/leagues/' + (await rude('POST', '/leagues', { name: 'Send money', public: isPublic, matches: [match] })).data.id)).data;
  const open = await make(true), secret = await make(false);
  const report = (who, body) => who('POST', '/report', { reason: 'Asking for money', ...body });
  assert.equal((await report(web.player(), { code: open.code })).status, 401);
  assert.equal((await report(others[0], { code: secret.code })).status, 404, 'private leagues are only for members');
  assert.equal((await report(others[0], { code: open.code, reason: 'x' })).status, 400);
  await report(others[0], { code: open.code });
  await report(others[0], { code: open.code });
  await report(others[1], { code: open.code });
  const listed = async () => (await others[0]('GET', '/explore')).data.length;
  assert.equal(await listed(), 1, 'one person counts once');
  await report(others[2], { code: open.code });
  assert.equal(await listed(), 0, 'three people take it off Discover');

  assert.equal((await rude('GET', '/reports')).status, 404);
  assert.equal((await rude('POST', '/reports', { league: open.id, player: 0, act: false })).status, 404);
  assert.deepEqual((await boss('GET', '/me')).data.role, 'owner');
  const [first] = (await boss('GET', '/reports')).data.reports;
  assert.deepEqual([first.name, first.people, first.reasons], ['Send money', 3, 'Asking for money']);
  await boss('POST', '/reports', { league: open.id, player: 0, act: false });
  assert.equal(await listed(), 1, 'dismissing puts it back');
  await boss('POST', '/reports', { league: open.id, player: 0, act: true });
  assert.equal(await listed(), 0);
  assert.equal((await rude('POST', `/leagues/${open.id}/public`, { public: true })).status, 403, 'it stays off');

  await others[0]('POST', '/join', { code: secret.code });
  await report(others[0], { code: secret.code, username: 'Rude' });
  const [person] = (await boss('GET', '/reports')).data.reports;
  assert.equal(person.username, 'Rude');
  await boss('POST', '/reports', { league: person.league, player: person.player, act: true });
  assert.equal((await rude('GET', '/leagues')).status, 401, 'logged out at once');
  assert.equal((await rude('POST', '/login', { username: 'Rude', key: 'a'.repeat(64) })).status, 403);
  assert.deepEqual((await boss('GET', '/reports')).data.reports, []);
});

test('league rules can be set, shown and changed until the first kick-off', async () => {
  const { ada, tobi, player, matches, code, id, forward } = await twoPlayers();
  assert.equal((await ada('GET', '/leagues/' + id)).data.format, null, 'older leagues have none');
  const made = (await ada('POST', '/leagues', { name: 'Rules', public: true, format: 'top3', amounts: [500], about: 'Be kind', matches: [matches[0].id] })).data;
  assert.equal((await player()('GET', '/explore')).data[0].format, 'top3');
  await tobi('POST', '/join', { code });
  assert.equal((await tobi('POST', `/leagues/${id}/rules`, { about: 'x' })).status, 403);
  assert.equal((await ada('POST', `/leagues/${id}/rules`, { format: 'winner', amounts: [500], about: 'One winner' })).status, 400, 'a free league with players cannot start costing money');
  await ada('POST', `/leagues/${id}/rules`, { format: 'fun', about: 'For laughs' });
  const seen = (await tobi('GET', '/leagues/' + id)).data;
  assert.deepEqual([seen.format, seen.about, seen.public], ['fun', 'For laughs', false]);
  await ada('POST', `/leagues/${made.id}/rules`, { format: 'silly', about: '' });
  assert.equal((await ada('GET', '/leagues/' + made.id)).data.format, null, 'your own words need no format');
  forward(matches[0].kickoff - Date.UTC(2027, 0, 1));
  assert.equal((await ada('POST', `/leagues/${id}/rules`, { about: 'Changed' })).status, 400);
});

test('reminders go once, to people who still have to predict', async () => {
  const sent = [];
  let status = 201;
  const get = async (url, options) => { sent.push([url, options]); return new Response(null, { status }); };
  const web = site({ get }), ada = web.player(), tobi = web.player();
  await ada('POST', '/signup', { username: 'Ada', key: 'a'.repeat(64) });
  await tobi('POST', '/signup', { username: 'Tobi', key: 'b'.repeat(64) });
  const [match] = (await ada('GET', '/matches')).data;
  const { id } = (await ada('POST', '/leagues', { name: 'Go', matches: [match.id] })).data;
  const league = (await ada('GET', '/leagues/' + id)).data;
  await tobi('POST', '/join', { code: league.code });
  const { key } = (await ada('GET', '/push')).data;
  assert.equal((await tobi('GET', '/push')).data.key, key, 'the key is made once');
  const phone = (n) => 'https://fcm.googleapis.com/fcm/send/' + n;
  assert.equal((await ada('POST', '/push', { endpoint: 'https://evil.example/x' })).status, 400);
  await ada('POST', '/push', { endpoint: phone('ada') });
  await tobi('POST', '/push', { endpoint: phone('tobi') });
  await tobi('POST', `/leagues/${id}/predictions`, { predictions: [{ match: match.id, home: 1, away: 0 }] });
  assert.deepEqual((await ada('GET', '/leagues/' + id)).data.table.map((p) => [p.username, p.missing]).sort(), [['Ada', 1], ['Tobi', 0]]);

  assert.equal(await sendReminders(web.db, match.kickoff - 2 * 3_600_000, get), 0, 'too early');
  const soon = match.kickoff - 40 * 60_000;
  await tick(web.db, undefined, 1, soon, get);
  assert.deepEqual(sent.map((s) => s[0]), [phone('ada')], 'Tobi already predicted');
  assert.equal(await sendReminders(web.db, soon + 60_000, get), 0, 'only once');

  // The signature is checked the way Google or Apple would check it.
  const [, token, open] = /^vapid t=(.+), k=(.+)$/.exec(sent[0][1].headers.Authorization);
  const bytes = (v) => Uint8Array.from(Buffer.from(v, 'base64url'));
  const [head, body, signature] = token.split('.');
  assert.equal(open, key);
  assert.deepEqual(JSON.parse(Buffer.from(body, 'base64url')), { aud: 'https://fcm.googleapis.com', sub: 'http://site', exp: soon / 1000 + 12 * 3600 });
  const check = await crypto.subtle.importKey('raw', bytes(key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, check, bytes(signature), Buffer.from(`${head}.${body}`)));

  assert.equal((await ada('POST', '/push/test', { endpoint: phone('tobi') })).status, 400, 'only your own device');
  assert.equal((await ada('POST', '/push/test', { endpoint: phone('ada') })).status, 200);
  status = 410;
  assert.equal((await ada('POST', '/push/test', { endpoint: phone('ada') })).status, 400);
  await tobi('POST', '/push/off', { endpoint: phone('tobi') });
  assert.equal((await web.db.get('SELECT COUNT(*) n FROM devices')).n, 0, 'dead and switched-off devices are forgotten');
});

test('National League reminders: players hear about missed matches, everyone else gets one invitation a season', async () => {
  const H = 3_600_000, D = 24 * H, first = Date.UTC(2027, 0, 1), names = ['Ada', 'Tobi', 'Kemi', 'Bola'];
  const sent = [], get = async (url) => { sent.push(url.split('/').at(-1)); return new Response(null, { status: 201 }); };
  const web = site({ get }), all = names.map(() => web.player());
  for (const [i, p] of all.entries()) {
    await p('POST', '/signup', { username: names[i], key: 'a'.repeat(64) });
    if (i < 3) await p('POST', '/push', { endpoint: 'https://fcm.googleapis.com/fcm/send/' + names[i] }); // Bola has no reminders
  }
  await web.db.run('DELETE FROM matches');
  const kick = (w, i) => first + w * 7 * D + D + [12, 14, 18, 18, 22][i] * H;
  for (let w = 0; w < 2; w++) {
    for (let i = 0; i < 5; i++) await web.db.run(`INSERT INTO matches VALUES (?, 'Premier League', ?, ?, ?, 'TIMED', NULL, NULL, 0)`, `w${w}-${i}`, 'H' + i, 'A' + i, kick(w, i));
  }
  const id = async (name) => (await web.db.get('SELECT id FROM users WHERE username = ?', name)).id;
  const pick = async (name, ...matches) => { for (const m of matches) await web.db.run('INSERT INTO national_picks VALUES (?, ?, 1, 0, 1)', await id(name), m); };
  const at = async (time) => { sent.length = 0; await sendReminders(web.db, time, get); return [...sent].sort(); };

  await runNational(web.db, first - D);
  await pick('Ada', 'w0-0', 'w0-1');
  assert.deepEqual(await at(kick(0, 0) - 2 * H), [], 'too early');
  assert.deepEqual(await at(kick(0, 0) - H), ['Kemi', 'Tobi'], 'the first weekend invites everyone who hasn\u2019t started');
  assert.deepEqual(await at(kick(0, 0) - H + 60_000), [], 'only once');
  assert.deepEqual(await at(kick(0, 1) - H), [], 'the first one covered the next 3 hours');
  await pick('Tobi', 'w0-1');
  assert.deepEqual(await at(kick(0, 2) - H), ['Ada', 'Tobi'], 'Kemi isn\u2019t playing, so no more this weekend');
  await pick('Ada', 'w0-4');
  assert.deepEqual(await at(kick(0, 4) - H), ['Tobi'], 'Ada already predicted this one');

  // The next weekend starts by telling the people who played lately. Kemi never did.
  await runNational(web.db, first + 6 * D);
  assert.equal((await web.db.get('SELECT COUNT(*) n FROM national_rounds')).n, 2);
  // A match that is also in a league gives one reminder, not two.
  await web.db.run("INSERT INTO leagues (id, name, code, owner_id, created) VALUES (50, 'Go', 'ABCDEF', ?, 1)", await id('Ada'));
  await web.db.run('INSERT INTO league_matches (league_id, match_id) VALUES (50, ?)', 'w1-0');
  await web.db.run('INSERT INTO members (league_id, user_id, joined) VALUES (50, ?, 1)', await id('Ada'));
  await web.db.run('INSERT INTO suspended (user_id) VALUES (?)', await id('Tobi'));
  assert.deepEqual(await at(kick(1, 0) - H), ['Ada'], 'Tobi is suspended');
  assert.deepEqual(await at(kick(1, 0) - H + 60_000), []);
});

test('what a phone shows for a reminder', async () => {
  const code = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), now = Date.now(), H = 3_600_000;
  const match = (hours, mine = null) => ({ kickoff: now + hours * H, open: hours > 0, mine });
  const push = async ({ todo = 0, news = [], matches = [] }) => {
    const on = {}, shown = [];
    const self = { location: { hostname: 'site', origin: 'https://site' }, addEventListener: (name, run) => { on[name] = run; },
      registration: { showNotification: async (title, options) => { shown.push([title, options.body, options.data]); } } };
    const replies = { '/api/leagues': [{ todo }], '/api/news': news, '/api/national': { matches } };
    new Function('self', 'fetch', 'caches', code)(self, async (path) => Response.json(replies[path]), {});
    let done;
    on.push({ waitUntil: (work) => { done = work; } });
    await done;
    return shown;
  };
  const say = 'Kick-off is close. Tap to add your scores.';
  assert.deepEqual(await push({ matches: [match(0.9), match(5)] }), [['National League: 2 matches left', say, '/#/top']]);
  assert.deepEqual(await push({ todo: 3, matches: [match(-2, {}), match(0.9)] }), [['National League: 1 match left', say + ' You also have 3 left in your leagues.', '/#/top']]);
  assert.deepEqual(await push({ todo: 1, matches: [match(5)] }), [['You have 1 match left to predict', say, '/']], 'the National League can wait');
  assert.deepEqual(await push({ todo: 1, matches: [match(-2), match(0.9)] }), [['You have 1 match left to predict', say, '/']], 'not playing there this weekend');
  const news = [{ id: 1, fresh: true, title: 'Kemi joined.', text: '2 players.', type: 'joined' }];
  assert.deepEqual((await push({ news, matches: [match(0.9)] })).map(([title]) => title), ['National League: 1 match left', 'Kemi joined.']);
});

test('the old address sends people to the new one, and only the front page moves', async () => {
  const env = { ADDRESS: 'https://comeboardng.com', ASSETS: { fetch: () => new Response('page') }, DB: {} };
  const open = (url, more) => worker.fetch(new Request(url), { ...env, ...more }, {});
  const old = await open('https://friend-league.example.workers.dev/?x=1');
  assert.deepEqual([old.status, old.headers.get('location')], [302, 'https://comeboardng.com/']);
  for (const from of ['https://comeboard.pages.dev/', 'https://www.comeboardng.com/', 'http://comeboardng.com/']) assert.equal((await open(from)).headers.get('location'), 'https://comeboardng.com/', from);
  assert.equal(await (await open('https://comeboardng.com/')).text(), 'page', 'no loop on the new address');
  assert.equal(await (await open('https://friend-league.example.workers.dev/', { ADDRESS: '' })).text(), 'page');
  assert.equal((await open('https://friend-league.example.workers.dev/api/nothing')).status, 404, 'the rest still answers there');
});

test('push addresses must belong to a real push service', () => {
  for (const good of ['https://web.push.apple.com/a', 'https://updates.push.services.mozilla.com/wpush/v2/a', 'https://wns2-am3p.notify.windows.com/w/?token=a']) assert.ok(isPushAddress(good), good);
  for (const bad of ['http://fcm.googleapis.com/a', 'https://fcm.googleapis.com.evil.com/a', 'https://evilpush.apple.com/a', 'https://fcm.googleapis.com:8080/a', 'x']) assert.ok(!isPushAddress(bad), bad);
});

test('scores are fetched every minute only while a match is on', async () => {
  const db = openDatabase(':memory:');
  const now = Date.UTC(2027, 0, 1, 12);
  const asked = [], isNear = (url) => url.includes('/v4/matches?');
  const get = async (url) => { asked.push(url); return Response.json({ matches: [] }); };
  await tick(db, 'key', 1, now, get);
  assert.equal(asked.filter(isNear).length, 0);
  await tick(db, 'key', 5, now, get);
  assert.equal(asked.filter(isNear).length, 1);
  await db.run("INSERT INTO matches VALUES ('fd-1', 'L', 'A', 'B', ?, 'IN_PLAY', 0, 0, 0)", now - 3_600_000);
  await tick(db, 'key', 6, now, get);
  assert.equal(asked.filter(isNear).length, 2);
  await db.run("UPDATE matches SET status = 'FINISHED'");
  await tick(db, 'key', 7, now, get);
  assert.equal(asked.filter(isNear).length, 2);
  await tick(db, 'key', 10, now, async () => { throw new Error('offline'); });
});

test('the season is loaded bit by bit, and only the chosen competitions are offered', async () => {
  const db = openDatabase(':memory:'), now = Date.UTC(2027, 0, 1, 12), asked = new Set();
  const team = (n) => ({ shortName: n, crest: n === 'A1' ? 'https://crests.football-data.org/1.png' : 'https://evil.example/x.png' }), score = { duration: 'REGULAR', fullTime: { home: null, away: null } };
  const game = (id, code, name, utcDate) => ({ id, utcDate, status: 'TIMED', competition: { code, name }, homeTeam: team('A' + id), awayTeam: team('B' + id), score });
  const get = async (url) => {
    asked.add(url);
    if (url.includes('openligadb')) return Response.json(!url.includes('/dfb/') ? [] : [
      { matchID: 1, matchDateTimeUTC: '2027-02-02T19:45:00Z', matchIsFinished: false, matchResults: [], team1: { teamName: 'Holstein Kiel', shortName: 'Kiel' }, team2: { teamName: 'VfB Stuttgart', shortName: 'VfB' } },
      { matchID: 2, matchDateTimeUTC: '2026-08-22T13:30:00Z', matchIsFinished: true, team1: { teamName: 'Home' }, team2: { teamName: 'Away' },
        matchResults: [{ resultTypeID: 1, pointsTeam1: 0, pointsTeam2: 0 }, { resultTypeID: 2, pointsTeam1: 1, pointsTeam2: 1 }, { resultTypeID: 5, pointsTeam1: 3, pointsTeam2: 5 }] }]);
    if (url.includes('/v4/matches?')) return Response.json({ matches: [game(1, 'PL', 'Premier League', '2027-01-03T15:00:00Z'), game(2, 'XYZ', 'Unknown Cup', '2027-01-03T15:00:00Z')] });
    return Response.json({ matches: url.includes('/PD/') ? [game(3, 'PD', 'Primera Division', '2027-05-30T00:00:00Z')] : [] });
  };
  for (let minute = 0; minute < 720; minute++) await tick(db, 'key', minute, now, get);
  assert.equal([...asked].filter((u) => u.includes('/competitions/')).length, 36, 'every competition, for three stretches of 60 days');
  assert.equal([...asked].filter((u) => u.includes('openligadb')).length, 142, 'every round of every OpenLigaDB competition, one at a time');
  assert.ok(asked.has('https://api.openligadb.de/getmatchdata/uel2026/2026/13'));
  assert.ok([...asked].some((u) => u.includes('/dfb/2026/')), 'January belongs to the season that began last year');
  const cup = await db.get("SELECT * FROM matches WHERE id = 'ol-2'");
  assert.deepEqual([cup.status, cup.home_score, cup.away_score], ['FINISHED', 1, 1], 'the 90-minute score counts');
  assert.deepEqual((await db.all('SELECT home, away, competition FROM matches WHERE kickoff > ? ORDER BY kickoff', now)).map((m) => [m.home, m.away, m.competition]),
    [['A1', 'B1', 'Premier League'], ['Kiel', 'VfB Stuttgart', 'DFB-Pokal'], ['A3', 'B3', 'La Liga']], 'only the chosen competitions');

  const badges = await allBadges(db);
  assert.equal(badges.A1, 'https://crests.football-data.org/1.png', 'the badge that came with the match');
  assert.equal(badges.B1, undefined, 'pictures from anywhere else are ignored');
  assert.match(badges.Kiel, /^https:/);
  const reply = await createApp({ db, clock: () => now })(new Request('http://localhost/api/badges'));
  assert.deepEqual(await reply.json(), badges, 'anyone can see the badges');

  // Once a cup match should be over, its competition is read first.
  const urls = [];
  await syncOpenScores(db, 5, Date.UTC(2027, 1, 2, 22), async (url) => { urls.push(url); return Response.json([]); });
  assert.deepEqual(urls, ['https://api.openligadb.de/getmatchdata/dfb']);
});

test('the database scores exactly like the rules', async () => {
  const db = openDatabase(':memory:');
  for (let i = 0; i < 256; i++) {
    const [a, b, c, d] = [i & 3, (i >> 2) & 3, (i >> 4) & 3, i >> 6];
    const { n } = await db.get(`SELECT ${SCORE_SQL} n FROM (SELECT ? home, ? away) p, (SELECT ? home_score, ? away_score) m`, a, b, c, d);
    assert.equal(n, s(a, b, c, d), `${a}-${b} when it ends ${c}-${d}`);
  }
});

test('trophies and their stories', async () => {
  const web = site();
  const names = ['Ada', 'Tobi', 'Kemi', 'Emeka', 'Zainab', 'Bola', 'Pat1', 'Pat2', 'Pat3', 'Pat4'];
  const all = names.map(() => web.player());
  for (const [i, p] of all.entries()) await p('POST', '/signup', { username: names[i], key: 'a'.repeat(64) });
  const [ada, tobi, kemi] = all;
  const match = (await ada('GET', '/matches')).data[0];
  const guesses = [[2, 0], [3, 1], [5, 0], [0, 1], [1, 1], [0, 2], [1, 0], [1, 0], [1, 0], [1, 0]]; // ends 2-0: 5, 3, 1, 0, 0, 0, 1...
  const play = async (options, players) => {
    const { id } = (await players[0]('POST', '/leagues', { name: 'Cup', matches: [match.id], ...options })).data;
    const { code } = (await players[0]('GET', '/leagues/' + id)).data;
    for (const p of players) {
      await p('POST', '/join', { code });
      const [home, away] = guesses[all.indexOf(p)];
      await p('POST', `/leagues/${id}/predictions`, { predictions: [{ match: match.id, home, away }] });
      web.forward(1);
    }
    return id;
  };
  const five = await play({ public: true, format: 'pairs', amounts: [500] }, all.slice(0, 5));
  await play({ format: 'winner', amounts: [500] }, all);                 // private, only first counts
  await play({ name: 'Tiny' }, [ada, tobi]);             // too small for a trophy
  await play({ kind: 'duel', name: 'Face me', amounts: [500] }, [tobi, kemi]);
  const now = match.kickoff + 2 * 3_600_000;
  await giveTrophies(web.db, now);
  assert.equal((await web.db.get('SELECT COUNT(*) n FROM trophies')).n, 0, 'nothing before full time');
  await web.db.run("UPDATE matches SET status = 'FINISHED', home_score = 2, away_score = 0 WHERE id = ?", match.id);
  await giveTrophies(web.db, now);
  await giveTrophies(web.db, now);
  const see = async (name) => (await ada('GET', '/players/' + name)).data;
  const a = await see('ada'), t = await see('Tobi'), k = await see('Kemi');
  assert.deepEqual([a.first, a.second, a.third, a.duels], [2, 0, 0, 0]);
  assert.deepEqual([t.first, t.second, t.duels], [0, 1, 1]);
  assert.deepEqual(a.trophies.map((x) => [x.kind, x.name, x.place, x.players, x.points, x.picks]).sort(), [['league', '', 1, 10, 5, 1], ['league', 'Cup', 1, 5, 5, 1]]);
  // The match is in three of Ada's leagues, and counts once. Two of them had at least 3 players.
  assert.deepEqual([a.career.matches, a.career.exact, a.career.leagues, a.career.won, a.career.level, a.career.title], [1, 1, 2, 2, 3, 'Rookie']);
  assert.deepEqual([a.national, a.best], [null, null]);
  assert.deepEqual([k.third, k.duels], [1, 0]);
  assert.deepEqual(a.trophies.map((x) => x.name).sort(), ['', 'Cup'], 'private league names stay private');
  assert.equal((await see('Emeka')).trophies.length, 0);
  assert.equal((await ada('GET', '/players/nobody')).status, 404);

  const league = async () => (await ada('GET', '/leagues/' + five)).data;
  assert.deepEqual([(await league()).format, (await league()).table[0].trophies], ['pairs', 2]);

  // Trophies from before stories existed get one too.
  await web.db.run('DELETE FROM trophy_stories');
  await web.db.run("DELETE FROM settings WHERE name = 'old-stories'");
  for (let i = 0; i < 3; i++) await giveTrophies(web.db, now);
  assert.deepEqual([(await see('ada')).trophies.map((x) => x.players).sort(), !!await web.db.get("SELECT 1 FROM settings WHERE name = 'old-stories'")], [[10, 5], true]);
  web.forward(70 * 86_400_000);
  const again = web.player();
  await again('POST', '/login', { username: 'Ada', key: 'a'.repeat(64) });
  assert.equal((await again('GET', '/leagues/' + five)).data.table[0].trophies, 0, 'the badge fades after 30 days');
  assert.equal((await again('GET', '/players/Ada')).data.first, 2, 'the trophy does not');
});

test('amounts are agreed before joining and cannot move afterwards', async () => {
  const { ada, tobi, player, matches, forward, db } = await twoPlayers();
  const make = (options) => ada('POST', '/leagues', { name: 'Naira', matches: [matches[0].id], ...options });
  assert.equal((await make({ format: 'pairs', amounts: [-5, 0] })).status, 400);
  assert.equal((await make({ format: 'pairs', amounts: [1.5, 0] })).status, 400);
  assert.equal((await make({ format: 'pairs', amounts: [2_000_000, 0] })).status, 400);
  const see = async (who, id) => (await who('GET', '/leagues/' + id)).data;
  const fun = await see(ada, (await make({ format: 'fun', amounts: [500, 0] })).data.id);
  assert.equal(fun.amounts, null, 'just for fun has no amount');
  const { id } = (await make({ format: 'lastfirst', amounts: [1000, 500] })).data;
  const { code, amounts } = await see(ada, id);
  assert.deepEqual(amounts, [1000, 0]);
  assert.deepEqual((await player()('GET', '/invite/' + code)).data.amounts, [1000, 0], 'people see it before joining');
  const change = (list) => ada('POST', `/leagues/${id}/rules`, { format: 'pairs', about: 'x', amounts: list });
  assert.equal((await change([2000, 1000])).status, 200, 'fine while alone');
  await tobi('POST', '/join', { code });
  assert.equal((await change([50000, 1000])).status, 400);
  assert.equal((await change(null)).status, 400);
  assert.deepEqual((await see(tobi, id)).amounts, [2000, 0]);
  forward(matches[0].kickoff - Date.UTC(2027, 0, 1));
  assert.equal((await tobi('POST', `/leagues/${id}/remove`, { username: 'Tobi' })).status, 400, 'nobody leaves once it starts');
  assert.equal((await ada('POST', `/leagues/${id}/remove`, { username: 'Tobi' })).status, 400);
  await db.run("UPDATE matches SET status = 'FINISHED', home_score = 1, away_score = 0 WHERE id = ?", matches[0].id);
  const again = async (list) => (await see(ada, (await make({ rematch: id, format: list ? 'lastfirst' : 'fun', matches: [matches[1].id], amounts: list })).data.id)).table.length;
  assert.equal(await again([1000]), 1, 'with an amount, players must agree again');
  assert.equal(await again(null), 2);
});

test('every rule but "just for fun" needs an amount, public or private', async () => {
  const { player, ada, tobi, matches } = await twoPlayers();
  const make = (options) => ada('POST', '/leagues', { name: 'Naira', matches: [matches[0].id], format: 'lastfirst', ...options });
  for (const open of [true, false]) for (const format of ['winner', 'split2', 'split3', 'top3', 'lastfirst', 'pairs', 'own']) {
    for (const amounts of [undefined, null, [], [0]]) {
      assert.equal((await make({ public: open, format, amounts })).status, 400, `${format} ${amounts}`);
    }
  }
  assert.equal((await make({ public: true, format: 'fun' })).status, 200);
  const { id } = (await make({ name: 'Open money', public: true, amounts: [1000] })).data;
  const seen = (await player()('GET', '/explore')).data.find((l) => l.name === 'Open money');
  assert.deepEqual(seen.amounts, [1000, 0], 'the price shows on Discover');
  assert.equal((await ada('POST', `/leagues/${id}/rules`, { format: 'winner', about: 'x', amounts: null })).status, 400);
  assert.equal((await ada('POST', `/leagues/${id}/rules`, { format: 'winner', about: 'x', amounts: [2000] })).status, 200);
  const closed = (await make({ amounts: [1000] })).data.id;
  assert.equal((await ada('POST', `/leagues/${closed}/public`, { public: true })).status, 200, 'a money league can go public');
  assert.equal((await tobi('POST', '/join', { code: seen.code })).status, 200);
  assert.equal((await ada('POST', `/leagues/${id}/rules`, { format: 'winner', about: 'x', amounts: [9000] })).status, 400, 'fixed once someone joins');
});

test('sharing rules split the total, and ties share equally', async () => {
  const { sharesOf, shareOut } = await import('../public/words.js');
  const get = (format, places) => shareOut(sharesOf(format), places.map((position, i) => ({ username: 'p' + i, position }))).map((p) => p.percent);
  assert.deepEqual(get('split2', [1, 2, 3, 4]), [60, 40]);
  assert.deepEqual(get('split3', [1, 2, 3, 4]), [60, 30, 10]);
  assert.deepEqual(get('split2', [1, 1, 3]), [50, 50]);
  assert.deepEqual(get('split2', [1, 2, 2, 4]), [60, 20, 20]);
  assert.deepEqual(get('split3', [1, 2, 2, 4]), [60, 20, 20]);
  assert.deepEqual(get('split3', [1, 1, 1, 1]), [25, 25, 25, 25]);

  const { ada, tobi, player, matches, forward } = await twoPlayers();
  const make = (options) => ada('POST', '/leagues', { name: 'Shared', matches: [matches[0].id], format: 'split3', ...options });
  const { id } = (await make({ amounts: [1000, 700] })).data;
  const league = (await ada('GET', '/leagues/' + id)).data;
  assert.equal(league.format, 'split3');
  assert.deepEqual(league.amounts, [1000, 0]);
  const invite = (await player()('GET', '/invite/' + league.code)).data;
  assert.equal(invite.format, 'split3');
  assert.equal((await tobi('POST', '/join', { code: league.code })).status, 200);
  const kemi = player();
  assert.equal((await kemi('POST', '/signup', { username: 'Kemi', key: 'c'.repeat(64) })).status, 200);
  forward(matches[0].kickoff - Date.UTC(2027, 0, 1));
  assert.equal((await kemi('POST', '/join', { code: league.code })).status, 400, 'the total is fixed once it starts');
  assert.equal((await tobi('POST', '/join', { code: league.code })).status, 200, 'members can still open their link');
});

test('Discover loads in pages, with your own first and busy leagues next', async () => {
  const { player, ada, tobi, matches, forward, db } = await twoPlayers();
  const make = async (who, name, options = {}) => {
    const { id } = (await who('POST', '/leagues', { name, public: true, matches: matches.map((m) => m.id), ...options })).data;
    return (await who('GET', '/leagues/' + id)).data;
  };
  const names = async (who, query = '') => (await who('GET', '/explore' + query)).data.map((l) => l.name);
  const busy = await make(ada, 'Busy');
  for (let i = 0; i < 14; i++) await make(ada, 'Quiet ' + i);
  await make(ada, 'Duel one', { kind: 'duel', amounts: [100] });
  await make(tobi, 'Tobi own');
  const kemi = player();
  await kemi('POST', '/signup', { username: 'Kemi', key: 'd'.repeat(64) });
  await kemi('POST', '/join', { code: busy.code });
  await kemi('POST', `/leagues/${busy.id}/predictions`, { predictions: [{ match: matches[0].id, home: 1, away: 0 }] });

  const one = await names(tobi), two = await names(tobi, '?skip=12');
  assert.deepEqual(one.slice(0, 2), ['Tobi own', 'Busy']);
  assert.equal(one.length, 12);
  assert.equal(new Set([...one, ...two]).size, 16, 'every league shows once');
  assert.ok(![...one, ...two].includes('Duel one'), 'one-on-ones are private');
  assert.equal((await names(tobi, '?skip=-5&kind=nonsense')).length, 12, 'odd addresses are harmless');
  assert.ok(!(await names(kemi)).includes('Busy'), 'leagues you joined are on your home page instead');
});

test('every rule but "just for fun" pays out exactly what went in', async () => {
  const { rules, payouts } = await import('../public/words.js');
  const get = (format, places, amount = 1000) => payouts(format, places.map((position, i) => ({ username: 'p' + i, position })), amount).map((p) => p.gets);
  assert.ok(rules.league.every((r) => !!r.amount === (r.format !== 'fun')));
  assert.deepEqual(get('winner', [1, 2, 3]), [3000, 0, 0]);
  assert.deepEqual(get('winner', [1, 1, 3]), [1500, 1500, 0]);
  assert.deepEqual(get('split2', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).slice(0, 3), [6000, 4000, 0]);
  assert.deepEqual(get('split3', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).slice(0, 4), [6000, 3000, 1000, 0]);
  assert.deepEqual(get('top3', [1, 2, 3]), [1000, 1000, 1000]);
  assert.deepEqual(get('lastfirst', [1, 2, 3, 4]), [2000, 1000, 1000, 0]);
  assert.deepEqual(get('lastfirst', [1, 2, 3, 3]), [2000, 1000, 500, 500], 'two tied for last pay half each');
  assert.deepEqual(get('lastfirst', [1, 2, 3, 3, 3], 3000), [6000, 3000, 2000, 2000, 2000], 'three pay a third each');
  assert.deepEqual(get('lastfirst', [1, 2, 3, 3, 3, 3]), [2000, 1000, 750, 750, 750, 750], 'four pay a quarter each');
  assert.deepEqual(get('lastfirst', [1, 1, 3, 4]), [1500, 1500, 1000, 0], 'two tied for first share it');
  assert.deepEqual(get('lastfirst', [1, 1, 3, 3]), [1500, 1500, 500, 500]);
  assert.deepEqual(get('lastfirst', [1, 1, 1, 1]), [1000, 1000, 1000, 1000], 'everyone level, so nobody pays');
  assert.deepEqual(get('pairs', [1, 2, 3, 4, 4]), [2000, 2000, 1000, 0, 0]);
  assert.deepEqual(get('pairs', [1, 2, 3, 3, 3], 3000), [6000, 6000, 1000, 1000, 1000], 'three share what two places pay');
  assert.deepEqual(get('pairs', [1, 2, 3, 4, 5]), [2000, 2000, 1000, 0, 0]);
  assert.deepEqual(get('pairs', [1, 2, 3]), [2000, 1000, 0], 'too few people for two pairs');
  assert.deepEqual(get('split3', [1, 2]), [1000, 1000], 'too few people, so the money goes back');
  for (const r of rules.league.filter((x) => x.amount)) for (const places of [[1, 2, 3, 4, 5], [1, 1, 3, 4, 4], [1, 1, 1, 1, 1]]) {
    const sum = get(r.format, places, 777).reduce((a, b) => a + b, 0);
    assert.ok(sum <= 777 * 5 && sum > 777 * 5 - 5, `${r.format} ${places}`);
  }
  const { ada, matches } = await twoPlayers();
  for (const format of ['winner', 'top3', 'own']) {
    await ada('POST', '/leagues', { name: 'Pay ' + format, matches: [matches[0].id], format, about: 'My rule', amounts: [500] });
  }
  const mine = (await ada('GET', '/leagues')).data.filter((l) => l.name.startsWith('Pay'));
  assert.deepEqual(mine.map((l) => [l.about, l.amounts[0], l.members]), Array(3).fill(['My rule', 500, 1]), 'cards show the rule, price and players');
});

test('leagues leave Discover when their first match starts', async () => {
  const { player, ada, matches, forward } = await twoPlayers();
  const all = matches.map((m) => m.id);
  await ada('POST', '/leagues', { name: 'Paid', public: true, format: 'winner', amounts: [1000], matches: all });
  await ada('POST', '/leagues', { name: 'Fun', public: true, format: 'fun', matches: all });
  const names = async () => (await player()('GET', '/explore')).data.map((l) => l.name).sort();
  assert.deepEqual(await names(), ['Fun', 'Paid']);
  forward(Math.min(...matches.map((m) => m.kickoff)) - Date.UTC(2027, 0, 1));
  assert.deepEqual(await names(), [], 'nobody can join now, so they are not offered');
});

test('play money: stakes leave the wallet, winners are paid once, and nothing appears or disappears', async () => {
  const web = site(), names = ['Ada', 'Tobi', 'Kemi', 'Emeka'], p = {};
  for (const n of names) { p[n] = web.player(); await p[n]('POST', '/signup', { username: n, key: 'a'.repeat(64) }); }
  const matches = (await p.Ada('GET', '/matches')).data;
  const money = async (n) => (await p[n]('GET', '/wallet')).data;
  const all = async () => Promise.all(names.map(async (n) => (await money(n)).balance));
  const make = async (extra, i = 0) => {
    const r = await p.Ada('POST', '/leagues', { name: 'Money', matches: [matches[i].id], about: 'x', ...extra });
    return r.status === 200 ? { id: r.data.id, code: (await p.Ada('GET', '/leagues/' + r.data.id)).data.code } : r;
  };
  assert.deepEqual(await all(), [10000, 10000, 10000, 10000]);
  assert.equal((await make({ format: 'winner', amounts: [10001] })).status, 400, 'cannot stake more than you have');
  assert.equal((await p.Ada('GET', '/leagues')).data.length, 0, 'and no half-made league is left behind');

  const one = await make({ format: 'split2', amounts: [4000] });
  assert.deepEqual([(await money('Ada')).balance, (await money('Ada')).playing], [6000, 4000]);
  assert.equal((await p.Tobi('POST', '/join', { code: one.code, amount: 3000 })).status, 400, 'the amount they agreed to must match');
  for (const n of ['Tobi', 'Kemi', 'Emeka']) await p[n]('POST', '/join', { code: one.code, amount: 4000 });
  await p.Tobi('POST', '/join', { code: one.code });
  assert.deepEqual(await all(), [6000, 6000, 6000, 6000], 'joining twice takes it once');
  await p.Emeka('POST', `/leagues/${one.id}/remove`, { username: 'Emeka' });
  assert.equal((await money('Emeka')).balance, 10000, 'leaving gives it back');
  await p.Emeka('POST', '/join', { code: one.code });
  await p.Ada('POST', `/leagues/${one.id}/remove`, { username: 'Emeka' });
  assert.equal((await money('Emeka')).balance, 10000, 'and so does being removed');

  await p.Emeka('POST', '/wallet/withdraw', { amount: 9000 });
  assert.equal((await p.Emeka('POST', '/wallet/withdraw', { amount: 1001 })).status, 400);
  for (const amount of [0, -5, 1.5, '5', null, 10_000_001]) for (const way of ['add', 'withdraw']) {
    assert.equal((await p.Emeka('POST', '/wallet/' + way, { amount })).status, 400, `${way} ${amount}`);
  }
  await p.Ada('POST', `/leagues/${one.id}/allow`, { username: 'Emeka' });
  assert.equal((await p.Emeka('POST', '/join', { code: one.code })).status, 400);
  assert.equal((await p.Emeka('GET', '/leagues/' + one.id)).status, 404, 'too little money means not in the league');

  for (const [n, home] of [['Ada', 2], ['Tobi', 3]]) await p[n]('POST', `/leagues/${one.id}/predictions`, { predictions: [{ match: matches[0].id, home, away: 0 }] });
  await payWinners(web.db);
  assert.equal((await money('Ada')).balance, 6000, 'nothing is paid before the end');
  await web.db.run("UPDATE matches SET status = 'FINISHED', home_score = 2, away_score = 0 WHERE id = ?", matches[0].id);
  await payWinners(web.db); await payWinners(web.db);
  assert.deepEqual(await all(), [6000 + 7200, 6000 + 4800, 6000, 1000], '60% and 40% of 12,000, paid once');
  assert.equal((await p.Ada('GET', '/leagues/' + one.id)).data.paid, true);
  assert.equal((await money('Ada')).playing, 0);

  // Own rules can't be judged, and a rule with too few players can't be used: both give the stakes back.
  for (const format of ['own', 'split3']) {
    const before = await all(), i = format === 'own' ? 1 : 2, l = await make({ format, amounts: [500] }, i);
    await p.Tobi('POST', '/join', { code: l.code });
    await web.db.run("UPDATE matches SET status = 'FINISHED', home_score = 1, away_score = 0 WHERE id = ?", matches[i].id);
    await payWinners(web.db);
    assert.deepEqual(await all(), before, format);
  }

  // Changing the amount while alone swaps the stake. "Just for fun" returns it.
  const four = await make({ format: 'winner', amounts: [1000] }, 3), start = (await money('Ada')).balance;
  const rules = (format, amounts) => p.Ada('POST', `/leagues/${four.id}/rules`, { format, amounts, about: 'x' });
  await rules('winner', [3000]);
  assert.equal((await money('Ada')).balance, start - 2000);
  assert.equal((await rules('winner', [900000])).status, 400);
  assert.equal((await money('Ada')).balance, start - 2000, 'a refused change moves nothing');
  await rules('fun');
  assert.equal((await money('Ada')).balance, start + 1000);

  // Leagues from before the wallet: nobody is charged and nobody is paid.
  const old = await make({ format: 'winner', amounts: [1000] }, 4);
  await web.db.run('DELETE FROM wallet WHERE league_id = ?', old.id);
  const before = await all();
  await p.Tobi('POST', '/join', { code: old.code });
  await web.db.run("UPDATE matches SET status = 'FINISHED', home_score = 1, away_score = 0 WHERE id = ?", matches[4].id);
  await payWinners(web.db);
  assert.deepEqual(await all(), before);
  assert.equal((await web.player()('GET', '/wallet')).status, 401);
});

test('every rule pays exactly what the league page shows, with ties and people who never predicted', async () => {
  for (const format of ['winner', 'split2', 'split3', 'top3', 'lastfirst', 'pairs']) for (const guesses of [[[2, 0], [3, 1], [1, 0], [0, 1], null], [[2, 0], [2, 0], null, null], [[2, 0], [0, 1]]]) {
    const web = site(), people = guesses.map(() => web.player());
    for (const [i, x] of people.entries()) await x('POST', '/signup', { username: 'Player' + i, key: 'a'.repeat(64) });
    const match = (await people[0]('GET', '/matches')).data[0].id;
    const { id } = (await people[0]('POST', '/leagues', { name: 'Same', format, amounts: [1000], matches: [match] })).data;
    const { code } = (await people[0]('GET', '/leagues/' + id)).data;
    for (const x of people.slice(1)) await x('POST', '/join', { code });
    for (const [i, x] of people.entries()) if (guesses[i]) await x('POST', `/leagues/${id}/predictions`, { predictions: [{ match, home: guesses[i][0], away: guesses[i][1] }] });
    await web.db.run("UPDATE matches SET status = 'FINISHED', home_score = 2, away_score = 0 WHERE id = ?", match);
    await payWinners(web.db);
    const { table } = (await people[0]('GET', '/leagues/' + id)).data;
    const shown = Object.fromEntries(payouts(format, table, 1000).map((g) => [g.username, 9000 + g.gets]));
    const real = Object.fromEntries(await Promise.all(people.map(async (x, i) => ['Player' + i, (await x('GET', '/wallet')).data.balance])));
    assert.deepEqual(real, shown, `${format} with ${guesses.length}`);
  }
});

test('a one-on-one bet pays the winner both stakes, and gives them back on a draw or when nobody accepts', async () => {
  for (const [ada, tobi, expected] of [[[2, 1], [0, 1], [12000, 8000]], [[0, 0], [1, 0], [8000, 12000]], [[2, 0], [3, 1], [12000, 8000]], [[2, 1], [2, 1], [10000, 10000]], [[2, 1], null, [12000, 8000]], [[2, 1], 'nobody', [10000, 10000]]]) {
    const web = site(), a = web.player(), t = web.player();
    await a('POST', '/signup', { username: 'Ada', key: 'a'.repeat(64) });
    await t('POST', '/signup', { username: 'Tobi', key: 'b'.repeat(64) });
    const match = (await a('GET', '/matches')).data[0].id;
    const { id } = (await a('POST', '/leagues', { kind: 'duel', name: 'Bet', amounts: [2000], matches: [match] })).data;
    if (tobi !== 'nobody') await t('POST', '/join', { code: (await a('GET', '/leagues/' + id)).data.code, amount: 2000 });
    const say = (who, [home, away]) => who('POST', `/leagues/${id}/predictions`, { predictions: [{ match, home, away }] });
    await say(a, ada);
    if (Array.isArray(tobi)) await say(t, tobi);
    await web.db.run("UPDATE matches SET status = 'FINISHED', home_score = 1, away_score = 0 WHERE id = ?", match);
    await payWinners(web.db);
    assert.deepEqual([(await a('GET', '/wallet')).data.balance, (await t('GET', '/wallet')).data.balance], expected, JSON.stringify([ada, tobi]));
  }
});

test('a league needs at least 5 matches, and a one-on-one only one', async () => {
  const web = site({ fewest: undefined }), ada = web.player();
  await ada('POST', '/signup', { username: 'Ada', key: 'a'.repeat(64) });
  const ids = (await ada('GET', '/matches')).data.map((m) => m.id);
  const make = (n, more) => ada('POST', '/leagues', { name: 'Small', matches: ids.slice(0, n), ...more });
  assert.deepEqual([(await make(0)).status, (await make(4)).status, (await make(5)).status], [400, 400, 200]);
  assert.match((await make(2)).data.error, /at least 5 matches/);
  assert.equal((await ada('POST', '/leagues', { name: 'Twice', matches: [ids[0], ids[0], ids[0], ids[0], ids[0]] })).status, 400, 'the same match does not count twice');
  assert.equal((await make(1, { kind: 'duel', amounts: [500] })).status, 200);
});

test('with one-on-one switched off, only leagues can be made', async () => {
  assert.equal(DUELS, false);
  assert.ok(!/one-on-one|challenge|new\/duel|one person/i.test(about + intro));
  const web = site({ duels: undefined, money: undefined }), ada = web.player();
  await ada('POST', '/signup', { username: 'Ada', key: 'a'.repeat(64) });
  const matches = [(await ada('GET', '/matches')).data[0].id];
  assert.match((await ada('POST', '/leagues', { kind: 'duel', name: 'Old page', amounts: [500], matches })).data.error, /off for now/);
  assert.equal((await ada('POST', '/leagues', { name: 'League', matches })).status, 200);

  // An invite from before it was switched off can't be accepted any more, but whoever is in it keeps it.
  const old = site({ duels: true, money: undefined }), host = old.player(), friend = old.player();
  await host('POST', '/signup', { username: 'Host', key: 'a'.repeat(64) });
  await friend('POST', '/signup', { username: 'Friend', key: 'a'.repeat(64) });
  const { id } = (await host('POST', '/leagues', { kind: 'duel', name: 'Old one', matches: [(await host('GET', '/matches')).data[0].id] })).data;
  const { code } = (await host('GET', `/leagues/${id}`)).data;
  old.switchDuelsOff();
  assert.match((await friend('GET', '/invite/' + code)).data.closed, /off for now/);
  assert.deepEqual((await friend('GET', '/invite/' + code)).data.players, [], 'and it shows nobody');
  assert.match((await friend('POST', '/join', { code })).data.error, /off for now/);
  assert.equal((await host('GET', `/leagues/${id}`)).status, 200, 'the record stays');
});

test('the front page in index.html says the same as the rest of the site', async () => {
  const { readFile } = await import('node:fs/promises');
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8'), app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  const first = html.slice(html.indexOf('<template id="first-page">'), html.indexOf('</template>')), plain = first.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  for (const words of [headline, shout, intro, 'Start a League Join a League']) assert.ok(plain.includes(words), words);
  const picture = /<picture class="host">.*?<\/picture>/s;
  assert.equal(first.match(picture)[0], app.match(picture)[0], 'the same picture, so it is downloaded once');
});

test('one match is never more than 10 off, so skipping one never helps', () => {
  assert.equal(MOST_OFF - near({ home: 6, away: 0 }, { home: 0, away: 6 }), 10, 'not 12: see README');
  assert.equal(MOST_OFF - near({ home: 0, away: 0 }, { home: 0, away: 0 }), 0);
  for (let a = 0; a <= 12; a++) for (let b = 0; b <= 12; b++) for (let c = 0; c <= 12; c++) {
    assert.ok(near({ home: a, away: b }, { home: c, away: 0 }) >= 0 && score({ home: a, away: b }, { home: c, away: 0 }) >= 0);
  }
});

test('OFF: the cap holds for every score, and predicting is never worse than skipping', () => {
  const off = (a, b, c, d) => MOST_OFF - near({ home: a, away: b }, { home: c, away: d });
  for (const [args, want] of [[[2, 0, 2, 0], 0], [[0, 0, 0, 0], 0], [[2, 1, 0, 2], 3], [[1, 1, 2, 2], 2], [[10, 0, 0, 0], 10], [[5, 5, 0, 0], 10], [[9, 0, 0, 0], 9], [[11, 0, 0, 0], 10], [[20, 20, 0, 0], 10], [[0, 0, 7, 5], 10]]) assert.equal(off(...args), want, args.join());
  for (let a = 0; a <= 20; a++) for (let b = 0; b <= 20; b++) for (let c = 0; c <= 9; c++) for (let d = 0; d <= 9; d++) {
    assert.equal(off(a, b, c, d), Math.min(10, Math.abs(a - c) + Math.abs(b - d)));
    const guess = { home: a, away: b }, end = { home: c, away: d }, points = score(guess, end), kind = { 5: 'exact', 3: 'difference', 1: 'winner' }[points];
    const [first] = rank([{ username: 'A skipped', points: 0, exact: 0, difference: 0, winner: 0, near: 0 }, { username: 'Z tried', points, exact: 0, difference: 0, winner: 0, near: near(guess, end), ...(kind && { [kind]: 1 }) }]);
    assert.ok(first.username === 'Z tried' || (first.position === 1 && !points && off(a, b, c, d) === 10), 'a guess never ends below a missed match');
  }
});

test('the tie guide says what the scoring really does', () => {
  assert.equal(MOST_OFF, 10);
  assert.match(tieGuide(), new RegExp(`<b>${MOST_OFF} off</b>`));
  assert.equal(MOST_OFF - near({ home: 2, away: 1 }, { home: 0, away: 2 }), 3, 'the example in the guide');
  assert.ok(!/off/i.test(tieGuide({ closest: false })), 'older leagues have no goals off');
  assert.match(tieGuide({ season: true }), /best 3 weekends/, 'the National League says what happens to the weekend that is left out');
  assert.match(tieGuide({ duel: true }), /a draw/);
});

// Runs a real league through the site and gives back its final table. scores: what each player said for each match, or null for a miss.
async function played(results, scores) {
  const web = site(), names = Object.keys(scores), all = names.map(() => web.player()), key = 'a'.repeat(64);
  for (const [i, p] of all.entries()) await p('POST', '/signup', { username: names[i], key });
  await web.db.run('DELETE FROM matches');
  const kick = Date.UTC(2027, 0, 1) + 5 * 3_600_000;
  for (let i = 0; i < results.length; i++) await web.db.run(`INSERT INTO matches VALUES (?, 'Premier League', ?, ?, ?, 'TIMED', NULL, NULL, 1)`, 'm' + i, 'Home' + i, 'Away' + i, kick + i);
  const { id } = (await all[0]('POST', '/leagues', { name: 'Off test', matches: results.map((_, i) => 'm' + i), public: false, most: 10 })).data;
  const { code } = (await all[0]('GET', `/leagues/${id}`)).data;
  for (const p of all.slice(1)) await p('POST', '/join', { code });
  for (const [i, p] of all.entries()) {
    const predictions = scores[names[i]].flatMap((x, m) => (x ? [{ match: 'm' + m, home: x[0], away: x[1] }] : []));
    if (predictions.length) assert.equal((await p('POST', `/leagues/${id}/predictions`, { predictions })).data.saved, predictions.length);
  }
  web.forward(6 * 3_600_000);
  for (const [i, r] of results.entries()) if (r) await web.db.run("UPDATE matches SET status = 'FINISHED', home_score = ?, away_score = ? WHERE id = ?", ...r, 'm' + i);
    else await web.db.run("UPDATE matches SET status = 'CANCELLED' WHERE id = ?", 'm' + i);
  return (await all[0]('GET', `/leagues/${id}`)).data.table.map((p) => ({ name: p.username, position: p.position, points: p.points, counts: [p.exact, p.difference, p.winner], off: p.off }));
}

test('goals off: the examples in the brand book and the brief', async () => {
  const offs = (table) => Object.fromEntries(table.map((p) => [p.name, p.off])), points = (table) => Object.fromEntries(table.map((p) => [p.name, p.points]));
  const zero = Array(4).fill([0, 0]), four = Array(4).fill([1, 0]); // everyone is wrong by the same amount: 0-0 when it ended 1-0
  // Ada said 2-1 and it ended 0-2: 2 goals off for one team and 1 for the other. Tobi missed it: exactly 10 off and no points.
  const book = await played([...four, [0, 2]], { Ada: [...zero, [2, 1]], Tobi: [...zero, null] });
  assert.deepEqual([offs(book), points(book)], [{ Ada: 7, Tobi: 14 }, { Ada: 0, Tobi: 0 }], 'both were on 4 off');
  assert.deepEqual(book.map((p) => [p.name, p.position]), [['Ada', 1], ['Tobi', 2]], 'fewer goals off is higher');

  // Level on 15 points, exact scores, goal differences and right winners. Only goals off can split them.
  const five = await played([[2, 1], [3, 1], [0, 0], [1, 2], [2, 0]], { Tobi: [[2, 1], [2, 0], [2, 2], [0, 1], [3, 0]], Ada: [[2, 1], [2, 0], [1, 1], [0, 1], [1, 0]] });
  assert.deepEqual(five, [{ name: 'Ada', position: 1, points: 15, counts: [1, 3, 1], off: 7 }, { name: 'Tobi', position: 2, points: 15, counts: [1, 3, 1], off: 9 }]);

  // Ten matches, and one more that was called off: nobody is off for that one, whether they predicted it or not.
  const ten = await played([...Array(10).fill([1, 0]), null], { Ada: [...Array(9).fill([0, 0]), null, [4, 4]], Tobi: [...Array(10).fill([0, 1]), null], Kemi: Array(11).fill(null) });
  assert.deepEqual(offs(ten), { Ada: 19, Tobi: 20, Kemi: 100 });
  assert.deepEqual(ten.map((p) => p.name), ['Ada', 'Tobi', 'Kemi']);

  // Saying 0-0 is a real prediction, not a missed one. And the same goals off leaves a tie.
  const nil = await played([[0, 0], [1, 1], [1, 0], [1, 0], [1, 0]], { Ada: Array(5).fill([0, 0]), Tobi: Array(5).fill([0, 0]), Kemi: Array(5).fill(null) });
  assert.deepEqual(nil.map((p) => [p.name, p.position, p.points, p.off]), [['Ada', 1, 8, 5], ['Tobi', 1, 8, 5], ['Kemi', 3, 0, 50]]);
});

test('goals off never beats points, exact scores, goal differences or right winners', () => {
  const p = (username, points, exact, difference, winner, off) => ({ username, points, exact, difference, winner, near: -off });
  for (const [better, worse, why] of [[[6, 0, 1, 3], [5, 1, 0, 0], 'points'], [[6, 1, 0, 1], [6, 0, 2, 0], 'exact scores'], [[6, 0, 2, 0], [6, 0, 1, 3], 'goal differences'], [[6, 0, 1, 3], [6, 0, 1, 2], 'right winners']]) {
    assert.equal(rank([p('Close', ...worse, 0), p('Far', ...better, 100)])[0].username, 'Far', why);
  }
  assert.deepEqual(rank([p('A', 3, 0, 1, 0, 9), p('B', 3, 0, 1, 0, 7), p('C', 3, 0, 1, 0, 9)]).map((x) => x.username + x.position), ['B1', 'A2', 'C2']);
});

test('the National League: goals off settle a tie, and the weekend left out takes its goals off with it', async () => {
  const web = site(), H = 3_600_000, D = 24 * H, first = Date.UTC(2027, 0, 1), names = ['Ada', 'Tobi', 'Kemi', 'Bola'];
  const all = Object.fromEntries(names.map((n) => [n, web.player()]));
  for (const n of names) await all[n]('POST', '/signup', { username: n, key: 'a'.repeat(64) });
  await web.db.run('DELETE FROM matches');
  const kick = (w, i) => first + w * 7 * D + D + (12 + i) * H;
  for (let w = 0; w < 4; w++) for (let i = 0; i < 5; i++) await web.db.run(`INSERT INTO matches VALUES (?, 'Premier League', ?, ?, ?, 'TIMED', NULL, NULL, 0)`, `w${w}-${i}`, 'H' + i, 'A' + i, kick(w, i));
  let now = first;
  const at = (time) => { web.forward(time - now); now = time; }, see = async () => (await all.Ada('GET', '/national')).data;
  // What everyone says for every match of each weekend. Every match ends 1-0, so all of these are wrong winners with no points.
  const said = { Ada: [[0, 0], [0, 0], [0, 0], [0, 4]], Tobi: [[0, 1], [0, 0], [0, 0], [0, 0]], Kemi: [[0, 0], [0, 0], null, null], Bola: [null, [0, 0], [0, 0], [0, 0]] };
  const table = (part) => part.list.map((p) => [p.username, p.position, p.points, p.off]);
  for (let w = 0; w < 4; w++) {
    at(first + w * 7 * D - (w ? D : 0));
    await runNational(web.db, now);
    for (const n of names) if (said[n][w]) await all[n]('POST', '/national', { predictions: [0, 1, 2, 3, 4].map((i) => ({ match: `w${w}-${i}`, home: said[n][w][0], away: said[n][w][1] })) });
    at(kick(w, 4) + 2 * H);
    await web.db.run(`UPDATE matches SET status = 'FINISHED', home_score = 1, away_score = 0 WHERE id LIKE 'w${w}-%'`);
    await runNational(web.db, now);
    if (w === 0) assert.deepEqual(table((await see()).weekend), [['Ada', 1, 0, 5], ['Kemi', 1, 0, 5], ['Tobi', 3, 0, 10]]);
    if (w === 1) assert.deepEqual(table((await see()).all), [['Ada', 1, 0, 10], ['Kemi', 1, 0, 10], ['Tobi', 3, 0, 15], ['Bola', 4, 0, 55]], 'a missed weekend is 10 off a match until one is left out');
  }
  // Ada's worst weekend (25 off) and Tobi's (10) are left out, and so is the one Bola missed (50). Kemi missed two, so one of them still counts.
  const page = await see();
  assert.deepEqual(table(page.all), [['Ada', 1, 0, 15], ['Bola', 1, 0, 15], ['Tobi', 1, 0, 15], ['Kemi', 4, 0, 60]]);
  const { standing } = await import('../src/national.js'), id = async (n) => (await web.db.get('SELECT id FROM users WHERE username = ?', n)).id;
  const place = async (n) => { const x = await standing(web.db, 'season:1', await id(n)); return [x.position, x.spot, x.off, x.played]; };
  assert.deepEqual([await place('Tobi'), await place('Kemi')], [[1, 3, 15, 4], [4, 4, 60, 2]], 'one player’s own place agrees with the table');

  // A weekend that was counted before goals off were kept is counted again by itself.
  await web.db.run("DELETE FROM national_scores");
  for (let i = 0; i < 4; i++) await runNational(web.db, now);
  assert.deepEqual(table((await see()).all), table(page.all));
});

test('the front page only shows champions who said yes, and never a private league', async () => {
  const web = site(), key = 'a'.repeat(64), names = ['Ada', 'Tobi', 'Kemi'], all = names.map(() => web.player()), guest = web.player();
  for (const [i, p] of all.entries()) await p('POST', '/signup', { username: names[i], key });
  const make = async (name, isPublic) => {
    const matches = (await all[0]('GET', '/matches')).data.slice(0, 5).map((m) => m.id);
    const { id } = (await all[0]('POST', '/leagues', { name, matches, public: isPublic, most: 10 })).data, { code } = (await all[0]('GET', `/leagues/${id}`)).data;
    for (const p of all.slice(1)) await p('POST', '/join', { code });
    for (const [i, p] of all.entries()) await p('POST', `/leagues/${id}/predictions`, { predictions: matches.map((match) => ({ match, home: i ? 0 : 2, away: i })) });
    return { id, matches };
  };
  const open = await make('Sunday Ballers', true), closed = await make('Secret Ballers', false);
  web.forward(10 * 86_400_000);
  for (const m of new Set([...open.matches, ...closed.matches])) await web.db.run("UPDATE matches SET status = 'FINISHED', home_score = 2, away_score = 0 WHERE id = ?", m);
  const front = async () => (await guest('GET', '/champions')).data, league = async (p, l) => (await p('GET', `/leagues/${l.id}`)).data.front;
  assert.equal(await league(all[0], open), null, 'not before the trophy is given');
  await giveTrophies(web.db, Date.UTC(2027, 0, 11));
  assert.deepEqual([await league(all[0], open), await league(all[0], closed), await league(all[1], open)], [false, null, null]);
  assert.deepEqual(await front(), [], 'nobody is there until they say yes');
  const say = (p, l, show) => p('POST', '/champions', { source: `league:${l.id}`, show });
  assert.deepEqual([(await say(guest, open, true)).status, (await say(all[1], open, true)).status, (await say(all[0], closed, true)).status], [401, 400, 400]);
  assert.equal((await say(all[0], open, true)).status, 200);
  assert.deepEqual(await front(), [{ username: 'Ada', name: 'Sunday Ballers', points: 25, players: 3, kind: 'league' }]);
  assert.equal(await league(all[0], open), true);
  await say(all[0], open, false);
  assert.deepEqual(await front(), []);
  await say(all[0], open, true);
  await all[0]('POST', '/delete-account', { key });
  assert.deepEqual(await front(), [], 'someone who leaves the site leaves the front page');
});

test('with money switched off, everything is free and nothing about money is sent', async () => {
  assert.equal(MONEY, false);
  assert.ok(rules.league.every((r) => aboutMoney(`${r.title}. ${r.text}`) === !!r.amount));
  assert.ok(aboutMoney('Winner takes all. Only first place counts.') && !aboutMoney('Everyone is welcome') && !aboutMoney('') && !aboutMoney(null));
  assert.match(ties('duel'), /it\u2019s a draw/);
  // A league and a bet from when there was money, seen by the same players after it is switched off.
  const web = site(), old = web.player(), pal = web.player();
  await old('POST', '/signup', { username: 'Ada', key: 'a'.repeat(64) });
  await pal('POST', '/signup', { username: 'Tobi', key: 'b'.repeat(64) });
  const ids = (await old('GET', '/matches')).data.slice(0, 3).map((m) => m.id), start = Date.UTC(2027, 0, 1);
  const paid = (await old('POST', '/leagues', { name: 'Paid', format: 'winner', about: 'Winner takes all. First place takes everything.', amounts: [2000], public: true, matches: ids })).data.id;
  const bet = (await old('POST', '/leagues', { kind: 'duel', name: 'Bet', amounts: [3000], matches: ids })).data.id;
  const code = async (id) => (await web.db.get('SELECT code FROM leagues WHERE id = ?', id)).code;
  await pal('POST', '/join', { code: await code(bet), amount: 3000 });
  assert.deepEqual([(await old('GET', '/wallet')).data.balance, (await pal('GET', '/wallet')).data.balance], [5000, 7000]);

  const now = createApp({ db: web.db, clock: () => start, fewest: 1 }), cookies = {};
  const call = (name) => async (method, path, body) => {
    const r = await now(new Request('http://site/api' + path, { method, headers: { cookie: cookies[name] ?? '', 'content-type': 'application/json' }, body: body && JSON.stringify(body) }));
    if (r.headers.get('set-cookie')) cookies[name] = r.headers.get('set-cookie').split(';')[0];
    return { status: r.status, data: await r.json() };
  };
  const ada = call('Ada'), tobi = call('Tobi'), kemi = call('Kemi');
  await ada('POST', '/login', { username: 'Ada', key: 'a'.repeat(64) });
  await tobi('POST', '/login', { username: 'Tobi', key: 'b'.repeat(64) });
  await kemi('POST', '/signup', { username: 'Kemi', key: 'c'.repeat(64) });
  for (const [who, path] of [[ada, '/leagues/' + paid], [ada, '/leagues/' + bet], [kemi, '/invite/' + await code(paid)]]) {
    const { data } = await who('GET', path);
    assert.deepEqual([data.amounts, data.about, data.staked ?? false], [null, '', false], path);
  }
  for (const list of [(await ada('GET', '/leagues')).data, (await kemi('GET', '/explore')).data]) assert.ok(list.length && list.every((l) => l.amounts === null && l.about === ''));
  assert.deepEqual([(await ada('GET', '/wallet')).status, (await ada('POST', '/wallet/add', { amount: 5 })).status], [404, 404]);
  assert.equal((await ada('POST', `/leagues/${paid}/rules`, { format: 'winner', amounts: [100] })).status, 400);
  // The stakes go back once, and only once.
  await returnStakes(web.db, start);
  await returnStakes(web.db, start);
  assert.deepEqual([(await old('GET', '/wallet')).data.balance, (await pal('GET', '/wallet')).data.balance], [10000, 10000]);
  // Joining takes nothing, even from a page opened before the change. Leaving gives nothing extra.
  assert.equal((await kemi('POST', '/join', { code: await code(paid), amount: 2000 })).status, 200);
  assert.equal((await tobi('POST', `/leagues/${bet}/remove`, { username: 'Tobi' })).status, 200, 'an old bet can be left like any challenge');
  assert.equal((await web.db.get('SELECT SUM(amount) n FROM wallet')).n, 0);
  // Amounts sent by an old page are ignored.
  const made = (await ada('POST', '/leagues', { name: 'New', most: 10, format: 'winner', about: 'Pay me', amounts: [5000], matches: ids })).data.id;
  const fresh = (await ada('GET', '/leagues/' + made)).data;
  assert.deepEqual([fresh.amounts, fresh.about, fresh.format, fresh.dare], [null, '', 'fun', null]);
  // Everything ends: nobody is paid from money that already went back.
  await web.db.run("UPDATE matches SET status = 'FINISHED', home_score = 2, away_score = 0");
  await payWinners(web.db, start);
  assert.equal((await web.db.get('SELECT SUM(amount) n FROM wallet')).n, 0);
  assert.ok((await ada('GET', '/history')).data.every((l) => l.money === null && l.exact === 0));
});

test('dares: friends only, free to do, anyone can pass, and only the one who finished last is named', async () => {
  const web = site({ money: false }), [ada, tobi, kemi] = [web.player(), web.player(), web.player()];
  for (const [who, username] of [[ada, 'Ada'], [tobi, 'Tobi'], [kemi, 'Kemi']]) await who('POST', '/signup', { username, key: username[0].toLowerCase().replace(/[^a-f]/, 'b').repeat(64) });
  const ids = (await ada('GET', '/matches')).data.slice(0, 2).map((m) => m.id);
  const make = (more) => ada('POST', '/leagues', { name: 'Dare', matches: ids, ...more });
  assert.match((await make({ public: true, dare: dares[0] })).data.error, /only for private/);
  for (const dare of ['Pay \u20A6500', 'Send me money', 'Buy N5000 airtime', 'Give 5k']) assert.equal((await make({ dare })).status, 400, dare);
  assert.equal((await make({ dare: 'x'.repeat(121) })).status, 400);
  assert.ok(dares.every((d) => d.length <= 120));
  const { id } = (await make({ dare: dares[0] })).data, { code } = (await ada('GET', '/leagues/' + id)).data;
  assert.equal((await tobi('GET', '/invite/' + code)).data.dare, dares[0], 'people see it before they join');
  assert.equal((await tobi('POST', `/leagues/${id}/pass`, { pass: true })).status, 404, 'only players');
  await tobi('POST', '/join', { code });
  await kemi('POST', '/join', { code });
  assert.equal((await tobi('POST', `/leagues/${id}/dare`, { dare: '' })).status, 403);
  assert.equal((await ada('POST', `/leagues/${id}/dare`, { dare: ' Sing  for us ' })).data.dare, 'Sing for us');
  const view = async (who) => { const { dare, passed, tied, off, loser } = (await who('GET', '/leagues/' + id)).data; return { dare, passed, tied, off, loser }; };
  assert.equal((await kemi('POST', `/leagues/${id}/pass`, { pass: true })).data.passed, true);
  assert.deepEqual([(await view(kemi)).passed, (await view(ada)).passed, (await view(ada)).loser], [true, false, undefined], 'nobody else is told');
  const say = (who, home, away) => who('POST', `/leagues/${id}/predictions`, { predictions: ids.map((match) => ({ match, home, away })) });
  await say(ada, 2, 0);
  await say(tobi, 3, 1);
  await web.db.run("UPDATE matches SET status = 'FINISHED', home_score = 2, away_score = 0, kickoff = ? WHERE id IN (?, ?)", Date.UTC(2026, 11, 31), ...ids);
  assert.equal((await ada('POST', `/leagues/${id}/dare`, { dare: 'Later' })).status, 400, 'not after kick-off');
  assert.deepEqual(await view(ada), { dare: 'Sing for us', passed: false, tied: false, off: true, loser: null }, 'a pass keeps the name out');
  assert.deepEqual(await view(kemi), { dare: 'Sing for us', passed: true, tied: false, off: true, loser: 'Kemi' });
  await kemi('POST', `/leagues/${id}/pass`, { pass: false });
  assert.deepEqual(await view(ada), { dare: 'Sing for us', passed: false, tied: false, off: false, loser: 'Kemi' });
  const { code: link } = (await ada('POST', `/leagues/${id}/result`, {})).data;
  assert.ok(!JSON.stringify((await web.player()('GET', '/result/' + link)).data).includes('Sing'), 'a shared result never has the dare');
  // Last place tied: nobody has to do anything.
  await web.db.run('DELETE FROM predictions WHERE user_id != 1');
  assert.deepEqual(await view(tobi), { dare: 'Sing for us', passed: false, tied: true, off: false, loser: null });
  // Going public removes it.
  await ada('POST', `/leagues/${id}/public`, { public: true });
  assert.deepEqual((await view(ada)).dare, null);
  assert.equal((await kemi('POST', `/leagues/${id}/pass`, { pass: true })).status, 400);
});

test('titles count league wins, and remember the newest trophy and the best score', async () => {
  const web = site({ money: false }), ada = web.player();
  assert.equal((await ada('GET', '/titles')).status, 401);
  await ada('POST', '/signup', { username: 'Ada', key: 'a'.repeat(64) });
  assert.deepEqual((await ada('GET', '/titles?best=1')).data, { titles: 0, duels: 0, best: 0, played: 0, latest: null });
  for (const [source, place, name, time] of [['league:1', 1, '', 1], ['duel:2', 1, '', 2], ['national:1', 2, 'Season 1', 3]]) await web.db.run('INSERT INTO trophies VALUES (1, ?, ?, ?, ?)', source, place, name, time);
  const ids = (await ada('GET', '/matches')).data.slice(0, 2).map((m) => m.id);
  const { id } = (await ada('POST', '/leagues', { name: 'One', matches: ids })).data;
  await ada('POST', `/leagues/${id}/predictions`, { predictions: ids.map((match, i) => ({ match, home: 2 + i, away: i })) });
  await web.db.run("UPDATE matches SET status = 'FINISHED', home_score = 2, away_score = 0");
  assert.deepEqual((await ada('GET', '/titles?best=1')).data, { titles: 1, duels: 1, best: 8, played: 1, latest: { kind: 'national', place: 2, name: 'Season 1' } });
  assert.equal((await ada('GET', '/titles')).data.best, undefined);
});

test('a bet link shared with a group goes to the first person who says yes', async () => {
  const web = site(), ada = web.player();
  await ada('POST', '/signup', { username: 'Ada', key: 'a'.repeat(64) });
  const match = (await ada('GET', '/matches')).data[0].id;
  const { id } = (await ada('POST', '/leagues', { kind: 'duel', name: 'Bet', amounts: [1000], matches: [match] })).data;
  const { code } = (await ada('GET', '/leagues/' + id)).data;
  const group = await Promise.all(Array.from({ length: 8 }, async (_, i) => {
    const p = web.player();
    await p('POST', '/signup', { username: 'Guy_' + i, key: 'a'.repeat(64) });
    return p;
  }));
  assert.equal((await group[0]('GET', '/invite/' + code)).data.members, 1, 'looking at the link takes nothing');
  const said = await Promise.all(group.map((p) => p('POST', '/join', { code, amount: 1000 })));
  assert.equal(said.filter((r) => r.status === 200).length, 1);
  const wallets = await Promise.all(group.map(async (p) => (await p('GET', '/wallet')).data.balance));
  assert.deepEqual(wallets.sort((a, b) => a - b), [9000, ...Array(7).fill(10000)], 'only the one who got in pays');
  assert.equal((await ada('GET', '/leagues/' + id)).data.table.length, 2);
  assert.equal((await group[0]('GET', '/invite/' + code)).data.members, 2);
});

test('either person can call off a bet until 30 minutes before kick-off, and both get their money back', async () => {
  const web = site(), p = {};
  for (const n of ['Ada', 'Tobi', 'Kemi']) { p[n] = web.player(); await p[n]('POST', '/signup', { username: n, key: 'a'.repeat(64) }); }
  const [match] = (await p.Ada('GET', '/matches')).data;
  const money = () => Promise.all(['Ada', 'Tobi', 'Kemi'].map(async (n) => (await p[n]('GET', '/wallet')).data.balance));
  const make = async (join, extra = { kind: 'duel' }) => {
    const { id } = (await p.Ada('POST', '/leagues', { name: 'Bet', amounts: [1000], matches: [match.id], ...extra })).data;
    const { code } = (await p.Ada('GET', '/leagues/' + id)).data;
    if (join) await p.Tobi('POST', '/join', { code });
    return { id, code };
  };
  const cancel = (n, id) => p[n]('POST', `/leagues/${id}/cancel`, {});

  const alone = await make(false);
  assert.equal((await cancel('Kemi', alone.id)).status, 404, 'strangers cannot');
  assert.equal((await cancel('Ada', alone.id)).status, 200);
  assert.deepEqual(await money(), [10000, 10000, 10000]);
  assert.equal((await p.Tobi('GET', '/invite/' + alone.code)).data.ended, true);
  assert.equal((await p.Tobi('POST', '/join', { code: alone.code })).status, 400, 'nobody can accept it any more');
  assert.equal((await cancel('Ada', alone.id)).status, 404);

  const both = await make(true);
  await p.Ada('POST', `/leagues/${both.id}/predictions`, { predictions: [{ match: match.id, home: 1, away: 0 }] });
  assert.deepEqual(await money(), [9000, 9000, 10000]);
  assert.equal((await cancel('Tobi', both.id)).status, 200, 'the one who accepted can too');
  assert.deepEqual(await money(), [10000, 10000, 10000], 'both stakes come back');
  assert.equal((await p.Ada('GET', '/leagues')).data.length, 0);
  assert.equal((await p.Ada('GET', '/wallet')).data.lines[0].kind, 'cancel');
  assert.equal((await p.Ada('GET', '/wallet')).data.playing, 0);

  const twice = await make(true);
  await Promise.all([cancel('Ada', twice.id), cancel('Tobi', twice.id)]);
  assert.deepEqual(await money(), [10000, 10000, 10000], 'both pressing at once returns it once');

  const group = await make(true, { format: 'winner' });
  assert.equal((await cancel('Ada', group.id)).status, 400, 'only for one-on-ones');

  const late = await make(true);
  web.forward(match.kickoff - 30 * 60_000 - Date.UTC(2027, 0, 1) - 1);
  assert.equal((await p.Ada('GET', '/leagues/' + late.id)).data.cancelUntil, match.kickoff - 30 * 60_000);
  const lastSecond = await make(true);
  assert.equal((await cancel('Ada', lastSecond.id)).status, 200);
  web.forward(1);
  assert.equal((await cancel('Ada', late.id)).status, 400, 'locked in');
  assert.equal((await cancel('Tobi', late.id)).status, 400);
  await web.db.run("UPDATE matches SET status = 'FINISHED', home_score = 1, away_score = 0 WHERE id = ?", match.id);
  await payWinners(web.db); await giveTrophies(web.db, match.kickoff + 3 * 3_600_000);
  assert.deepEqual(await money(), [10000, 10000, 10000], 'called-off bets are never paid again');
});

test('last pays first: people tied for last split the payment in their wallets', async () => {
  for (const last of [1, 2, 3, 4]) {
    const web = site(), people = Array.from({ length: last + 2 }, () => web.player());
    for (const [i, x] of people.entries()) await x('POST', '/signup', { username: 'Player' + i, key: 'a'.repeat(64) });
    const match = (await people[0]('GET', '/matches')).data[0].id;
    const { id } = (await people[0]('POST', '/leagues', { name: 'Last pays', format: 'lastfirst', amounts: [1200], matches: [match] })).data;
    const { code } = (await people[0]('GET', '/leagues/' + id)).data;
    for (const x of people.slice(1)) await x('POST', '/join', { code });
    const say = [[2, 0], [3, 1], ...Array(last).fill([0, 1])];
    for (const [i, x] of people.entries()) await x('POST', `/leagues/${id}/predictions`, { predictions: [{ match, home: say[i][0], away: say[i][1] }] });
    await web.db.run("UPDATE matches SET status = 'FINISHED', home_score = 2, away_score = 0 WHERE id = ?", match);
    await payWinners(web.db);
    const wallets = await Promise.all(people.map(async (x) => (await x('GET', '/wallet')).data));
    assert.deepEqual(wallets.map((w) => w.balance), [11200, 10000, ...Array(last).fill(10000 - 1200 / last)], last + ' tied for last');
    assert.equal(wallets[0].lines[0].kind, 'win');
    assert.equal(wallets.at(-1).lines[0].kind, last === 1 ? 'stake' : 'back', 'what a loser gets back is not called winnings');
  }
});

test('people see the matches, players and timing before they join, but a taken bet stays private', async () => {
  const web = site(), ada = web.player(), tobi = web.player(), kemi = web.player(), visitor = web.player();
  for (const [x, username] of [[ada, 'Ada'], [tobi, 'Tobi'], [kemi, 'Kemi']]) await x('POST', '/signup', { username, key: 'a'.repeat(64) });
  const matches = (await ada('GET', '/matches')).data.slice(0, 3);
  const make = async (options) => {
    const { id } = (await ada('POST', '/leagues', { name: 'Look', matches: matches.map((m) => m.id), ...options })).data;
    return { id, code: (await ada('GET', '/leagues/' + id)).data.code };
  };
  const see = async (who, code) => (await who('GET', '/invite/' + code)).data;
  const open = await make({ public: true, format: 'winner', amounts: [1000] }), free = await make({ format: 'fun' });

  const [card] = (await visitor('GET', '/explore')).data, kicks = matches.map((m) => m.kickoff).sort((a, b) => a - b);
  assert.deepEqual([card.matches, card.first, card.end, card.next], [3, kicks[0], kicks[2], kicks[0]]);

  const page = await see(visitor, open.code);
  assert.deepEqual(page.fixtures.map((m) => m.kickoff), kicks, 'in order, even for people who are logged out');
  assert.deepEqual([page.players.map((p) => p.username), page.closed, page.joined, page.id], [['Ada'], null, false, undefined]);
  assert.ok(!JSON.stringify(page).includes('home":1'), 'no predictions');
  assert.equal((await tobi('GET', '/wallet')).data.balance, 10000);
  await see(tobi, open.code);
  assert.equal((await tobi('GET', '/wallet')).data.balance, 10000, 'looking costs nothing');
  await tobi('POST', '/join', { code: open.code, amount: 1000 });
  assert.deepEqual([(await see(tobi, open.code)).id, (await see(kemi, open.code)).players.map((p) => p.username)], [open.id, ['Ada', 'Tobi']]);

  const bet = await make({ kind: 'duel', amounts: [1000] });
  assert.equal((await see(kemi, bet.code)).fixtures.length, 3);
  await tobi('POST', '/join', { code: bet.code, amount: 1000 });
  const taken = await see(kemi, bet.code);
  assert.match(taken.closed, /already accepted/);
  assert.deepEqual([taken.fixtures, taken.players], [[], []]);

  await ada('POST', `/leagues/${open.id}/remove`, { username: 'Tobi' });
  assert.match((await see(tobi, open.code)).closed, /removed you/);
  web.forward(kicks[0] - Date.UTC(2027, 0, 1) + 1);
  assert.match((await see(kemi, open.code)).closed, /less than 30 minutes/);
  assert.equal((await kemi('POST', '/join', { code: open.code, amount: 1000 })).status, 400, 'the page and the button agree');
  assert.match((await see(kemi, free.code)).closed, /less than 30 minutes/, 'free leagues close too');
  assert.equal((await kemi('POST', '/join', { code: free.code })).status, 400);
  await web.db.run("UPDATE matches SET status = 'FINISHED', home_score = 1, away_score = 0");
  assert.match((await see(kemi, free.code)).closed, /over/);
});

test('the site owner can choose admins, and admins have limits', async () => {
  const web = site({ siteOwner: 'boss' }), key = 'a'.repeat(64);
  const [boss, helper, second, rude] = await Promise.all(['Boss', 'Helper', 'Second', 'Rude'].map(async (username) => {
    const who = web.player(); await who('POST', '/signup', { username, key }); return who;
  }));
  const make = (who, username, on = true) => who('POST', '/admins', { username, on, key });
  assert.equal((await make(helper, 'Helper')).status, 404, 'nobody can promote themselves');
  assert.equal((await make(web.player(), 'Helper')).status, 404);
  assert.equal((await make(boss, 'Nobody')).status, 400);
  assert.equal((await make(boss, 'boss')).status, 400);
  assert.equal((await make(boss, 'helper')).data.username, 'Helper');
  await make(boss, 'Second');
  assert.equal((await helper('GET', '/me')).data.role, 'admin');
  assert.equal((await rude('GET', '/me')).data.role, null);
  assert.equal((await make(helper, 'Rude')).status, 404, 'an admin cannot make admins');
  assert.equal((await make(helper, 'Second', false)).status, 404, 'or remove them');
  assert.deepEqual((await helper('GET', '/reports')).data.admins, [], 'or see who they are');
  assert.equal((await rude('POST', '/unlock', { username: 'Rude' })).status, 404);

  const match = (await helper('GET', '/matches')).data[0].id;
  const { id } = (await helper('POST', '/leagues', { name: 'Mine', matches: [match], public: true })).data;
  const { code } = (await helper('GET', '/leagues/' + id)).data;
  const ids = {};
  for (const [name, who] of Object.entries({ Boss: boss, Second: second, Rude: rude })) await who('POST', '/join', { code });
  for (const u of await web.db.all('SELECT id, username FROM users')) ids[u.username] = u.id;
  for (const player of [0, ids.Boss, ids.Helper, ids.Second, ids.Rude]) {
    await web.db.run("INSERT INTO reports (reporter_id, league_id, user_id, reason, created) VALUES (?, ?, ?, 'Cheating', 0)", ids.Rude, id, player);
  }
  const act = (who, player, yes = true) => who('POST', '/reports', { league: id, player, act: yes });
  assert.equal((await act(helper, 0, false)).status, 403, 'not their own league');
  assert.equal((await act(helper, ids.Helper, false)).status, 403, 'not a report about them');
  assert.equal((await act(helper, ids.Boss)).status, 403, 'not the owner');
  assert.equal((await act(helper, ids.Second)).status, 403, 'not another admin');
  assert.equal((await act(helper, ids.Rude)).status, 200);
  assert.equal((await rude('GET', '/me')).data.username, null);
  assert.deepEqual((await helper('GET', '/reports')).data.locked, ['Rude']);
  assert.equal((await make(boss, 'Rude')).status, 400, 'a locked player cannot become an admin');
  await helper('POST', '/unlock', { username: 'Rude' });
  assert.equal((await rude('POST', '/login', { username: 'Rude', key })).status, 200);

  await act(boss, ids.Second);
  await boss('POST', '/unlock', { username: 'Second' });
  await second('POST', '/login', { username: 'Second', key });
  assert.equal((await second('GET', '/me')).data.role, null, 'locking an admin ends their powers');
  await make(boss, 'Helper', false);
  assert.equal((await helper('GET', '/reports')).status, 404, 'removing works at once');
});

test('the winner’s card celebrates the right person', async () => {
  const { champion } = await import('../public/card.js');
  const p = (username, position, points, you = false) => ({ username, position, points, you });
  const who = (over, ...table) => champion({ over, table })?.username ?? null;
  assert.equal(who(true, p('Ada', 1, 9), p('Tobi', 2, 5, true)), 'Ada');
  assert.equal(who(true, p('Ada', 1, 9), p('Tobi', 1, 9, true), p('Kemi', 3, 1)), 'Tobi', 'joint winners each get their own');
  assert.equal(who(false, p('Ada', 1, 9), p('Tobi', 2, 5)), null, 'not before the end');
  assert.equal(who(true, p('Ada', 1, 9), p('Tobi', 1, 9)), null, 'a draw has no winner');
  assert.equal(who(true, p('Ada', 1, 0), p('Tobi', 2, 0)), null, 'nobody wins with no points');
  assert.equal(who(true, p('Ada', 1, 9)), null, 'nobody wins alone');
});

test('a blank or older answer never wipes a score', async () => {
  const { db } = site(), now = Date.UTC(2027, 0, 1);
  const at = async (status, home = null, away = null, utcDate = '2026-12-31T20:00:00Z') => {
    const m = { id: 9, competition: { code: 'PL' }, homeTeam: { shortName: 'A' }, awayTeam: { shortName: 'B' }, utcDate, status, score: { duration: 'REGULAR', fullTime: { home, away } } };
    await syncMatches(db, 'key', now, async () => Response.json({ matches: [m] }));
    const r = await db.get("SELECT status, home_score h, away_score a FROM matches WHERE id = 'fd-9'");
    return `${r.status} ${r.h}-${r.a}`;
  };
  assert.equal(await at('TIMED'), 'TIMED null-null');
  assert.equal(await at('IN_PLAY', 1, 0), 'IN_PLAY 1-0');
  assert.equal(await at('PAUSED'), 'PAUSED 1-0', 'a blank keeps the last score');
  assert.equal(await at('FINISHED'), 'PAUSED 1-0', 'finished without a score is not a result');
  assert.equal(await at('FINISHED', 2, 0), 'FINISHED 2-0');
  assert.equal(await at('FINISHED'), 'FINISHED 2-0');
  assert.equal(await at('TIMED'), 'FINISHED 2-0', 'never goes back');
  assert.equal(await at('IN_PLAY', 1, 0), 'FINISHED 2-0');
  assert.equal(await at('FINISHED', 2, 1), 'FINISHED 2-1', 'a corrected score is still accepted');
});

test('the league you entered last comes first, however old it is', async () => {
  const { ada, tobi, matches, code, forward } = await twoPlayers();
  forward(60_000);
  const made = await ada('POST', '/leagues', { name: 'Newer', matches: [matches[0].id] });
  assert.equal(made.status, 200, made.data.error);
  const { id } = made.data;
  const newer = (await ada('GET', `/leagues/${id}`)).data.code;
  const names = async (who) => (await who('GET', '/leagues')).data.map((l) => l.name);
  assert.deepEqual(await names(ada), ['Newer', 'Lagos Boys']);
  for (const c of [newer, code]) { forward(60_000); assert.equal((await tobi('POST', '/join', { code: c })).status, 200); }
  assert.deepEqual(await names(tobi), ['Lagos Boys', 'Newer'], 'by when Tobi joined, not when it was made');
});

test('ended leagues stay in the history with their result', async () => {
  const { ada, tobi, matches, id, code, db, ...web } = await twoPlayers();
  await tobi('POST', '/join', { code });
  const pick = (who, home, away) => who('POST', `/leagues/${id}/predictions`, { predictions: matches.map((m) => ({ match: m.id, home, away })) });
  await pick(ada, 2, 0); await pick(tobi, 0, 2);
  assert.deepEqual((await ada('GET', '/history')).data, [], 'not while it is running');
  assert.equal((await ada('GET', '/leagues')).data[0].over, false);
  for (const m of matches) await db.run("UPDATE matches SET status = 'FINISHED', home_score = 2, away_score = 0 WHERE id = ?", m.id);
  const [a] = (await ada('GET', '/history')).data, [t] = (await tobi('GET', '/history')).data;
  assert.deepEqual([a.name, a.players, a.matches, a.position, a.points, a.level], ['Lagos Boys', 2, 3, 1, 15, 1]);
  assert.deepEqual([t.position, t.points, t.winners], [2, 0, [{ username: 'Ada', points: 15, you: false }]]);
  assert.equal((await ada('GET', '/leagues')).data[0].over, true);
  assert.deepEqual((await ada('GET', '/history?skip=1')).data, []);
  assert.equal((await web.player()('GET', '/history')).status, 401);
  assert.equal((await tobi('GET', '/leagues/' + id)).data.matches[0].others[0].home, 2, 'every prediction can still be seen');
});

test('a shared result shows the win and nothing private', async () => {
  const { ada, tobi, matches, id, code, db, ...web } = await twoPlayers();
  await tobi('POST', '/join', { code });
  const pick = (who, home, away) => who('POST', `/leagues/${id}/predictions`, { predictions: matches.map((m) => ({ match: m.id, home, away })) });
  await pick(ada, 2, 0); await pick(tobi, 7, 8);
  const share = (who) => who('POST', `/leagues/${id}/result`, {});
  assert.equal((await share(ada)).status, 400, 'not before the end');
  for (const m of matches) await db.run("UPDATE matches SET status = 'FINISHED', home_score = 2, away_score = 0 WHERE id = ?", m.id);
  const kemi = web.player(), visitor = web.player();
  await kemi('POST', '/signup', { username: 'Kemi', key: 'd'.repeat(64) });
  assert.equal((await share(kemi)).status, 404, 'only players can share it');
  assert.equal((await visitor('GET', '/result/' + code)).status, 404, 'the invite code does not open it');
  const link = (await share(ada)).data.code;
  assert.equal((await share(tobi)).data.code, link, 'one link for everyone');
  assert.match(link, /^\w{12}$/);
  const seen = (await visitor('GET', '/result/' + link)).data;
  assert.deepEqual([seen.name, seen.winners, seen.table.map((p) => [p.username, p.points])], ['Lagos Boys', ['Ada'], [['Ada', 15], ['Tobi', 0]]]);
  assert.deepEqual(seen.matches[0].picks, [{ username: 'Ada', home: 2, away: 0, points: 5 }]);
  const text = JSON.stringify(seen);
  for (const word of [code, 'amounts', '"home":7', '"id"', 'staked']) assert.ok(!text.includes(word), word);
});

test('the home page knows what is playing and what is coming up', async () => {
  const { ada, matches, db } = await twoPlayers();
  const time = async () => (await ada('GET', '/leagues')).data[0].time;
  const kicks = matches.map((m) => m.kickoff).sort((a, b) => a - b), now = Date.UTC(2027, 0, 1);
  const a = await time();
  assert.deepEqual([a.first, a.end, a.next, a.live, a.done], [kicks[0], kicks[2], kicks[0], 0, 0]);
  await db.run("UPDATE matches SET status = 'IN_PLAY', kickoff = ? WHERE id = ?", now - 1000, matches[0].id);
  const b = await time();
  assert.deepEqual([b.first, b.live, b.done], [now - 1000, 1, 0]);
});

test('a league can be deleted until 30 minutes before, then only by the site owner, who can bring it back', async () => {
  const web = site({ siteOwner: 'boss' }), key = 'a'.repeat(64), p = {}, { db } = web;
  for (const n of ['boss', 'Ada', 'Tobi', 'Helper']) { p[n] = web.player(); await p[n]('POST', '/signup', { username: n, key }); }
  await p.boss('POST', '/admins', { username: 'Helper', on: true, key: 'a'.repeat(64) });
  const matches = (await p.Ada('GET', '/matches')).data.slice(0, 2), first = Math.min(...matches.map((m) => m.kickoff));
  const make = async (name) => {
    const { id } = (await p.Ada('POST', '/leagues', { name, public: true, format: 'winner', amounts: [1000], matches: matches.map((m) => m.id) })).data;
    const { code } = (await p.Ada('GET', '/leagues/' + id)).data;
    await p.Tobi('POST', '/join', { code, amount: 1000 });
    for (const [n, home] of [['Ada', 2], ['Tobi', 0]]) await p[n]('POST', `/leagues/${id}/predictions`, { predictions: matches.map((m) => ({ match: m.id, home, away: 1 })) });
    return { id, code };
  };
  const del = async (who, id) => (await p[who]('POST', `/leagues/${id}/delete`, {})).status;
  const back = async (who, id) => (await p[who]('POST', `/leagues/${id}/restore`, {})).status;
  const money = async () => Promise.all(['Ada', 'Tobi'].map(async (n) => (await p[n]('GET', '/wallet')).data.balance));
  const count = async () => (await p.Ada('GET', '/leagues')).data.length;

  const early = await make('Early'), late = await make('Late');
  assert.deepEqual(await money(), [8000, 8000]);
  assert.equal(await del('Tobi', early.id), 403, 'players cannot delete it');
  assert.equal(await del('Helper', early.id), 404, 'neither can helpers');
  assert.equal(await del('Ada', early.id), 200);
  assert.deepEqual([await money(), await count()], [[9000, 9000], 1], 'everyone gets their stake back');
  assert.equal(await del('Ada', early.id), 404, 'only once');
  assert.deepEqual((await p.Tobi('GET', '/news')).data.map((n) => [n.title, n.league]), [['“Early” was deleted.', null]], 'its players are told');
  assert.match((await p.Tobi('GET', '/leagues/' + early.id)).data.error ?? (await p.Tobi('GET', '/leagues/' + early.id)).error, /was deleted/);
  assert.equal((await p.Helper('POST', '/join', { code: early.code, amount: 1000 })).status, 400);
  assert.deepEqual((await p.Helper('GET', '/invite/' + early.code)).data.fixtures, []);
  assert.ok(!(await p.Helper('GET', '/explore')).data.some((l) => l.name === 'Early'));

  web.forward(first - 30 * 60_000 - Date.UTC(2027, 0, 1) - 1);
  assert.equal((await p.Ada('GET', '/leagues/' + late.id)).data.lockedFrom, first - 30 * 60_000);
  web.forward(1);
  assert.equal(await del('Ada', late.id), 400, 'locked from exactly 30 minutes before');
  assert.equal((await p.Ada('POST', `/leagues/${late.id}/remove`, { username: 'Tobi' })).status, 400, 'and nobody can be pushed out instead');
  assert.equal((await p.Tobi('POST', `/leagues/${late.id}/remove`, { username: 'Tobi' })).status, 400);

  web.forward(3_600_000);
  assert.equal((await p.Helper('GET', '/all-leagues')).status, 404);
  assert.deepEqual((await p.boss('GET', '/all-leagues?q=LATE')).data.map((l) => [l.name, l.members, l.amount]), [['Late', 2, 1000]]);
  assert.equal(await del('boss', late.id), 200, 'the site owner can, even after it starts');
  assert.deepEqual([await money(), await count()], [[10000, 10000], 0]);
  await payWinners(db, first); await giveTrophies(db, first);
  assert.equal(await back('Ada', late.id), 404);
  await p.Tobi('POST', '/wallet/withdraw', { amount: 9500 });
  assert.equal(await back('boss', late.id), 400, 'not when someone cannot cover their stake');
  assert.deepEqual([await money(), await count()], [[10000, 500], 0], 'and then nothing changes');
  await p.Tobi('POST', '/wallet/add', { amount: 9500 });
  assert.equal(await back('boss', late.id), 200);
  assert.deepEqual([await money(), await count()], [[9000, 9000], 1]);
  const again = (await p.Tobi('GET', '/leagues/' + late.id)).data;
  assert.deepEqual([again.table.length, again.matches[0].mine.home], [2, 0], 'players and predictions are back');

  for (const m of matches) await db.run("UPDATE matches SET status = 'FINISHED', home_score = 2, away_score = 1 WHERE id = ?", m.id);
  await payWinners(db, first);
  assert.deepEqual(await money(), [11000, 9000]);
  assert.equal(await del('boss', late.id), 200, 'an ended one too');
  assert.deepEqual(await money(), [11000, 9000], 'money that was paid out stays');
  assert.equal(await back('boss', late.id), 200);
  await payWinners(db, first);
  assert.deepEqual(await money(), [11000, 9000], 'and is never paid twice');
});

test('a league can change its name once, until 30 minutes before, and everyone is told', async () => {
  const { ada, tobi, id, code, matches, db, ...web } = await twoPlayers();
  await tobi('POST', '/join', { code });
  const rename = async (who, name, league = id) => (await who('POST', `/leagues/${league}/rename`, { name })).status;
  const news = async (who) => (await who('GET', '/news')).data.map((n) => [n.title, n.text]);
  assert.equal(await rename(tobi, 'Mine'), 403);
  assert.equal(await rename(ada, '  '), 400);
  assert.equal(await rename(ada, 'Lagos Boys'), 400, 'the same name is not a change');
  assert.deepEqual(await news(tobi), []);
  assert.equal(await rename(ada, 'Lagos Kings'), 200);
  const text = '“Lagos Boys” is now “Lagos Kings”.';
  assert.deepEqual(await news(tobi), [['Ada changed a league’s name.', text]]);
  assert.deepEqual((await news(ada))[0], ['You changed a league’s name.', text]);
  assert.deepEqual((await tobi('GET', '/leagues')).data.map((l) => [l.name, l.oldName]), [['Lagos Kings', 'Lagos Boys']]);
  assert.equal((await tobi('GET', '/leagues/' + id)).data.renamed.old, 'Lagos Boys');
  assert.equal(await rename(ada, 'Again'), 400, 'only once');
  assert.deepEqual([(await ada('GET', '/leagues/' + id)).data.name, (await news(tobi)).length], ['Lagos Kings', 1]);

  const kemi = web.player();
  await kemi('POST', '/signup', { username: 'Kemi', key: 'd'.repeat(64) });
  const n = (await tobi('GET', '/news')).data[0].id;
  await kemi('POST', '/news', { id: n });
  await tobi('POST', '/news', { id: n });
  assert.deepEqual(await news(tobi), [], 'gone after OK');
  assert.equal((await db.get('SELECT COUNT(*) n FROM notices WHERE seen = 1')).n, 1, 'nobody can press OK for someone else');

  const other = (await ada('POST', '/leagues', { name: 'Second', matches: matches.map((m) => m.id) })).data.id;
  web.forward(Math.min(...matches.map((m) => m.kickoff)) - LOCK - Date.UTC(2027, 0, 1));
  assert.equal(await rename(ada, 'Too late', other), 400, 'locked from exactly 30 minutes before');
  for (const m of matches) await db.run("UPDATE matches SET status = 'FINISHED', home_score = 1, away_score = 0 WHERE id = ?", m.id);
  assert.deepEqual((await tobi('GET', '/history')).data.map((l) => [l.name, l.oldName]), [['Lagos Kings', 'Lagos Boys']]);
});

test('the creator hears when someone leaves, and everyone hears when the league locks', async () => {
  const { ada, tobi, id, code, matches, db, ...web } = await twoPlayers();
  const kemi = web.player(), late = web.player(), first = Math.min(...matches.map((m) => m.kickoff)), start = Date.UTC(2027, 0, 1);
  await kemi('POST', '/signup', { username: 'Kemi', key: 'd'.repeat(64) });
  await late('POST', '/signup', { username: 'Late', key: 'e'.repeat(64) });
  const news = async (who) => (await who('GET', '/news')).data.map((n) => n.title + ' ' + n.text);
  const leave = (who, username) => who('POST', `/leagues/${id}/remove`, { username });
  for (const who of [tobi, kemi]) await who('POST', '/join', { code });
  assert.deepEqual(await news(ada), ['Kemi joined “Lagos Boys”. 3 players are in now.', 'Tobi joined “Lagos Boys”. 2 players are in now.']);
  await ada('POST', '/news', { upTo: 1e9 });
  await leave(kemi, 'Kemi');
  assert.deepEqual([await news(ada), await news(tobi), await news(kemi)], [['Kemi left “Lagos Boys”. 2 players are still in.'], [], []], 'only the creator');
  await kemi('POST', '/join', { code });
  await leave(kemi, 'Kemi');
  assert.equal((await news(ada)).length, 1, 'leaving twice is still one notice, and the joining one goes away');
  await kemi('POST', '/join', { code });
  await db.run("UPDATE notices SET seen = 1 WHERE type = 'joined'");

  const sent = [], get = async (url) => { sent.push(url); return new Response(null, { status: 201 }); };
  await db.run("INSERT INTO devices SELECT 'https://fcm.googleapis.com/' || username, id, 'https://x.example' FROM users WHERE username IN ('Ada','Tobi')");
  assert.equal(await sendNews(db, start, get), 1, 'the creator’s phone buzzes');
  assert.deepEqual(sent.splice(0), ['https://fcm.googleapis.com/Ada']);
  assert.equal(await sendNews(db, first - LOCK - 1, get), 0, 'too early to lock');
  assert.equal(await sendNews(db, first - LOCK, get), 2);
  assert.equal(await sendNews(db, first - LOCK + 60_000, get), 0, 'only once');
  web.forward(first - LOCK - start);
  const words = 'Everyone is locked in. Game on! 3 players are officially in “Lagos Boys”. May the best predictions win.';
  assert.deepEqual([(await news(ada))[0], await news(tobi), await news(kemi)], [words, [words], [words]]);
  assert.equal((await tobi('GET', '/news')).data[0].fresh, true);
  const list = (await ada('GET', '/news?all=1')).data.filter((n) => n.type !== 'joined');
  assert.deepEqual(list.map((n) => n.seen), [false, false], 'the bell lists everything');
  await ada('POST', '/news', { upTo: list[1].id });
  assert.deepEqual([(await news(ada)).length, (await ada('GET', '/news?all=1')).data.filter((n) => n.type !== 'joined').map((n) => n.seen)], [1, [false, true]], 'opening it marks them, and they stay in the list');
  // Clearing takes them out of the list, only for the person who did it, and they don't come back.
  const all = async (who) => (await who('GET', '/news?all=1')).data;
  const [top, ...rest] = await all(ada);
  await tobi('POST', '/news', { clear: true, id: top.id });
  assert.equal((await all(ada)).length, rest.length + 1, 'nobody can clear someone else’s');
  await ada('POST', '/news', { clear: true, id: top.id });
  assert.deepEqual((await all(ada)).map((n) => n.id), rest.map((n) => n.id));
  await ada('POST', '/news', { clear: true, upTo: rest[0].id });
  await sendNews(db, first - LOCK + 2 * 60_000, get);
  assert.deepEqual([await all(ada), await news(ada), (await all(kemi)).length], [[], [], 1]);
  assert.equal((await late('POST', '/join', { code })).status, 400, 'so nobody can join after the count');
  assert.equal((await leave(tobi, 'Tobi')).status, 400, 'or leave');
});

test('players who haven’t finished are reminded, and the creator hears about them', async () => {
  const { ada, tobi, id, code, matches, db, ...web } = await twoPlayers();
  const HOUR = 3_600_000, MIN = 60_000, first = Math.min(...matches.map((m) => m.kickoff));
  let now = Date.UTC(2027, 0, 1);
  const to = (time) => { web.forward(time - now); now = time; };
  const sent = [], get = async (url) => { sent.push(url.split('/').at(-1)); return new Response(null, { status: 201 }); };
  const run = async (time) => { to(time); await sendNews(db, now, get); return sent.splice(0).sort(); };
  const news = async (who, type) => (await who('GET', '/news')).data.filter((n) => n.type === type).map((n) => n.title + ' ' + n.text);
  const pick = (who, list) => who('POST', `/leagues/${id}/predictions`, { predictions: list.map((i) => ({ match: matches[i].id, home: 1, away: 0 })) });
  // Two days before the first match, whatever the samples say.
  const start = first - 48 * HOUR;
  to(start);
  await db.run('UPDATE leagues SET created = ?', start);
  await db.run('UPDATE members SET joined = ?', start);
  const kemi = web.player();
  await kemi('POST', '/signup', { username: 'Kemi', key: 'd'.repeat(64) });
  await pick(ada, [0, 1, 2]);
  to(start + 40 * MIN);
  const joined = now;
  for (const who of [tobi, kemi]) await who('POST', '/join', { code });
  await pick(tobi, [0, 1]);
  await db.run("INSERT INTO devices SELECT 'https://fcm.googleapis.com/' || username, id, 'https://x.example' FROM users");
  assert.deepEqual(await run(joined + 1), ['Ada'], 'the creator hears that they joined');
  assert.deepEqual(await run(joined + 30 * MIN - 1), [], 'too early');
  assert.deepEqual(await run(joined + 30 * MIN), ['Ada', 'Kemi', 'Tobi']);
  assert.deepEqual(await news(tobi, 'todo'), ['You haven’t finished your predictions. 1 match left in “Lagos Boys”.']);
  assert.deepEqual(await news(ada, 'behind'), ['2 players haven’t finished predicting. Kemi (none yet) and Tobi (2 of 3) in “Lagos Boys”.']);
  assert.deepEqual([(await news(kemi, 'behind')).length, (await news(ada, 'todo')).length], [0, 0], 'only the creator, who has finished');
  assert.deepEqual(await run(joined + 31 * MIN), [], 'only once');

  await pick(tobi, [2]);
  assert.deepEqual([await news(tobi, 'todo'), (await news(ada, 'behind')).length], [[], 1], 'finished, but Kemi has not');
  assert.deepEqual(await run(first - 24 * HOUR), ['Ada', 'Kemi']);
  assert.deepEqual(await news(ada, 'behind'), ['Kemi hasn’t picked any match yet. 3 to predict in “Lagos Boys”. Less than a day to the first match.'], 'the newest replaces the older one');
  const [about] = (await ada('GET', '/news')).data.filter((n) => n.remind);
  assert.deepEqual(about.remind, { names: 'Kemi', name: 'Lagos Boys', code });
  assert.deepEqual(await run(first - 24 * HOUR + 5 * MIN), []);
  assert.deepEqual(await run(first - 3 * HOUR + 2 * MIN), ['Ada', 'Kemi'], 'a little late still counts');
  assert.deepEqual(await run(first - HOUR), ['Ada'], 'Kemi’s phone gets the last-hour reminder instead');
  assert.equal((await news(kemi, 'todo')).length, 1);
  await pick(kemi, [0, 1, 2]);
  assert.deepEqual([await news(kemi, 'todo'), await news(ada, 'behind')], [[], []], 'everyone has finished');

  // Once the first match starts, an old reminder is no longer new.
  await db.run('DELETE FROM predictions WHERE user_id = (SELECT id FROM users WHERE username = ?)', 'Kemi');
  await db.run("UPDATE notices SET seen = 0 WHERE type IN ('todo', 'behind')");
  assert.ok((await news(ada, 'behind')).length);
  to(first);
  assert.deepEqual([await news(kemi, 'todo'), await news(ada, 'behind')], [[], []]);
  assert.ok((await ada('GET', '/news?all=1')).data.some((n) => n.type === 'behind'));
});

test('someone who joins just before a countdown notice gets 30 minutes, and only one notice', async () => {
  const { ada, tobi, id, code, matches, db, ...web } = await twoPlayers();
  const HOUR = 3_600_000, MIN = 60_000, first = Math.min(...matches.map((m) => m.kickoff));
  await db.run('UPDATE members SET joined = 0');
  await ada('POST', `/leagues/${id}/predictions`, { predictions: matches.map((m) => ({ match: m.id, home: 1, away: 0 })) });
  const about = async (joined, at) => {
    await db.run("DELETE FROM notices");
    await db.run('INSERT INTO members SELECT ?, id, ? FROM users WHERE username = ? ON CONFLICT DO UPDATE SET joined = excluded.joined', id, joined, 'Tobi');
    const times = [];
    for (let t = at[0]; t <= at[1]; t += MIN) {
      const before = (await db.get("SELECT COUNT(*) n FROM notices WHERE type = 'todo'")).n, last = (await db.get("SELECT MAX(id) id FROM notices WHERE type = 'todo'")).id;
      await sendNews(db, t);
      const after = await db.get("SELECT COUNT(*) n, MAX(id) id, MAX(time) time FROM notices WHERE type = 'todo'");
      if (after.id !== last || after.n !== before) times.push((first - t) / MIN);
    }
    return times;
  };
  const window = [first - 4 * HOUR, first - 90 * MIN];
  assert.deepEqual(await about(first - 185 * MIN, window), [155], 'their own 30 minutes');
  assert.deepEqual(await about(first - 220 * MIN, window), [180], 'the countdown is close, so just that one');
  assert.deepEqual(await about(first - 210 * MIN, window), [180]);
  assert.deepEqual(await about(first - 10 * HOUR, window), [180]);
});

test('the creator chooses how many players fit, up to 100', async () => {
  const { ada, tobi, matches, ...web } = await twoPlayers();
  const [kemi, bola] = [web.player(), web.player()];
  await kemi('POST', '/signup', { username: 'Kemi', key: 'c'.repeat(64) });
  await bola('POST', '/signup', { username: 'Bola', key: 'd'.repeat(64) });
  const make = (most, more) => ada('POST', '/leagues', { name: 'Small', public: true, matches: matches.map((m) => m.id), most, ...more });
  for (const wrong of [undefined, '', 'ten', 0, 1, 101, 1000, -5, 9.5, '1e1']) assert.equal((await make(wrong)).status, 400, String(wrong));
  for (const fine of [2, 99, '100']) assert.equal((await make(fine)).status, 200, String(fine));
  assert.equal((await make(undefined, { kind: 'duel', amounts: [500] })).status, 200, 'a one-on-one has no limit to choose');

  const { id } = (await make(3)).data, { code } = (await ada('GET', '/leagues/' + id)).data;
  const listed = async () => (await bola('GET', '/explore')).data.find((l) => l.code === code);
  assert.deepEqual([(await listed()).members, (await listed()).most], [1, 3]);
  for (const who of [tobi, kemi]) assert.equal((await who('POST', '/join', { code })).status, 200);
  assert.equal((await bola('POST', '/join', { code })).data.error, 'This league is full.', 'the creator counts');
  assert.equal((await bola('GET', '/invite/' + code)).data.closed, 'This league is full.');
  assert.equal(await listed(), undefined, 'a full one leaves Discover');

  await kemi('POST', `/leagues/${id}/remove`, { username: 'Kemi' });
  assert.deepEqual([(await listed()).members, (await listed()).most], [2, 3], 'back on Discover as soon as someone leaves');
  assert.equal((await bola('POST', '/join', { code })).status, 200, 'and someone else gets the place');
  assert.equal((await kemi('GET', '/explore')).data.find((l) => l.code === code), undefined, 'full again');
  await bola('POST', `/leagues/${id}/remove`, { username: 'Bola' });
  assert.equal((await kemi('POST', '/join', { code })).status, 200);

  const limit = async (who, most) => (await who('POST', `/leagues/${id}/limit`, { most })).status;
  assert.deepEqual([await limit(tobi, 50), await limit(ada, 2), await limit(ada, 101)], [403, 400, 400], 'only the creator, and never fewer than are in');
  assert.equal(await limit(ada, 4), 200);
  assert.ok(await listed());
  assert.equal((await bola('POST', '/join', { code })).status, 200);
  assert.equal((await ada('GET', '/leagues/' + id)).data.most, 4);

  const [old] = (await ada('GET', '/leagues')).data.filter((l) => l.id === id);
  assert.deepEqual([old.members, old.most], [4, 4]);
  assert.equal(await limit(ada, 5), 200);
  const zainab = web.player();
  await zainab('POST', '/signup', { username: 'Zainab', key: 'e'.repeat(64) });
  const seen = async () => (await zainab('GET', '/explore')).data.some((l) => l.code === code);
  web.forward(Math.min(...matches.map((m) => m.kickoff)) - LOCK - Date.UTC(2027, 0, 1) - 1);
  assert.equal(await seen(), true, 'listed until 30 minutes before');
  web.forward(1);
  assert.deepEqual([await seen(), (await zainab('POST', '/join', { code })).status], [false, 400], 'then off Discover, even with a place left');
  assert.equal(await limit(ada, 10), 400, 'too late');
  for (const m of matches) await web.db.run("UPDATE matches SET status = 'FINISHED', home_score = 1, away_score = 0 WHERE id = ?", m.id);
  const next = (await ada('GET', '/matches')).data.slice(0, 1).map((m) => m.id);
  const again = (most) => ada('POST', '/leagues', { name: 'Round 2', rematch: id, matches: next, most });
  assert.deepEqual([(await again(3)).status, (await again(4)).status], [400, 200], 'the same players must fit');
});

test('phones keep every file the site needs, each with its newest fingerprint', async () => {
  const { fingerprint } = await import('../scripts/stamp.js');
  const { readFile, readdir } = await import('node:fs/promises');
  const read = (name) => readFile(new URL('../public/' + name, import.meta.url), 'utf8');
  const kept = Object.fromEntries([...(await read('sw.js')).matchAll(/'(\/[^']*)': '([0-9a-f]*)'/g)].map((m) => [m[1], m[2]]));
  for (const [path, print] of Object.entries(kept)) assert.equal(print, fingerprint(path === '/' ? 'index.html' : path.slice(1)), `${path} changed: run npm test again`);
  // The dashboard (owner.js) needs the internet anyway, so players never download it. So does the short link (national.js).
  // Forgetting a file here would leave the site half-open without internet.
  const needed = (await readdir(new URL('../public/', import.meta.url))).filter((f) => /\.(js|css|svg)$/.test(f) && !['sw.js', 'owner.js', 'national.js'].includes(f)).map((f) => '/' + f);
  assert.deepEqual(needed.filter((f) => !kept[f]), []);
  assert.match(await read('app.js'), /navigator\.serviceWorker\.register\('\/sw\.js'\)/);
});

test('the National League picks big matches, spread over the competitions', () => {
  const m = (id, competition, home, away, kickoff = 1) => ({ id, competition, home, away, kickoff });
  const many = ['Premier League', 'La Liga', 'Serie A', 'Bundesliga', 'Ligue 1'].flatMap((c) => [1, 2, 3, 4].map((n) => m(c + n, c, 'x', 'y', n)));
  const count = (list) => list.reduce((n, x) => ({ ...n, [x.competition]: (n[x.competition] ?? 0) + 1 }), {});
  assert.deepEqual(count(choose(many)), { 'Premier League': 3, 'La Liga': 2, 'Serie A': 2, Bundesliga: 2, 'Ligue 1': 1 });
  const top = choose([...many, m('big', 'Premier League', 'Chelsea', 'Arsenal', 9), m('one', 'Premier League', 'Everton', 'Liverpool', 9)]);
  assert.deepEqual(top.slice(0, 2).map((x) => x.id), ['big', 'one']);
  // A winter break in Germany: the free places go to other matches, and never to a competition that isn't on the lists.
  const without = choose([...many.filter((x) => x.competition !== 'Bundesliga'), m('w', 'World Cup', 'a', 'b')]);
  assert.deepEqual([without.length, without.some((x) => x.id === 'w')], [10, false]);
  assert.equal(choose(many.slice(0, 3)).length, 3);
  const day = (d) => Date.UTC(2027, 0, d);
  assert.deepEqual([fridayOf(day(1)), fridayOf(day(5) - 1), fridayOf(day(5)), fridayOf(day(8))], [day(1), day(1), day(8), day(8)], 'a new weekend begins on Tuesday');
});

test('the National League: secret scores, best 3 of 4 weekends, and trophies at the end', async () => {
  const web = site(), H = 3_600_000, D = 24 * H, first = Date.UTC(2027, 0, 1);
  const names = Array.from({ length: 11 }, (_, i) => 'Player' + i), all = names.map(() => web.player());
  for (const [i, p] of all.entries()) await p('POST', '/signup', { username: names[i], key: 'a'.repeat(64) });
  const [ada, tobi, kemi] = all, guest = web.player();
  await web.db.run('DELETE FROM matches');
  assert.deepEqual([(await guest('GET', '/national')).data.ready, (await guest('GET', '/national')).data.matches], [false, []]);
  const kick = (w, i) => first + w * 7 * D + D + (12 + i % 3) * H; // Saturday afternoon
  for (let w = 0; w < 5; w++) for (let i = 0; i < 6; i++) {
    await web.db.run(`INSERT INTO matches VALUES (?, 'Premier League', ?, ?, ?, 'TIMED', NULL, NULL, 0)`, `w${w}-${i}`, 'Home' + i, 'Away' + i, kick(w, i));
  }
  await web.db.run(`INSERT INTO matches VALUES ('no-time', 'Premier League', 'Chelsea', 'Arsenal', ?, 'SCHEDULED', NULL, NULL, 0)`, kick(0, 0));
  let now = first;
  const at = (time) => { web.forward(time - now); now = time; };
  const see = async (who = ada) => (await who('GET', '/national')).data;
  const pick = (who, w, home, away, some = [0, 1, 2, 3, 4, 5]) => who('POST', '/national', { predictions: some.map((i) => ({ match: `w${w}-${i}`, home, away })) });
  await runNational(web.db, now);
  await runNational(web.db, now);
  let page = await see();
  assert.deepEqual([page.season, page.week, page.ready, page.matches.length, page.players], [1, 1, true, 6, 0], 'only matches with a confirmed time');

  assert.equal((await pick(guest, 0, 1, 0)).status, 401);
  assert.equal((await pick(ada, 0, 99, 0)).status, 400);
  assert.deepEqual(saves(await pick(ada, 1, 1, 0)), { saved: 0, refused: 6 }, 'next weekend is not open yet');
  assert.deepEqual(saves(await pick(ada, 0, 2, 0)), { saved: 6, refused: 0 });
  await pick(tobi, 0, 3, 1);
  await pick(kemi, 0, 0, 2, [0, 1]);
  // Nobody gets anyone else's scores, or how many said what, before kick-off.
  const secret = await see(tobi);
  assert.equal(secret.players, 3);
  assert.ok(secret.matches.every((m) => m.mine.home === 3 && !m.others.length && m.crowd === null));
  assert.ok((await see(guest)).matches.every((m) => m.mine === null && m.crowd === null));

  // The same times as in friends' leagues: changes until 30 minutes before, first scores until kick-off.
  at(kick(0, 0) - 10 * 60_000);
  assert.equal((await pick(ada, 0, 5, 5, [0])).data.saved, 0);
  assert.equal((await pick(all[3], 0, 1, 0, [0])).data.saved, 1);
  at(kick(0, 0) + 1);
  assert.equal((await pick(all[4], 0, 1, 0, [0])).data.saved, 0);
  await runNational(web.db, now);
  assert.deepEqual((await see()).matches.find((m) => m.id === 'w0-0').crowd, [3, 0, 1], 'shown once it has started');

  const finish = (w, home, away) => web.db.run(`UPDATE matches SET status = 'FINISHED', home_score = ?, away_score = ? WHERE id LIKE ?`, home, away, `w${w}-%`);
  await web.db.run(`UPDATE matches SET status = 'IN_PLAY', home_score = 2, away_score = 0 WHERE id = 'w0-0'`);
  await runNational(web.db, now);
  let live = await see();
  assert.deepEqual([live.live, live.weekend.list.map((p) => [p.username, p.points, p.moved])[0]], [true, ['Player0', 5, null]], 'the table moves live');
  await web.db.run(`UPDATE matches SET status = 'SUSPENDED' WHERE id = 'w0-0'`);
  await runNational(web.db, now);
  assert.equal((await see()).weekend.list.reduce((n, p) => n + p.points, 0), 0, 'a match that is stopped gives its points back');
  await finish(0, 1, 0);
  await runNational(web.db, now);
  await finish(0, 2, 0); // the result is corrected
  await runNational(web.db, now);
  page = await see();
  assert.deepEqual(page.weekend.list.map((p) => [p.position, p.username, p.points]), [[1, 'Player0', 30], [2, 'Player1', 18], [3, 'Player3', 1], [4, 'Player2', 0]]);
  assert.deepEqual([page.weekend.you, page.matches[0].mine.points], [{ position: 1, spot: 1, players: 4, points: 30, exact: 6, difference: 0, winner: 0, off: 0, played: 1, moved: null }, 5]);
  assert.deepEqual((await see(kemi)).weekend.you.position, 4);
  // Two people equal on everything: different numbers in the list and on their own strip, the same place.
  const { id: twin } = await web.db.get("SELECT id FROM users WHERE username = 'Player1'"), before = await web.db.get('SELECT * FROM national_scores WHERE user_id = ? AND period = ?', twin, `week:${page.friday}`);
  await web.db.run('UPDATE national_scores SET points = 30, exact = 6, difference = 0, winner = 0, off = 0 WHERE user_id = ? AND period = ?', twin, before.period);
  await web.db.run('DELETE FROM national_tables'); // changed by hand, so the kept table is made again
  const tied = (await see()).weekend;
  assert.deepEqual(tied.list.map((p) => [p.spot, p.position, p.username]), [[1, 1, 'Player0'], [2, 1, 'Player1'], [3, 3, 'Player3'], [4, 4, 'Player2']]);
  const { standing } = await import('../src/national.js');
  assert.deepEqual((({ position, spot }) => [position, spot])(await standing(web.db, before.period, twin)), [1, 2]);
  await web.db.run('UPDATE national_scores SET points = ?, exact = ?, difference = ?, winner = ?, off = ? WHERE user_id = ? AND period = ?', before.points, before.exact, before.difference, before.winner, before.off, twin, before.period);
  await web.db.run('DELETE FROM national_tables');

  // Three more weekends. Player1 misses none, and their worst one is left out. A match moved to another week doesn't count.
  for (const [w, mine, theirs] of [[1, [0, 0], [2, 0]], [2, [2, 0], [2, 0]], [3, [2, 0], [0, 3]]]) {
    at(first + w * 7 * D - 2 * D);
    await runNational(web.db, now);
    assert.equal((await see()).ready, false, 'with fewer than 10 matches it waits for more, until the day before');
    at(first + w * 7 * D - D);
    await runNational(web.db, now);
    assert.equal((await see()).week, w + 1);
    if (w !== 1) await pick(ada, w, ...mine);
    await pick(tobi, w, ...theirs);
    if (w === 2) for (const p of all.slice(4)) await pick(p, w, 5, 0);
    if (w === 3) await web.db.run("UPDATE matches SET kickoff = kickoff + ? WHERE id = 'w3-0'", 5 * D);
    at(kick(w, 2) + 2 * H);
    await finish(w, 2, 0);
    await runNational(web.db, now);
    if (w === 1) assert.deepEqual((await see()).all.list.slice(0, 2).map((p) => [p.username, p.points, p.moved]), [['Player1', 48, 1], ['Player0', 30, -1]], 'the arrows compare with the last weekend');
  }
  page = await see(tobi);
  assert.deepEqual(page.all.list.slice(0, 2).map((p) => [p.username, p.points]), [['Player0', 85], ['Player1', 78]], '30+30+25, and 30+30+18 with the 0 left out');
  assert.equal(page.all.you.played, 4);
  assert.equal((await web.db.get('SELECT COUNT(*) n FROM trophies')).n, 0, 'the season is not over');

  at(first + 3 * 7 * D + 5 * D);
  await runNational(web.db, now);
  await runNational(web.db, now);
  const profile = (await ada('GET', '/players/Player0')).data;
  assert.deepEqual([profile.first, profile.best, profile.trophies[0].kind, profile.trophies[0].name, profile.trophies[0].players, profile.trophies[0].points],
    [1, { season: 1, position: 1, players: 11 }, 'national', 'Season 1', 11, 85]);
  assert.deepEqual([profile.career.matches, profile.career.weekends], [18, 3]);
  at(first + 4 * 7 * D - D);
  await runNational(web.db, now);
  assert.equal((await see()).season, 2, 'the next season has begun');
  const { last } = await see();
  assert.deepEqual([last.season, last.players, last.table[0].username, last.table[0].points, last.table[0].you], [1, 11, 'Player0', 85, true], 'the champion to celebrate');
  assert.deepEqual((await see()).all.list, []);

  // Someone who deletes their account leaves the public list.
  await tobi('POST', '/delete-account', { key: 'a'.repeat(64) });
  assert.equal((await web.db.get("SELECT COUNT(*) n FROM national_scores p JOIN users u ON u.id = p.user_id WHERE u.username LIKE 'deleted-%'")).n, 0);
});

test('levels grow with experience, and playing alone earns nothing', async () => {
  assert.deepEqual([0, 10, 29, 30, 550, 3250, 12750, 28500, 49500, 10 ** 7].map((n) => { const l = levelOf(n); return `${l.level} ${l.title}`; }),
    ['1 Rookie', '2 Rookie', '2 Rookie', '3 Rookie', '11 Regular', '26 Veteran', '51 All-Star', '76 Legend', '100 Legend', '100 Legend']);
  assert.deepEqual([levelOf(20).left, levelOf(20).done], [10, 0.5]);
  const { db, ada, tobi, matches, id, code } = await twoPlayers();
  await ada('POST', `/leagues/${id}/predictions`, { predictions: [{ match: matches[0].id, home: 1, away: 0 }] });
  const level = async () => (await ada('GET', '/players/Ada')).data.career.level;
  await db.run("UPDATE matches SET status = 'FINISHED', home_score = 1, away_score = 0 WHERE id = ?", matches[0].id);
  assert.equal(await level(), 1, 'alone in the league');
  await db.run("UPDATE matches SET status = 'TIMED', home_score = NULL, away_score = NULL WHERE id = ?", matches[0].id);
  await tobi('POST', '/join', { code });
  await db.run("UPDATE matches SET status = 'FINISHED', home_score = 1, away_score = 0 WHERE id = ?", matches[0].id);
  assert.equal(await level(), 2);
});

test('the dashboard has its own login, and the owner makes logins for admins', async () => {
  const web = site({ siteOwner: 'boss', deskLogin: true }), key = 'a'.repeat(64), given = 'b'.repeat(64), own = 'c'.repeat(64);
  const boss = web.player(), rude = web.player(), help = web.player();
  await boss('POST', '/signup', { username: 'Boss', key });
  await rude('POST', '/signup', { username: 'Rude', key });
  const closed = ['/insights', '/reports', '/admins', '/all-leagues'];
  for (const path of closed) assert.equal((await boss('GET', path)).status, 401, `${path} needs the dashboard login, even for the owner`);
  assert.equal((await rude('POST', '/desk', { username: 'Rude', key })).status, 403, 'a player cannot open it');
  assert.equal((await rude('POST', '/desk', { username: 'Boss', key: own })).status, 401, 'nor with a wrong password');
  assert.equal((await boss('POST', '/desk', { username: 'Boss', key })).status, 200);
  for (const path of closed) assert.equal((await boss('GET', path)).status, 200, path);

  // They sign up like everyone else first, and then the owner assigns them.
  const make = { username: 'Helper', on: true, key: given, numbers: false };
  assert.match((await boss('POST', '/admins', make)).data.error, /sign up on Comeboard first/);
  await help('POST', '/signup', { username: 'Helper', key });
  assert.equal((await help('GET', '/me')).data.role, null, 'no dashboard button for a player');
  assert.equal((await rude('POST', '/admins', make)).status, 401);
  assert.equal((await rude('GET', '/admins?find=Helper')).status, 401);
  assert.equal((await boss('GET', '/admins?find=Help')).data, null, 'only the whole name finds someone');
  const found = (await boss('GET', '/admins?find=helper')).data;
  assert.deepEqual([found.username, found.role, found.locked, 'password' in found], ['Helper', null, false, false]);
  assert.equal((await boss('POST', '/admins', { ...make, key: undefined })).status, 400, 'an admin always gets a password');
  assert.equal((await boss('POST', '/admins', make)).status, 200);
  assert.equal((await help('GET', '/me')).data.role, 'admin', 'now they see the button');
  assert.equal((await rude('GET', '/me')).data.role, null, 'and nobody else does');

  // Two passwords: one to play, one for the dashboard. Neither opens the other.
  assert.equal((await help('GET', '/reports')).status, 401, 'being logged in as a player is not enough');
  assert.equal((await help('POST', '/desk', { username: 'Helper', key })).status, 401, 'their player password does not open the dashboard');
  assert.equal((await web.player()('POST', '/login', { username: 'Helper', key: given })).status, 401, 'and the admin password does not open their account');
  assert.equal((await help('POST', '/desk', { username: 'helper', key: given })).status, 200);
  assert.deepEqual((await help('GET', '/desk')).data, { username: 'Helper', role: 'admin', numbers: false, reports: 0 });
  assert.equal((await help('GET', '/reports')).status, 200);
  assert.equal((await help('GET', '/insights')).status, 404, 'no numbers unless the owner says so');
  for (const [method, path, body] of [['GET', '/admins'], ['GET', '/all-leagues'], ['POST', '/admins', { ...make, username: 'Rude' }], ['POST', '/admins', { username: 'Helper', on: true, numbers: true }]]) {
    assert.equal((await help(method, path, body)).status, 404, `an admin cannot ${method} ${path}`);
  }
  await boss('POST', '/admins', { username: 'Helper', on: true, numbers: true });
  const seen = (await help('GET', '/insights')).data;
  assert.equal(seen.funnel.accounts, 3);
  assert.ok(!JSON.stringify(seen).includes('@') && !/password/.test(Object.keys(seen.people[0]).join()));

  // They forgot it, so the owner gives them another. What they can see stays the same, and so does their own password.
  await boss('POST', '/admins', { username: 'Helper', on: true, key: own });
  assert.equal((await help('GET', '/reports')).status, 401, 'a new password logs them out of the dashboard');
  assert.equal((await help('GET', '/me')).data.username, 'Helper', 'but not out of their games');
  assert.equal((await help('POST', '/desk', { username: 'Helper', key: given })).status, 401, 'the old one is gone');
  assert.equal((await help('POST', '/desk', { username: 'Helper', key: own })).status, 200);
  assert.equal((await help('GET', '/insights')).status, 200);
  assert.equal((await web.player()('POST', '/login', { username: 'Helper', key })).status, 200);

  await boss('POST', '/admins', { username: 'Helper', on: false });
  assert.equal((await help('GET', '/desk')).data.role, null, 'removed at once');
  assert.equal((await help('GET', '/me')).data.role, null, 'the button goes away');
  assert.equal((await help('POST', '/desk', { username: 'Helper', key: own })).status, 401);
  assert.equal((await web.player()('POST', '/login', { username: 'Helper', key })).status, 200, 'still a player');
  for (let i = 0; i < 2; i++) await boss('POST', '/admins', make);
  for (let i = 0; i < 10; i++) await rude('POST', '/desk', { username: 'Helper', key: own });
  assert.equal((await rude('POST', '/desk', { username: 'Helper', key: given })).status, 429, 'guessing is slowed down');
  assert.equal((await web.player()('POST', '/login', { username: 'Helper', key })).status, 200, 'without stopping them from playing');
  web.forward(13 * 3_600_000);
  assert.equal((await boss('GET', '/insights')).status, 401, 'it asks for the password again after 12 hours');
  await boss('POST', '/desk', { username: 'Boss', key });
  await boss('POST', '/desk', { leave: true });
  assert.equal((await boss('GET', '/insights')).status, 401);
});

test('visits are counted as totals only, and the advice comes from the numbers', async () => {
  const web = site({ siteOwner: 'boss' }), key = 'a'.repeat(64), boss = web.player(), guest = web.player();
  await boss('POST', '/signup', { username: 'Boss', key });
  const start = { start: true, who: 'new', from: 'whatsapp', device: 'phone', page: 'front' };
  await guest('POST', '/visit', start);
  await guest('POST', '/visit', { page: 'explore' });
  await guest('POST', '/visit', { ...start, who: undefined, from: '<script>', device: 'x', page: 'Ada was here' });
  await boss('POST', '/visit', start); // people who run the site don't count
  const rows = await web.db.all('SELECT kind, name, count FROM traffic ORDER BY kind, name');
  assert.deepEqual(rows.map((r) => `${r.kind}:${r.name}=${r.count}`), ['device:computer=1', 'device:phone=1', 'from:other=1', 'from:whatsapp=1', 'hour:1=2', 'page:explore=1', 'page:front=1', 'people:new=1', 'visits:all=2']);
  assert.deepEqual((await web.db.all('PRAGMA table_info(traffic)')).map((c) => c.name), ['day', 'kind', 'name', 'count'], 'nothing about who');
  for (let i = 0; i < 40; i++) await guest('POST', '/visit', { page: 'play' });
  assert.ok((await web.db.get("SELECT count FROM traffic WHERE name = 'play'")).count < 30, 'nobody can pump the numbers up quickly');

  const { data } = await boss('GET', '/insights?days=7');
  assert.equal(data.daily.length, 7);
  assert.deepEqual([data.totals.visitors, data.totals.accounts], [[1, null], [1, 0]]);
  assert.equal(data.daily.at(-1).visitors, 1);
  assert.ok(data.advice.some((a) => a.title === 'Visitor numbers are still new'));
  assert.equal((await boss('GET', '/insights?days=9999')).data.days, 28);
  assert.equal((await guest('GET', '/insights')).status, 404);
});

test('a save never replaces a newer score from another tab, and a lost answer is not called a failure', async () => {
  const { db, ada, matches, id, forward } = await twoPlayers();
  for (const [at, held] of [[`/leagues/${id}/predictions`, 'predictions'], ['/national', 'national_picks']]) {
    if (held === 'national_picks') {
      await db.run('INSERT INTO national_rounds VALUES (?, 1, 1)', Date.UTC(2027, 0, 1));
      for (const m of matches) await db.run('INSERT INTO national_matches (match_id, friday) VALUES (?, ?)', m.id, Date.UTC(2027, 0, 1));
      await db.run('UPDATE matches SET kickoff = ? WHERE id = ?', Date.UTC(2027, 0, 2), matches[0].id);
    }
    const match = matches[0].id, save = async (home, away, was) => (await ada('POST', at, { predictions: [{ match, home, away, ...(was !== undefined && { was: was && { home: was[0], away: was[1] } }) }] })).data;
    const now = async () => { const p = await db.get(`SELECT home, away FROM ${held} WHERE match_id = ?`, match); return [p.home, p.away]; };
    assert.equal((await save(3, 1, null)).saved, 1);
    assert.equal((await save(2, 2, [3, 1])).saved, 1, 'the other tab changes it');
    assert.deepEqual(await save(1, 0, [3, 1]), { saved: 0, refused: 1, matches: [], held: [{ match, home: 2, away: 2 }] }, 'the first tab still thinks it is 3-1');
    assert.deepEqual(await now(), [2, 2], 'the newer one is kept');
    assert.equal((await save(1, 0, null)).saved, 0, 'nor by a tab that thinks there is none');
    assert.equal((await save(1, 0, [2, 2])).saved, 1, 'it can be replaced by someone who has seen it');
    assert.equal((await save(1, 0, [2, 2])).saved, 1, 'sending the same again is fine');
    assert.equal((await save(4, 4)).saved, 1, 'a page from before this rule still saves');
    assert.equal((await ada('POST', at, { predictions: [{ match, home: 1, away: 1, was: 'x' }] })).status, 400);
    // The save arrived but its answer was lost, and by now the 30 minutes have begun. The page is told what really counts.
    const { kickoff } = await db.get('SELECT kickoff FROM matches WHERE id = ?', match);
    await db.run('UPDATE matches SET kickoff = ? WHERE id = ?', Date.UTC(2027, 0, 1) + 30 * 60_000, match);
    assert.deepEqual((await save(4, 4, [1, 0])).held, [{ match, home: 4, away: 4 }]);
    await db.run('UPDATE matches SET kickoff = ? WHERE id = ?', kickoff, match);
  }
});

test('the 30 minutes end exactly on time, and one match closing leaves the others open', async () => {
  const { ada, tobi, matches, id, code, forward } = await twoPlayers();
  const save = async (i, home) => (await ada('POST', `/leagues/${id}/predictions`, { predictions: [{ match: matches[i].id, home, away: 0 }] })).data.saved;
  await save(0, 1);
  const start = Date.UTC(2027, 0, 1), stop = matches[0].kickoff - 30 * 60_000;
  forward(stop - 1 - start);
  assert.equal(await save(0, 2), 1, 'a moment before');
  assert.equal((await tobi('GET', '/invite/' + code)).data.closed, null);
  forward(1);
  assert.equal(await save(0, 3), 0, 'exactly then');
  assert.equal((await tobi('POST', '/join', { code })).status, 400, 'joining ends at the same moment');
  assert.equal(matches[1].kickoff > matches[0].kickoff || matches[2].kickoff > matches[0].kickoff, true);
  const later = matches.findIndex((m) => m.kickoff > matches[0].kickoff);
  assert.equal(await save(later, 2), 1, 'a later match is still open');
  const [league] = (await ada('GET', '/leagues')).data;
  assert.deepEqual([league.todo, league.saved], [1, 2]);
  assert.equal(league.missing.home, matches.find((m, i) => i && i !== later).home, 'Home names the match that is left');
});

test('the nine scoring examples from the handoff, in the rules, the league page and the database', async () => {
  const { examples } = JSON.parse(readFileSync(new URL('./scoring-cases.json', import.meta.url)));
  assert.equal(examples.length, 9);
  for (const c of examples) {
    const web = site(), ask = { Ada: web.player(), Tobi: web.player() };
    for (const n of ['Ada', 'Tobi']) await ask[n]('POST', '/signup', { username: n, key: 'a'.repeat(64) });
    await ask.Ada('GET', '/matches');
    const first = Date.UTC(2027, 0, 2), ids = c.finalScores.map((_, i) => `case${i}`);
    for (const [i, id] of ids.entries()) await web.db.run(`INSERT INTO matches VALUES (?, 'Premier League', ?, ?, ?, 'TIMED', NULL, NULL, 1)`, id, 'H' + i, 'A' + i, first + i * 60_000);
    const { id } = (await ask.Ada('POST', '/leagues', { name: 'Case', matches: ids })).data;
    await ask.Tobi('POST', '/join', { code: (await ask.Ada('GET', '/leagues/' + id)).data.code });
    for (const n of ['Ada', 'Tobi']) await ask[n]('POST', `/leagues/${id}/predictions`, { predictions: c[n].flatMap((p, i) => (p ? [{ match: ids[i], home: p[0], away: p[1] }] : [])) });
    for (const [i, [home, away]] of c.finalScores.entries()) await web.db.run("UPDATE matches SET status = 'FINISHED', home_score = ?, away_score = ? WHERE id = ?", home, away, ids[i]);
    web.forward(3 * 86_400_000);
    const { table } = (await ask.Ada('GET', '/leagues/' + id)).data, of = (n) => table.find((p) => p.username === n);
    for (const n of ['Ada', 'Tobi']) {
      const p = of(n);
      assert.deepEqual([p.points, p.exact, p.difference, p.winner, p.off], c.expectedTotals[n], `${c.name}: ${n}`);
      assert.equal(p.points, 5 * p.exact + 3 * p.difference + p.winner);
    }
    const top = table.filter((p) => p.position === 1).map((p) => p.username);
    assert.deepEqual(top, c.expectedFirst === 'tie' ? ['Ada', 'Tobi'] : [c.expectedFirst], c.name);
    const past = (await ask.Ada('GET', '/history')).data[0];
    assert.deepEqual([past.level, past.winners.map((w) => w.username).includes(top[0])], [top.length, true], `My Record agrees: ${c.name}`);
  }
});

test('equal weekends: the three with the strongest full ranking count, whatever order they came in', async () => {
  const { seasonExample: s } = JSON.parse(readFileSync(new URL('./scoring-cases.json', import.meta.url))), web = site(), D = 86_400_000, first = Date.UTC(2027, 0, 1);
  const orders = (list) => (list.length < 2 ? [list] : list.flatMap((x, i) => orders(list.toSpliced(i, 1)).map((rest) => [x, ...rest]))), all = orders([0, 1, 2, 3]);
  assert.equal(all.length, 24);
  for (let w = 0; w < 4; w++) {
    await web.db.run('INSERT INTO national_rounds VALUES (?, 1, ?)', first + w * 7 * D, w + 1);
    for (const [i, [home, away]] of s.resultsPerWeekend.entries()) {
      await web.db.run(`INSERT INTO matches VALUES (?, 'Premier League', 'H', 'A', ?, 'FINISHED', ?, ?, 0)`, `s${w}-${i}`, first + w * 7 * D + D, home, away);
      await web.db.run('INSERT INTO national_matches (match_id, friday) VALUES (?, ?)', `s${w}-${i}`, first + w * 7 * D);
    }
  }
  const players = [];
  for (const [n, order] of all.entries()) {
    const who = web.player();
    await who('POST', '/signup', { username: `Order${n}`, key: 'a'.repeat(64) });
    const { id } = await web.db.get('SELECT id FROM users WHERE username = ?', `Order${n}`);
    for (const [w, which] of order.entries()) for (const [i, [home, away]] of s.picksByWeekend[which].entries()) await web.db.run('INSERT INTO national_picks VALUES (?, ?, ?, ?, ?)', id, `s${w}-${i}`, home, away, first);
    players.push([who, order]);
  }
  const end = first + 2 * D; // weekends are counted again for two weeks
  web.forward(end - first);
  for (let i = 0; i < 5; i++) await runNational(web.db, end);
  for (const [who, order] of players) {
    const { all: season, weeks } = (await who('GET', '/national')).data, y = season.you;
    assert.deepEqual([y.points, y.exact, y.difference, y.winner, y.off, y.position], [...s.expectedSeason, 1], order.join());
    assert.deepEqual(weeks.map((w) => [w.points, w.exact, w.difference, w.winner, w.off]), order.map((n) => s.totals[n]));
    assert.deepEqual(weeks.filter((w) => w.counts).map((w) => order[w.week - 1]).sort(), s.expectedKept.map((n) => n - 1), 'the one left out is the same');
  }
});

test('two people tapping Join for the last place: one gets it, and nobody joins twice', async () => {
  const { ada, tobi, matches, ...web } = await twoPlayers();
  const kemi = web.player();
  await kemi('POST', '/signup', { username: 'Kemi', key: 'c'.repeat(64) });
  const { id } = (await ada('POST', '/leagues', { name: 'Last place', matches: matches.map((m) => m.id), most: 2 })).data, { code } = (await ada('GET', '/leagues/' + id)).data;
  const answers = await Promise.all([tobi, kemi, tobi, kemi].map((who) => who('POST', '/join', { code })));
  assert.equal((await web.db.get('SELECT COUNT(*) n FROM members WHERE league_id = ?', id)).n, 2);
  const inIt = (await web.db.get("SELECT username FROM members JOIN users ON users.id = user_id WHERE league_id = ? AND username != 'Ada'", id)).username;
  const lost = inIt === 'Tobi' ? [answers[1], answers[3]] : [answers[0], answers[2]];
  assert.ok(lost.every((a) => a.status === 400 && /full/.test(a.data.error)), 'the other one is told why');
});

test('moved, postponed, cancelled and corrected matches give the right points everywhere, once', async () => {
  const { ada, tobi, matches, id, code, db, forward, ...web } = await twoPlayers();
  const kemi = web.player();
  await kemi('POST', '/signup', { username: 'Kemi', key: 'c'.repeat(64) });
  for (const who of [tobi, kemi]) assert.equal((await who('POST', '/join', { code })).status, 200);
  const pick = (who, list) => who('POST', `/leagues/${id}/predictions`, { predictions: list.map(([i, home, away]) => ({ match: matches[i].id, home, away })) });
  await pick(ada, [[0, 2, 0], [1, 1, 0], [2, 1, 1]]);
  await pick(tobi, [[0, 1, 0], [1, 1, 0]]); // no third match
  await pick(kemi, [[0, 0, 1], [1, 1, 0], [2, 0, 0]]);
  const row = async (name) => (await ada('GET', '/leagues/' + id)).data.table.find((p) => p.username === name);
  const set = (i, values) => db.run(`UPDATE matches SET ${Object.keys(values).map((k) => k + ' = ?').join(', ')} WHERE id = ?`, ...Object.values(values), matches[i].id);
  const Dy = 24 * 3600_000;

  // Moved a week later: the deadline moves with it, and the saved score stays and can be changed again.
  await set(2, { kickoff: matches[2].kickoff + 7 * Dy });
  forward(matches[2].kickoff - Date.UTC(2027, 0, 1) + 60_000);
  assert.equal((await pick(ada, [[2, 3, 3]])).data.saved, 1);
  // Postponed: nobody has missed it, and nobody has points from it.
  await set(0, { status: 'FINISHED', home_score: 2, away_score: 0 });
  await set(1, { status: 'POSTPONED' });
  assert.deepEqual([(await row('Ada')).points, (await row('Tobi')).points, (await row('Tobi')).off, (await row('Kemi')).off], [5, 1, 1, 3]);
  // Cancelled for good: no points and no goals off for anyone.
  await set(1, { status: 'CANCELLED' });
  assert.deepEqual([(await row('Ada')).points, (await row('Tobi')).off], [5, 1]);
  assert.equal((await ada('GET', '/leagues/' + id)).data.over, false, 'one match is still to come');
  // The last one ends, then the result is corrected. Counting it again changes nothing twice.
  await set(2, { status: 'FINISHED', home_score: 1, away_score: 1 });
  const all = async () => ({ table: (await ada('GET', '/leagues/' + id)).data.table.map((p) => [p.username, p.points, p.off]), profile: (await ada('GET', '/players/Ada')).data, history: (await ada('GET', '/leagues')).data.find((l) => l.id === id) });
  const first = await all(), again = await all();
  assert.deepEqual(first, again, 'looking twice gives the same');
  assert.deepEqual(first.table, [['Ada', 8, 4], ['Kemi', 3, 5], ['Tobi', 1, 11]]);
  assert.deepEqual([first.profile.career.matches, first.profile.career.exact], [2, 1], 'the cancelled match is not experience');
  await set(2, { home_score: 3, away_score: 3 });
  await giveTrophies(db, matches[2].kickoff + 8 * Dy);
  await giveTrophies(db, matches[2].kickoff + 8 * Dy);
  const fixed = await all();
  assert.deepEqual(fixed.table, [['Ada', 10, 0], ['Kemi', 3, 9], ['Tobi', 1, 11]]);
  assert.deepEqual([fixed.profile.career.matches, fixed.profile.career.exact, fixed.profile.first], [2, 2, 1]);
});

test('a league where every match is cancelled has no champion and gives no trophy', async () => {
  const { ada, tobi, id, code, db, ...web } = await twoPlayers();
  const kemi = web.player();
  await kemi('POST', '/signup', { username: 'Kemi', key: 'c'.repeat(64) });
  for (const who of [tobi, kemi]) assert.equal((await who('POST', '/join', { code })).status, 200);
  const { matches } = (await ada('GET', '/leagues/' + id)).data;
  for (const who of [ada, tobi, kemi]) await who('POST', `/leagues/${id}/predictions`, { predictions: matches.map((m) => ({ match: m.id, home: 1, away: 0 })) });
  await db.run("UPDATE matches SET status = 'CANCELLED'");
  assert.equal((await ada('GET', '/leagues/' + id)).data.over, true);
  await giveTrophies(db, Math.max(...matches.map((m) => m.kickoff)) + 3600_000);
  assert.equal((await db.get('SELECT COUNT(*) n FROM settled_leagues')).n, 1, 'it was looked at');
  assert.equal((await db.get('SELECT COUNT(*) n FROM trophies')).n, 0);
});

test('a late result is asked about again, and the newest answer wins', async () => {
  const { ada, db, ...web } = site(), player = web.player();
  await player('POST', '/signup', { username: 'Ada', key: 'a'.repeat(64) });
  const kickoff = Date.UTC(2027, 0, 1, 20), M = 60_000, started = kickoff + 20 * M, late = kickoff + 300 * M;
  const answer = (status, home, away, lastUpdated) => ({ id: 9, competition: { code: 'PL' }, homeTeam: { shortName: 'Leeds' }, awayTeam: { shortName: 'Everton' }, utcDate: new Date(kickoff).toISOString(), status, score: { fullTime: { home, away } }, lastUpdated });
  const old = answer('TIMED', null, null, '2027-01-01T00:20:00Z'), playing = answer('IN_PLAY', 1, 0, '2027-01-01T20:15:00Z'), done = answer('FINISHED', 3, 1, '2027-01-02T00:20:00Z');
  await syncMatches(db, 'key', kickoff - 60 * M, async () => Response.json({ matches: [old] }));
  await db.run("INSERT INTO leagues (id, name, code, owner_id, created) VALUES (5, 'Sammy', 'SAMMY1', 1, 1)");
  await db.run("INSERT INTO league_matches (league_id, match_id) VALUES (5, 'fd-9')");
  const row = () => db.get("SELECT status, home_score h, away_score a FROM matches WHERE id = 'fd-9'").then((r) => ({ ...r }));
  const service = (second) => { const asked = []; return [asked, async (url) => { asked.push(url); if (asked.length === 1) return Response.json({ matches: [old] }); if (second instanceof Error) throw second; return Response.json({ matches: [second] }); }]; };

  let [asked, get] = service(playing);
  await syncMatches(db, 'key', kickoff + 5 * M, get);
  assert.equal(asked.length, 1, 'a few minutes is not late');
  [asked, get] = service(playing);
  await syncMatches(db, 'key', started, get);
  assert.deepEqual([asked.length, await row()], [2, { status: 'IN_PLAY', h: 1, a: 0 }]);
  [asked, get] = service(playing);
  await syncMatches(db, 'key', started + M, get);
  assert.deepEqual(await row(), { status: 'IN_PLAY', h: 1, a: 0 }, 'an old answer does not blank a live score');
  [asked, get] = service(new Error('offline'));
  await syncMatches(db, 'key', late, get);
  assert.equal(asked.length, 2, 'a second question that fails does no harm');
  for (const minute of [0, 1]) {
    await db.run("UPDATE matches SET status = 'TIMED', home_score = NULL, away_score = NULL");
    [asked, get] = service(done);
    await syncMatches(db, 'key', late + minute * M, get);
    assert.deepEqual(await row(), { status: 'FINISHED', h: 3, a: 1 });
    assert.match(asked[1], minute ? /dateFrom=2027-01-01&dateTo=2027-01-02/ : /ids=9$/, 'two different ways of asking');
  }
  [asked, get] = service(done);
  await syncMatches(db, 'key', late + 5 * M, get);
  assert.deepEqual([asked.length, (await row()).status], [1, 'FINISHED'], 'an old answer never undoes a result, and nothing more is asked');
  await tick(db, 'key', 5, late, async () => { throw new Error('service down'); });
  assert.match((await db.get("SELECT value FROM settings WHERE name = 'scores-problem'")).value, /service down/);
});

test('Home names the next pick that locks, from the real schedule', async () => {
  const { db, ada, matches, id, forward } = await twoPlayers(), M = 60_000, start = Date.UTC(2027, 0, 1);
  const time = [Date.UTC(2027, 0, 2, 12, 30), Date.UTC(2027, 0, 2, 15), Date.UTC(2027, 0, 3, 16, 30)];
  for (const [i, m] of matches.entries()) await db.run("UPDATE matches SET kickoff = ?, status = 'TIMED' WHERE id = ?", time[i], m.id);
  const locks = async () => (await ada('GET', '/leagues')).data[0].locks.map((m) => m.kickoff);
  const save = async (i, home) => (await ada('POST', `/leagues/${id}/predictions`, { predictions: [{ match: matches[i].id, home, away: 0 }] })).data.saved;
  let now = start;
  const to = (t) => { forward(t - now); now = t; };
  assert.deepEqual(await locks(), [], 'nothing saved, nothing to lock');
  for (const i of [0, 1, 2]) await save(i, 1);
  to(time[0] - 30 * M - 1);
  assert.deepEqual(await locks(), [time[0], time[1]], 'a moment before');
  to(time[0] - 30 * M);
  assert.deepEqual(await locks(), [time[1], time[2]], 'exactly then the next one takes over');
  assert.deepEqual([await save(0, 2), await save(1, 2), await save(2, 2)], [0, 1, 1], 'later picks stay open');
  await db.run('UPDATE matches SET kickoff = ? WHERE id = ?', time[2] + 60 * M, matches[1].id);
  assert.deepEqual(await locks(), [time[2], time[2] + 60 * M], 'a match that moved');
  to(time[2] + 60 * M);
  assert.deepEqual(await locks(), []);
});

test('looking at the National League never enters anyone; the first saved score does', async () => {
  const { db, ada } = await twoPlayers(), friday = Date.UTC(2027, 0, 1);
  await db.run('INSERT INTO national_rounds VALUES (?, 1, 1)', friday);
  for (const [id, kickoff] of [['n1', friday + 40 * 3_600_000], ['n2', friday + 41 * 3_600_000]]) {
    await db.run("INSERT INTO matches VALUES (?, 'Premier League', 'A', 'B', ?, 'TIMED', NULL, NULL, 0)", id, kickoff);
    await db.run('INSERT INTO national_matches (match_id, friday) VALUES (?, ?)', id, friday);
  }
  await ada('GET', '/national'); await ada('GET', '/national?full=1');
  await db.run("UPDATE matches SET status = 'FINISHED', home_score = 1, away_score = 0 WHERE id = 'n1'");
  await countPoints(db, friday + 42 * 3_600_000);
  const places = () => db.all("SELECT points, off FROM national_scores WHERE period LIKE 'week:%'").then((l) => l.map((p) => ({ ...p })));
  assert.deepEqual(await places(), [], 'no place, no missed matches');
  assert.equal((await ada('POST', '/national', { predictions: [{ match: 'n2', home: 1, away: 0 }] })).data.saved, 1);
  await db.run("UPDATE matches SET status = 'FINISHED', home_score = 1, away_score = 0 WHERE id = 'n2'");
  await countPoints(db, friday + 44 * 3_600_000);
  assert.deepEqual(await places(), [{ points: 5, off: 10 }], 'in from the first score, and the match before it was missed');
});

test('a winner’s trophy counts people who predicted, not people who joined', async () => {
  const { db, ada, tobi, matches, id, code, ...web } = await twoPlayers(), kemi = web.player();
  await kemi('POST', '/signup', { username: 'Kemi', key: 'd'.repeat(64) });
  for (const who of [tobi, kemi]) await who('POST', '/join', { code });
  for (const who of [ada, tobi]) await who('POST', `/leagues/${id}/predictions`, { predictions: matches.map((m) => ({ match: m.id, home: 1, away: 0 })) });
  await db.run("UPDATE matches SET status = 'FINISHED', home_score = 1, away_score = 0");
  await giveTrophies(db, Date.UTC(2027, 0, 8));
  assert.equal((await db.get('SELECT COUNT(*) n FROM trophies')).n, 0, 'three joined, but only two predicted');
});

test('comeboardng.com/national has its own words and picture, and opens the National League', () => {
  const read = (path) => readFileSync(new URL('../' + path, import.meta.url));
  const html = read('public/national.html').toString(), script = read('public/national.js').toString(), server = read('server.js').toString();
  assert.match(html, /og:title" content="[^"]*National League"/);
  const picture = /og:image" content="https:\/\/comeboardng\.com\/([^"]+)"/.exec(html)[1];
  const file = read('public/' + picture);
  assert.ok(file.length > 20_000 && file.length < 300_000); // WhatsApp leaves out pictures that are too heavy
  for (const path of ['/national', '/national.js', '/' + picture]) assert.ok(server.includes(`'${path}': [`), path);
  const opens = (search) => { let to; new Function('location', script)({ search, replace: (x) => { to = x; } }); return to; };
  assert.equal(opens(''), '/?from=national#/top');
  assert.equal(opens('?from=flyer'), '/?from=flyer#/top');
  assert.equal(opens('?from="><script>'), '/?from=national#/top');
});

test('the National League table is kept in one row, and always says what the scores say', async () => {
  const db = openDatabase(':memory:'), H = 3_600_000, F = Date.UTC(2027, 0, 1), { showNational, savePicks, removePick, FORGET_TABLES } = await import('../src/national.js');
  for (let u = 1; u <= 3; u++) await db.run('INSERT INTO users VALUES (?, ?, ?, 1)', u, 'P' + u, 'x');
  await db.run('INSERT INTO national_rounds VALUES (?, 1, 1)', F);
  for (const m of ['a', 'b']) {
    await db.run("INSERT INTO matches VALUES (?, 'Premier League', ?, ?, ?, 'TIMED', NULL, NULL, 0)", m, 'H' + m, 'A' + m, F + 40 * H);
    await db.run('INSERT INTO national_matches (match_id, friday) VALUES (?, ?)', m, F);
  }
  const look = (now) => showNational(db, 1, now, H / 2), say = (u, home, away, ...list) => savePicks(db, u, list.map((match) => ({ match, home, away })), F, H / 2);
  assert.equal((await look(F)).players, 0);
  await say(1, 1, 0, 'a', 'b'); await say(1, 2, 0, 'a'); await say(2, 0, 0, 'a'); await say(3, 1, 0, 'nothing');
  assert.equal((await look(F)).players, 2, 'each person once, and nobody whose score was refused');
  assert.equal(await removePick(db, 1, 'a', F, H / 2), true);
  assert.equal((await look(F)).players, 2, 'still has one left');
  await removePick(db, 1, 'b', F, H / 2);
  assert.equal((await look(F)).players, 1);
  await say(1, 2, 0, 'a');
  const goal = async (home, away) => { await db.run("UPDATE matches SET status = 'IN_PLAY', home_score = ?, away_score = ? WHERE id = 'a'", home, away); await countPoints(db, F + 41 * H); return (await look(F + 41 * H)).weekend.list.map((p) => [p.username, p.points]); };
  assert.deepEqual(await goal(0, 0), [['P2', 5], ['P1', 0]]);
  assert.deepEqual(await goal(2, 0), [['P1', 5], ['P2', 0]], 'the next look has the goal');
  await db.batch([['INSERT INTO suspended VALUES (1)'], FORGET_TABLES]);
  assert.deepEqual((await look(F + 41 * H)).weekend.list.map((p) => [p.username, p.spot]), [['P2', 1]]);
});

test('catching up on old matches reads only the ones that are not over', async () => {
  const db = openDatabase(':memory:');
  const plan = (await db.all("EXPLAIN QUERY PLAN SELECT m.id FROM matches m WHERE m.id LIKE 'fd-%' AND m.kickoff < 5 AND m.status NOT IN ('FINISHED','CANCELLED','AWARDED') ORDER BY m.kickoff DESC LIMIT 20")).map((r) => r.detail).join();
  assert.match(plan, /matches_open/);
});
