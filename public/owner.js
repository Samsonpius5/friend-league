// The dashboard for the people who run the site: visitors, players, leagues, reports and admins.
// It only loads when someone opens it, and the server checks the login for every number it shows.
import { passwordKey } from './password.js';

let kit = {}, who = null, days = 28, measure = '', sort = 'new'; // kit: the small helpers from app.js
export const deskMenu = () => (who?.role ? [['', 'chart', 'Overview', who.numbers], ['players', 'people', 'Players', who.numbers], ['leagues', 'cup', 'Leagues', who.role === 'owner'],
  ['reports', 'flag', 'Reports', true, who.reports], ['admins', 'person', 'Admins', who.role === 'owner']].filter((x) => x[3]) : []);

const FROM = { direct: 'Typed the address', invite: 'League invite', national: 'National League link', result: 'Shared result', app: 'App on their phone', whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', x: 'X (Twitter)',
  telegram: 'Telegram', youtube: 'YouTube', search: 'Google or another search', flyer: 'Flyer', other: 'Another website' };
const PAGES = { front: 'Front page', home: 'Home', invite: 'A league invite', join: 'Join a League', result: 'A shared result', explore: 'Discover', top: 'National League', play: 'Kick-about game', signup: 'Sign up', login: 'Log in', forgot: 'Forgot password', 'lost-code': 'Lost recovery code', 'forgot-username': 'Forgot username',
  new: 'Start a League', league: 'A league’s page', account: 'Account', history: 'My Record', notifications: 'Notifications', player: 'A player’s profile' };
const DEVICES = { phone: 'Phone', tablet: 'Tablet', computer: 'Computer' };
const PERIODS = { 7: '7 days', 28: '4 weeks', 84: '12 weeks' };
const DAY = 86_400_000;
const dayName = (n, more) => new Date(n * DAY).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC', ...more });
const number = (n) => n.toLocaleString('en-NG');
const some = (n, one, many = one + 's') => `${number(n)} ${n === 1 ? one : many}`;
const hourName = (h) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
const country = (code) => { try { return new Intl.DisplayNames('en', { type: 'region' }).of(code); } catch { return code; } };
const ago = (time) => { const n = Math.floor((Date.now() - time) / DAY); return n < 1 ? 'today' : n === 1 ? 'yesterday' : n < 60 ? `${n} days ago` : `${Math.round(n / 30)} months ago`; };
// Easy to read out, and hard to guess: no letters that look like numbers.
const newPassword = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b, i) => (i && i % 4 === 0 ? '-' : '') + 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');

export async function desk(helpers, section = '') {
  kit = helpers;
  who = await kit.api('/desk');
  if (!who.role) return login;
  const menu = deskMenu().map((x) => x[0]);
  if (!menu.includes(section)) section = menu[0];
  return { '': overview, players, leagues, reports, admins }[section]();
}
const top = (title, text, extra = '') => kit.hero(title, text, extra);
const foot = () => `<section class="card row between desk-foot"><p>Logged in to the dashboard as <strong>${kit.safe(who.username)}</strong>, ${who.role === 'owner' ? 'site owner' : 'admin'}.</p>
  <span class="row"><a class="button quiet small" href="#/">Go to the site</a><button class="quiet small" id="desk-out">Log out</button></span></section>`;
const body = (html) => `<div class="wide"><div class="wrap stack desk">${html}${foot()}</div></div>`;
function ready() {
  kit.$('#desk-out').onclick = (e) => kit.attempt(e.target, async () => { await kit.api('/desk', { leave: true }); who = null; location.hash = '#/dashboard'; await kit.show(); });
}

function login() {
  const { $, page, api, secret, onSubmit, show } = kit;
  page.innerHTML = `<div class="stage"><section class="card stack narrow"><h1>Dashboard</h1><p>For the people who run Comeboard. Admins, use the password the owner gave you, not the one for your games.</p>
    <form id="desk-in" class="stack"><label>Email or username<input name="username" autocomplete="username" autocapitalize="none" maxlength="254" required></label>
      <label>Password${secret('name="password" autocomplete="current-password" required')}</label><button>Log in</button></form>
    <p class="row between"><a href="#/">Back to the site</a></p><details><summary>Forgot your password?</summary><p class="soft">Admins, ask the owner for a new one. If you’re the owner, <a href="#/forgot">reset your usual password</a>.</p></details></section></div>`;
  onSubmit('#desk-in', async ({ username, password }) => {
    await api('/desk', { username, key: await passwordKey(username, password) });
    if (location.hash.split('/')[2]) location.hash = '#/dashboard'; else await show();
  });
}
// Assigning an admin. Any player can be one, and they get a separate password that only opens the dashboard.
const NUMBERS = '<label class="pick"><input type="checkbox" name="numbers" checked><span><strong>Can see visitors and players</strong><span class="soft">Leave it off if they only help with reports.</span></span></label>';
async function givePassword(username, numbers) {
  const password = newPassword();
  const { username: name } = await kit.api('/admins', { username, on: true, numbers, key: await passwordKey(username, password) });
  await kit.show();
  // Shown once, because only the scrambled password is saved.
  const text = `Your Comeboard dashboard login\n\nOpen: ${location.origin}/#/dashboard\nUsername: ${name}\nAdmin password: ${password}\n\nThis password only opens the dashboard. Keep using your own password for your games.`;
  const box = document.createElement('div');
  box.className = 'stack';
  box.innerHTML = `<dl class="figures"><div><dt>Username</dt><dd>${kit.safe(name)}</dd></div><div><dt>Admin password</dt><dd class="code">${kit.safe(password)}</dd></div></dl><button type="button" class="quiet">Copy the login</button>`;
  box.querySelector('button').onclick = () => kit.copy(text, 'Login copied. Send it only to them.');
  await kit.ask(`${name}’s admin password`, 'Send it to them privately. It only opens the dashboard. You won’t see it again, but you can make a new one any time they forget.', 'I’ve sent it', box, 'Close');
}
async function assign(username) {
  const box = document.createElement('div');
  box.className = 'assign';
  box.innerHTML = NUMBERS;
  if (await kit.ask(`Make ${username} an admin?`, 'They can answer reports and lock or unlock players. We’ll make a separate password for you to give them.', 'Make admin', box)) await givePassword(username, box.querySelector('input').checked);
}

// Columns for days, weeks or hours. Move over one, tap it, or use the arrow keys to read it. The table below the chart has every number.
function columns(box, bars, { say, note = '' }) {
  const most = Math.max(...bars.map((b) => b.value ?? 0), 0), step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].find((s) => s * 4 >= most) ?? Math.ceil(most / 4), roof = Math.max(step * Math.max(1, Math.ceil(most / step)), 1);
  const marks = Array.from({ length: Math.round(roof / step) + 1 }, (_, i) => i * step);
  box.innerHTML = `<p class="read" aria-live="polite"></p><div class="plot" tabindex="0" role="img"><div class="lines-y">${marks.map((m) => `<span><i>${number(m)}</i></span>`).join('')}</div>
    <div class="cols">${bars.map(() => '<span><b></b></span>').join('')}</div></div><div class="cols-x">${bars.map((b) => `<span>${b.tick ?? ''}</span>`).join('')}</div>${note ? `<p class="soft">${note}</p>` : ''}
    <details><summary>See every number</summary><table class="plain-table"><tbody>${bars.map((b) => `<tr><th scope="row">${b.name}</th><td>${b.value === null ? 'Not counted yet' : number(b.value)}</td></tr>`).join('')}</tbody></table></details>`;
  const plot = box.querySelector('.plot'), read = box.querySelector('.read'), all = [...box.querySelectorAll('.cols > span')];
  box.querySelectorAll('.lines-y span').forEach((x, i) => { x.style.bottom = `${marks[i] / roof * 100}%`; });
  all.forEach((x, i) => { x.firstChild.style.height = `${(bars[i].value ?? 0) / roof * 100}%`; });
  let at = bars.reduce((best, b, i) => ((b.value ?? -1) > (bars[best].value ?? -1) ? i : best), 0);
  const point = (i) => { at = i; all.forEach((x, n) => x.classList.toggle('on', n === i)); read.innerHTML = `<strong>${bars[i].value === null ? 'Not counted yet' : say(bars[i].value)}</strong> ${bars[i].name}`; };
  const find = (e) => { const r = plot.querySelector('.cols').getBoundingClientRect(); point(Math.min(bars.length - 1, Math.max(0, Math.floor((e.clientX - r.left) / r.width * bars.length)))); };
  plot.onpointermove = plot.onpointerdown = find;
  plot.onkeydown = (e) => { const go = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (go) { e.preventDefault(); point(Math.min(bars.length - 1, Math.max(0, at + go))); } };
  plot.setAttribute('aria-label', `Chart. The highest is ${bars[at].name}, ${say(bars[at].value ?? 0)}. Use the arrow keys to read each one.`);
  point(at);
}
// A list with bars, longest first.
const ranked = (group, names, empty = 'Nothing yet.') => {
  const list = Array.isArray(group) ? group : Object.entries(group).sort((a, b) => b[1] - a[1]), most = Math.max(...list.map((x) => x[1]), 1);
  return list.length ? `<ul class="ranked">${list.slice(0, 7).map(([k, n]) => `<li data-part="${n / most * 100}"><span>${kit.safe(typeof names === 'function' ? names(k) : names?.[k] ?? k)}</span><strong>${number(n)}</strong><i><b></b></i></li>`).join('')}</ul>` : `<p class="soft">${empty}</p>`;
};
const drawParts = () => document.querySelectorAll('[data-part]').forEach((x) => { x.querySelector('b').style.width = `${x.dataset.part}%`; });

async function overview() {
  const data = await kit.api('/insights?days=' + days);
  const { $, page, safe, icon, copy } = kit;
  return () => {
    const { totals, groups, funnel, leagues: l, daily, since } = data, before = `the ${PERIODS[days]} before that`;
    const change = ([now, old]) => (old === null || (!old && !now) ? '' : now === old ? 'Same as before' : `${number(Math.abs(now - old))} ${now > old ? 'more' : 'fewer'} than before`);
    const tile = (name, pair, note) => `<li><span>${name}</span><strong>${number(pair[0])}</strong><small${pair[1] === null ? '' : pair[0] > pair[1] ? ' class="up"' : pair[0] < pair[1] ? ' class="down"' : ''}>${change(pair) || note}</small></li>`;
    const TONES = { fix: ['Do this', 'todo'], good: ['Going well', 'well'], wait: ['Good to know', 'kind'] };
    const tip = (a) => `<li><span class="${TONES[a.tone][1]}">${TONES[a.tone][0]}</span><div><h3>${a.title}</h3><p>${a.text}</p></div></li>`;
    const problems = Object.keys(groups.trouble).length;
    page.innerHTML = top('Overview', `The last ${PERIODS[days]}, compared with ${before}.`, `<div class="row stages" role="group" aria-label="Choose how far back to look">${Object.entries(PERIODS).map(([n, text]) => `<button class="pill" data-days="${n}" aria-pressed="${days === Number(n)}">${text}</button>`).join('')}</div>`)
      + body(`<ul class="heads">${tile('Visitors', totals.visitors, since === null ? 'Counting starts now' : `${number(groups.people.new ?? 0)} for the first time`)}${tile('New accounts', totals.accounts, 'None yet')}${tile('Active players', totals.players, 'Nobody yet')}${tile('New leagues', totals.leagues, 'None yet')}</ul>
      <section class="card stack"><h2>What to do next</h2><ul class="advice">${data.advice.slice(0, 3).map(tip).join('')}</ul>${data.advice.length > 3 ? `<details><summary>See ${data.advice.length - 3} more</summary><ul class="advice">${data.advice.slice(3).map(tip).join('')}</ul></details>` : ''}</section>
      <section class="card stack"><div class="row between"><h2>Day by day</h2><div class="row" role="group" aria-label="Choose what to see"><button class="pill quiet" data-measure="visitors">Visitors</button><button class="pill quiet" data-measure="accounts">New accounts</button></div></div><div id="chart"></div></section>
      <div class="desk-two"><section class="card stack"><h2>From sign-up to regular player</h2><p class="soft">Everyone since the beginning. A big drop shows where people get stuck.</p>
        ${ranked([['Made an account', funnel.accounts], ['Joined a league', funnel.joined], ['Predicted a score', funnel.predicted], ['Came back another week', funnel.again]])}</section>
      <section class="card stack"><h2>Leagues now</h2><dl class="figures"><div><dt>Running or ended</dt><dd>${number(l.total)}</dd></div><div><dt>Public</dt><dd>${number(l.public)}</dd></div><div><dt>Private</dt><dd>${number(l.total - l.public)}</dd></div>
        <div><dt>Players in each, on average</dt><dd>${l.average.toFixed(1)}</dd></div><div><dt>Not started, with only 1 person</dt><dd>${number(l.alone)}</dd></div><div><dt>Players with reminders on</dt><dd>${number(data.reminders)}</dd></div></dl></section>
      <section class="card stack"><h2>Where they come from</h2>${ranked(groups.from, FROM)}</section>
      <section class="card stack"><h2>What they open</h2>${ranked(groups.page, PAGES)}</section>
      <section class="card stack"><h2>What they use</h2>${ranked(groups.device, DEVICES)}</section>
      <section class="card stack"><h2>Which country</h2>${ranked(groups.country, country)}</section>
      <section class="card stack"><h2>Busiest times</h2>${Object.keys(groups.hour).length ? '<div id="hours"></div>' : '<p class="soft">Nothing yet.</p>'}</section>
      <section class="card stack"><h2>Competitions they pick</h2><p class="soft">Matches people chose for their new leagues.</p>${ranked(data.competitions.map((c) => [c.name, c.count]))}</section>
      ${problems ? `<section class="card stack"><h2>Pages with problems</h2><p class="soft">Something didn’t work here for a visitor.</p>${ranked(groups.trouble, PAGES)}</section>` : ''}</div>
      <section class="card stack"><h2>Know which post works</h2><p>Tap where you’re about to post. We copy a special link for it, and visitors who use it are counted under “Where they come from”.</p>
        <div class="row">${['whatsapp', 'instagram', 'facebook', 'tiktok', 'x', 'telegram', 'youtube', 'flyer'].map((k) => `<button class="quiet small" data-link="${k}">${FROM[k]}</button>`).join('')}</div></section>
      <section class="card stack"><h2>Your report</h2><p>Copy it in plain words to send on WhatsApp, or download the daily numbers to open in Excel.</p><div class="row"><button id="report">Copy the report</button><button class="quiet" id="numbers">Download the numbers</button></div></section>
      <p class="soft">Visitors are counted once a day for each phone or computer, so someone who comes on 3 days counts 3 times. Your own visits aren’t counted while you’re logged in. We only keep totals, never who did what.</p>`);
    ready();
    drawParts();
    const draw = () => {
      document.querySelectorAll('[data-measure]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.measure === measure));
      const value = (d) => (measure === 'visitors' && (since === null || d.day < since) ? null : d[measure]);
      const weekly = days > 28, every = days === 7 ? 1 : 7;
      const bars = !weekly ? daily.map((d, i) => ({ name: dayName(d.day, { weekday: 'short' }), value: value(d), tick: (daily.length - 1 - i) % every === 0 ? dayName(d.day) : '' }))
        : Array.from({ length: days / 7 }, (_, w) => { const some = daily.slice(w * 7, w * 7 + 7), known = some.map(value).filter((v) => v !== null); return { name: `${dayName(some[0].day)} to ${dayName(some[6].day)}`, value: known.length ? known.reduce((a, b) => a + b, 0) : null, tick: w % 3 === 2 ? dayName(some[0].day) : '' }; });
      columns($('#chart'), bars, { say: (n) => (measure === 'visitors' ? some(n, 'visitor') : some(n, 'new account')), note: weekly ? 'Each bar is one week.' : measure === 'visitors' && since !== null && since > daily[0].day ? `Visitors have been counted since ${dayName(since)}.` : '' });
    };
    measure ||= since !== null && data.today - since >= 2 ? 'visitors' : 'accounts';
    draw();
    if ($('#hours')) columns($('#hours'), Array.from({ length: 24 }, (_, h) => ({ name: `from ${hourName(h)} to ${hourName((h + 1) % 24)}`, value: groups.hour[h] ?? 0, tick: h % 6 === 0 ? hourName(h) : '' })), { say: (n) => some(n, 'visit') });
    const each = (name, act) => document.querySelectorAll(`[data-${name}]`).forEach((b) => { b.onclick = () => act(b.dataset[name], b); });
    each('measure', (m) => { measure = m; draw(); });
    each('days', (n, b) => kit.attempt(b, async () => { days = Number(n); await kit.show(); }));
    each('link', (k) => copy(`https://comeboardng.com/?from=${k}`, `Link for ${FROM[k]} copied.`));
    $('#report').onclick = () => {
      const line = (group, names) => Object.entries(group).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${names[k] ?? k} (${n})`).join(', ');
      copy([`Comeboard report, last ${PERIODS[days]} (${dayName(daily[0].day)} to ${dayName(data.today)})`, '',
        ...[['Visitors', totals.visitors], ['New accounts', totals.accounts], ['Active players', totals.players], ['New leagues', totals.leagues]].map(([n, p]) => `${n}: ${number(p[0])}${change(p) ? ` (${change(p)})` : ''}`),
        ...(Object.keys(groups.from).length ? [`Where they come from: ${line(groups.from, FROM)}`] : []), '', 'What to do next:', ...data.advice.map((a) => `- ${a.title}. ${a.text}`)].join('\n'), 'Report copied. Paste it anywhere.');
    };
    $('#numbers').onclick = () => {
      const rows = [['Day', 'Visitors', 'Visits', 'New accounts'], ...daily.map((d) => { const known = since !== null && d.day >= since; return [new Date(d.day * DAY).toISOString().slice(0, 10), known ? d.visitors : '', known ? d.visits : '', d.accounts]; })];
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([rows.map((r) => r.join(',')).join('\r\n')], { type: 'text/csv' })), download: `comeboard-${new Date(data.today * DAY).toISOString().slice(0, 10)}.csv` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
  };
}

async function players() {
  const { people } = await kit.api('/insights?days=28');
  const { $, page, safe, face } = kit, now = Date.now();
  const SORTS = { new: ['Newest', () => true, (a, b) => b.created - a.created], active: ['Most active', (p) => p.scores, (a, b) => b.scores - a.scores], quiet: ['Gone quiet', (p) => p.last && now - p.last > 14 * DAY, (a, b) => b.last - a.last], never: ['Never joined a league', (p) => !p.leagues, (a, b) => b.created - a.created] };
  return () => {
    page.innerHTML = top('Players', `${some(people.length, 'person has', 'people have')} an account.`, `<div class="row stages" role="group" aria-label="Choose which players to see">${Object.entries(SORTS).map(([k, [text, keep]]) => `<button class="pill" data-sort="${k}">${text} <span class="count">${people.filter(keep).length}</span></button>`).join('')}</div>`)
      + body('<section class="card"><ul class="roster" id="roster"></ul></section>');
    ready();
    const draw = () => {
      document.querySelectorAll('[data-sort]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.sort === sort));
      const list = people.filter(SORTS[sort][1]).sort(SORTS[sort][2]);
      $('#roster').innerHTML = list.map((p) => `<li><span class="with-face">${face(p.username)}<span><strong>${safe(p.username)}</strong><span class="soft">Joined ${new Date(p.created).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span></span></span>
        <span class="did">${p.leagues || p.scores ? `${some(p.leagues, 'league')}, ${some(p.scores, 'score')}<span class="soft">Last played ${ago(p.last)}</span>` : 'Hasn’t played yet'}</span><button class="quiet small" data-copy="${safe(p.username)}" aria-label="Copy the username ${safe(p.username)}">Copy username</button></li>`).join('') || '<li class="soft">Nobody here.</li>';
    };
    document.querySelectorAll('[data-sort]').forEach((b) => { b.onclick = () => { sort = b.dataset.sort; draw(); }; });
    $('#roster').onclick = (e) => { const b = e.target.closest('[data-copy]'); if (b) kit.copy(b.dataset.copy, `${b.dataset.copy} copied.`); };
    draw();
  };
}

async function leagues() {
  const found = await kit.api('/all-leagues');
  const { $, page, api, safe, ask, attempt, onSubmit, notice, show, when } = kit;
  return () => {
    page.innerHTML = top('Leagues', 'Every league, private ones too. Only you can see this.') + body(`<section class="card stack"><p>If something is wrong, you can delete a league at any time, even after it starts. You can also bring a deleted one back.</p>
      <form id="find" class="stack"><label>Name, invite code or creator<input name="q" autocomplete="off" autocapitalize="none" maxlength="60"></label><button class="quiet">Search</button></form><ul class="roster" id="found"></ul></section>`);
    ready();
    const draw = (all) => {
      $('#found').innerHTML = all.map((l) => `<li><span><strong>${safe(l.name)}</strong><span class="soft">By ${safe(l.owner)}, ${l.deleted ? `deleted by ${safe(l.deletedBy)} ${when(l.deleted)}` : `${some(l.members, 'player')}, ${l.over ? 'ended' : l.first <= Date.now() ? 'playing now' : 'starts ' + when(l.first)}`}</span></span>
        <button class="quiet small" data-${l.deleted ? 'restore' : 'delete'}="${l.id}" data-name="${safe(l.name)}">${l.deleted ? 'Bring back' : 'Delete'}</button></li>`).join('') || '<li class="soft">Nothing found.</li>';
    };
    draw(found);
    onSubmit('#find', async ({ q }) => draw(await api('/all-leagues?q=' + encodeURIComponent(q))));
    $('#found').onclick = (e) => {
      const b = e.target.closest('[data-delete], [data-restore]');
      if (b) attempt(b, async () => {
        const back = !!b.dataset.restore, { name } = b.dataset;
        if (!await ask(back ? `Bring back ${name}?` : `Delete ${name}?`, back ? 'Its players, predictions and table return.' : 'It disappears for everyone in it. You can bring it back from here.', back ? 'Bring it back' : 'Delete it')) return;
        await api(`/leagues/${b.dataset.restore ?? b.dataset.delete}/${back ? 'restore' : 'delete'}`, { desk: true });
        await show();
        notice(back ? `${name} is back.` : `${name} was deleted.`);
      });
    };
  };
}

async function reports() {
  const { reports: list, locked } = await kit.api('/reports'), owner = who.role === 'owner';
  const { page, api, safe, face, ask, attempt, notice, show } = kit;
  return () => {
    page.innerHTML = top('Reports', 'What players reported, and who is locked out.') + body(`${list.length ? `<ul class="cards">${list.map((r, i) => `<li class="card game">
        <div class="row between"><span class="kind">${r.player ? 'Player' : 'League'}</span><span class="todo">${some(r.people, 'report')}</span></div>
        <h3>${safe(r.player ? r.username : r.name)}</h3>${r.about && !r.player ? `<p>${safe(r.about)}</p>` : ''}
        <p class="soft">${safe(r.reasons.replaceAll(',', ', '))}</p><p class="soft">${r.player ? `In ${safe(r.name)}` : `Made by ${safe(r.owner)}`}</p>
        <button data-act="${i}">${r.player ? 'Lock this account' : 'Keep off Discover'}</button><button class="quiet" data-ignore="${i}">Ignore</button></li>`).join('')}</ul>${owner ? '<p class="soft">To delete a league, find it under Leagues.</p>' : ''}`
      : '<section class="card empty"><h2>No reports</h2><p>Anything players report will show up here.</p></section>'}
      <section class="card stack"><h2>Locked out</h2>${locked.length ? `<ul class="roster">${locked.map((n) => `<li><span class="with-face">${face(n)}${safe(n)}</span><button class="quiet small" data-unlock="${safe(n)}">Unlock</button></li>`).join('')}</ul>` : '<p class="soft">Nobody is locked out.</p>'}</section>`);
    ready();
    const answer = (button, act) => attempt(button, async () => {
      const r = list[act ? button.dataset.act : button.dataset.ignore];
      if (act && !await ask(r.player ? `Lock ${r.username} out?` : `Keep ${r.name} off Discover?`,
        r.player ? 'They will be logged out and can’t log in until an admin unlocks them.' : 'Its players can still use it, but strangers won’t find it.', r.player ? 'Lock account' : 'Keep it off')) return;
      await api('/reports', { league: r.league, player: r.player, act });
      await show();
      notice('Done.');
    });
    document.querySelectorAll('[data-act]').forEach((b) => { b.onclick = () => answer(b, true); });
    document.querySelectorAll('[data-ignore]').forEach((b) => { b.onclick = () => answer(b, false); });
    document.querySelectorAll('[data-unlock]').forEach((b) => { b.onclick = () => attempt(b, async () => {
      if (!await ask(`Unlock ${b.dataset.unlock}?`, 'They can log in again.', 'Unlock')) return;
      await api('/unlock', { username: b.dataset.unlock });
      await show();
      notice('Done.');
    }); });
  };
}

async function admins() {
  const list = await kit.api('/admins');
  const { page, api, safe, face, ask, attempt, onSubmit, notice, show } = kit;
  return () => {
    page.innerHTML = top('Admins', 'People who help you run Comeboard. Only you can add or remove them.') + body(`<div class="desk-two">
      <section class="card stack"><h2>Your admins</h2>${list.length ? `<ul class="roster">${list.map((a) => `<li><span class="with-face">${face(a.username)}<span><strong>${safe(a.username)}</strong><span class="soft">${a.numbers ? 'Sees visitors, players and reports' : 'Sees reports only'}</span><span class="soft">${!a.ready ? 'Needs an admin password' : a.last ? `Last here ${ago(a.last)}` : 'Hasn’t logged in yet'}</span></span></span>
        <span class="row"><button class="quiet small" data-see="${safe(a.username)}" data-on="${a.numbers ? '' : '1'}">${a.numbers ? 'Hide the numbers' : 'Show the numbers'}</button><button class="quiet small" data-reset="${safe(a.username)}">New password</button><button class="quiet small" data-remove="${safe(a.username)}">Remove</button></span></li>`).join('')}</ul>` : '<p class="soft">Nobody yet. It’s just you.</p>'}
        <p class="soft">Admins can answer reports and lock or unlock players. They can’t lock you, see emails or passwords, delete leagues or add other admins.</p></section>
      <section class="card stack"><h2>Assign an admin</h2><p>They need to sign up on Comeboard first. Copy their username from <a href="#/dashboard/players">Players</a>, then search for it here.</p>
        <form id="make" class="stack"><label>Their exact username<input name="username" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="20" required></label><button class="quiet">Search</button></form>
        <div id="person" class="stack" role="status"></div></section></div>`);
    ready();
    // Make admin only shows for the one person who was searched for, and goes away when the name changes.
    const person = kit.$('#person');
    kit.$('#make input').oninput = () => { person.innerHTML = ''; };
    onSubmit('#make', async ({ username }) => {
      const p = await api('/admins?find=' + encodeURIComponent(username));
      if (!p) { person.innerHTML = '<p class="soft">Nobody has that username. Check every letter, or ask if they’ve signed up yet.</p>'; return; }
      const why = p.role === 'owner' ? 'That’s you. You already run the site.' : p.role ? 'Already an admin.' : p.locked ? 'Locked out. Unlock them under Reports first.' : '';
      person.innerHTML = `<div class="found"><span class="with-face">${face(p.username)}<span><strong>${safe(p.username)}</strong><span class="soft">Joined ${new Date(p.created).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, in ${some(p.leagues, 'league')}</span></span></span>${why ? `<p class="soft">${why}</p>` : '<button type="button">Make admin</button>'}</div>`;
      const button = person.querySelector('button');
      if (button) button.onclick = () => attempt(button, () => assign(p.username));
    });
    const each = (name, act) => document.querySelectorAll(`[data-${name}]`).forEach((b) => { b.onclick = () => attempt(b, () => act(b.dataset[name], b)); });
    each('see', async (username, b) => { await api('/admins', { username, on: true, numbers: !!b.dataset.on }); await show(); notice('Saved.'); });
    each('reset', async (username) => {
      if (await ask(`Make a new admin password for ${username}?`, 'The old one stops working straight away. Their own password for playing stays the same.', 'Make a new one')) await givePassword(username);
    });
    each('remove', async (username) => {
      if (!await ask(`Remove ${username}?`, 'They can’t open the dashboard any more. They keep their account, and can still play.', 'Remove')) return;
      await api('/admins', { username, on: false });
      await show();
      notice(`${username} is no longer an admin.`);
    });
  };
}
