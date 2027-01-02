// The back end: every request to /api/... is answered here.
import { turnOn } from './mail-reminders.js';
import { checkKey, hashKey, hashToken, newCode, newToken } from './auth.js';
import { addSamples, allBadges, COMPETITIONS, placeOf, randomGoals } from './matches.js';
import { isPushAddress, pushKey, sendPush } from './push.js';
import { LOCK, isGone, newName, newsFor, someoneJoined, someoneLeft, someonePredicted } from './news.js';
import { COUNTS_NOW, COUNTS_SQL, MOST_OFF, near, nearSql, POINTS, rank, score, SCORE_SQL, counts, dayOf, LIVE } from './scoring.js';
import { careerOf } from './levels.js';
import { countVisit, insights } from './insights.js';
import { FORGET_TABLES, lastKnown, NOT_NEWER, removePick, savePicks, showNational, standing } from './national.js';
import { createSignIn } from './signin.js';
import { balanceOf, callOff, deleteLeague, giveBack, isShort, MAX_BALANCE, payWinners, restoreLeague, stake, stateOf, withdraw } from './wallet.js';
import { aboutMoney, DUELS, MONEY } from '../public/words.js';

const MAX_MATCHES = 30;
const MIN_MATCHES = 5; // in a league. A one-on-one can be a single match
const MAX_MEMBERS = 100; // the highest limit someone can choose for a league. Also change MOST_PLAYERS in public/app.js
const SESSION_LENGTH = 30 * 86_400_000;
const DESK_TIME = 12 * 3_600_000; // the dashboard asks for its password again after this long
// These belong to the dashboard, so they need its own login. Being logged in as a player is not enough.
const DESK = new Set(['GET /api/insights', 'GET /api/reports', 'POST /api/reports', 'POST /api/unlock', 'GET /api/admins', 'POST /api/admins', 'GET /api/all-leagues', 'POST /api/leagues/:id/restore']);
const SIGN_IN_TIME = 15 * 60_000; // to finish signing in with Google or Facebook

class Problem extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
// A match that was put off can still open again, so its scores stay secret too.
const isSecret = (m, now) => m.status === 'POSTPONED' || (['TIMED', 'SCHEDULED'].includes(m.status) && now < m.kickoff);
const isOpen = (m, now) => now < m.kickoff && ['TIMED', 'SCHEDULED'].includes(m.status);
// Where players can ask for help: an email address or an https link, such as WhatsApp. Anything else, or nothing, shows no contact at all.
const supportLink = (text) => { const value = text?.trim() ?? ''; return /^https:\/\/[^\s"'<>]+$/.test(value) ? value : /^[^\s@"'<>?&]+@[^\s@"'<>?&]+\.[^\s@"'<>?&]+$/.test(value) ? `mailto:${value}` : ''; };
const isKey = (key) => /^[a-f0-9]{64}$/.test(key); // made by public/password.js
const isGoals = (n) => Number.isInteger(n) && n >= 0 && n <= 20;

const tidyCode = (code) => String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const REASONS = ['Offensive words', 'Asking for money', 'Spam or scam', 'Cheating', 'Something else'];
const FORMATS = ['winner', 'top3', 'fun', 'lastfirst', 'pairs', 'split2', 'split3', 'own']; // see rules in public/words.js
const EDIT_STOP = 30 * 60_000; // a saved score can be changed until this long before kick-off
const TOO_LATE = 'This score is locked, so it can\u2019t be removed now.';
const BET_STOP = LOCK; // bets can be called off until then too
const BADGE_TIME = 30 * 86_400_000; // how long a trophy shows beside a player's name
const ABOUT_LENGTH = 300;
const MAX_AMOUNT = 1_000_000;
const DISCOVER_PAGE = 12; // leagues loaded each time someone scrolls down; public/app.js uses the same number
const HISTORY_PAGE = 20; // ended leagues loaded at a time; public/app.js uses the same number
const MAX_RENAMES = 1; // how many times one league can change its name
const OLD_NAME = '(SELECT old FROM renames WHERE league_id = l.id ORDER BY id DESC LIMIT 1) oldName';
const DAY = 86_400_000;
// Trophies whose winner can choose to be on the front page: the National League's, and those of leagues that are public. t is the trophy.
const ON_FRONT = `(t.source LIKE 'national:%' OR (t.source LIKE 'league:%' AND t.name != '' AND EXISTS (SELECT 1 FROM league_info WHERE league_id = CAST(substr(t.source, 8) AS INTEGER) AND public = 1)))`;
const REPORTS_TO_HIDE = 3; // this many people reporting a league takes it off Discover until the site owner looks
const NO_PASSWORD = 'none$none'; // for people who only use Google, Facebook or Apple
const CODE_TIME = 15 * 60_000; // how long an emailed code works
const CODE_TRIES = 5;
const EMAILS_A_DAY = 280; // for the whole site. Brevo's free plan stops at 300.

// Reads what each person puts in. "Free to play" never has an amount, and every other rule needs one.
function readAmounts(format, amounts) {
  if (!FORMATS.includes(format) || format === 'fun') return null;
  const n = Array.isArray(amounts) ? amounts[0] ?? 0 : 0;
  if (!Number.isInteger(n) || n < 0 || n > MAX_AMOUNT) throw new Problem('The amount must be a whole number up to \u20A61,000,000.');
  if (!n) throw new Problem('Type how much each person puts in, or choose \u201CFree to play\u201D.');
  return [n, 0];
}
// A one-on-one is always a private bet between two people: the winner takes both stakes, and a draw gives them back.
function readBet(amounts) {
  if (!Array.isArray(amounts) || !amounts[0]) throw new Problem('Type how much you each put in.');
  return readAmounts('winner', amounts);
}
// What whoever finishes last does. Empty means no dare. It is for friends only, and never about money.
const DARE_LENGTH = 120;
function readDare(value, isPublic) {
  const dare = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!dare) return null;
  if (isPublic) throw new Problem(`Dares are only for private leagues${DUELS ? ' and one-on-ones' : ''}.`);
  if (dare.length > DARE_LENGTH) throw new Problem(`Keep the dare under ${DARE_LENGTH} letters.`);
  if (/\u20A6|\bnaira\b|\bmoney\b|\bcash\b|\bairtime\b|\bn ?\d{3,}|\b\d+k\b/i.test(dare)) throw new Problem('Dares can\u2019t be about money. Pick something funny that\u2019s free to do.');
  return dare;
}
const AMOUNTS = '(SELECT json_array(first, second) FROM league_amounts WHERE league_id = l.id) amounts';
const MOST = `COALESCE((SELECT most FROM league_limits WHERE league_id = l.id), ${MAX_MEMBERS}) most`;

// How many players a league can have, with the person who made it. Everyone who makes a league has to choose.
function readLimit(value) {
  const most = /^\d+$/.test(String(value ?? '').trim()) ? Number(value) : NaN;
  if (!(most >= 2 && most <= MAX_MEMBERS)) throw new Problem(`Write how many players can be in the league, from 2 to ${MAX_MEMBERS}.`);
  return most;
}

// What is saved now for the matches that were refused, so the page can say what really counts.
const refusedOnly = (held, list, kept) => held.filter((h) => !kept.includes(h.match) && list.some((p) => String(p.match) === h.match));

function readPredictions(body) {
  const list = Array.isArray(body.predictions) ? body.predictions.slice(0, MAX_MATCHES) : [];
  if (!list.length) throw new Problem('Fill in at least one score first.');
  if (!list.every((p) => p && isGoals(p.home) && isGoals(p.away))) throw new Problem('Scores must be whole numbers from 0 to 20.');
  // was: the score the page last knew to be saved, or null for none. If something else is saved by now, from another tab or phone, it is kept.
  if (!list.every((p) => p.was === undefined || p.was === null || (isGoals(p.was.home) && isGoals(p.was.away)))) throw new Problem('That request was not readable.');
  return list;
}

export function createApp({ db, useSamples = true, clock = Date.now, signIn = createSignIn(), siteOwner = '', support = '', get = fetch, mail = null, background = (work) => work, fewest = MIN_MATCHES, money = MONEY, duels = DUELS, deskLogin = true }) {
  // While money is switched off, leagues that had an amount or a rule about money simply don't show it.
  const amountsOf = (l) => (money ? JSON.parse(l.amounts) : null);
  const aboutOf = (l) => (!money && aboutMoney(l.about) ? '' : l.about);
  const runsSite = (user) => !!user && !!siteOwner && user.username.toLowerCase() === siteOwner.trim().toLowerCase();
  // 'owner' for the one person named in SITE_OWNER, 'admin' for people the owner chose, or null.
  const roleOf = async (user) => (runsSite(user) ? 'owner' : user && await db.get('SELECT 1 FROM admins WHERE user_id = ?', user.id) ? 'admin' : null);

  async function startSession(request, userId) {
    const token = newToken();
    await db.run('DELETE FROM sessions WHERE expires < ?', clock());
    await db.run('INSERT INTO sessions VALUES (?, ?, ?)', await hashToken(token), userId, clock() + SESSION_LENGTH);
    return cookie(request, 'session', token, SESSION_LENGTH / 1000);
  }
  function cookie(request, name, value, seconds) {
    const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
    return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure}`;
  }
  const readCookie = (request, name) =>
    new RegExp(`(?:^|;\\s*)${name}=([a-f0-9]+)`).exec(request.headers.get('cookie') ?? '')?.[1];

  async function currentUser(request) {
    const token = readCookie(request, 'session');
    return token && db.get(`SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires > ?
      AND NOT EXISTS (SELECT 1 FROM suspended WHERE user_id = u.id)`, await hashToken(token), clock());
  }

  // Whoever is logged in to the dashboard. It has its own cookie, and only works while they still run the site.
  async function deskUser(request) {
    const token = readCookie(request, 'desk');
    const person = token && await db.get(`SELECT u.id, u.username, COALESCE(s.numbers, 0) numbers FROM desks d JOIN users u ON u.id = d.user_id LEFT JOIN staff s ON s.user_id = u.id
      WHERE d.token_hash = ? AND d.expires > ? AND NOT EXISTS (SELECT 1 FROM suspended WHERE user_id = u.id)`, await hashToken(token), clock());
    const role = person && await roleOf(person);
    return role ? { ...person, role } : null;
  }
  async function forDesk(request) {
    const person = await deskUser(request);
    if (!person) throw new Problem('Log in to the dashboard first.', 401);
    return person;
  }

  function readUsername(body) {
    const username = String(body.username ?? '').trim();
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
      throw new Problem('Pick a username of 3 to 20 letters, numbers or underscores.');
    }
    return username;
  }
  async function addUser(username, password) {
    const { id, changes } = await db.run(`INSERT INTO users (username, password, created) VALUES (?, ?, ?)
      ON CONFLICT DO NOTHING`, username, password, clock());
    if (!changes) throw new Problem('That username is taken. Try another one.');
    return id;
  }
  // Gives a player a new recovery code. Only its scrambled form is kept, so it can be shown once.
  async function newRecoveryCode(userId) {
    const code = newCode(16);
    await db.run(`INSERT INTO recovery VALUES (?, ?)
      ON CONFLICT(user_id) DO UPDATE SET code_hash = excluded.code_hash`, userId, await hashToken(code));
    return code.match(/.{4}/g).join('-');
  }
  // Saves a list that takes play money out of someone's wallet. Nothing is saved if they don't have enough.
  async function spend(user, list) {
    try { return await db.batch(list); } catch (error) {
      if (!isShort(error)) throw error;
      throw new Problem(`You only have \u20A6${(await balanceOf(db, user.id)).toLocaleString('en-NG')} play money. Add more in your wallet first.`);
    }
  }
  function readEmail(value) {
    const email = String(value ?? '').trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@<>,;:"()[\]\\]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) throw new Problem('That email doesn\u2019t look right. Check it and try again.');
    return email;
  }
  const ownerOf = (email) => db.get('SELECT u.* FROM emails e JOIN users u ON u.id = e.user_id WHERE e.email = ?', email);
  const emailOf = async (id) => (await db.get('SELECT email FROM emails WHERE user_id = ?', id))?.email ?? null;

  // Counts every request for an email, even when nothing is sent, so the answer never gives away who has an account.
  async function countEmail(request, email) {
    const now = clock(), hour = now - 3_600_000;
    const source = await hashToken('from:' + (request.headers.get('cf-connecting-ip') ?? 'here'));
    await db.run('DELETE FROM email_sends WHERE time < ?', now - DAY);
    const n = await db.get(`SELECT COUNT(*) everyone, COALESCE(SUM(email = ? AND time > ?), 0) hour, COALESCE(MAX(CASE WHEN email = ? THEN time END), 0) last,
      COALESCE(SUM(source = ?), 0) source FROM email_sends`, email, hour, email, source);
    if (n.last > now - 45_000) throw new Problem('We just sent one. Wait a minute, then try again.', 429);
    if (n.hour >= 5 || n.source >= 40) throw new Problem('That\u2019s a lot of emails. Try again in an hour.', 429);
    if (n.everyone >= EMAILS_A_DAY) throw new Problem('We can\u2019t send more emails today. Try again tomorrow.', 429);
    await db.run('INSERT INTO email_sends VALUES (?, ?, ?)', email, source, now);
  }
  const codeHash = (email, reason, code) => hashToken(`${email}:${reason}:${code}`);
  async function sendCode(email, reason) {
    const code = String(100_000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900_000);
    await db.run(`INSERT INTO email_codes VALUES (?, ?, ?, ?, 0) ON CONFLICT(email, reason)
      DO UPDATE SET code_hash = excluded.code_hash, expires = excluded.expires, tries = 0`, email, reason, await codeHash(email, reason, code), clock() + CODE_TIME);
    await mail({ to: email, subject: `${code} is your Comeboard code`, code,
      lines: [reason === 'reset' ? 'Use this code to choose a new password:' : 'Use this code to confirm your email:',
        'It works for 15 minutes. Never share it: we will not ask you for it.', 'Didn\u2019t ask for this? You can ignore this email.'] });
  }
  // Each try is counted before the code is looked at, so guessing many at once doesn't help. A right code works once.
  async function useCode(email, reason, code) {
    const wrong = new Problem('That code is wrong or too old. Check it, or ask for a new one.', 401);
    const { changes } = await db.run('UPDATE email_codes SET tries = tries + 1 WHERE email = ? AND reason = ? AND expires > ? AND tries < ?',
      email, reason, clock(), CODE_TRIES);
    if (!changes) throw wrong;
    const used = await db.run('DELETE FROM email_codes WHERE email = ? AND reason = ? AND code_hash = ?',
      email, reason, await codeHash(email, reason, String(code ?? '').replace(/\D/g, '')));
    if (!used.changes) throw wrong;
  }
  async function checkPassword(user, key) {
    const { password } = await db.get('SELECT password FROM users WHERE id = ?', user.id);
    if (password !== NO_PASSWORD && !(isKey(key) && await checkKey(key, password))) throw new Problem('That password is wrong.', 403);
    return password !== NO_PASSWORD;
  }

  // Changing an email needs the password, because an email is a way into the account. Someone who signed up a moment ago just typed it.
  async function maySetEmail(user, key) {
    const { created } = await db.get('SELECT created FROM users WHERE id = ?', user.id);
    if (created > clock() - 30 * 60_000 && !await emailOf(user.id)) return;
    await checkPassword(user, key);
  }

  // Someone who has proved who they are and still has to pick a username.
  async function addNewcomer(request, provider, subject, email) {
    const token = newToken(), hash = await hashToken(token);
    await db.batch([
      ['DELETE FROM newcomer_details WHERE token_hash IN (SELECT token_hash FROM newcomers WHERE expires < ?)', clock()],
      ['DELETE FROM newcomers WHERE expires < ?', clock()],
      ['INSERT INTO newcomers VALUES (?, ?, ?, ?)', hash, provider, subject, clock() + SIGN_IN_TIME],
      ...(email ? [['INSERT INTO newcomer_details VALUES (?, ?, NULL)', hash, email]] : []),
    ]);
    return cookie(request, 'newcomer', token, SIGN_IN_TIME / 1000);
  }
  async function newcomerOf(request) {
    const token = readCookie(request, 'newcomer');
    const person = token && await db.get(`SELECT n.*, d.email FROM newcomers n LEFT JOIN newcomer_details d ON d.token_hash = n.token_hash
      WHERE n.token_hash = ? AND n.expires > ?`, await hashToken(token), clock());
    if (!person) throw new Problem('That took too long. Go back and sign in again.', 401);
    return person;
  }
  // Saves the email Google or Apple gave us for a player without one. Players with a password choose for themselves.
  const keepEmail = (userId, email) => email && db.run(`INSERT INTO emails SELECT id, ? FROM users WHERE id = ? AND password = ? ON CONFLICT DO NOTHING`,
    email, userId, NO_PASSWORD);

  const backAddress = (request, name) => `${new URL(request.url).origin}/api/auth/${name}/back`;

  // Checks a username with its password, and slows down guessing. An email is never a way to log in, only a way back in.
  async function checkLogin(body) {
    const name = String(body.username ?? '').trim().toLowerCase().slice(0, 254);
    if (name.includes('@')) throw new Problem('Log in with your username, not your email. Forgot it? Choose \u201CForgot password?\u201D and we\u2019ll show it to you.');
    await db.run('DELETE FROM failures WHERE time < ?', clock() - 15 * 60_000);
    const { n } = await db.get('SELECT COUNT(*) n FROM failures WHERE username = ?', name);
    if (n >= 10) throw new Problem('Too many wrong tries. Wait 15 minutes, then try again.', 429);
    const user = await db.get('SELECT * FROM users WHERE username = ?', name);
    if (!user || !isKey(body.key) || !await checkKey(body.key, user.password)) {
      await db.run('INSERT INTO failures VALUES (?, ?)', name, clock());
      throw new Problem('Wrong username or password.', 401);
    }
    if (await db.get('SELECT 1 FROM suspended WHERE user_id = ?', user.id)) {
      throw new Problem('This account has been locked by the site owner.', 403);
    }
    await db.run('DELETE FROM failures WHERE username = ?', name);
    return user;
  }

  // An admin gets in with their username and the separate password the owner gave them, never with their player password.
  async function checkAdmin(admin, body) {
    const name = `desk:${admin.username.toLowerCase()}`;
    await db.run('DELETE FROM failures WHERE time < ?', clock() - 15 * 60_000);
    if ((await db.get('SELECT COUNT(*) n FROM failures WHERE username = ?', name)).n >= 10) throw new Problem('Too many wrong tries. Wait 15 minutes, then try again.', 429);
    const saved = await db.get('SELECT password FROM desk_keys WHERE user_id = ?', admin.id);
    if (!saved || !isKey(body.key) || !await checkKey(body.key, saved.password)) {
      await db.run('INSERT INTO failures VALUES (?, ?)', name, clock());
      throw new Problem('Wrong username or password.', 401);
    }
    await db.run('DELETE FROM failures WHERE username = ?', name);
    return admin;
  }

  // Takes everything personal away. Their old tables still add up, under the name "deleted".
  async function closeAccount(user) {
    const email = await emailOf(user.id);
    await db.batch([
      ...['sessions', 'identities', 'emails', 'recovery', 'devices', 'reminded', 'admins', 'desks', 'staff', 'desk_keys', 'mail_on', 'mail_told'].map((table) => [`DELETE FROM ${table} WHERE user_id = ?`, user.id]),
      ...['front_names', 'national_points', 'national_scores', 'national_picks', 'national_finishes', 'national_before'].map((table) => [`DELETE FROM ${table} WHERE user_id = ?`, user.id]), // a public list, so they leave it
      FORGET_TABLES,
      ['DELETE FROM email_codes WHERE email = ?', email],
      ['DELETE FROM email_sends WHERE email = ?', email],
      ['DELETE FROM failures WHERE username IN (?, ?)', email, user.username.toLowerCase()],
      ['DELETE FROM failures WHERE username = ?', `desk:${user.username.toLowerCase()}`],
      [`UPDATE users SET username = 'deleted-' || id, password = ? WHERE id = ?`, NO_PASSWORD, user.id],
    ]);
  }

  const routes = {
    // An email is optional. It is only checked here, and saved later, once they type the code we send to it.
    'POST /api/signup': async ({ request, body }) => {
      const username = readUsername(body);
      if (mail && body.email) readEmail(body.email);
      if (!isKey(body.key)) throw new Problem('Refresh the page and try again.');
      const id = await addUser(username, await hashKey(body.key));
      return { data: { username, recovery: await newRecoveryCode(id) }, cookie: await startSession(request, id) };
    },

    'POST /api/login': async ({ request, body }) => {
      const user = await checkLogin(body);
      return { data: { username: user.username }, cookie: await startSession(request, user.id) };
    },

    // The dashboard's own login. The owner uses their usual password, and an admin uses the one the owner gave them.
    'GET /api/desk': async ({ request }) => {
      const person = await deskUser(request);
      return { data: person ? { username: person.username, role: person.role, numbers: person.role === 'owner' || !!person.numbers,
        reports: (await db.get('SELECT COUNT(DISTINCT league_id || \'-\' || user_id) n FROM reports WHERE handled = 0')).n } : { role: null } };
    },
    'POST /api/desk': async ({ request, body }) => {
      if (body.leave === true) {
        const token = readCookie(request, 'desk');
        if (token) await db.run('DELETE FROM desks WHERE token_hash = ?', await hashToken(token));
        return { data: {}, cookie: cookie(request, 'desk', '', 0) };
      }
      const admin = await db.get('SELECT u.id, u.username FROM admins a JOIN users u ON u.id = a.user_id WHERE u.username = ? AND NOT EXISTS (SELECT 1 FROM suspended WHERE user_id = u.id)', String(body.username ?? '').trim());
      const user = admin && !runsSite(admin) ? await checkAdmin(admin, body) : await checkLogin(body);
      if (!admin && !runsSite(user)) throw new Problem(await roleOf(user) ? 'Log in with your username and the admin password you were given.' : 'This login can\u2019t open the dashboard.', 403);
      const token = newToken();
      await db.batch([['DELETE FROM desks WHERE expires < ?', clock()], ['INSERT INTO desks VALUES (?, ?, ?)', await hashToken(token), user.id, clock() + DESK_TIME],
        ['UPDATE staff SET last = ? WHERE user_id = ?', clock(), user.id]]);
      return { data: {}, cookie: cookie(request, 'desk', token, DESK_TIME / 1000) };
    },

    // Takes away everything that says who the person is. Their old predictions stay, so friends' tables still add up.
    'POST /api/delete-account': async ({ request, user, body }) => {
      needs(user);
      if (runsSite(user)) throw new Problem('This account runs the site, so it can\u2019t be deleted here.');
      await checkPassword(user, body.key);
      await closeAccount(user);
      return { data: {}, cookie: cookie(request, 'session', '', 0) };
    },

    'POST /api/logout': async ({ request }) => {
      const token = readCookie(request, 'session');
      if (token) await db.run('DELETE FROM sessions WHERE token_hash = ?', await hashToken(token));
      return { data: {}, cookie: cookie(request, 'session', '', 0) };
    },

    // Forgotten password: the recovery code proves who they are. It works once, then they get a new one.
    'POST /api/reset': async ({ request, body }) => {
      if (!isKey(body.key)) throw new Problem('Refresh the page and try again.');
      // Ten wrong codes pause this for 15 minutes, for names that don't exist too, so the answer gives nothing away.
      const name = String(body.username ?? '').trim().toLowerCase().slice(0, 254), tries = `reset:${name}`;
      await db.run('DELETE FROM failures WHERE time < ?', clock() - 15 * 60_000);
      if ((await db.get('SELECT COUNT(*) n FROM failures WHERE username = ?', tries)).n >= 10) throw new Problem('Too many wrong tries. Wait 15 minutes, then try again.', 429);
      const user = await db.get(`SELECT u.id, u.username FROM users u JOIN recovery r ON r.user_id = u.id
        WHERE u.username = ? AND r.code_hash = ? AND NOT EXISTS (SELECT 1 FROM emails WHERE user_id = u.id)`, name, await hashToken(tidyCode(body.code)));
      if (!user) await db.run('INSERT INTO failures VALUES (?, ?)', tries, clock());
      if (!user) throw new Problem('That username and recovery code don\u2019t match.', 401);
      await db.batch([
        ['UPDATE users SET password = ? WHERE id = ?', await hashKey(body.key), user.id],
        ['DELETE FROM sessions WHERE user_id = ?', user.id], ['DELETE FROM desks WHERE user_id = ?', user.id],
        ['DELETE FROM failures WHERE username IN (?, ?)', user.username.toLowerCase(), tries],
      ]);
      return { data: { username: user.username, recovery: await newRecoveryCode(user.id) },
        cookie: await startSession(request, user.id) };
    },

    // Emails a six-digit code. reason: 'reset' (forgotten password, or a first one), 'add' (a player adding
    // or changing their email) or 'link' (someone new whose sign-in company gave us no email).
    'POST /api/email/:id': async ({ request, id, user, body }) => {
      if (!mail) throw new Problem('Not found.', 404);
      const email = readEmail(body.email), reason = body.reason;
      if (id === 'code') {
        if (reason === 'add') { needs(user); await maySetEmail(user, body.key); }
        else if (reason === 'link') await newcomerOf(request);
        else if (reason !== 'reset') throw new Problem('Not found.', 404);
        await countEmail(request, email);
        const owner = await ownerOf(email);
        // The answer is the same whether or not the email has an account. Only its owner finds out, in their inbox.
        const work = reason === 'reset' ? (owner ? () => sendCode(email, reason) : null)
          : owner && reason !== 'link' ? () => mail({ to: email, subject: 'You already have a Comeboard account',
            lines: [`Someone tried to use this email on Comeboard, but it already belongs to ${owner.username}.`, 'If that was you, log in with that username. Forgot the password? Choose \u201CForgot password?\u201D on the log in page.', 'If it wasn\u2019t you, you can ignore this email.'] })
            : () => sendCode(email, reason);
        // Resetting answers before the email goes, so the time it takes gives nothing away either.
        if (reason === 'reset') background((async () => work?.())().catch((error) => console.error(error.message)));
        else {
          try { await work(); } catch (error) {
            console.error(error.message);
            throw new Problem('We couldn\u2019t send the email. Try again in a minute.', 502);
          }
        }
        return { data: {} };
      }
      if (id !== 'confirm') throw new Problem('Not found.', 404);

      // First the code, which tells them their username. Then the new password, which is scrambled together with that username.
      if (reason === 'reset') {
        await useCode(email, reason, body.code);
        const owner = await ownerOf(email), ticket = newToken();
        if (!owner) throw new Problem('That code is wrong or too old. Check it, or ask for a new one.', 401);
        await db.run(`INSERT INTO email_codes VALUES (?, 'chosen', ?, ?, 0) ON CONFLICT(email, reason)
          DO UPDATE SET code_hash = excluded.code_hash, expires = excluded.expires, tries = 0`, email, await hashToken(ticket), clock() + CODE_TIME);
        return { data: { username: owner.username, ticket } };
      }
      if (reason === 'chosen') {
        if (!isKey(body.key)) throw new Problem('Refresh the page and try again.');
        const used = await db.run("DELETE FROM email_codes WHERE email = ? AND reason = 'chosen' AND code_hash = ? AND expires > ?", email, await hashToken(String(body.ticket ?? '')), clock());
        const owner = used.changes && await ownerOf(email);
        if (!owner) throw new Problem('That took too long. Ask for a new code.', 401);
        await db.batch([
          ['UPDATE users SET password = ? WHERE id = ?', await hashKey(body.key), owner.id],
          ['DELETE FROM sessions WHERE user_id = ?', owner.id], ['DELETE FROM desks WHERE user_id = ?', owner.id],
          ['DELETE FROM failures WHERE username = ?', owner.username.toLowerCase()],
        ]);
        return { data: { username: owner.username }, cookie: await startSession(request, owner.id) };
      }
      if (reason === 'link') {
        const person = await newcomerOf(request);
        await useCode(email, reason, body.code);
        const owner = await ownerOf(email);
        if (owner) { // they proved they own that account's email, so this is a second way into it
          await db.batch([
            ['INSERT INTO identities VALUES (?, ?, ?) ON CONFLICT DO NOTHING', person.provider, person.subject, owner.id],
            ['DELETE FROM newcomers WHERE token_hash = ?', person.token_hash],
          ]);
          return { data: { username: owner.username }, cookie: await startSession(request, owner.id) };
        }
        await db.run('INSERT INTO newcomer_details VALUES (?, ?, NULL) ON CONFLICT(token_hash) DO UPDATE SET email = excluded.email', person.token_hash, email);
        return { data: {} };
      }
      if (reason !== 'add') throw new Problem('Not found.', 404);
      needs(user);
      await maySetEmail(user, body.key);
      const old = await emailOf(user.id);
      await useCode(email, reason, body.code);
      const owner = await ownerOf(email);
      if (owner && owner.id !== user.id) throw new Problem('That email already belongs to another account.');
      await db.batch([
        ['INSERT INTO emails VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET email = excluded.email', user.id, email],
        ...(old ? [] : [turnOn(user.id)]), // the page said the email is for reminders
        ['DELETE FROM recovery WHERE user_id = ?', user.id], // the email replaces the recovery code
      ]);
      if (old && old !== email) {
        background(mail({ to: old, subject: 'Your Comeboard email was changed',
          lines: [`${user.username} now uses a different email on Comeboard.`, 'If that wasn\u2019t you, tell the person who runs the site.'] }).catch((error) => console.error(error.message)));
      }
      return { data: { email } };
    },

    'POST /api/mail-reminders': async ({ user, body }) => {
      needs(user);
      if (body.on === true && !await emailOf(user.id)) throw new Problem('Add your email first.');
      await db.batch([body.on === true ? turnOn(user.id) : ['DELETE FROM mail_on WHERE user_id = ?', user.id]]);
      return { data: {} };
    },
    // From the link in a reminder email, so it works without logging in. The answer is the same for a wrong link.
    'POST /api/stop': async ({ body }) => {
      await db.run('DELETE FROM mail_on WHERE token = ?', String(body.token ?? ''));
      return { data: {} };
    },

    'GET /api/me': async ({ user }) => ({ data: { mail: !!mail, support: supportLink(support), hasEmail: !!user && !!await emailOf(user.id),
      username: user?.username ?? null, samples: useSamples, signIn: signIn.names, role: await roleOf(user) } }),

    'GET /api/account': async ({ user }) => {
      needs(user);
      const { password } = await db.get('SELECT password FROM users WHERE id = ?', user.id);
      const connected = await db.all('SELECT provider FROM identities WHERE user_id = ?', user.id);
      return { data: { email: await emailOf(user.id), mailed: !!await db.get('SELECT 1 FROM mail_on WHERE user_id = ?', user.id), hasPassword: password !== NO_PASSWORD, connected: connected.map((c) => c.provider),
        hasCode: !!await db.get('SELECT 1 FROM recovery WHERE user_id = ?', user.id) } };
    },

    'POST /api/recovery': async ({ user, body }) => {
      needs(user);
      if (await emailOf(user.id)) throw new Problem('You have an email saved, so you don\u2019t need a recovery code.');
      await checkPassword(user, body.key);
      return { data: { recovery: await newRecoveryCode(user.id) } };
    },

    // Sends the visitor to Google, Facebook or Apple. The random state proves they come back from our own link.
    'GET /api/auth/:id': async ({ request, id }) => {
      if (!signIn.has(id)) throw new Problem('Not found.', 404);
      const state = newToken();
      return { redirect: signIn.address(id, backAddress(request, id), state),
        cookie: cookie(request, 'state', state, SIGN_IN_TIME / 1000) };
    },

    'GET /api/auth/:id/back': async ({ request, id, user }) => {
      if (!signIn.has(id)) throw new Problem('Not found.', 404);
      const query = new URL(request.url).searchParams;
      const state = readCookie(request, 'state');
      if (!state || query.get('state') !== state || !query.get('code')) return { redirect: '/#/signin-failed' };
      let person;
      try { person = await signIn.whoIs(id, query.get('code'), backAddress(request, id)); }
      catch (error) { console.error(error.message); return { redirect: '/#/signin-failed' }; }

      const { subject, email, sure } = person;
      const known = await db.get('SELECT user_id FROM identities WHERE provider = ? AND subject = ?', id, subject);
      if (user) { // already logged in: connect it to this account
        if (known && known.user_id !== user.id) return { redirect: '/#/signin-used' };
        await db.run('INSERT INTO identities VALUES (?, ?, ?) ON CONFLICT DO NOTHING', id, subject, user.id);
        await keepEmail(user.id, email);
        return { redirect: '/#/account' };
      }
      if (known) {
        await keepEmail(known.user_id, email);
        return { redirect: '/#/', cookie: await startSession(request, known.user_id) };
      }
      const owner = email && await ownerOf(email);
      if (owner && !sure) return { redirect: '/#/signin-exists' };
      if (owner) {
        await db.run('INSERT INTO identities VALUES (?, ?, ?) ON CONFLICT DO NOTHING', id, subject, owner.id);
        return { redirect: '/#/', cookie: await startSession(request, owner.id) };
      }
      return { redirect: email || !mail ? '/#/username' : '/#/email', cookie: await addNewcomer(request, id, subject, email) };
    },

    // The last step for everyone new: the name other players see.
    'POST /api/username': async ({ request, body }) => {
      const person = await newcomerOf(request);
      if (mail && !person.email) throw new Problem('Add your email first.');
      const username = readUsername(body);
      if (await db.get('SELECT 1 FROM users WHERE username = ?', username)) throw new Problem('That username is taken. Try another one.');
      if (person.email && await ownerOf(person.email)) throw new Problem('That email already has an account. Log in instead.');
      await db.batch([
        ['INSERT INTO users (username, password, created) VALUES (?, ?, ?)', username, NO_PASSWORD, clock()],
        ['INSERT INTO identities SELECT ?, ?, id FROM users WHERE username = ?', person.provider, person.subject, username],
        ...(person.email ? [['INSERT INTO emails SELECT id, ? FROM users WHERE username = ?', person.email, username]] : []),
        ['DELETE FROM newcomers WHERE token_hash = ?', person.token_hash],
        ['DELETE FROM newcomer_details WHERE token_hash = ?', person.token_hash],
      ]);
      const { id } = await db.get('SELECT id FROM users WHERE username = ?', username);
      return { data: { username }, cookie: await startSession(request, id) };
    },

    // Anyone with the code can see what they are being invited to.
    // Everything someone needs to decide before joining: the matches, the players and the money.
    'GET /api/invite/:id': async ({ id, user }) => {
      const league = await db.get(`SELECT l.id, l.name, u.username owner, ${AMOUNTS},
        EXISTS (SELECT 1 FROM members WHERE league_id = l.id AND user_id = ?) joined, COALESCE(i.kind, 'league') kind, COALESCE(i.public, 0) public, COALESCE(i.about, '') about,
        (SELECT format FROM league_rules WHERE league_id = l.id) format, (SELECT dare FROM league_dares WHERE league_id = l.id) dare,
        (SELECT COUNT(*) FROM members WHERE league_id = l.id) members, ${MOST},
        (SELECT COUNT(*) FROM league_matches WHERE league_id = l.id) matches,
        EXISTS (SELECT 1 FROM banned WHERE league_id = l.id AND user_id = ?) banned,
        EXISTS (SELECT 1 FROM paid_leagues WHERE league_id = l.id) ended,
        EXISTS (SELECT 1 FROM deleted_leagues WHERE league_id = l.id) deleted
        FROM leagues l JOIN users u ON u.id = l.owner_id LEFT JOIN league_info i ON i.league_id = l.id WHERE l.code = ?`, user?.id ?? 0, user?.id ?? 0, id.trim().toUpperCase());
      if (!league) throw new Problem('No league has that code. Check it with your friend.', 404);
      const { id: number, ended, banned, deleted, ...shown } = league, duel = league.kind === 'duel', taken = duel && league.members > 1;
      const matches = await matchesOf(number), started = matches[0].kickoff <= clock();
      const closed = league.joined ? null : duel && !duels ? 'One-on-one is off for now. Start or join a league instead.' : deleted ? 'This one was deleted.' : ended ? (duel ? `This ${bet} was called off or is over.` : 'This league is over.')
        : banned ? 'The owner removed you, so you can\u2019t join this one.'
          : taken ? `Someone has already accepted this ${bet}. Ask your friend to start a new one with you.`
            : isOver(matches) ? 'This league is over.'
              : started && duel ? 'This challenge has already started, so nobody can accept it now.'
                : !duel && clock() >= matches[0].kickoff - LOCK ? 'It\u2019s less than 30 minutes to the first match, or it has started, so nobody can join now.'
                  : league.members >= league.most ? 'This league is full.' : null;
      const secret = (duel && closed) || deleted; // a bet that is taken or over is nobody else's business
      return { data: { ...shown, about: aboutOf(league), dare: secret ? null : league.dare, amounts: amountsOf(league), joined: !!league.joined, ended: !!ended, closed,
        ...(league.joined ? { id: number } : {}),
        fixtures: secret ? [] : matches.map((m) => ({ competition: m.competition, home: m.home, away: m.away, kickoff: m.kickoff,
          status: m.status, homeScore: m.home_score, awayScore: m.away_score })),
        players: secret ? [] : await db.all(`SELECT u.username, (SELECT COUNT(*) FROM trophies t WHERE t.user_id = u.id
            AND t.time > ? AND t.source NOT LIKE 'duel:%') trophies
          FROM members x JOIN users u ON u.id = x.user_id WHERE x.league_id = ? ORDER BY x.joined, u.id`, clock() - BADGE_TIME, number),
        ...(duel ? { cancelUntil: matches[0].kickoff - BET_STOP } : {}) } };
    },

    // The front page's champions. Only winners of public leagues and the National League can be here, and only if they said yes themselves.
    'GET /api/champions': async () => ({ data: (await db.all(`SELECT u.username, f.source, t.name, s.points, s.players FROM front_names f
        JOIN trophies t ON t.user_id = f.user_id AND t.source = f.source AND t.place = 1 JOIN trophy_stories s ON s.user_id = f.user_id AND s.source = f.source
        JOIN users u ON u.id = f.user_id
      WHERE ${ON_FRONT} AND NOT EXISTS (SELECT 1 FROM suspended WHERE user_id = f.user_id) ORDER BY t.time DESC, u.username LIMIT 3`))
      .map(({ source, ...c }) => ({ ...c, kind: source.split(':')[0] })) }),

    'POST /api/champions': async ({ user, body }) => {
      needs(user);
      const source = String(body.source ?? '');
      if (!body.show) {
        await db.run('DELETE FROM front_names WHERE user_id = ? AND source = ?', user.id, source);
        return { data: { show: false } };
      }
      const { changes } = await db.run(`INSERT INTO front_names SELECT t.user_id, t.source, ? FROM trophies t WHERE t.user_id = ? AND t.source = ? AND t.place = 1 AND ${ON_FRONT}
        ON CONFLICT DO UPDATE SET time = excluded.time`, clock(), user.id, source);
      if (!changes) throw new Problem('Only the champion of a public league or the National League can be on the front page.');
      return { data: { show: true } };
    },

    // The National League: this weekend's matches, your scores and both tables. Anyone can look. Nobody gets anyone else's scores.
    // ?full=1 lists 100 players instead of 10, for the full-screen table.
    'GET /api/national': async ({ user, request }) => {
      const data = await showNational(db, user?.id, clock(), EDIT_STOP, new URL(request.url).searchParams.has('full'));
      return { data: { ...data, front: data.last ? await onFront(`national:${data.last.season}`, user) : null } };
    },

    'POST /api/national': async ({ user, body }) => {
      needs(user);
      if (body.remove !== undefined) {
        if (!await removePick(db, user.id, String(body.remove), clock(), EDIT_STOP)) throw new Problem(TOO_LATE);
        return { data: { removed: true } };
      }
      const list = readPredictions(body), kept = await savePicks(db, user.id, list, clock(), EDIT_STOP);
      const held = kept.length === list.length ? [] : await db.all('SELECT match_id "match", home, away FROM national_picks WHERE user_id = ?', user.id);
      return { data: { saved: kept.length, refused: list.length - kept.length, matches: kept, ...(held.length && { held: refusedOnly(held, list, kept) }) } };
    },

    'GET /api/players/:id': async ({ user, id }) => {
      needs(user);
      const player = await db.get('SELECT id, username, created FROM users WHERE username = ?', id);
      if (!player) throw new Problem('No player has that username.', 404);
      const round = await db.get('SELECT season FROM national_rounds ORDER BY friday DESC LIMIT 1');
      const [counts, trophies, career, now, best] = await Promise.all([
        db.get(`SELECT COALESCE(SUM(place = 1 AND source NOT LIKE 'duel:%'), 0) first,
          COALESCE(SUM(place = 2), 0) second, COALESCE(SUM(place = 3), 0) third,
          COALESCE(SUM(source LIKE 'duel:%'), 0) duels FROM trophies WHERE user_id = ?`, player.id),
        db.all(`SELECT t.source, t.place, t.name, t.time, s.players, s.points, s.picks FROM trophies t LEFT JOIN trophy_stories s ON s.user_id = t.user_id AND s.source = t.source
          WHERE t.user_id = ? ORDER BY t.time DESC LIMIT 20`, player.id),
        careerOf(db, player.id),
        round && standing(db, `season:${round.season}`, player.id),
        db.get('SELECT season, position, players FROM national_finishes WHERE user_id = ? ORDER BY position, players DESC LIMIT 1', player.id)]);
      return { data: { username: player.username, you: player.id === user.id, joined: player.created, ...counts, career,
        national: now ? { ...now, season: round.season } : null, best: best ?? null,
        trophies: trophies.map(({ source, ...t }) => ({ kind: source.split(':')[0], ...t })) } };
    },

    // Public leagues that can still be joined, a page at a time. Nobody can join from 30 minutes before the first match, so they leave then. One-on-ones are always private. Anyone can look, even logged out.
    // Your own come first. The rest are ordered by a score:
    //   1 for each player who has predicted, 2 for each person who joined in the last two days (up to 20 people each),
    //   5 for being less than a day old, and 3 when the next match is less than a day away. The owner never counts.
    'GET /api/explore': async ({ user, request }) => {
      const query = new URL(request.url).searchParams, me = user?.id ?? 0, now = clock();
      const skip = Math.min(Math.max(Number.parseInt(query.get('skip'), 10) || 0, 0), 100_000);
      const list = await db.all(`SELECT *, MIN(active, 20) + 2 * MIN(fresh, 20)
          + CASE WHEN created > ? THEN 5 ELSE 0 END + CASE WHEN next < ? THEN 3 ELSE 0 END score FROM (
        SELECT l.id, l.name, l.code, l.created, u.username owner, l.owner_id = ? mine, i.kind, i.about, ${AMOUNTS},
          (SELECT format FROM league_rules WHERE league_id = l.id) format,
          (SELECT COUNT(*) FROM members WHERE league_id = l.id) members, ${MOST},
          (SELECT COUNT(DISTINCT user_id) FROM predictions WHERE league_id = l.id AND user_id != l.owner_id) active,
          (SELECT COUNT(*) FROM members WHERE league_id = l.id AND user_id != l.owner_id AND joined > ?) fresh,
          COUNT(*) matches, MIN(m.kickoff) first, MAX(m.kickoff) end,
          MIN(CASE WHEN m.status = 'SCHEDULED' THEN m.kickoff END) loose,
          MIN(CASE WHEN m.kickoff > ? THEN m.kickoff END) next,
          MAX(CASE WHEN m.status IN ('TIMED','SCHEDULED') THEN m.kickoff END) last
        FROM league_info i JOIN leagues l ON l.id = i.league_id JOIN users u ON u.id = l.owner_id
          JOIN league_matches x ON x.league_id = l.id JOIN matches m ON m.id = x.match_id
        WHERE i.public = 1 AND i.kind = 'league'
          AND (l.owner_id = ? OR NOT EXISTS (SELECT 1 FROM members WHERE league_id = l.id AND user_id = ?))
          AND NOT EXISTS (SELECT 1 FROM banned WHERE league_id = l.id AND user_id = ?)
          AND NOT EXISTS (SELECT 1 FROM suspended WHERE user_id = l.owner_id)
          AND (SELECT COUNT(*) FROM reports WHERE league_id = l.id AND user_id = 0 AND handled = 0) < ?
        GROUP BY l.id)
        WHERE first > ? AND last > ? AND members < most
        ORDER BY mine DESC, score DESC, created DESC, id DESC LIMIT ? OFFSET ?`,
        now - DAY, now + DAY, me, now - 2 * DAY, now, me, me, me, REPORTS_TO_HIDE,
        now + LOCK, now, DISCOVER_PAGE, skip);
      return { data: list.map(({ id, mine, score, active, fresh, ...l }) => ({ ...l, about: aboutOf(l), amounts: amountsOf(l), ...(mine ? { mine: true, id } : {}) })) };
    },

    // Team name to picture address. Teams without one show their letters instead.
    'GET /api/badges': async () => ({ data: await allBadges(db) }),

    'GET /api/matches': async ({ user }) => {
      needs(user);
      if (useSamples) await addSamples(db, clock());
      const names = Object.values(COMPETITIONS).map((c) => c[1]);
      const list = await db.all(`SELECT id, competition, home, away, kickoff, status FROM matches
        WHERE kickoff > ? AND status IN ('TIMED','SCHEDULED') AND sample = ? AND competition IN (${names.map(() => '?')})
        ORDER BY kickoff, home`, clock() + LOCK, useSamples ? 1 : 0, ...names);
      return { data: list.map((m) => ({ ...m, ...placeOf(m.competition) })) };
    },

    // The one you entered last comes first.
    'GET /api/leagues': async ({ user }) => {
      needs(user);
      const list = await db.all(`SELECT l.id, l.name, COALESCE(i.about, '') about, ${AMOUNTS}, COALESCE(i.kind, 'league') kind, COALESCE(i.public, 0) public,
        (SELECT u.username FROM members o JOIN users u ON u.id = o.user_id
          WHERE i.kind = 'duel' AND o.league_id = l.id AND o.user_id != me.user_id) opponent,
        (SELECT COUNT(*) FROM members WHERE league_id = l.id) members, ${MOST},
        (SELECT COUNT(*) FROM league_matches WHERE league_id = l.id) matches,
        (SELECT COUNT(*) FROM league_matches x JOIN matches m ON m.id = x.match_id
          WHERE x.league_id = l.id AND m.kickoff > ? AND m.status IN ('TIMED','SCHEDULED')
          AND NOT EXISTS (SELECT 1 FROM predictions p WHERE p.league_id = l.id
            AND p.match_id = m.id AND p.user_id = ?)) todo,
        (SELECT MIN(m.kickoff) FROM league_matches x JOIN matches m ON m.id = x.match_id
          WHERE x.league_id = l.id AND m.kickoff > ? AND m.status IN ('TIMED','SCHEDULED')
          AND NOT EXISTS (SELECT 1 FROM predictions p WHERE p.league_id = l.id
            AND p.match_id = m.id AND p.user_id = ?)) due,
        (SELECT json_object('home', m.home, 'away', m.away, 'kickoff', m.kickoff, 'status', m.status) FROM league_matches x JOIN matches m ON m.id = x.match_id
          WHERE x.league_id = l.id AND m.kickoff > ? AND m.status IN ('TIMED','SCHEDULED')
          AND NOT EXISTS (SELECT 1 FROM predictions p WHERE p.league_id = l.id AND p.match_id = m.id AND p.user_id = ?) ORDER BY m.kickoff, m.home LIMIT 1) missing,
        (SELECT json_group_array(json(pick)) FROM (SELECT json_object('home', m.home, 'away', m.away, 'kickoff', m.kickoff, 'status', m.status) pick FROM predictions p JOIN matches m ON m.id = p.match_id
          WHERE p.league_id = l.id AND p.user_id = ? AND m.kickoff > ? AND m.status IN ('TIMED','SCHEDULED') ORDER BY m.kickoff, m.home LIMIT 2)) locks,
        (SELECT COUNT(*) FROM predictions p WHERE p.league_id = l.id AND p.user_id = ?) saved, ${OLD_NAME},
        NOT EXISTS (SELECT 1 FROM league_matches x JOIN matches m ON m.id = x.match_id
          WHERE x.league_id = l.id AND m.status NOT IN ('FINISHED','CANCELLED','AWARDED')) over,
        (SELECT json_object('first', MIN(m.kickoff), 'end', MAX(m.kickoff), 'loose', MIN(CASE WHEN m.status = 'SCHEDULED' THEN m.kickoff END),
            'next', MIN(CASE WHEN m.kickoff > ? THEN m.kickoff END), 'live', SUM(m.status IN ('IN_PLAY','PAUSED')),
            'done', SUM(m.status IN ('FINISHED','CANCELLED','AWARDED')))
          FROM league_matches x JOIN matches m ON m.id = x.match_id WHERE x.league_id = l.id) time
        FROM leagues l JOIN members me ON me.league_id = l.id AND me.user_id = ?
        LEFT JOIN league_info i ON i.league_id = l.id ORDER BY me.joined DESC, l.created DESC, l.id DESC`, clock(), user.id, clock(), user.id, clock(), user.id, user.id, clock() + EDIT_STOP, user.id, clock(), user.id);
      // Your place in every league that is being played, the same as in its own table.
      const going = list.map((l) => ({ ...l, time: JSON.parse(l.time) })).filter((l) => !l.over && l.time.first <= clock()).map((l) => l.id);
      const players = !going.length ? [] : await db.all(`SELECT x.league_id league, u.id, u.username, COALESCE(SUM(CASE WHEN m.id IS NOT NULL THEN ${SCORE_SQL} END), 0) points, ${COUNTS_SQL}, ${nearSql('x.league_id')}
        FROM members x JOIN users u ON u.id = x.user_id
          LEFT JOIN predictions p ON p.league_id = x.league_id AND p.user_id = x.user_id
          LEFT JOIN matches m ON m.id = p.match_id AND ${COUNTS_NOW}
        WHERE x.league_id IN (SELECT value FROM json_each(?)) GROUP BY x.league_id, u.id`, JSON.stringify(going));
      const counted = new Set(!going.length ? [] : (await db.all(`SELECT DISTINCT x.league_id id FROM league_matches x JOIN matches m ON m.id = x.match_id
        WHERE x.league_id IN (SELECT value FROM json_each(?)) AND ${COUNTS_NOW}`, JSON.stringify(going))).map((l) => l.id));
      const placeIn = (id) => {
        if (!counted.has(id)) return null;
        const you = rank(players.filter((p) => p.league === id)).find((p) => p.id === user.id);
        return { spot: you.spot, points: you.points };
      };
      return { data: list.map((l) => ({ ...l, you: placeIn(l.id), about: aboutOf(l), over: !!l.over, time: JSON.parse(l.time), missing: JSON.parse(l.missing ?? 'null'), locks: JSON.parse(l.locks), amounts: amountsOf(l) })) };
    },

    // Makes a link that shows how an ended league went. Only its players can, and until one does nobody outside sees it.
    'POST /api/leagues/:id/result': async ({ user, id }) => {
      needs(user);
      const league = await findLeague(id, user);
      if (!isOver(await matchesOf(league.id))) throw new Problem('You can share the result when every match is over.');
      await db.run('INSERT INTO shared_results VALUES (?, ?, ?) ON CONFLICT DO NOTHING', league.id, newCode(12), clock());
      return { data: await db.get('SELECT code FROM shared_results WHERE league_id = ?', league.id) };
    },

    // Anyone with that link can open this. It never has the money, the invite code or the losers' predictions.
    'GET /api/result/:id': async ({ id }) => {
      const league = await db.get(`SELECT l.*, COALESCE(i.kind, 'league') kind, 0 public, '' about, NULL format, NULL amounts FROM shared_results s
        JOIN leagues l ON l.id = s.league_id LEFT JOIN league_info i ON i.league_id = l.id
        WHERE s.code = ? AND NOT EXISTS (SELECT 1 FROM deleted_leagues WHERE league_id = l.id)`, id.toUpperCase());
      if (!league) throw new Problem('No result has that link. Ask your friend to send it again.', 404);
      const all = await showLeague(league, { id: 0 });
      if (!all.over) throw new Problem('This one isn\u2019t over yet.', 404);
      const level = all.table.filter((p) => p.position === 1);
      const winners = level.length === all.table.length || !level[0].points ? [] : level.slice(0, 3).map((p) => p.username);
      return { data: { name: all.name, kind: all.kind, winners, level: level.length,
        table: all.table.map(({ username, position, spot, points, exact, difference, winner, wrong, off }) => ({ username, position, spot, points, exact, difference, winner, wrong, off })),
        matches: all.matches.map(({ competition, home, away, kickoff, status, homeScore, awayScore, others }) => ({ competition, home, away, kickoff, status, homeScore, awayScore,
          picks: others.filter((p) => winners.includes(p.username)).map((p) => ({ username: p.username, home: p.home, away: p.away, points: p.points })) })) } };
    },

    // Everything the player was in that has ended, newest first, with how it finished.
    'GET /api/history': async ({ user, request }) => {
      needs(user);
      const skip = Math.min(Math.max(Number.parseInt(new URL(request.url).searchParams.get('skip'), 10) || 0, 0), 100_000);
      const list = await db.all(`SELECT l.id, l.name, COALESCE(i.kind, 'league') kind, COALESCE(i.public, 0) public, MAX(m.kickoff) ended, COUNT(*) matches, ${OLD_NAME},
          (SELECT SUM(amount) FROM wallet WHERE league_id = l.id AND user_id = me.user_id
            AND EXISTS (SELECT 1 FROM paid_leagues WHERE league_id = l.id)) money
        FROM members me JOIN leagues l ON l.id = me.league_id LEFT JOIN league_info i ON i.league_id = l.id
          JOIN league_matches x ON x.league_id = l.id JOIN matches m ON m.id = x.match_id
        WHERE me.user_id = ? GROUP BY l.id HAVING SUM(m.status NOT IN ('FINISHED','CANCELLED','AWARDED')) = 0
        ORDER BY ended DESC, l.id DESC LIMIT ? OFFSET ?`, user.id, HISTORY_PAGE, skip);
      const players = await db.all(`SELECT x.league_id league, u.id, u.username, COALESCE(SUM(CASE WHEN m.id IS NOT NULL THEN ${SCORE_SQL} END), 0) points, ${COUNTS_SQL}, ${nearSql('x.league_id')}
        FROM members x JOIN users u ON u.id = x.user_id
          LEFT JOIN predictions p ON p.league_id = x.league_id AND p.user_id = x.user_id
          LEFT JOIN matches m ON m.id = p.match_id AND m.status = 'FINISHED' AND m.home_score IS NOT NULL AND m.away_score IS NOT NULL
        WHERE x.league_id IN (SELECT value FROM json_each(?)) GROUP BY x.league_id, u.id`, JSON.stringify(list.map((l) => l.id)));
      return { data: list.map((l) => {
        const table = rank(players.filter((p) => p.league === l.id)), you = table.find((p) => p.id === user.id);
        return { ...l, money: money ? l.money : null, exact: you.exact, public: !!l.public, players: table.length, position: you.position, spot: you.spot, points: you.points,
          winners: table.filter((p) => p.position === 1).map((p) => ({ username: p.username, points: p.points, you: p.id === user.id })).slice(0, 3),
          level: table.filter((p) => p.position === 1).length };
      }) };
    },

    // Titles for the card on Home. My Record also asks for the most points in one league or one-on-one.
    'GET /api/titles': async ({ user, request }) => {
      needs(user);
      const wins = await db.get(`SELECT COALESCE(SUM(place = 1 AND source NOT LIKE 'duel:%'), 0) titles, COALESCE(SUM(source LIKE 'duel:%'), 0) duels FROM trophies WHERE user_id = ?`, user.id);
      const latest = await db.get('SELECT source, place, name FROM trophies WHERE user_id = ? ORDER BY time DESC, place LIMIT 1', user.id);
      const more = !new URL(request.url).searchParams.has('best') ? {} : await db.get(`SELECT COALESCE(MAX(n), 0) best, COUNT(*) played FROM (SELECT SUM(${SCORE_SQL}) n
        FROM members x JOIN predictions p ON p.league_id = x.league_id AND p.user_id = x.user_id JOIN matches m ON m.id = p.match_id
        WHERE x.user_id = ? AND m.status = 'FINISHED' AND m.home_score IS NOT NULL AND m.away_score IS NOT NULL GROUP BY x.league_id)`, user.id);
      return { data: { ...wins, ...more, latest: latest ? { kind: latest.source.split(':')[0], place: latest.place, name: latest.name } : null } };
    },

    'POST /api/leagues': async ({ user, body }) => {
      needs(user);
      const name = String(body.name ?? '').trim().slice(0, 40);
      // A rematch brings the same players into a new league.
      const old = body.rematch ? await findLeague(body.rematch, user) : null;
      const kind = (old?.kind ?? body.kind) === 'duel' ? 'duel' : 'league';
      if (kind === 'duel' && !duels) throw new Problem('One-on-one is off for now. Start a league instead.');
      if (old && kind === 'league' && old.owner_id !== user.id) {
        throw new Problem('Only the person who made the league can start a rematch.', 403);
      }
      if (old && !isOver(await matchesOf(old.id))) throw new Problem('Finish this one before starting a rematch.');
      const duel = kind === 'duel';
      const about = duel || !money ? '' : String(body.about ?? '').trim().slice(0, ABOUT_LENGTH);
      const format = duel ? 'winner' : !money ? 'fun' : FORMATS.includes(body.format) ? body.format : null;
      const amounts = !money ? null : duel ? readBet(body.amounts) : readAmounts(format, body.amounts);
      const dare = readDare(body.dare, !duel && body.public === true);
      const ids = [...new Set(Array.isArray(body.matches) ? body.matches.map(String) : [])];
      if (name.length < 2) throw new Problem(`Give your ${kind === 'duel' ? 'challenge' : 'league'} a name.`);
      const most = duel ? null : readLimit(body.most);
      if (old && !duel && !amounts && (await db.get('SELECT COUNT(*) n FROM members WHERE league_id = ?', old.id)).n > most) {
        throw new Problem('The same players are added for you, and there are more of them than that. Choose a higher number of players.');
      }
      if (!ids.length) throw new Problem('Pick at least one match.');
      if (!duel && ids.length < fewest) throw new Problem(`Pick at least ${fewest} matches for a league. With fewer, too many players end up level.`);
      if (ids.length > MAX_MATCHES) throw new Problem(`Pick at most ${MAX_MATCHES} matches.`);
      const found = await db.all(`SELECT * FROM matches WHERE id IN (${ids.map(() => '?')})`, ...ids);
      if (found.length !== ids.length || found.some((m) => !isOpen(m, clock()))) {
        throw new Problem('One of those matches has already started. Refresh the page and pick again.');
      }
      let code;
      do code = newCode(); while (await db.get('SELECT 1 FROM leagues WHERE code = ?', code));
      const [{ id }] = await spend(user, [
        ['INSERT INTO leagues (name, code, owner_id, created) VALUES (?, ?, ?, ?)', name, code, user.id, clock()],
        [`INSERT INTO members SELECT id, owner_id, created FROM leagues WHERE code = ?`, code],
        ['INSERT INTO league_info SELECT id, ?, ?, ? FROM leagues WHERE code = ?', kind, !duel && body.public === true ? 1 : 0, about, code],
        ['INSERT INTO closest_leagues SELECT id FROM leagues WHERE code = ?', code],
        ...(most ? [['INSERT INTO league_limits SELECT id, ? FROM leagues WHERE code = ?', most, code]] : []),
        ...(format ? [['INSERT INTO league_rules SELECT id, ? FROM leagues WHERE code = ?', format, code]] : []),
        ...(dare ? [['INSERT INTO league_dares SELECT id, ? FROM leagues WHERE code = ?', dare, code]] : []),
        ...(amounts ? [['INSERT INTO league_amounts SELECT id, ?, ? FROM leagues WHERE code = ?', ...amounts, code], stake(user.id, code, amounts[0], clock())] : []),
        // With an amount, everyone has to agree again by joining, so nobody is added for them.
        ...(old && !amounts ? [
          [`INSERT INTO members SELECT l.id, o.user_id, l.created FROM members o JOIN leagues l ON l.code = ?
            WHERE o.league_id = ? ON CONFLICT DO NOTHING`, code, old.id],
        ] : []),
        ...(old ? [
          ['INSERT INTO banned SELECT l.id, b.user_id FROM banned b JOIN leagues l ON l.code = ? WHERE b.league_id = ?', code, old.id],
        ] : []),
        ...ids.map((m) => ['INSERT INTO league_matches SELECT id, ? FROM leagues WHERE code = ?', m, code]),
      ]);
      return { data: { id } };
    },

    'POST /api/join': async ({ user, body }) => {
      needs(user);
      const league = await db.get(`SELECT l.id, l.code, i.kind, ${MOST}, (SELECT first FROM league_amounts WHERE league_id = l.id) amount
        FROM leagues l LEFT JOIN league_info i ON i.league_id = l.id WHERE l.code = ?`, String(body.code ?? '').trim().toUpperCase());
      if (!league) throw new Problem('No league has that code. Check it with your friend.', 404);
      if (await isMember(league.id, user)) return { data: { id: league.id } };
      if (await db.get('SELECT 1 FROM banned WHERE league_id = ? AND user_id = ?', league.id, user.id)) {
        throw new Problem('The owner removed you, so you can\u2019t join this one.', 403);
      }
      const duel = league.kind === 'duel';
      if (duel && !duels) throw new Problem('One-on-one is off for now. Start or join a league instead.');
      if (duel && await db.get(`SELECT 1 FROM league_matches x JOIN matches m ON m.id = x.match_id
        WHERE x.league_id = ? AND m.kickoff <= ?`, league.id, clock())) {
        throw new Problem('This challenge has already started, so nobody can accept it now.');
      }
      if (!duel && await db.get(`SELECT 1 FROM league_matches x JOIN matches m ON m.id = x.match_id
        WHERE x.league_id = ? AND m.kickoff <= ?`, league.id, clock() + LOCK)) {
        throw new Problem('It\u2019s less than 30 minutes to the first match, or it has started, so nobody can join now.');
      }
      if (await isDeleted(league.id)) throw new Problem('This one was deleted.');
      const { staked, paid } = await state(league.id);
      if (paid) throw new Problem(duel ? `This ${bet} was called off or is over.` : 'This league is over.');
      if (money && body.amount !== undefined && body.amount !== league.amount) {
        throw new Problem('The amount for this league has changed. Open the invite again to see it.');
      }
      await spend(user, [
        [`INSERT INTO members SELECT ?, ?, ? WHERE
          (SELECT COUNT(*) FROM members WHERE league_id = ?) < ?
          AND NOT EXISTS (SELECT 1 FROM paid_leagues WHERE league_id = ?) ON CONFLICT DO NOTHING`,
          league.id, user.id, clock(), league.id, duel ? 2 : league.most, league.id],
        ...(staked && league.amount ? [stake(user.id, league.code, league.amount, clock())] : []),
      ]);
      if (!await isMember(league.id, user)) throw new Problem(duel ? 'Someone has already accepted this challenge.' : 'This league is full.');
      await db.batch(someoneJoined(league.id, user.id, clock()));
      return { data: { id: league.id } };
    },

    'GET /api/leagues/:id': async ({ user, id }) => {
      needs(user);
      return { data: await showLeague(await findLeague(id, user), user) };
    },

    'POST /api/leagues/:id/predictions': async ({ user, id, body }) => {
      needs(user);
      const league = await findLeague(id, user);
      // Taking a saved score away follows the same rule as changing it, so nobody gets around the 30 minutes.
      if (body.remove !== undefined) {
        const { changes } = await db.run(`DELETE FROM predictions WHERE league_id = ? AND user_id = ? AND match_id = ?
          AND (SELECT kickoff FROM matches WHERE id = predictions.match_id AND status IN ('TIMED','SCHEDULED')) > ?`, league.id, user.id, String(body.remove), clock() + EDIT_STOP);
        if (!changes) throw new Problem(TOO_LATE);
        return { data: { removed: true } };
      }
      const list = readPredictions(body);
      // The database checks the times as it saves: new scores until kick-off, changes until 30 minutes before.
      // "created" stays the same, so a match in several leagues still counts by its first prediction.
      const results = await db.batch(list.map((p) => [`INSERT INTO predictions
        SELECT x.league_id, ?, m.id, ?, ?, ? FROM league_matches x JOIN matches m ON m.id = x.match_id
        WHERE x.league_id = ? AND m.id = ? AND m.kickoff > ? AND m.status IN ('TIMED','SCHEDULED')
        ON CONFLICT DO UPDATE SET home = excluded.home, away = excluded.away
          WHERE (SELECT kickoff FROM matches WHERE id = excluded.match_id) > ? AND ${NOT_NEWER('predictions')}`,
        user.id, p.home, p.away, clock(), league.id, String(p.match), clock(), clock() + EDIT_STOP, ...lastKnown(p)]));
      const kept = list.filter((p, i) => results[i].changes).map((p) => String(p.match)); // the page marks only these as saved
      if (kept.length) await db.batch(someonePredicted(league.id, user.id, clock()));
      const held = kept.length === list.length ? [] : await db.all('SELECT match_id "match", home, away FROM predictions WHERE league_id = ? AND user_id = ?', league.id, user.id);
      return { data: { saved: kept.length, refused: list.length - kept.length, matches: kept, ...(held.length && { held: refusedOnly(held, list, kept) }) } };
    },

    // The owner can list the league on the Discover page, or take it off again.
    'POST /api/leagues/:id/public': async ({ user, id, body }) => {
      needs(user);
      const league = await findLeague(id, user);
      if (league.owner_id !== user.id) throw new Problem('Only the person who made this can do that.', 403);
      const on = body.public === true ? 1 : 0;
      if (on && league.kind === 'duel') throw new Problem('One-on-ones are always private.');
      if (on && await db.get('SELECT 1 FROM hidden_leagues WHERE league_id = ?', league.id)) {
        throw new Problem('The site owner has kept this one off Discover.', 403);
      }
      await db.run(`INSERT INTO league_info (league_id, kind, public) VALUES (?, 'league', ?)
        ON CONFLICT(league_id) DO UPDATE SET public = excluded.public`, league.id, on);
      if (on) await db.run('DELETE FROM league_dares WHERE league_id = ?', league.id); // dares are for friends only
      return { data: { public: !!on } };
    },

    // The owner can add, change or remove the dare until the first match starts.
    'POST /api/leagues/:id/dare': async ({ user, id, body }) => {
      needs(user);
      const league = await findLeague(id, user);
      if (league.owner_id !== user.id) throw new Problem('Only the person who made this can do that.', 403);
      if ((await matchesOf(league.id))[0].kickoff <= clock()) throw new Problem('The first match has started, so the dare can\u2019t change now.');
      const dare = readDare(body.dare, league.kind !== 'duel' && !!league.public);
      await db.run(...(dare ? ['INSERT INTO league_dares VALUES (?, ?) ON CONFLICT(league_id) DO UPDATE SET dare = excluded.dare', league.id, dare]
        : ['DELETE FROM league_dares WHERE league_id = ?', league.id]));
      return { data: { dare } };
    },

    // Anyone can say no to the dare at any time, even after finishing last, and can change their mind.
    'POST /api/leagues/:id/pass': async ({ user, id, body }) => {
      needs(user);
      const league = await findLeague(id, user);
      if (!await db.get('SELECT 1 FROM league_dares WHERE league_id = ?', league.id)) throw new Problem('There\u2019s no dare here any more.');
      await db.run(body.pass === true ? 'INSERT INTO dare_passes VALUES (?, ?) ON CONFLICT DO NOTHING' : 'DELETE FROM dare_passes WHERE league_id = ? AND user_id = ?', league.id, user.id);
      return { data: { passed: body.pass === true } };
    },

    // The owner can change how many players fit until nobody can join any more, but never to fewer than are already in.
    'POST /api/leagues/:id/limit': async ({ user, id, body }) => {
      needs(user);
      const league = await findLeague(id, user);
      if (league.owner_id !== user.id) throw new Problem('Only the person who made this can do that.', 403);
      if (league.kind === 'duel') throw new Problem('A one-on-one is always for two people.');
      if (clock() >= (await matchesOf(league.id))[0].kickoff - LOCK) throw new Problem('It\u2019s less than 30 minutes to the first match, or it has started, so this can\u2019t change now.');
      const most = readLimit(body.most);
      const { changes } = await db.run(`INSERT INTO league_limits SELECT ?, ? WHERE (SELECT COUNT(*) FROM members WHERE league_id = ?) <= ?
        ON CONFLICT DO UPDATE SET most = excluded.most`, league.id, most, league.id, most);
      if (!changes) throw new Problem('More players than that are already in, so choose a higher number.');
      return { data: { most } };
    },

    // The owner can change the rules until the first match starts, so nobody changes them halfway.
    'POST /api/leagues/:id/rules': async ({ user, id, body }) => {
      needs(user);
      if (!money) throw new Problem('Every league is free now, so there are no rules to change. Refresh the page.');
      const league = await findLeague(id, user);
      if (league.owner_id !== user.id) throw new Problem('Only the person who made this can do that.', 403);
      if ((await matchesOf(league.id)).some((m) => m.kickoff <= clock())) {
        throw new Problem('The first match has started, so the rules can\u2019t change now.');
      }
      const duel = league.kind === 'duel';
      const about = duel ? '' : String(body.about ?? '').trim().slice(0, ABOUT_LENGTH);
      const format = duel ? 'winner' : body.format;
      const amounts = duel ? readBet(body.amounts) : readAmounts(format, body.amounts);
      const { n } = await db.get('SELECT COUNT(*) n FROM members WHERE league_id = ?', league.id);
      if (n > 1 && (league.amounts || amounts)) {
        throw new Problem('Someone has joined already, so rules with an amount can\u2019t change now.');
      }
      const { staked, paid } = await stateOf(db, league.id);
      if (paid) throw new Problem('This league is over.');
      const same = staked && JSON.parse(league.amounts)?.[0] === amounts?.[0];
      await spend(user, [
        ['DELETE FROM league_amounts WHERE league_id = ?', league.id],
        ...(amounts ? [['INSERT INTO league_amounts VALUES (?, ?, ?)', league.id, ...amounts]] : []),
        ...(same ? [] : [giveBack(user.id, league.id, clock()), ...(amounts ? [stake(user.id, league.code, amounts[0], clock())] : [])]),
        [`INSERT INTO league_info (league_id, kind, about) VALUES (?, 'league', ?)
          ON CONFLICT(league_id) DO UPDATE SET about = excluded.about`, league.id, about],
        ...(FORMATS.includes(format) ? [[`INSERT INTO league_rules VALUES (?, ?)
          ON CONFLICT(league_id) DO UPDATE SET format = excluded.format`, league.id, format]]
          : [['DELETE FROM league_rules WHERE league_id = ?', league.id]]),
      ]);
      return { data: {} };
    },

    // The play-money wallet. "playing" is what is inside leagues that aren't over yet.
    'GET /api/wallet': async ({ user }) => {
      needs(user);
      if (!money) throw new Problem('Not found.', 404);
      const { playing } = await db.get(`SELECT COALESCE(-SUM(amount), 0) playing FROM wallet w WHERE user_id = ? AND league_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM paid_leagues WHERE league_id = w.league_id)`, user.id);
      const lines = await db.all(`SELECT w.kind, w.amount, w.time, l.name,
        (SELECT x.league_id FROM members x WHERE x.league_id = w.league_id AND x.user_id = w.user_id) league
        FROM wallet w LEFT JOIN leagues l ON l.id = w.league_id WHERE w.user_id = ? ORDER BY w.id DESC LIMIT 50`, user.id);
      return { data: { balance: await balanceOf(db, user.id), playing, lines } };
    },
    'POST /api/wallet/:id': async ({ user, id, body }) => {
      needs(user);
      const n = body.amount;
      if (!money || !['add', 'withdraw'].includes(id)) throw new Problem('Not found.', 404);
      if (!Number.isInteger(n) || n < 1 || n > MAX_BALANCE) throw new Problem('Write the amount as a whole number, like 1000.');
      if (id === 'withdraw') await spend(user, [withdraw(user.id, n, clock())]);
      else {
        if (await balanceOf(db, user.id) + n > MAX_BALANCE) throw new Problem('That\u2019s too much. The most you can hold is \u20A610,000,000.');
        await db.run("INSERT INTO wallet (user_id, league_id, kind, amount, time) VALUES (?, NULL, 'add', ?, ?)", user.id, n, clock());
      }
      return { data: { balance: await balanceOf(db, user.id) } };
    },

    // Reminders: the device asks for our key, then gives us the address to send to.
    'GET /api/push': async ({ user }) => {
      needs(user);
      return { data: { key: (await pushKey(db)).open } };
    },
    'POST /api/push': async ({ request, user, body }) => {
      needs(user);
      if (!isPushAddress(String(body.endpoint))) throw new Problem('This browser can\u2019t get reminders.');
      await db.batch([
        [`INSERT INTO devices VALUES (?, ?, ?)
          ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, site = excluded.site`,
          body.endpoint, user.id, new URL(request.url).origin],
        [`DELETE FROM devices WHERE user_id = ? AND rowid NOT IN
          (SELECT rowid FROM devices WHERE user_id = ? ORDER BY rowid DESC LIMIT 5)`, user.id, user.id],
      ]);
      return { data: {} };
    },
    'POST /api/push/:id': async ({ user, id, body }) => {
      needs(user);
      const device = await db.get('SELECT endpoint, site FROM devices WHERE endpoint = ? AND user_id = ?',
        String(body.endpoint ?? ''), user.id);
      if (id === 'off') {
        if (device) await db.run('DELETE FROM devices WHERE endpoint = ?', device.endpoint);
        return { data: {} };
      }
      if (id !== 'test') throw new Problem('Not found.', 404);
      if (!device || !await sendPush(db, [device], clock(), get)) {
        throw new Problem('The test didn\u2019t go through. Turn reminders off and on, then try again.');
      }
      return { data: {} };
    },

    // The owner removes a player, or a player leaves. Predictions are kept but not shown,
    // so leaving and coming back is not a way to change a locked prediction.
    'POST /api/leagues/:id/remove': async ({ user, id, body }) => {
      needs(user);
      const league = await findLeague(id, user);
      const player = await findPlayer(league, body.username);
      const leaving = player.id === user.id;
      if (!leaving && league.owner_id !== user.id) throw new Problem('Only the person who made this can remove players.', 403);
      if (player.id === league.owner_id) throw new Problem('The person who made this can\u2019t leave it.');
      if (clock() >= (await matchesOf(league.id))[0].kickoff - BET_STOP) {
        throw new Problem('It\u2019s less than 30 minutes to the first match, so everyone stays in.');
      }
      const { staked, paid } = await state(league.id);
      if (paid) throw new Problem('This league is over, so everyone stays in.');
      if (staked && league.kind === 'duel') throw new Problem('Take your money back instead. That ends the bet for both of you.');
      await db.batch([
        ['DELETE FROM members WHERE league_id = ? AND user_id = ?', league.id, player.id],
        giveBack(player.id, league.id, clock()),
        ...(leaving ? [] : [['INSERT INTO banned VALUES (?, ?) ON CONFLICT DO NOTHING', league.id, player.id]]),
        isGone(league.id, player.id),
        ...(leaving ? someoneLeft(league.id, player.id, clock()) : []),
      ]);
      return { data: {} };
    },

    // Either person can call off a one-on-one bet until 30 minutes before its first match. Both stakes go back.
    'POST /api/leagues/:id/cancel': async ({ user, id }) => {
      needs(user);
      const league = await findLeague(id, user);
      const { staked, paid } = await state(league.id);
      if (league.kind !== 'duel' || !staked) throw new Problem('Only one-on-one bets can be called off.');
      if (paid) throw new Problem('This bet is over.');
      if (clock() >= (await matchesOf(league.id))[0].kickoff - BET_STOP) {
        throw new Problem('It\u2019s less than 30 minutes to kick-off, so the bet is locked in.');
      }
      await db.batch(callOff(league.id, clock()));
      return { data: { balance: await balanceOf(db, user.id) } };
    },

    // The person who made a league can delete it until 30 minutes before its first match. After that people's money
    // is locked in, and only the site owner can. Helpers (admins) can't. Everyone gets their stake back.
    'POST /api/leagues/:id/delete': async ({ user, id }) => {
      needs(user);
      const league = runsSite(user) ? await db.get('SELECT * FROM leagues WHERE id = ?', Number(id) || 0) : await findLeague(id, user);
      if (!league || await isDeleted(league.id)) throw new Problem('That league is already gone.', 404);
      if (!runsSite(user)) {
        if (league.owner_id !== user.id) throw new Problem('Only the person who made this can delete it.', 403);
        if (clock() >= (await matchesOf(league.id))[0].kickoff - BET_STOP) {
          throw new Problem('It\u2019s less than 30 minutes to the first match, so this can\u2019t be deleted any more.');
        }
      }
      const { paid } = await stateOf(db, league.id);
      if (!await db.get('SELECT 1 FROM members WHERE league_id = ?', league.id)) throw new Problem(`This ${bet} was already called off.`);
      await db.batch(deleteLeague(league.id, user.id, paid, clock()));
      return { data: {} };
    },

    // The person who made it can change its name once, until 30 minutes before the first match. Every player is told.
    'POST /api/leagues/:id/rename': async ({ user, id, body }) => {
      needs(user);
      const league = await findLeague(id, user), name = String(body.name ?? '').trim().slice(0, 40);
      if (league.owner_id !== user.id) throw new Problem('Only the person who made this can change its name.', 403);
      if (!name) throw new Problem('Write the new name first.');
      if (name === league.name) throw new Problem('That is already its name.');
      if (clock() >= (await matchesOf(league.id))[0].kickoff - LOCK) {
        throw new Problem('It\u2019s less than 30 minutes to the first match, or it has started, so the name can\u2019t change now.');
      }
      const { changes } = await db.run(`INSERT INTO renames (league_id, user_id, old, new, time) SELECT id, ?, name, ?, ? FROM leagues
        WHERE id = ? AND (SELECT COUNT(*) FROM renames WHERE league_id = ?) < ?`, user.id, name, clock(), league.id, league.id, MAX_RENAMES);
      if (!changes) throw new Problem('The name was already changed once, so it stays as it is now.');
      await db.batch([['UPDATE leagues SET name = ? WHERE id = ?', name, league.id], newName(league.id, user.id, league.name, clock())]);
      return { data: { name } };
    },

    // Notices this player hasn't seen yet, or every recent one with ?all=1. See src/news.js.
    'GET /api/news': async ({ user, request }) => {
      needs(user);
      return { data: await newsFor(db, user.id, clock(), new URL(request.url).searchParams.has('all')) };
    },
    'POST /api/news': async ({ user, body }) => {
      needs(user);
      // Clearing takes notices out of the list: one, or everything up to the newest one shown.
      if (body.clear) {
        await db.run('UPDATE notices SET seen = 2 WHERE user_id = ? AND (id = ? OR id <= ?)', user.id, Number(body.id) || 0, Number(body.upTo) || 0);
        return { data: {} };
      }
      // upTo: opening the list marks everything up to its newest one, so a notice that arrives meanwhile stays new.
      await db.run('UPDATE notices SET seen = 1 WHERE user_id = ? AND seen = 0 AND (id = ? OR id <= ?)', user.id, Number(body.id) || 0, Number(body.upTo) || 0);
      return { data: {} };
    },

    'POST /api/leagues/:id/restore': async ({ user, id }) => {
      if (!runsSite(user)) throw new Problem('Not found.', 404);
      const old = await db.get('SELECT * FROM deleted_leagues WHERE league_id = ?', Number(id) || 0);
      if (!old) throw new Problem('That league isn\u2019t deleted.', 404);
      try { await db.batch(restoreLeague(money ? old : { ...old, stakes: '[]' }, clock())); } catch (error) {
        if (isShort(error)) throw new Problem('It can\u2019t come back yet. Someone who was in it no longer has enough play money for their stake.');
        throw error;
      }
      return { data: {} };
    },

    // Every league on the site, private ones too, so the owner can look into a problem. Search by name, code or creator.
    // Visitors, players and what to improve. For the owner, and admins the owner lets see it.
    'GET /api/insights': async ({ user, request }) => {
      if (!runsSite(user) && !user?.numbers) throw new Problem('Not found.', 404);
      const days = Number(new URL(request.url).searchParams.get('days'));
      return { data: await insights(db, [7, 28, 84].includes(days) ? days : 28, clock()) };
    },
    // Adds one to the day's totals. Never says who, and the people who run the site are not counted.
    'POST /api/visit': async ({ request, user, body }) => {
      if (!await roleOf(user) && !await deskUser(request)) await countVisit(db, request, body, clock());
      return { data: {} };
    },

    'GET /api/all-leagues': async ({ user, request }) => {
      if (!runsSite(user)) throw new Problem('Not found.', 404);
      const q = (new URL(request.url).searchParams.get('q') ?? '').trim().slice(0, 60).toLowerCase();
      const list = await db.all(`SELECT l.id, l.name, l.code, u.username owner, COALESCE(i.kind, 'league') kind, d.deleted, b.username deletedBy,
          (SELECT COUNT(*) FROM members WHERE league_id = l.id) members, (SELECT first FROM league_amounts WHERE league_id = l.id) amount,
          (SELECT MIN(m.kickoff) FROM league_matches x JOIN matches m ON m.id = x.match_id WHERE x.league_id = l.id) first,
          NOT EXISTS (SELECT 1 FROM league_matches x JOIN matches m ON m.id = x.match_id
            WHERE x.league_id = l.id AND m.status NOT IN ('FINISHED','CANCELLED','AWARDED')) over
        FROM leagues l JOIN users u ON u.id = l.owner_id LEFT JOIN league_info i ON i.league_id = l.id
          LEFT JOIN deleted_leagues d ON d.league_id = l.id LEFT JOIN users b ON b.id = d.deleted_by
        WHERE (d.league_id IS NOT NULL OR EXISTS (SELECT 1 FROM members WHERE league_id = l.id))
          AND (? = '' OR instr(lower(l.name), ?) OR lower(l.code) = ? OR instr(lower(u.username), ?))
        ORDER BY COALESCE(d.deleted, l.created) DESC LIMIT 30`, q, q, q, q);
      return { data: list.map((l) => ({ ...l, over: !!l.over, amount: money ? l.amount : null })) };
    },

    // Undo a removal: the player can use the invite again.
    'POST /api/leagues/:id/allow': async ({ user, id, body }) => {
      needs(user);
      const league = await findLeague(id, user);
      if (league.owner_id !== user.id) throw new Problem('Only the person who made this can do that.', 403);
      await db.run('DELETE FROM banned WHERE league_id = ? AND user_id = (SELECT id FROM users WHERE username = ?)',
        league.id, String(body.username ?? ''));
      return { data: {} };
    },

    // Report a league, or a player in it when a username is given.
    'POST /api/report': async ({ user, body }) => {
      needs(user);
      if (!REASONS.includes(body.reason)) throw new Problem('Pick a reason.');
      const league = await db.get(`SELECT l.id, COALESCE(i.public, 0) public FROM leagues l
        LEFT JOIN league_info i ON i.league_id = l.id WHERE l.code = ?`, String(body.code ?? ''));
      const member = league && await isMember(league.id, user);
      if (!league || !(member || (league.public && !body.username))) throw new Problem('You are not in this league.', 404);
      const player = body.username ? (await findPlayer(league, body.username)).id : 0;
      if (player === user.id) throw new Problem('You can\u2019t report yourself.');
      await db.run(`INSERT INTO reports (reporter_id, league_id, user_id, reason, created) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT DO NOTHING`, user.id, league.id, player, body.reason, clock());
      return { data: {} };
    },

    // The next two are only for the person who runs the site (SITE_OWNER in .env).
    'GET /api/reports': async ({ user }) => {
      const role = await needsAdmin(user);
      const reports = await db.all(`SELECT r.league_id league, r.user_id player, l.name, COALESCE(i.about, '') about, (SELECT dare FROM league_dares WHERE league_id = l.id) dare,
          o.username owner, u.username, COUNT(*) people, GROUP_CONCAT(DISTINCT r.reason) reasons, MAX(r.created) latest
        FROM reports r JOIN leagues l ON l.id = r.league_id JOIN users o ON o.id = l.owner_id
          LEFT JOIN league_info i ON i.league_id = l.id LEFT JOIN users u ON u.id = r.user_id
        WHERE r.handled = 0 GROUP BY r.league_id, r.user_id ORDER BY people DESC, latest DESC LIMIT 100`);
      const locked = await db.all('SELECT u.username FROM suspended s JOIN users u ON u.id = s.user_id ORDER BY u.username LIMIT 200');
      const admins = role === 'owner' ? await db.all('SELECT u.username FROM admins a JOIN users u ON u.id = a.user_id ORDER BY a.added') : [];
      return { data: { role, reports: reports.map((r) => ({ ...r, about: r.dare ? `Dare: ${r.dare}` : aboutOf(r) })), locked: locked.map((u) => u.username), admins: admins.map((u) => u.username) } };
    },

    'POST /api/reports': async ({ user, body }) => {
      const role = await needsAdmin(user);
      const league = Number(body.league) || 0, player = Number(body.player) || 0;
      if (!await db.get('SELECT 1 FROM reports WHERE league_id = ? AND user_id = ?', league, player)) throw new Problem('Not found.', 404);
      if (body.act === true && player === user.id) throw new Problem('You can\u2019t lock your own account.');
      if (role !== 'owner') {
        const { owner_id } = await db.get('SELECT owner_id FROM leagues WHERE id = ?', league);
        if (player ? player === user.id : owner_id === user.id) throw new Problem('This report is about you, so someone else has to decide.', 403);
        if (body.act === true && player && await roleOf(await db.get('SELECT id, username FROM users WHERE id = ?', player))) throw new Problem('Only the site owner can lock an admin.', 403);
      }
      const action = body.act !== true ? []
        : player ? [['INSERT INTO suspended VALUES (?) ON CONFLICT DO NOTHING', player], FORGET_TABLES, ['DELETE FROM sessions WHERE user_id = ?', player], ['DELETE FROM desks WHERE user_id = ?', player], ['DELETE FROM admins WHERE user_id = ?', player], ['DELETE FROM desk_keys WHERE user_id = ?', player]]
          : [['INSERT INTO hidden_leagues VALUES (?) ON CONFLICT DO NOTHING', league],
            ['UPDATE league_info SET public = 0 WHERE league_id = ?', league]];
      await db.batch([...action, ['UPDATE reports SET handled = 1 WHERE league_id = ? AND user_id = ?', league, player]]);
      return { data: {} };
    },

    // Lets a locked-out player log in again.
    'POST /api/unlock': async ({ user, body }) => {
      await needsAdmin(user);
      await db.batch([['DELETE FROM suspended WHERE user_id = (SELECT id FROM users WHERE username = ?)', String(body.username ?? '').trim()], FORGET_TABLES]);
      return { data: {} };
    },

    // ?find=name looks for one player by their whole username, so the owner can't assign the wrong person by accident.
    'GET /api/admins': async ({ user, request }) => {
      if (!runsSite(user)) throw new Problem('Not found.', 404);
      const find = new URL(request.url).searchParams.get('find');
      if (find !== null) {
        const person = await db.get(`SELECT id, username, created, (SELECT COUNT(*) FROM members WHERE user_id = users.id) leagues,
          EXISTS (SELECT 1 FROM suspended WHERE user_id = users.id) locked FROM users WHERE username = ? AND username NOT LIKE 'deleted-%'`, find.trim());
        return { data: person ? { username: person.username, created: person.created, leagues: person.leagues, locked: !!person.locked, role: await roleOf(person) } : null };
      }
      return { data: (await db.all(`SELECT u.username, a.added, EXISTS (SELECT 1 FROM desk_keys WHERE user_id = u.id) ready, COALESCE(s.numbers, 0) numbers, s.last FROM admins a JOIN users u ON u.id = a.user_id
        LEFT JOIN staff s ON s.user_id = u.id ORDER BY a.added`)).map((a) => ({ ...a, ready: !!a.ready, numbers: !!a.numbers })) };
    },
    // Only the site owner can add or remove admins, so an admin can never make more of them.
    'POST /api/admins': async ({ user, body }) => {
      if (!runsSite(user)) throw new Problem('Not found.', 404);
      const numbers = body.numbers === true ? 1 : 0;
      const person = await db.get('SELECT u.id, u.username, a.added FROM users u LEFT JOIN admins a ON a.user_id = u.id WHERE u.username = ?', String(body.username ?? '').trim());
      if (!person) throw new Problem('No player has that username. They need to sign up on Comeboard first.');
      if (runsSite(person)) throw new Problem('You already run the site.');
      if (body.on !== true) {
        await db.batch(['admins', 'desks', 'staff', 'desk_keys'].map((table) => [`DELETE FROM ${table} WHERE user_id = ?`, person.id]));
        return { data: { username: person.username } };
      }
      if (await db.get('SELECT 1 FROM suspended WHERE user_id = ?', person.id)) throw new Problem('That player is locked out. Unlock them first.');
      // key is a password only for the dashboard. It is needed the first time, and given again when they forget it. Their player password is never touched.
      const given = body.key !== undefined || !person.added;
      if (given && !isKey(body.key)) throw new Problem('Refresh the page and try again.');
      await db.batch([['INSERT INTO admins VALUES (?, ?) ON CONFLICT DO NOTHING', person.id, clock()],
        ...(body.numbers === undefined ? [['INSERT INTO staff VALUES (?, 0, 0, 0, NULL) ON CONFLICT DO NOTHING', person.id]]
          : [['INSERT INTO staff VALUES (?, 0, 0, ?, NULL) ON CONFLICT DO UPDATE SET numbers = excluded.numbers', person.id, numbers]]),
        ...(given ? [['INSERT INTO desk_keys VALUES (?, ?) ON CONFLICT DO UPDATE SET password = excluded.password', person.id, await hashKey(body.key)],
          ['DELETE FROM desks WHERE user_id = ?', person.id], ['DELETE FROM failures WHERE username = ?', `desk:${person.username.toLowerCase()}`]] : [])]);
      return { data: { username: person.username } };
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
      await payWinners(db, clock());
      return { data: { played: list.length } };
    },
  };

  function needs(user) { if (!user) throw new Problem('Please log in first.', 401); }
  async function needsAdmin(user) {
    const role = await roleOf(user);
    if (!role) throw new Problem('Not found.', 404);
    return role;
  }
  const isOver = (matches) => matches.every((m) => ['FINISHED', 'CANCELLED', 'AWARDED'].includes(m.status));
  const matchesOf = (id) => db.all(`SELECT m.* FROM matches m JOIN league_matches x ON x.match_id = m.id
    WHERE x.league_id = ? ORDER BY m.kickoff, m.home`, id);
  async function findPlayer(league, username) {
    const player = await db.get(`SELECT u.id FROM users u JOIN members m ON m.user_id = u.id
      WHERE m.league_id = ? AND u.username = ?`, league.id, String(username ?? ''));
    if (!player) throw new Problem('That player is not in this league.', 404);
    return player;
  }
  const bet = money ? 'bet' : 'challenge';
  // A league that once had stakes is treated as free while money is switched off.
  const state = async (id) => { const s = await stateOf(db, id); return { ...s, staked: money && s.staked }; };
  const isDeleted = (id) => db.get('SELECT 1 FROM deleted_leagues WHERE league_id = ?', id);
  const isMember = (id, user) => db.get('SELECT 1 FROM members WHERE league_id = ? AND user_id = ?', id, user.id);

  async function findLeague(id, user) {
    const league = await db.get(`SELECT l.*, COALESCE(i.kind, 'league') kind, COALESCE(i.public, 0) public,
      COALESCE(i.about, '') about, ${AMOUNTS}, ${MOST},
      (SELECT format FROM league_rules WHERE league_id = l.id) format FROM leagues l LEFT JOIN league_info i ON i.league_id = l.id WHERE l.id = ?`, Number(id) || 0);
    if (!league || !await isMember(league.id, user)) {
      if (league && await db.get('SELECT 1 FROM deleted_leagues d, json_each(d.members) m WHERE d.league_id = ? AND m.value->>0 = ?', league.id, user.id)) {
        throw new Problem(`This league was deleted.${money ? ' If your stake was still in it, it went back to your wallet.' : ''}`, 404);
      }
      throw new Problem('You are not in this league.', 404);
    }
    return league;
  }

  // The dare, whether you passed on it, and who it is for once everything is over. If last place is tied it is for nobody.
  // Everyone else only learns that it is off, never the name of someone who passed.
  async function dareOf(id, user, table, over) {
    const row = await db.get(`SELECT dare, EXISTS (SELECT 1 FROM dare_passes WHERE league_id = d.league_id AND user_id = ?) passed FROM league_dares d WHERE league_id = ?`, user.id, id);
    if (!row) return { dare: null };
    const last = table.at(-1), alone = table.length > 1 && table.at(-2).position !== last.position;
    if (!over) return { dare: row.dare, passed: !!row.passed };
    const no = alone && await db.get('SELECT 1 FROM dare_passes p JOIN users u ON u.id = p.user_id WHERE p.league_id = ? AND u.username = ?', id, last.username);
    return { dare: row.dare, passed: !!row.passed, tied: !alone, off: !!no, loser: alone && (!no || last.you) ? last.username : null };
  }

  // Can this player's win be on the front page, and is it there? null: it can't be.
  async function onFront(source, user) {
    const row = user && await db.get(`SELECT EXISTS (SELECT 1 FROM front_names WHERE user_id = t.user_id AND source = t.source) shown FROM trophies t
      WHERE t.user_id = ? AND t.source = ? AND t.place = 1 AND ${ON_FRONT}`, user.id, source);
    return row ? !!row.shown : null;
  }

  async function showLeague(league, user) {
    const now = clock();
    const matches = await matchesOf(league.id);
    const members = await db.all(`SELECT u.id, u.username, (SELECT COUNT(*) FROM trophies t WHERE t.user_id = u.id
        AND t.time > ? AND t.source NOT LIKE 'duel:%') trophies FROM members x JOIN users u ON u.id = x.user_id
      WHERE x.league_id = ?`, now - BADGE_TIME, league.id);
    const predictions = await db.all('SELECT * FROM predictions WHERE league_id = ?', league.id);
    const closest = !!await db.get('SELECT 1 FROM closest_leagues WHERE league_id = ?', league.id);

    const players = new Map(members.map((m) => [m.id,
      { username: m.username, trophies: m.trophies, you: m.id === user.id, points: 0, exact: 0, difference: 0, winner: 0, wrong: 0, near: 0, predicted: 0,
        missing: matches.filter((x) => isOpen(x, now)).length }]));
    const byMatch = new Map(matches.map((m) => [m.id, { ...m, picks: [] }]));
    for (const p of predictions) {
      const match = byMatch.get(p.match_id);
      const player = players.get(p.user_id);
      if (!player) continue; // left or was removed
      const result = counts(match) && { home: match.home_score, away: match.away_score };
      const points = result ? score(p, result) : null, close = result && closest ? near(p, result) : 0;
      player.predicted++;
      if (isOpen(match, now)) player.missing--;
      player.points += points ?? 0;
      player.near += close;
      if (points) player[Object.keys(POINTS).find((kind) => POINTS[kind] === points)]++;
      match.picks.push({ username: player.username, you: player.you, home: p.home, away: p.away, points, close });
    }
    const front = await onFront(`league:${league.id}`, user);
    // A missed match counts as wrong, so skipping one never looks better than trying.
    const counted = matches.filter(counts);
    for (const p of players.values()) {
      p.wrong = counted.length - p.exact - p.difference - p.winner;
      if (closest) p.off = counted.length * MOST_OFF - p.near; // how many goals off in all, for the table
    }
    const table = rank([...players.values()]);
    // Who moved up or down since the newest day of matches began. Nothing to compare with on the first day.
    const today = dayOf(Math.max(...counted.map((m) => m.kickoff))), earlier = counted.filter((m) => dayOf(m.kickoff) < today);
    const old = new Map(!earlier.length ? [] : rank(table.map(({ username }) => {
      const p = { username, points: 0, exact: 0, difference: 0, winner: 0, near: 0 };
      for (const m of earlier) {
        const { points, close = 0 } = byMatch.get(m.id).picks.find((x) => x.username === username) ?? {};
        p.near += close;
        if (points) { p.points += points; p[Object.keys(POINTS).find((kind) => POINTS[kind] === points)]++; }
      }
      return p;
    })).map((p) => [p.username, p.spot]));
    for (const p of table) p.moved = old.has(p.username) ? old.get(p.username) - p.spot : null;
    return {
      id: league.id, name: league.name, code: league.code, owner: league.owner_id === user.id,
      kind: league.kind, closest, public: !!league.public, about: aboutOf(league), most: league.most, format: league.format, amounts: amountsOf(league),
      ...await dareOf(league.id, user, table, isOver(matches)),
      lockedFrom: matches[0].kickoff - BET_STOP,
      renamed: await db.get(`SELECT r.old, r.time, u.username, (SELECT COUNT(*) FROM renames WHERE league_id = r.league_id) times
        FROM renames r JOIN users u ON u.id = r.user_id WHERE r.league_id = ? ORDER BY r.id DESC LIMIT 1`, league.id) ?? null,
      ...(league.kind === 'duel' ? { cancelUntil: matches[0].kickoff - BET_STOP } : {}),
      over: isOver(matches), front, ...await state(league.id),
      removed: league.owner_id !== user.id ? [] : (await db.all(`SELECT u.username FROM banned b
        JOIN users u ON u.id = b.user_id WHERE b.league_id = ?`, league.id)).map((r) => r.username),
      live: matches.some((m) => LIVE.includes(m.status)),
      table,
      matches: matches.map((m) => {
        const open = isOpen(m, now);
        const { picks } = byMatch.get(m.id);
        return {
          id: m.id, competition: m.competition, home: m.home, away: m.away, kickoff: m.kickoff,
          status: m.status, homeScore: m.home_score, awayScore: m.away_score, sample: !!m.sample, open, editUntil: m.kickoff - EDIT_STOP,
          mine: picks.find((p) => p.you) ?? null,
          // Other people's scores stay secret until kick-off, so nobody can copy. Before that, only how many are in.
          others: isSecret(m, now) ? [] : picks.filter((p) => !p.you),
          ...(isSecret(m, now) ? { waiting: picks.filter((p) => !p.you).length } : {}),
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
      // Apple comes back with a form. Turn it into the same kind of link the others use, and check it there.
      if (request.method === 'POST' && path === '/api/auth/:id/back') {
        const form = new URLSearchParams((await request.text()).slice(0, 10_000));
        const back = new URLSearchParams({ code: form.get('code') ?? '', state: form.get('state') ?? '' });
        return new Response(null, { status: 303, headers: { location: `/api/auth/apple/back?${back}`, 'cache-control': 'no-store' } });
      }
      if (!route) throw new Problem('Not found.', 404);
      let body = {};
      if (request.method === 'POST') {
        // Requiring JSON stops other websites from submitting forms as our users.
        if (!request.headers.get('content-type')?.startsWith('application/json')) throw new Problem('Expected JSON.', 415);
        body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object') throw new Problem('That request was not readable.');
      }
      const desk = deskLogin && (DESK.has(`${request.method} ${path}`) || body.desk === true);
      const result = await route({ request, body, id, user: desk ? await forDesk(request) : await currentUser(request) });
      if (result.redirect) {
        return new Response(null, { status: 302, headers: { location: result.redirect, 'cache-control': 'no-store',
          ...(result.cookie && { 'set-cookie': result.cookie }) } });
      }
      return reply(result.data, 200, result.cookie);
    } catch (error) {
      if (error instanceof Problem) return reply({ error: error.message }, error.status);
      console.error(error);
      return reply({ error: 'Something went wrong on our side. Please try again.' }, 500);
    }
  };
}
