// The front end: draws the pages and talks to /api/...
import { passwordKey } from './password.js';

const $ = (selector) => document.querySelector(selector);
const page = $('#page');
let me = null;
let samples = false;

// Always put names and other people's text through safe() before adding it to a page.
const safe = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : word.endsWith('h') ? 'es' : 's'}`;
const when = (time) => new Date(time).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

async function api(path, body) {
  let reply;
  try {
    reply = await fetch('/api' + path, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new Error('Could not reach the site. Check your connection and try again.'); }
  const data = await reply.json().catch(() => ({}));
  if (!reply.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}

let noticeTimer;
function notice(text) {
  $('#notice').textContent = text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { $('#notice').textContent = ''; }, 5000);
}

// Runs an action once, with its button switched off, and shows any problem.
async function attempt(button, action) {
  if (button) button.disabled = true;
  try { await action(); } catch (error) { notice(error.message); }
  if (button) button.disabled = false;
}
function onSubmit(selector, action) {
  $(selector).addEventListener('submit', (event) => {
    event.preventDefault();
    attempt(event.submitter, () => action(Object.fromEntries(new FormData(event.target))));
  });
}
function ask(title, text, yes) {
  $('#confirm-title').textContent = title;
  $('#confirm-text').textContent = text;
  $('#confirm-yes').textContent = yes;
  const box = $('#confirm');
  box.returnValue = '';
  box.showModal();
  return new Promise((done) => box.addEventListener('close', () => done(box.returnValue === 'yes'), { once: true }));
}
$('#confirm-yes').onclick = () => $('#confirm').close('yes');
$('#confirm-no').onclick = () => $('#confirm').close('');

function go(path) {
  if (location.hash === '#' + path) show(); else location.hash = path;
}
function drawNav() {
  $('#nav').innerHTML = me ? `<span>${safe(me)}</span><button class="plain" id="logout">Log out</button>` : '';
  if (me) $('#logout').onclick = (e) => attempt(e.target, async () => { await api('/logout', {}); me = null; drawNav(); go('/'); });
}

const rules = `<ul class="points">
  <li><b>5</b><div>Exact score<span>You said 2-0, it ended 2-0</span></div></li>
  <li><b>3</b><div>Right goal difference<span>You said 3-1, it ended 2-0</span></div></li>
  <li><b>1</b><div>Right winner only<span>You said 5-0, it ended 2-0</span></div></li>
  <li><b>0</b><div>Wrong result<span>You said 0-1, it ended 2-0</span></div></li></ul>`;

function welcome(code, invite) {
  page.innerHTML = `<section class="hero"><div class="wrap">
      <h1>${invite ? `${safe(invite.owner)} wants you in ${safe(invite.name)}` : 'Prove you know ball'}</h1>
      <p>${invite ? `${plural(invite.matches, 'match')} to predict, ${plural(invite.members, 'player')} in so far. Sign up to join.`
        : 'Make a league, pick the matches, invite your friends. Predict the scores and see who comes first. It’s free.'}</p>
    </div></section>
    <div class="wide"><div class="wrap split">
      <section class="stack"><h2 id="form-title">Create your account</h2>
        <form id="account" class="stack">
          <label>Username<input name="username" id="username" autocomplete="username" autocapitalize="none" maxlength="20" required></label>
          <label>Password<input name="password" id="password" type="password" autocomplete="new-password" minlength="8" required></label>
          <button id="account-button">Sign up</button>
        </form>
        <button class="plain" id="switch">I already have an account</button></section>
      <section class="stack"><h2>How points work</h2>${rules}</section>
    </div></div>`;
  let signup = true;
  $('#switch').onclick = () => {
    signup = !signup;
    $('#form-title').textContent = signup ? 'Create your account' : 'Welcome back';
    $('#account-button').textContent = signup ? 'Sign up' : 'Log in';
    $('#switch').textContent = signup ? 'I already have an account' : 'I need an account';
    $('#password').autocomplete = signup ? 'new-password' : 'current-password';
  };
  onSubmit('#account', async (form) => {
    me = (await api(signup ? '/signup' : '/login',
      { username: form.username, key: await passwordKey(form.username, form.password) })).username;
    drawNav();
    if (code) await join(code); else go('/');
  });
}
async function join(code) {
  const { id } = await api('/join', { code });
  notice('You’re in. Now predict your scores.');
  go('/league/' + id);
}

async function home() {
  const leagues = await api('/leagues');
  return () => {
    page.innerHTML = `<section class="hero"><div class="wrap"><h1>Your leagues</h1></div></section>
      <div class="wide"><div class="wrap split">
        <section class="stack">${leagues.length ? `<ul class="list">${leagues.map((l) => `<li><a href="#/league/${l.id}">
            <span><strong>${safe(l.name)}</strong><span class="soft">${plural(l.members, 'player')}, ${plural(l.matches, 'match')}</span></span>
            ${l.todo ? `<span class="todo">${l.todo} to predict</span>` : ''}</a></li>`).join('')}</ul>`
          : '<h2>No leagues yet</h2><p>Make one and invite your friends, or join with a code.</p>'}
          <a class="button" href="#/new">Create a league</a></section>
        <section class="stack"><h2>Join with a code</h2>
          <form id="join" class="stack"><label>Invite code<input class="code" name="code" id="code" maxlength="6" autocomplete="off" required></label>
          <button class="quiet">Join league</button></form></section>
      </div></div>`;
    onSubmit('#join', (form) => join(form.code.trim()));
  };
}

async function newLeague() {
  const matches = await api('/matches');
  return () => {
    const competitions = [...new Set(matches.map((m) => m.competition))].sort();
    page.innerHTML = `<div class="wide"><form id="new" class="wrap stack">
      <h1>Create a league</h1>
      <label>League name<input name="name" id="name" minlength="2" maxlength="40" placeholder="Sunday Ballers" required></label>
      <div class="row between"><h2>Pick the matches</h2>${samples ? '<span class="soft">Made-up sample matches</span>' : ''}</div>
      ${matches.length ? `<label>Competition<select id="filter"><option value="">All competitions</option>
        ${competitions.map((c) => `<option>${safe(c)}</option>`).join('')}</select></label>
      <ul class="list">${matches.map((m) => `<li data-competition="${safe(m.competition)}"><label class="pick">
        <input type="checkbox" value="${safe(m.id)}"><span>${safe(m.home)} v ${safe(m.away)}
        <span class="soft">${safe(m.competition)}, ${when(m.kickoff)}</span></span></label></li>`).join('')}</ul>`
        : '<p>No matches in the next 7 days yet. Check back soon.</p>'}
      <div class="bar row between"><strong id="count">0 matches picked</strong><button>Create league</button></div>
    </form></div>`;
    const picked = () => [...document.querySelectorAll('.pick input:checked')].map((box) => box.value);
    $('#new').addEventListener('change', () => { $('#count').textContent = plural(picked().length, 'match') + ' picked'; });
    if (matches.length) $('#filter').onchange = (e) => document.querySelectorAll('[data-competition]').forEach((row) => {
      row.hidden = e.target.value && row.dataset.competition !== e.target.value;
    });
    onSubmit('#new', async (form) => go('/league/' + (await api('/leagues', { name: form.name, matches: picked() })).id));
  };
}

const LABELS = { IN_PLAY: 'Playing now', PAUSED: 'Half-time', FINISHED: 'Full time', POSTPONED: 'Postponed',
  CANCELLED: 'Cancelled, no points', SUSPENDED: 'Suspended', AWARDED: 'Awarded, no points' };

function drawMatch(m) {
  const hasScore = m.homeScore !== null && m.awayScore !== null;
  const enter = m.open && !m.mine;
  const box = (side, team) => `<input inputmode="numeric" pattern="[0-9]*" maxlength="2" data-side="${side}" id="${side}-${safe(m.id)}" aria-label="${safe(team)} goals" autocomplete="off">`;
  const middle = enter ? `<div>${box('home', m.home)}-${box('away', m.away)}</div>`
    : hasScore ? `<span class="final">${m.homeScore}-${m.awayScore}</span>` : '<span>v</span>';
  const pick = (p, name) => `<li${p.you ? ' class="mine"' : ''}>${name} ${p.home}-${p.away}${p.points === null ? '' : `, <b>${plural(p.points, 'pt')}</b>`}</li>`;
  const picks = [m.mine && pick(m.mine, m.open ? 'Locked in:' : 'You'), ...m.others.map((p) => pick(p, safe(p.username)))].filter(Boolean);
  return `<article class="match" ${enter ? `data-match="${safe(m.id)}"` : ''}>
    <div class="sides"><span>${safe(m.home)}</span>${middle}<span>${safe(m.away)}</span></div>
    <p class="soft meta">${safe(m.competition)}, ${LABELS[m.status] ?? when(m.kickoff)}${!m.open && !m.mine ? '. You didn’t predict this one' : ''}</p>
    ${picks.length ? `<ul class="picks">${picks.join('')}</ul>` : ''}</article>`;
}

async function league(id) {
  const data = await api('/leagues/' + encodeURIComponent(id));
  return () => {
    const link = `${location.origin}/#/join/${data.code}`;
    const message = `Join my league "${data.name}" on Friend League and predict the scores. Code: ${data.code} ${link}`;
    const open = data.matches.filter((m) => m.open && !m.mine).length;
    const canPlay = data.owner && data.matches.some((m) => m.sample && m.status === 'TIMED');
    page.innerHTML = `<section class="hero"><div class="wrap"><h1>${safe(data.name)}</h1>
        <p>${open ? `You have ${plural(open, 'match')} left to predict.` : 'You have nothing left to predict here.'}</p></div></section>
      <div class="wide"><div class="wrap split league">
        <aside class="stack"><h2>Table</h2>
          <table><thead><tr><th>#</th><th>Player</th><th>Exact</th><th>Points</th></tr></thead><tbody>
          ${data.table.map((p) => `<tr${p.you ? ' class="you"' : ''}><td>${p.position}</td><td>${safe(p.username)}${p.you ? ' (you)' : ''}</td><td>${p.exact}</td><td>${p.points}</td></tr>`).join('')}</tbody></table>
          <div class="invite"><h2>Invite your friends</h2><output>${safe(data.code)}</output>
            <div class="row"><a class="button" href="https://wa.me/?text=${encodeURIComponent(message)}" target="_blank" rel="noopener">Share on WhatsApp</a>
            <button class="plain" id="copy">Copy link</button></div></div>
          <details><summary>How points work</summary>${rules}</details></aside>
        <section class="stack"><h2>Matches</h2>
          <form id="predict"><div>${data.matches.map(drawMatch).join('')}</div>
          ${open ? '<div class="bar row between"><span class="soft">Friends see your scores at kick-off</span><button>Lock in predictions</button></div>' : ''}</form>
          ${canPlay ? '<div class="stack"><p class="soft">These are made-up matches. When everyone has predicted, give them random results to see the table change.</p><button class="quiet" id="play">Play sample matches</button></div>' : ''}
        </section></div></div>`;

    $('#copy').onclick = async () => {
      try { await navigator.clipboard.writeText(link); notice('Link copied.'); }
      catch { notice('Copy this link: ' + link); }
    };
    if (canPlay) $('#play').onclick = (e) => attempt(e.target, async () => {
      if (!await ask('Play the sample matches?', 'They will all finish with random scores, and nobody can predict them after that.', 'Play them')) return;
      await api(`/leagues/${data.id}/play-samples`, {});
      await show();
    });
    onSubmit('#predict', async () => {
      const predictions = [];
      for (const row of document.querySelectorAll('[data-match]')) {
        const [home, away] = [...row.querySelectorAll('input')].map((i) => i.value.trim());
        if (!home && !away) continue;
        if (!/^\d+$/.test(home) || !/^\d+$/.test(away)) {
          row.querySelector('input').focus();
          throw new Error('One match is missing a score. Fill in both sides, or clear it.');
        }
        predictions.push({ match: row.dataset.match, home: Number(home), away: Number(away) });
      }
      if (!predictions.length) throw new Error('Fill in at least one score first.');
      if (!await ask(`Lock in ${plural(predictions.length, 'prediction')}?`, 'You can’t change them after this.', 'Lock in')) return;
      const { saved, refused } = await api(`/leagues/${data.id}/predictions`, { predictions });
      await show();
      notice(`${plural(saved, 'prediction')} locked in.` + (refused ? ` ${refused} not saved: already locked or kicked off.` : ''));
    });
  };
}

// Decides which page to draw from the address. Ignores slow answers for a page already left.
let visit = 0;
async function show() {
  const mine = ++visit;
  const [, name, id] = location.hash.split('/');
  try {
    if (name === 'join' && id) {
      const invite = await api('/invite/' + encodeURIComponent(id));
      if (mine !== visit) return;
      if (me) await join(id); else welcome(id, invite);
    } else if (!me) welcome();
    else {
      const draw = await (name === 'league' ? league(id) : name === 'new' ? newLeague() : home());
      if (mine !== visit) return;
      draw();
    }
  } catch (error) {
    if (mine !== visit) return;
    page.innerHTML = `<div class="wide"><div class="wrap stack"><h1>That didn’t work</h1><p>${safe(error.message)}</p>
      <div class="row"><a class="button" href="#/">Go to the home page</a></div></div></div>`;
  }
}
window.addEventListener('hashchange', async () => { await show(); window.scrollTo(0, 0); page.focus({ preventScroll: true }); });

try { ({ username: me, samples } = await api('/me')); } catch (error) { notice(error.message); }
drawNav();
show();
