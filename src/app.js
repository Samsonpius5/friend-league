// The back end: every request to /api/... is answered here.
import { checkPassword, hashPassword, hashToken, newCode, newToken } from './auth.js';
import { addSamples, randomGoals } from './matches.js';
import { rank, score } from './scoring.js';

const MAX_MATCHES = 30;
const MAX_MEMBERS = 100;
const SESSION_LENGTH = 30 * 86_400_000;

class Problem extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const isOpen = (m, now) => now < m.kickoff && ['TIMED', 'SCHEDULED'].includes(m.status);
const isGoals = (n) => Number.isInteger(n) && n >= 0 && n <= 20;

export function createApp({ db, useSamples = true, clock = Date.now }) {
  const failures = new Map(); // wrong password attempts, per username

  async function startSession(request, userId) {
    const token = newToken();
    await db.run('DELETE FROM sessions WHERE expires < ?', clock());
    await db.run('INSERT INTO sessions VALUES (?, ?, ?)', await hashToken(token), userId, clock() + SESSION_LENGTH);
    return cookie(request, token, SESSION_LENGTH / 1000);
  }
  function cookie(request, value, seconds) {
    const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
    return `session=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure}`;
  }
  const readToken = (request) =>
    /(?:^|;\s*)session=([a-f0-9]+)/.exec(request.headers.get('cookie') ?? '')?.[1];

  async function currentUser(request) {
    const token = readToken(request);
    return token && db.get(`SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires > ?`, await hashToken(token), clock());
  }

  const routes = {
    'POST /api/signup': async ({ request, body }) => {
      const username = String(body.username ?? '').trim();
      const password = String(body.password ?? '');
      if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
        throw new Problem('Pick a username of 3 to 20 letters, numbers or underscores.');
      }
      if (password.length < 8 || password.length > 200) throw new Problem('Use a password of at least 8 characters.');
      const { id, changes } = await db.run(`INSERT INTO users (username, password, created) VALUES (?, ?, ?)
        ON CONFLICT DO NOTHING`, username, await hashPassword(password), clock());
      if (!changes) throw new Problem('That username is taken. Try another one.');
      return { data: { username }, cookie: await startSession(request, id) };
    },

    'POST /api/login': async ({ request, body }) => {
      const name = String(body.username ?? '').trim().toLowerCase().slice(0, 40);
      const recent = (failures.get(name) ?? []).filter((t) => t > clock() - 15 * 60_000);
      if (recent.length >= 10) throw new Problem('Too many wrong tries. Wait 15 minutes, then try again.', 429);
      const user = await db.get('SELECT * FROM users WHERE username = ?', name);
      if (!user || !await checkPassword(String(body.password ?? '').slice(0, 200), user.password)) {
        if (failures.size > 10_000) failures.clear();
        failures.set(name, [...recent, clock()]);
        throw new Problem('Wrong username or password.', 401);
      }
      failures.delete(name);
      return { data: { username: user.username }, cookie: await startSession(request, user.id) };
    },

    'POST /api/logout': async ({ request }) => {
      const token = readToken(request);
      if (token) await db.run('DELETE FROM sessions WHERE token_hash = ?', await hashToken(token));
      return { data: {}, cookie: cookie(request, '', 0) };
    },

    'GET /api/me': async ({ user }) => ({ data: { username: user?.username ?? null, samples: useSamples } }),

    // Anyone with the code can see what they are being invited to.
    'GET /api/invite/:id': async ({ id }) => {
      const league = await db.get(`SELECT l.name, u.username owner,
        (SELECT COUNT(*) FROM members WHERE league_id = l.id) members,
        (SELECT COUNT(*) FROM league_matches WHERE league_id = l.id) matches
        FROM leagues l JOIN users u ON u.id = l.owner_id WHERE l.code = ?`, id.toUpperCase());
      if (!league) throw new Problem('No league has that code. Check it with your friend.', 404);
      return { data: league };
    },

    'GET /api/matches': async ({ user }) => {
      needs(user);
      if (useSamples) await addSamples(db, clock());
      return { data: await db.all(`SELECT id, competition, home, away, kickoff FROM matches
        WHERE kickoff > ? AND status IN ('TIMED','SCHEDULED') AND sample = ? ORDER BY kickoff, home`,
        clock(), useSamples ? 1 : 0) };
    },

    'GET /api/leagues': async ({ user }) => {
      needs(user);
      return { data: await db.all(`SELECT l.id, l.name,
        (SELECT COUNT(*) FROM members WHERE league_id = l.id) members,
        (SELECT COUNT(*) FROM league_matches WHERE league_id = l.id) matches,
        (SELECT COUNT(*) FROM league_matches x JOIN matches m ON m.id = x.match_id
          WHERE x.league_id = l.id AND m.kickoff > ? AND m.status IN ('TIMED','SCHEDULED')
          AND NOT EXISTS (SELECT 1 FROM predictions p WHERE p.league_id = l.id
            AND p.match_id = m.id AND p.user_id = ?)) todo
        FROM leagues l JOIN members me ON me.league_id = l.id AND me.user_id = ?
        ORDER BY l.created DESC, l.id DESC`, clock(), user.id, user.id) };
    },

    'POST /api/leagues': async ({ user, body }) => {
      needs(user);
      const name = String(body.name ?? '').trim().slice(0, 40);
      const ids = [...new Set(Array.isArray(body.matches) ? body.matches.map(String) : [])];
      if (name.length < 2) throw new Problem('Give your league a name.');
      if (!ids.length) throw new Problem('Pick at least one match.');
      if (ids.length > MAX_MATCHES) throw new Problem(`Pick at most ${MAX_MATCHES} matches.`);
      const found = await db.all(`SELECT * FROM matches WHERE id IN (${ids.map(() => '?')})`, ...ids);
      if (found.length !== ids.length || found.some((m) => !isOpen(m, clock()))) {
        throw new Problem('One of those matches has already started. Refresh the page and pick again.');
      }
      let code;
      do code = newCode(); while (await db.get('SELECT 1 FROM leagues WHERE code = ?', code));
      const [{ id }] = await db.batch([
        ['INSERT INTO leagues (name, code, owner_id, created) VALUES (?, ?, ?, ?)', name, code, user.id, clock()],
        [`INSERT INTO members SELECT id, owner_id, created FROM leagues WHERE code = ?`, code],
        ...ids.map((m) => ['INSERT INTO league_matches SELECT id, ? FROM leagues WHERE code = ?', m, code]),
      ]);
      return { data: { id } };
    },

    'POST /api/join': async ({ user, body }) => {
      needs(user);
      const league = await db.get('SELECT id FROM leagues WHERE code = ?', String(body.code ?? '').trim().toUpperCase());
      if (!league) throw new Problem('No league has that code. Check it with your friend.', 404);
      await db.run(`INSERT INTO members SELECT ?, ?, ? WHERE
        (SELECT COUNT(*) FROM members WHERE league_id = ?) < ? ON CONFLICT DO NOTHING`,
        league.id, user.id, clock(), league.id, MAX_MEMBERS);
      if (!await isMember(league.id, user)) throw new Problem('This league is full.');
      return { data: { id: league.id } };
    },

    'GET /api/leagues/:id': async ({ user, id }) => {
      needs(user);
      return { data: await showLeague(await findLeague(id, user), user) };
    },

    'POST /api/leagues/:id/predictions': async ({ user, id, body }) => {
      needs(user);
      const league = await findLeague(id, user);
      const list = Array.isArray(body.predictions) ? body.predictions.slice(0, MAX_MATCHES) : [];
      if (!list.length) throw new Problem('Fill in at least one score first.');
      if (!list.every((p) => p && isGoals(p.home) && isGoals(p.away))) {
        throw new Problem('Scores must be whole numbers from 0 to 20.');
      }
      // The database checks the kick-off time as it saves, and never replaces a locked prediction.
      const results = await db.batch(list.map((p) => [`INSERT INTO predictions
        SELECT x.league_id, ?, m.id, ?, ?, ? FROM league_matches x JOIN matches m ON m.id = x.match_id
        WHERE x.league_id = ? AND m.id = ? AND m.kickoff > ? AND m.status IN ('TIMED','SCHEDULED')
        ON CONFLICT DO NOTHING`, user.id, p.home, p.away, clock(), league.id, String(p.match), clock()]));
      const saved = results.reduce((n, r) => n + r.changes, 0);
      return { data: { saved, refused: list.length - saved } };
    },

    // Testing only: gives the made-up matches random results.
    'POST /api/leagues/:id/play-samples': async ({ user, id }) => {
      needs(user);
      const league = await findLeague(id, user);
      if (league.owner_id !== user.id) throw new Problem('Only the person who made the league can do that.', 403);
      const list = await db.all(`SELECT m.id FROM matches m JOIN league_matches x ON x.match_id = m.id
        WHERE x.league_id = ? AND m.sample = 1 AND m.status = 'TIMED'`, league.id);
      await db.batch(list.map((m) => [`UPDATE matches SET status = 'FINISHED', home_score = ?, away_score = ?
        WHERE id = ?`, randomGoals(), randomGoals(), m.id]));
      return { data: { played: list.length } };
    },
  };

  function needs(user) { if (!user) throw new Problem('Please log in first.', 401); }
  const isMember = (id, user) => db.get('SELECT 1 FROM members WHERE league_id = ? AND user_id = ?', id, user.id);

  async function findLeague(id, user) {
    const league = await db.get('SELECT * FROM leagues WHERE id = ?', Number(id) || 0);
    if (!league || !await isMember(league.id, user)) throw new Problem('You are not in this league.', 404);
    return league;
  }

  async function showLeague(league, user) {
    const now = clock();
    const matches = await db.all(`SELECT m.* FROM matches m JOIN league_matches x ON x.match_id = m.id
      WHERE x.league_id = ? ORDER BY m.kickoff, m.home`, league.id);
    const members = await db.all(`SELECT u.id, u.username FROM members x JOIN users u ON u.id = x.user_id
      WHERE x.league_id = ?`, league.id);
    const predictions = await db.all('SELECT * FROM predictions WHERE league_id = ?', league.id);

    const players = new Map(members.map((m) => [m.id,
      { username: m.username, you: m.id === user.id, points: 0, exact: 0, predicted: 0 }]));
    const byMatch = new Map(matches.map((m) => [m.id, { ...m, picks: [] }]));
    for (const p of predictions) {
      const match = byMatch.get(p.match_id);
      const player = players.get(p.user_id);
      const done = match.status === 'FINISHED' && match.home_score !== null && match.away_score !== null;
      const points = done ? score(p, { home: match.home_score, away: match.away_score }) : null;
      player.predicted++;
      player.points += points ?? 0;
      if (done && p.home === match.home_score && p.away === match.away_score) player.exact++;
      match.picks.push({ username: player.username, you: player.you, home: p.home, away: p.away, points });
    }
    return {
      id: league.id, name: league.name, code: league.code, owner: league.owner_id === user.id,
      table: rank([...players.values()]),
      matches: matches.map((m) => {
        const open = isOpen(m, now);
        const { picks } = byMatch.get(m.id);
        return {
          id: m.id, competition: m.competition, home: m.home, away: m.away, kickoff: m.kickoff,
          status: m.status, homeScore: m.home_score, awayScore: m.away_score, sample: !!m.sample, open,
          mine: picks.find((p) => p.you) ?? null,
          // Friends' predictions stay hidden until kick-off, so nobody can copy.
          others: open ? [] : picks.filter((p) => !p.you),
        };
      }),
    };
  }

  // Takes a standard web Request and gives back a standard web Response.
  return async function handle(request) {
    const reply = (data, status = 200, cookieValue) => new Response(JSON.stringify(data), { status, headers: {
      'content-type': 'application/json', 'cache-control': 'no-store', ...(cookieValue && { 'set-cookie': cookieValue }),
    } });
    try {
      const [, api, first, id, action, extra] = new URL(request.url).pathname.split('/');
      const path = `/${api}/${first}${id ? '/:id' : ''}${action ? '/' + action : ''}`;
      const route = extra === undefined && Object.hasOwn(routes, `${request.method} ${path}`)
        && routes[`${request.method} ${path}`];
      if (!route) throw new Problem('Not found.', 404);
      let body = {};
      if (request.method === 'POST') {
        // Requiring JSON stops other websites from submitting forms as our users.
        if (!request.headers.get('content-type')?.startsWith('application/json')) throw new Problem('Expected JSON.', 415);
        body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object') throw new Problem('That request was not readable.');
      }
      const result = await route({ request, body, id, user: await currentUser(request) });
      return reply(result.data, 200, result.cookie);
    } catch (error) {
      if (error instanceof Problem) return reply({ error: error.message }, error.status);
      console.error(error);
      return reply({ error: 'Something went wrong on our side. Please try again.' }, 500);
    }
  };
}
