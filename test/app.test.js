import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/db.js';
import { readMatch, syncMatches } from '../src/matches.js';
import { rank, score } from '../src/scoring.js';
import { passwordKey } from '../public/password.js';

const s = (a, b, c, d) => score({ home: a, away: b }, { home: c, away: d });

test('points rules', () => {
  assert.equal(s(2, 0, 2, 0), 5, 'exact score');
  assert.equal(s(3, 1, 2, 0), 3, 'right goal difference');
  assert.equal(s(1, 1, 2, 2), 3, 'draw with the wrong score');
  assert.equal(s(5, 0, 2, 0), 1, 'winner only');
  assert.equal(s(0, 2, 2, 0), 0, 'wrong winner by the same margin');
  assert.equal(s(1, 1, 2, 0), 0, 'draw predicted, no draw');
});

test('ranking uses exact scores to split ties, and shares full ties', () => {
  const p = (username, points, exact) => ({ username, points, exact });
  assert.deepEqual(rank([p('a', 5, 0), p('b', 5, 1), p('c', 9, 1), p('d', 5, 0)]).map((x) => x.username + x.position),
    ['c1', 'b2', 'a3', 'd3']);
});

function site() {
  const db = openDatabase(':memory:');
  let now = Date.UTC(2027, 0, 1);
  const app = createApp({ db, clock: () => now });
  const player = () => {
    let cookie = '';
    return async (method, path, body, type = 'application/json') => {
      const r = await app(new Request('http://site/api' + path, {
        method, headers: { cookie, 'content-type': type }, body: body && JSON.stringify(body) }));
      if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
      return { status: r.status, ...(await r.json().then((data) => ({ data }))) };
    };
  };
  return { db, player, forward: (ms) => { now += ms; } };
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
  assert.deepEqual((await ada('POST', `/leagues/${id}/predictions`, guess([[2, 0], [1, 1], [0, 1]]))).data, { saved: 3, refused: 0 });
  await tobi('POST', `/leagues/${id}/predictions`, guess([[5, 0], [2, 1]]));

  let seen = (await tobi('GET', '/leagues/' + id)).data;
  assert.equal(seen.table.length, 2, 'joining twice adds one player');
  assert.deepEqual(seen.matches[0].others, [], 'predictions are hidden before kick-off');

  for (const [i, h, a] of [[0, 2, 0], [1, 2, 2], [2, 3, 0]]) {
    await db.run("UPDATE matches SET status = 'FINISHED', home_score = ?, away_score = ? WHERE id = ?", h, a, matches[i].id);
  }
  seen = (await tobi('GET', '/leagues/' + id)).data;
  assert.deepEqual(seen.table.map((p) => [p.position, p.username, p.points, p.exact]), [[1, 'Ada', 8, 1], [2, 'Tobi', 1, 0]]);
  assert.equal(seen.matches[0].others[0].home, 2, 'predictions show after the match');
});

test('predictions lock on submit and close at kick-off', async () => {
  const { ada, tobi, matches, id, code, forward } = await twoPlayers();
  await tobi('POST', '/join', { code });
  const send = (who, home) => who('POST', `/leagues/${id}/predictions`, { predictions: [{ match: matches[0].id, home, away: 0 }] });
  await send(ada, 2);
  assert.deepEqual((await send(ada, 4)).data, { saved: 0, refused: 1 });
  assert.equal((await ada('GET', '/leagues/' + id)).data.matches[0].mine.home, 2);
  assert.equal((await send(ada, -1)).status, 400);
  forward(matches[0].kickoff - Date.UTC(2027, 0, 1));
  assert.deepEqual((await send(tobi, 1)).data, { saved: 0, refused: 1 });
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
  const base = { id: 7, utcDate: '2027-01-02T15:00:00Z', status: 'TIMED', competition: { name: 'Premier League' },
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

test('password keys ignore username capitals but not password changes', async () => {
  const key = await passwordKey('Ada', 'password1');
  assert.match(key, /^[a-f0-9]{64}$/);
  assert.equal(await passwordKey(' ada', 'password1'), key);
  assert.notEqual(await passwordKey('ada', 'password2'), key);
});
