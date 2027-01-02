// The front end: draws the pages and talks to /api/...
import { champion, drawCard } from './card.js';
import { passwordKey } from './password.js';
import { gameBox, playing, startGame } from './game.js';
import { cheer, dress, menuGoal, play, setSound, soundOn, startPlay, wrong } from './play.js';
import { how, tieReason, emailMeant, about, ADDRESS, afterSignup, footer, headline, intro, offGuide, points, shout, rules, sharesOf, shareOut, payersIn, payouts, pay, ties, edge, keyFor, MONEY, dares, dareRule, tieGuide, DUELS } from './words.js';

const $ = (selector) => document.querySelector(selector);
const page = $('#page');
let me = null;
let ready = false; // true once we know who is logged in
let samples = false;
let role = null; // 'owner' for the person who runs the site, 'admin' for people they chose
let signIn = []; // which of Google, Facebook and Apple are switched on
let mail = false; // true once the site can send emails, so people can add theirs
let hasEmail = false;
let support = ''; // where people can ask for help, or nothing
// What people share always points at the real address. On someone's own computer it points at that copy, so links can be tried.
const HOME = ['localhost', '127.0.0.1'].includes(location.hostname) ? location.origin : `https://${ADDRESS}`;

// Always put names and other people's text through safe() before adding it to a page.
const safe = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : word.endsWith('h') ? 'es' : 's'}`;
const when = (time) => new Date(time).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
// Far-ahead matches have a day but no time yet. The score service marks them SCHEDULED at midnight.
const noTime = (m) => m.status === 'SCHEDULED' && m.kickoff % 86_400_000 === 0;
// Every deadline says which clock it uses. A device that shows the same time as Lagos says WAT, whatever its own setting is called. Anywhere else, people see their own time and its name.
function zone(time) {
  const name = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', timeZoneName: 'short' }).formatToParts(new Date(time)).find((x) => x.type === 'timeZoneName')?.value ?? '';
  return new Date(time).getTimezoneOffset() === -60 && !['BST', 'IST'].includes(name) ? 'WAT' : name;
}
const at = (time) => `${when(time)} ${zone(time)}`.trim();
// The site's own clock decides when a match closes. A phone whose clock is wrong follows it.
let skew = 0;
const serverNow = () => Date.now() + skew;
function setClock(reply) {
  const time = Date.parse(reply.headers.get('date') ?? ''), off = time - Date.now();
  if (Number.isFinite(off)) skew = Math.abs(off) > 20_000 ? off : 0;
}
const starts = (m) => noTime(m) ? new Date(m.kickoff).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) + ', time not set yet' : when(m.kickoff);

async function api(path, body, wait) {
  let reply;
  try {
    // On bad network, stop waiting after a while and say so. Sending is only cut off where trying again is safe (wait).
    reply = await fetch('/api' + path, !body ? { signal: AbortSignal.timeout(20_000) } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), ...(wait && { signal: AbortSignal.timeout(wait) }) });
  } catch { throw Object.assign(new Error('Could not reach the site. Check your connection and try again.'), { offline: true }); }
  setClock(reply);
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
async function attempt(button, action, form) {
  $('#notice').textContent = '';
  if (button) button.disabled = true;
  try { await action(); } catch (error) {
    if (form?.isConnected && !form.querySelector('.bar')) formError(form, error.message); else { notice(error.message); wrong($('#notice')); }
  }
  if (button) button.disabled = false;
}
function onSubmit(selector, action) {
  $(selector).addEventListener('submit', (event) => {
    event.preventDefault();
    clearError(event.target);
    attempt(event.submitter, () => action(Object.fromEntries(new FormData(event.target))), event.target);
  });
  $(selector).addEventListener('input', (event) => clearError(event.currentTarget));
}
// A problem with a form stays in the form, above its button, until something is changed. If it is about one box, that box gets the focus.
function formError(form, text) {
  clearError(form);
  const line = document.createElement('p'), button = form.querySelector('button:not([type=button])');
  line.className = 'form-error';
  line.id = `${form.id}-error`;
  line.setAttribute('role', 'alert');
  line.textContent = text;
  if (form.matches('.joinbar')) form.append(line); else form.insertBefore(line, [...form.children].find((x) => x.contains(button)) ?? null);
  const about = ['username', 'password', 'code', 'email', 'amount', 'most'].filter((name) => text.toLowerCase().includes(name === 'most' ? 'how many players' : name)).map((name) => form.querySelector(`[name=${name}]:not([hidden])`)).filter(Boolean);
  if (about.length === 1) {
    about[0].setAttribute('aria-invalid', 'true');
    about[0].setAttribute('aria-describedby', [about[0].getAttribute('aria-describedby'), line.id].filter(Boolean).join(' '));
    about[0].focus();
  }
  wrong(line);
}
function clearError(form) {
  const line = form.querySelector('.form-error');
  if (!line) return;
  form.querySelectorAll('[aria-invalid]').forEach((x) => { x.removeAttribute('aria-invalid'); const rest = (x.getAttribute('aria-describedby') ?? '').replace(line.id, '').trim(); if (rest) x.setAttribute('aria-describedby', rest); else x.removeAttribute('aria-describedby'); });
  line.remove();
}
// extra: something more to show in the box, such as a list to choose from.
// other: a third button. With one, the answer is 'yes', 'other' or ''. Without it, the answer is true or false.
function ask(title, text, yes, extra = '', no = 'Go back', other = '') {
  $('#confirm-extra').replaceChildren();
  if (extra instanceof Node) $('#confirm-extra').append(extra); else $('#confirm-extra').innerHTML = extra;
  $('#confirm-title').textContent = title;
  $('#confirm-text').textContent = text;
  $('#confirm-yes').textContent = yes;
  $('#confirm-no').textContent = no;
  $('#confirm-no').hidden = !no;
  $('#confirm-other').textContent = other;
  $('#confirm-other').hidden = !other;
  const box = $('#confirm');
  box.returnValue = '';
  box.showModal();
  return new Promise((done) => box.addEventListener('close', () => done(other ? box.returnValue : box.returnValue === 'yes'), { once: true }));
}
$('#confirm-yes').onclick = () => $('#confirm').close('yes');
$('#confirm-other').onclick = () => $('#confirm').close('other');
$('#confirm-no').onclick = () => $('#confirm').close('');

function go(path) {
  if (location.hash === '#' + path) show(); else location.hash = path;
}
const ICONS = {
  home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
  find: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  cup: '<path d="M7 4h10v6a5 5 0 0 1-10 0zM7 6H4c0 3 1 5 3.500 5M17 6h3c0 3-1 5-3.500 5M12 15v5M8 20h8"/>',
  wallet: '<path d="M18 8V5.500A1.500 1.500 0 0 0 16.500 4H6a2.500 2.500 0 0 0 0 5h13a1.500 1.500 0 0 1 1.500 1.500v8A1.500 1.500 0 0 1 19 20H6a2.500 2.500 0 0 1-2.500-2.500v-11M20.500 12.500H17a2 2 0 0 0 0 4h3.500"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.500l1.500 1.500h-15zM10 20.500a2.200 2.200 0 0 0 4 0"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.500 2"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  crown: '<path d="M4 8l4 4 4-7 4 7 4-4-2 11H6z"/>',
  grow: '<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>',
  check: '<path d="M5 12.500l4.500 4.500L19 7.500"/>',
  down: '<path d="M6 9.500l6 6 6-6"/>',
  lock: '<rect x="5" y="10.500" width="14" height="9.500" rx="2.500"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500"/>',
  eye: '<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="3"/>',
  'eye-off': '<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 4l16 16"/>',
  chart: '<path d="M5 20v-7M12 20V5M19 20v-10"/>',
  people: '<circle cx="9" cy="9" r="3.500"/><path d="M3 19.500c0-3.500 2.700-5.500 6-5.500s6 2 6 5.500M15.500 5.800a3.500 3.500 0 0 1 0 6.400M17.500 14.500c2.200.7 3.500 2.500 3.500 5"/>',
  flag: '<path d="M6 21V4M6 5h11l-2 4 2 4H6"/>',
  world: '<circle cx="12" cy="12" r="8.5"/><path d="M3.500 12h17M12 3.500c5 5 5 12 0 17M12 3.500c-5 5-5 12 0 17"/>',
  sound: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>',
  quiet: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1-4 4-6 7.5-6s6.500 2 7.500 6"/>',
};
const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
// A password box with an eye that shows or hides what is typed. It starts hidden, and hides again when the form is sent.
const secret = (attrs, name = 'Password') => `<span class="secret"><input ${attrs} type="password" aria-label="${name}" autocapitalize="none" autocorrect="off" spellcheck="false"><button type="button" class="eye" aria-label="Show password" title="Show password">${icon('eye')}</button></span>`;
function reveal(box, show) {
  const input = box.querySelector('input'), eye = box.querySelector('.eye'), { selectionStart: from, selectionEnd: to } = input;
  input.type = show ? 'text' : 'password';
  if (document.activeElement === input) input.setSelectionRange(from, to); // keep the typing place
  eye.innerHTML = icon(show ? 'eye-off' : 'eye');
  eye.title = show ? 'Hide password' : 'Show password';
  eye.setAttribute('aria-label', eye.title);
}
document.addEventListener('mousedown', (e) => { if (e.target.closest?.('.eye')) e.preventDefault(); }); // the phone's keyboard stays open
document.addEventListener('click', (e) => {
  const eye = e.target.closest?.('.eye');
  if (eye) reveal(eye.parentElement, eye.parentElement.querySelector('input').type === 'password');
});
document.addEventListener('submit', (e) => e.target.querySelectorAll('.secret').forEach((box) => reveal(box, false)), true);
const LOGOS = {
  google: '<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.540 0 6.710 1.220 9.210 3.600l6.850-6.850C35.900 2.380 30.470 0 24 0 14.620 0 6.510 5.380 2.560 13.220l7.980 6.190C12.430 13.720 17.740 9.500 24 9.500z"/><path fill="#4285F4" d="M46.980 24.550c0-1.570-.150-3.090-.380-4.550H24v9.020h12.940c-.580 2.960-2.260 5.480-4.780 7.180l7.730 6c4.510-4.180 7.090-10.360 7.090-17.650z"/><path fill="#FBBC05" d="M10.530 28.590a14.500 14.500 0 0 1 0-9.180l-7.980-6.190a24 24 0 0 0 0 21.560l7.980-6.190z"/><path fill="#34A853" d="M24 48c6.480 0 11.930-2.130 15.890-5.810l-7.730-6c-2.150 1.450-4.920 2.300-8.160 2.300-6.260 0-11.570-4.220-13.470-9.910l-7.980 6.190C6.510 42.620 14.620 48 24 48z"/></svg>',
  facebook: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#1877F2"/><path fill="#fff" d="M16.700 15.500l.500-3.500h-3.300V9.800c0-1 .500-1.900 2-1.900h1.500v-3s-1.400-.200-2.700-.200c-2.700 0-4.500 1.700-4.500 4.700V12h-3v3.500h3V24h3.700v-8.500z"/></svg>',
  apple: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M16.700 12.600c0-2.300 1.900-3.400 2-3.500-1.100-1.600-2.800-1.800-3.400-1.800-1.400-.150-2.800.850-3.500.850s-1.850-.830-3-.800c-1.550.020-3 .900-3.800 2.290-1.620 2.810-.410 6.970 1.170 9.250.770 1.110 1.690 2.360 2.900 2.320 1.160-.050 1.600-.750 3-.750s1.800.750 3.030.730c1.250-.020 2.040-1.140 2.810-2.260.880-1.290 1.250-2.550 1.270-2.610-.030-.010-2.440-.940-2.460-3.720zM14.400 5.850c.640-.780 1.070-1.860.950-2.930-.920.040-2.040.610-2.700 1.390-.590.690-1.110 1.790-.970 2.840 1.030.080 2.080-.520 2.720-1.300z"/></svg>',
};
const NAMES = { google: 'Google', facebook: 'Facebook', apple: 'Apple' };

// A coloured circle with the player's first letter.
const face = (name) => `<span class="face f${[...String(name)].reduce((n, c) => n + c.charCodeAt(0), 0) % 6}" aria-hidden="true">${safe(String(name)[0].toUpperCase())}</span>`;
// The team's real badge. Without one, or if the picture doesn't load: three letters. Chelsea is CHE, Man City is MCI.
let badges = {};
const badge = (team, letter = false) => {
  if (!letter && Object.hasOwn(badges, team)) return `<img class="crest" src="${safe(badges[team])}" alt="" width="46" height="52" loading="lazy" data-team="${safe(team)}">`;
  const [first, second] = team.replace(/[^\p{L} ]/gu, '').split(' ').filter(Boolean);
  const letters = second?.length > 1 ? first[0] + second.slice(0, 2) : (first ?? '').slice(0, 3);
  return `<span class="badge" aria-hidden="true">${safe(letters.toUpperCase())}</span>`;
};
document.addEventListener('error', (e) => { if (e.target.matches?.('.crest')) e.target.outerHTML = badge(e.target.dataset.team, true); }, true);

const REASONS = ['Offensive words', 'Asking for money', 'Spam or scam', 'Cheating', 'Something else'];
async function report(code, name, username) {
  const yes = await ask(`Report ${name}?`, 'The person who runs this site will see it. They won’t tell anyone who reported.', 'Send report',
    `<label>What’s wrong?<select id="reason">${REASONS.map((r) => `<option>${r}</option>`).join('')}</select></label>`);
  if (!yes) return;
  await api('/report', { code, username, reason: $('#reason').value });
  notice('Thanks. Your report was sent.');
}

// A link that proves how it ended. Nobody can open the result until a player asks for this.
const resultLink = async (data) => `${HOME}/#/result/${(await api(`/leagues/${data.id}/result`, {})).code}`;

// The logo and letters the pictures are drawn with. Without them, the card still works in the device's own letters.
async function cardParts() {
  const logo = new Image();
  logo.src = '/logo.svg';
  await Promise.all([logo.decode(), ...['700 40px "DM Sans"', 'italic 700 40px "Barlow Condensed"', '700 40px "Barlow Condensed"'].map((font) => document.fonts.load(font))].map((x) => x.catch(() => {})));
  return logo;
}

// Shows the result picture, then shares it, or saves it where sharing pictures isn't possible.
async function shareCard(data) {
  const logo = await cardParts(), winner = champion(data);
  const proof = data.over && data.id ? await resultLink(data) : '';
  const words = (link) => (winner?.you ? `Na me sabi ball pass! I won “${data.name}” on Comeboard. ${link ? `See the proof: ${link}` : ''} ${headline} ${link ? '' : HOME}`.trim()
    : `${winner ? `${winner.username} won “${data.name}”` : data.name} on Comeboard. ${link ? `See how it ended: ${link}` : `${headline} ${HOME}`}`);
  // Two sizes, both ready before anyone presses Share: phones only allow sharing straight after a tap.
  const sizes = await Promise.all([false, true].map(async (tall) => {
    const canvas = drawCard(data, ADDRESS, logo, tall);
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `Result card for ${data.name}, ${tall ? 'WhatsApp Status' : 'chat'} size`);
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'));
    return { canvas, blob, file: new File([blob], `comeboard-${tall ? 'status' : 'chat'}.png`, { type: 'image/png' }) };
  }));
  const picker = document.createElement('div');
  picker.className = 'stack';
  picker.innerHTML = `<div class="row stages" role="group" aria-label="Picture size">${['For a chat', 'For Status'].map((text, i) => `<button type="button" class="pill quiet" data-size="${i}" aria-pressed="${!i}">${text}</button>`).join('')}</div>`;
  picker.append(...sizes.map((x) => x.canvas));
  let { blob, file } = sizes[0];
  sizes[1].canvas.hidden = true;
  picker.querySelectorAll('[data-size]').forEach((b, i) => { b.onclick = () => {
    ({ blob, file } = sizes[i]);
    sizes.forEach((x, n) => { x.canvas.hidden = n !== i; picker.querySelector(`[data-size="${n}"]`).setAttribute('aria-pressed', n === i); });
  }; });
  const canShare = !!navigator.canShare?.({ files: [file] });
  const answer = await ask(winner?.you ? 'You won. Show them.' : data.over ? 'Share the result' : 'Share the table', canShare ? `Send it to WhatsApp or anywhere else.${proof ? ` It goes with a result link, so friends can see it’s real. Anyone with that link sees the final table, with everyone’s usernames, and the winner’s predictions.${data.public ? '' : ' This league is private, so make sure your friends are fine with that, or send only the picture.'}` + (MONEY ? ' It never shows money.' : '') : ''}` : 'Save the picture, then add it to your WhatsApp chat or Status.',
    canShare ? proof ? 'Share with the link' : 'Share' : 'Save picture', picker, 'Go back', canShare && proof ? 'Only the picture' : '');
  if (!answer) return;
  if (canShare) {
    try { await navigator.share({ files: [file], text: words(answer === 'other' ? '' : proof) }); return; }
    catch (error) { if (error.name === 'AbortError') return; } // closed on purpose; anything else falls through to saving
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  notice('Picture saved.');
}

// The ready-made rules, with "Write my own" at the end. now: the text already chosen, if any.
const naira = (n) => '₦' + n.toLocaleString('en-NG');
const price = (l) => (l.amounts?.[0] && isDuel(l) ? `You each put in ${naira(l.amounts[0])} in play money. The winner takes ${naira(l.amounts[0] * 2)}.` : l.amounts?.[0] ? `Each person puts in ${naira(l.amounts[0])} in play money.` : '');
// The price and the rule, for people who have not joined yet.
const deal = (l) => [price(l), !MONEY || isDuel(l) ? l.about : rules.league.find((x) => x.format === l.format)?.text ?? l.about].filter(Boolean).join(' ');
// What people want to know before they tap: how many are in, what it costs and how many matches.
const MOST_PLAYERS = 100; // the same number as MAX_MEMBERS in src/app.js
// Where someone writes how many players fit in their league. It can't go above the highest number.
const TROPHIES = 'Two people can play, but a trophy needs more: at least 3 players who predict for the winner’s, and 5 for second and third.';
const limitBox = (now = '') => `<label>How many players?<input name="most" id="most" inputmode="numeric" autocomplete="off" maxlength="3" placeholder="For example 10" value="${now}" aria-describedby="most-help" required></label>
  <p class="soft" id="most-help">The most people that can be in this league, you included. When it’s full, nobody else can join. Choose from 2 to ${MOST_PLAYERS}.</p>
  <p class="soft">${TROPHIES}</p>`;
function watchLimit() {
  const box = $('#most');
  let last = box.value;
  box.oninput = () => {
    const now = box.value.replace(/\D/g, '');
    const high = Number(now) > MOST_PLAYERS;
    if (high) notice(`The most is ${MOST_PLAYERS} players.`);
    box.value = last = high ? last : now;
  };
}
// How much room a league still has. Discover and the page before joining show it.
const FEW_LEFT = 3; // from here the words turn red
function places(l) {
  const left = Math.max(0, l.most - l.members);
  return `<div class="places${!left ? ' filled' : left <= FEW_LEFT ? ' few' : ''}"><span class="row between"><strong>${l.members} of ${l.most} players in</strong><b>${left ? `${left <= FEW_LEFT ? 'Only ' : ''}${plural(left, 'place')} left` : 'Full'}</b></span>
    <progress max="${l.most}" value="${l.members}" aria-hidden="true"></progress></div>`;
}
const facts = (l) => `<ul class="facts">${isDuel(l) ? (l.amounts?.[0] ? `<li><strong>${naira(l.amounts[0])}</strong> each (play money)</li>` : '') : `<li>${l.most < MOST_PLAYERS ? `<strong>${l.members} of ${l.most}</strong> players` : `<strong>${l.members}</strong> ${l.members === 1 ? 'player' : 'players'}`}</li>
  <li>${l.amounts?.[0] ? `<strong>${naira(l.amounts[0])}</strong> each (play money)` : '<strong>Free</strong>'}</li>`}<li><strong>${l.matches}</strong> ${l.matches === 1 ? 'match' : 'matches'}</li></ul>`;
const PAY = `${pay.how} ${pay.demo} 18+ only.`;
const terms = (format) => `${format === 'own' ? pay.own : ties(format)} ${PAY}`;

// A one-on-one has one rule only: a bet between two people. A league has a list to choose from.
function ruleChoices(kind, now = '', format = null, amounts = null) {
  if (kind === 'duel') {
    return `<div class="stack"><label>You each put in (₦)<input inputmode="numeric" data-amount="duel" maxlength="9" autocomplete="off" placeholder="For example 1000" value="${amounts?.[0] || ''}"></label>
      <p class="soft">${pay.duel}</p><p class="soft">${PAY}</p></div>`;
  }
  const list = rules.league.map((r) => ({ ...r, about: `${r.title}. ${r.text}` }));
  const found = format === 'own' ? -1 : list.findIndex((r) => r.about === now || (r.format && r.format === format));
  const picked = found >= 0 ? found : now ? list.length : 0;
  const choice = (i, title, text) => `<label class="pick${i === list.length ? ' write' : ''}"><input type="radio" name="rule" value="${i}"${i === picked ? ' checked' : ''}><span>${title}<span class="soft">${text}</span></span></label>`;
  const box = (i) => `<div class="amounts stack"><label>Each person puts in (₦)<input inputmode="numeric" data-amount="${i}" maxlength="9" autocomplete="off" placeholder="For example 1000" value="${i === picked && amounts?.[0] ? amounts[0] : ''}"></label>
    <p class="soft">${terms(i === list.length ? 'own' : '')}</p></div>`;
  return `<div class="stack rules">${list.map((r, i) => choice(i, r.title, r.text) + (r.amount ? box(i) : '')).join('')}${choice(list.length, 'Write my own', 'Up to 300 characters')}
    <label class="own">Your rules<textarea name="own" maxlength="300" rows="3">${found >= 0 ? '' : safe(now)}</textarea>
      <span class="soft">No real money is taken or paid.</span></label>${box(list.length)}</div>`;
}
function readRule(kind) {
  const duel = kind === 'duel', i = duel ? 'duel' : Number($('[name=rule]:checked').value);
  const rule = duel ? undefined : rules.league[i];
  const about = duel ? '' : rule ? `${rule.title}. ${rule.text}` : $('[name=own]').value.trim();
  const box = $(`[data-amount="${i}"]`);
  if (!box) return { about, format: rule?.format };
  const text = box.value.replace(/[₦,\s]/g, '');
  if (!Number(text) && /^\d*$/.test(text)) { box.focus(); throw new Error(duel ? 'Type how much you each put in.' : 'Type how much each person puts in, or choose “Free to play”.'); }
  if (!/^\d+$/.test(text)) { box.focus(); throw new Error('Write the amount as a whole number, like 1000.'); }
  return { about, format: duel ? undefined : rule?.format ?? 'own', amounts: [Number(text)] };
}

// What whoever finishes last does. now: the dare already chosen, if any.
const dareFor = (duel) => (duel ? 'The loser' : 'Whoever finishes last');
function dareChoices(duel, now = '') {
  const list = dares.map((d) => (duel ? d.replace('champion', 'winner') : d)), found = list.indexOf(now ?? '');
  const picked = found >= 0 ? found : now ? 'own' : '';
  const choice = (value, title, text = '') => `<label class="pick${value === 'own' ? ' write' : ''}"><input type="radio" name="dare" value="${value}"${value === picked ? ' checked' : ''}><span>${title}${text && `<span class="soft">${text}</span>`}</span></label>`;
  return `<div class="stack rules">${choice('', 'No dare', 'Bragging rights dey at stake.')}${list.map((d, i) => choice(i, d)).join('')}${choice('own', 'Write my own', 'Something funny that’s free to do')}
    <label class="own">Your dare<input name="own-dare" maxlength="120" autocomplete="off" placeholder="${duel ? 'The loser has to…' : 'Last place has to…'}" value="${picked === 'own' ? safe(now) : ''}"></label></div>`;
}
function readDare(duel) {
  const value = $('[name=dare]:checked')?.value ?? '';
  if (value !== 'own') return value === '' ? '' : duel ? dares[value].replace('champion', 'winner') : dares[value];
  const text = $('[name=own-dare]').value.trim();
  if (!text) { $('[name=own-dare]').focus(); throw new Error('Write your dare, or choose “No dare”.'); }
  return text;
}
// The dare on a league's page. Nobody is told who passed: they only see that it is off.
function dareCard(data) {
  if (!data.dare) return '';
  const duel = isDuel(data), dare = `<p class="dare">${safe(data.dare)}</p>`, card = (text) => `<section class="card stack treats"><h2>The dare</h2>${text}</section>`;
  const button = (pass, text) => `<div><button class="dark" data-pass="${pass}">${text}</button></div>`;
  if (!data.over) return card(`<p>${dareFor(duel)}:</p>${dare}<p>${data.passed ? 'You passed on this one. You can still win.' : dareRule(duel)}</p>${data.passed ? button('', 'Count me in') : button(1, 'I’ll pass')}`);
  if (data.table.length < 2) return '';
  if (data.tied) return card(`<p>${duel ? 'It’s a draw' : 'Last place is tied'}, so there’s no dare this time.</p>`);
  if (data.loser === me) return card(data.off ? `<p>You passed, so there’s no dare. Better luck next time.</p>${button('', 'I’ll do it after all')}` : `<p>${duel ? 'You lost this one' : 'You finished last'}. Your dare:</p>${dare}<p>Do it only if you’re happy to. Whether you share it is up to you.</p>${button(1, 'I’ll pass')}`);
  return card(data.off ? '<p>The dare is off this time.</p>' : `<p><strong>${safe(data.loser)}</strong> ${duel ? 'lost' : 'finished last'}. The dare:</p>${dare}`);
}

// Checks the wallet before someone puts play money in, and offers to add what is missing.
async function afford(amount, already = 0) {
  if (!amount) return true;
  const { balance } = await api('/wallet'), missing = amount - already - balance;
  if (missing <= 0) return true;
  if (!await ask('Not enough play money', `You have ${naira(balance)} and need ${naira(amount - already)}. Add ${naira(missing)} more? It’s free, because it isn’t real money.`, `Add ${naira(missing)}`)) return false;
  await api('/wallet/add', { amount: missing });
  return true;
}

// Adding Comeboard to the phone like an app. Android and computers give us a button to press. iPhones only allow the steps.
const APP_WORDS = matchMedia('(pointer: coarse)').matches ? 'Put Comeboard on your home screen. It opens full screen, like any other app, and it’s free.'
  : 'Add Comeboard to this computer. It opens in its own window, like any other app, and it’s free.';
const isApp = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
let installer = null;
// The card is on Account only, and hides itself when the app is already there or can't be added.
function showApp() {
  const can = !isApp() && !!(installer || isIPhone);
  document.querySelectorAll('[data-app]').forEach((x) => { x.hidden = !can; });
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installer = e; showApp(); });
window.addEventListener('appinstalled', () => { installer = null; showApp(); notice('Done. Look for Comeboard with your other apps.'); });
document.addEventListener('click', (e) => {
  const button = e.target.closest?.('[data-get-app]');
  if (button) attempt(button, async () => {
    if (isIPhone || !installer) {
      return void await ask('Get the app', 'Your iPhone lets you do this in three taps.', 'Done', `<ol class="taps"><li>Tap <strong>Share</strong>, the square with an arrow pointing up. If you don’t see it, tap the three dots first.</li>
        <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li><li>Tap <strong>Add</strong>.</li></ol><p class="soft">Open Comeboard from its new icon. You may need to log in once more.</p>`, 'Close');
    }
    const asked = installer;
    installer = null; // it only works once
    await asked.prompt();
    await asked.userChoice;
    showApp();
  });
});

// Reminders use the notifications built into the phone or browser.
const canRemind = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const device = async () => (canRemind ? (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription() : null);
async function remindersOn() {
  if (await Notification.requestPermission() !== 'granted') {
    throw new Error('Notifications are blocked. Allow them for this site in your browser settings, then try again.');
  }
  await navigator.serviceWorker.register('/sw.js');
  const worker = await navigator.serviceWorker.ready;
  const { key } = await api('/push');
  const bytes = Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
  let found;
  try {
    found = await worker.pushManager.getSubscription()
      ?? await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
  } catch { throw new Error('This browser couldn’t turn reminders on. Try Chrome, or your phone.'); }
  await api('/push', { endpoint: found.endpoint });
  notice('Reminders are on. We’ll tell you about an hour before kick-off.');
}
async function remindersOff() {
  const found = await device();
  if (!found) return;
  await api('/push/off', { endpoint: found.endpoint }).catch(() => {});
  await found.unsubscribe();
}

// A small gold tag with how many trophies someone won in the last 30 days.
const cups = (n) => (n ? `<span class="cups" title="Trophies in the last 30 days">${icon('cup')}<span>${n}</span></span>` : '');
const playerLink = (p) => `<a class="with-face player" href="#/player/${safe(p.username)}">${face(p.username)}<span>${safe(p.username)}${p.you ? ' (you)' : ''}</span>${cups(p.trophies)}</a>`;

// THE TABLES. Every table uses these: who leads, who moved, and where you are.
const th = (n) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th');
const moveTag = (n) => (n ? `<span class="move ${n > 0 ? 'up' : 'down'}" role="img" aria-label="${n > 0 ? 'Up' : 'Down'} ${plural(Math.abs(n), 'place')}">${n > 0 ? '▲' : '▼'} ${Math.abs(n)}</span>` : '');
// spot is the number in front of a name: 1, 2, 3, 4, 5, never the same twice. position is the place, which people who are equal
// on everything share. Only one person leads while it is going; when it is over, joint winners all keep the crown (won).
const leads = (p) => (p.spot === 1 || p.won) && p.points > 0;
// The reason one person is above another with the same points, in one line. It uses a pair with you in it when there is one.
function tieNote(list) {
  const pairs = list.slice(1).map((b, i) => [list[i], b]).filter(([a, b]) => a.points && a.points === b.points && a.position !== b.position);
  const [a, b] = pairs.find((x) => x.some((p) => p.you)) ?? pairs[0] ?? [];
  const why = a && tieReason(a, b, (p) => (p.you ? 'You' : safe(p.username)));
  return why ? `<p class="soft why-tie"><strong>${a.you ? `You and ${safe(b.username)}` : b.you ? `${safe(a.username)} and you` : `${safe(a.username)} and ${safe(b.username)}`} both have ${plural(a.points, 'point')}.</strong> ${why}</p>` : '';
}
const levelNote = (list, over) => tieNote(list) + sharedNote(list, over);
const sharedNote = (list, over) => {
  const level = list.filter((p) => p.points && list.some((x) => x !== p && x.position === p.position));
  if (!level.length) return '';
  const one = level.every((p) => p.position === level[0].position) && level.length < 4;
  return `<p class="soft">${one ? level.map((p) => safe(p.username)).join(', ').replace(/, ([^,]*)$/, ' and $1') : 'Some players'} are level on everything, so they${over ? ' share that place and' : '’re'} ${over ? 'are ' : ''}listed A to Z.</p>`;
};
const rowClass = (p) => [p.you && 'you', leads(p) && 'lead'].filter(Boolean).join(' ');
const crown = (p) => (leads(p) ? `<span class="crown" title="First place">${icon('crown')}</span>` : '');
const medalsIn = (format) => ({ top3: 3, pairs: 2, split2: 2, split3: 3 }[format] ?? 1);
const who = (p) => (me ? playerLink(p) : `<span class="with-face">${face(p.username)}<span>${safe(p.username)}</span></span>`);
// OFF, the goals off, only exists in leagues where the closest scores settle a tie. A small table then leaves WRG out, to keep names readable.
const columns = (table, big) => { const off = table.some((p) => p.off !== undefined); return { off, wrong: table.some((p) => p.wrong !== undefined) && (big || !off) }; };
const opened = new Set(); // the lists and columns someone opened, so they stay open when a page refreshes itself
// Under any table with an OFF column.
const offNote = (table) => (columns(table).off ? offGuide : '');
const grid = (table, medals, big = false) => {
  const { off, wrong } = columns(table, big), hide = off ? ' class="wrg"' : '';
  // On a phone the small table starts with place, player and points. The button below it opens the other columns.
  const open = opened.has('columns'), more = big ? '' : `<button type="button" class="plain more-columns" aria-expanded="${open}" data-columns="${off ? 'EXT, DIF, WIN and OFF' : 'EXT, DIF and WIN'}">${columnsText(open, off ? 'EXT, DIF, WIN and OFF' : 'EXT, DIF and WIN')}</button>`;
  return `<div class="grid${big ? ' big' : open ? '' : ' slim'}"><table><thead><tr><th>#</th><th>Player</th><th>PTS</th><th>EXT</th><th>DIF</th><th>WIN</th>${wrong ? `<th${hide}>WRG</th>` : ''}${off ? '<th>OFF</th>' : ''}</tr></thead><tbody>
    ${table.map((p) => `<tr class="${rowClass(p)}" data-row="${safe(p.username)}"><td><span class="place${p.points && p.spot <= medals ? ` m${p.spot}` : ''}">${p.spot}</span></td><td><span class="name">${who(p)}${crown(p)}${moveTag(p.moved)}</span></td><td>${p.points}</td><td>${p.exact}</td><td>${p.difference}</td><td>${p.winner}</td>${wrong ? `<td${hide}>${p.wrong}</td>` : ''}${off ? `<td>${p.off}</td>` : ''}</tr>`).join('')}</tbody></table></div>${more}`;
};
const columnsText = (open, names) => `${open ? 'Hide' : 'Show'} ${names}${icon('down')}`;
document.addEventListener('click', (e) => {
  const button = e.target.closest?.('[data-columns]');
  if (!button) return;
  if (!opened.delete('columns')) opened.add('columns');
  const open = opened.has('columns');
  button.previousElementSibling.classList.toggle('slim', !open);
  button.setAttribute('aria-expanded', open);
  button.innerHTML = columnsText(open, button.dataset.columns);
});

// How far you are from first place, in words. list starts with the leader.
function gap(list, you, over) {
  const top = list[0], level = list.filter((p) => p.position === 1).length;
  if (!top.points) return 'Nobody has a point yet.';
  if (you.position > 1) { const n = top.points - you.points; return `${n ? `<b>${plural(n, 'point')}</b> behind` : 'Level on points with'} ${safe(top.username)}`; }
  if (level > 1) return `<b>Level at the top</b> with ${plural(level - 1, 'other player')}`;
  const next = list.find((p) => p.position > 1), n = next ? top.points - next.points : 0;
  return `<b>${over ? 'You won!' : 'You dey lead!'}</b> ${!next ? '' : n ? `${plural(n, 'point')} ahead of ${safe(next.username)}` : `Level on points with ${safe(next.username)}, but ahead on the tie rule`}`;
}
// The strip above every table. buttons: what stands on its right.
function myPlace({ list, you, players, live, over, buttons = '' }) {
  if (!you || !list.length) return '';
  const top = list[0].points;
  return `<section class="card my-place${leads(you) ? ' first' : ''}"><span class="spot">${th(you.spot)}</span>
    <div><h2>My Position</h2><p class="soft">of ${plural(players, 'player')}${live ? ' <span class="live">Live</span>' : ''}</p>${you.moved ? `<p class="soft">${moveTag(you.moved)} since the last match day</p>` : ''}</div>
    <div class="chase"><p>${gap(list, you, over)}</p><progress max="${Math.max(top, 1)}" value="${you.points}" aria-label="Your points beside the leader’s"></progress>
      <p class="soft row between"><span>You: <b>${you.points}</b></span><span>First place: <b>${top}</b></span></p></div>${buttons ? `<div class="row">${buttons}</div>` : ''}</section>`;
}

// When a page refreshes itself and someone went past someone, their rows slide to the new places.
const lastSeen = new Map();
function slideRows(key, list) {
  const old = lastSeen.get(key), mine = list.find((p) => p.you);
  lastSeen.set(key, new Map(list.map((p, i) => [p.username, { i, spot: p.spot }])));
  if (!old) return;
  const was = mine && old.get(mine.username);
  if (was && was.spot !== mine.spot) notice(mine.spot < was.spot ? `You moved up to ${th(mine.spot)}!` : `You dropped to ${th(mine.spot)}.`);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  page.querySelectorAll('[data-row]').forEach((row, i) => {
    const from = old.get(row.dataset.row)?.i ?? i;
    if (from !== i) row.animate([{ transform: `translateY(${(from - i) * row.offsetHeight}px)` }, { transform: 'none' }], { duration: 800, easing: 'cubic-bezier(.2, .8, .3, 1)' });
  });
}

// The table on the whole screen, without the menu.
function fullTable({ title, note, back, list, you, players, live, over, medals, pills = '', empty }) {
  const podium = list.length > 2 && list[2].points ? `<ol class="podium">${[list[1], list[0], list[2]].map((p) => `<li class="p${p.spot}">${crown(p)}${face(p.username)}<strong>${safe(p.username)}</strong><span>${plural(p.points, 'point')}</span><b>${th(p.spot)}</b></li>`).join('')}</ol>` : '';
  page.innerHTML = `<div class="stage board"><div class="wrap stack"><div class="row between"><a class="button ghost" href="${back}">${icon('close')} Close</a>${list.length ? '<button id="share-table">Share the table</button>' : ''}</div>
    <div class="board-top"><div><h1>${title}</h1><p>${note}</p></div>${pills}</div>${podium}
    ${myPlace({ list, you, players, live, over })}<section class="card">${list.length ? grid(list, medals, true) + keyFor(columns(list, true)) + offNote(list) + levelNote(list, over) : `<p>${empty}</p>`}</section></div></div>`;
}

// The celebration. people: whoever came first.
// front: whether their win is on the front page. null when it can't be, such as in a private league. source: which win it is.
function celebration({ title, people, players, duel, back, table, front = null, source }) {
  const you = people.some((p) => p.you), [p] = people, names = people.map((x) => safe(x.username)).join(' and ');
  page.innerHTML = `<div class="stage board champion"><div class="wrap stack"><div class="row between"><a class="button ghost" href="${back}">${icon('close')} Close</a></div>
    <p class="title">${title}</p><h1>${duel ? 'Winner' : people.length > 1 ? 'Joint champions' : 'Champion'}</h1>
    <article class="crowned">${icon('crown')}<span class="faces">${people.map((x) => face(x.username)).join('')}</span><h2>${names}</h2><p class="total"><b>${p.points}</b>${p.points === 1 ? 'point' : 'points'}</p>
      <ul><li><b>${p.exact}</b>Exact scores</li><li><b>${p.difference}</b>Goal difference</li><li><b>${p.winner}</b>Right winner</li></ul></article>
    ${fanSays('laugh', 'laughing', you ? 'Na you sabi ball pass!' : `Boarders, make una clap for ${names}!`)}<p>${duel ? 'One-on-one' : `1st of ${plural(players, 'Boarder')}`}</p>
    <div class="row"><button id="share-win">${you ? 'Share my win' : 'Share the result'}</button><a class="button ghost" href="${table}">See the final table</a></div>${you && front !== null ? '<button class="plain" id="front"></button>' : ''}</div></div>`;
  if ($('#front')) {
    let on = front;
    const draw = () => { $('#front').textContent = on ? 'Take my name off the front page' : 'Put my name on the front page'; };
    draw();
    $('#front').onclick = (e) => attempt(e.target, async () => {
      if (!on && !await ask('Put your name on the front page?', 'Everyone who opens Comeboard can then see your username, the name of this league, your points and how many people played. You can take it off here whenever you like.', 'Yes, show it', '', 'No, keep it off')) return;
      ({ show: on } = await api('/champions', { source, show: !on }));
      draw();
      notice(on ? 'Your name is on the front page.' : 'Your name is off the front page.');
    });
  }
  if (you) setTimeout(() => cheer('win'), 400);
}

const monthName = (month) => new Date(month + '-15').toLocaleString('en-GB', { month: 'long', year: 'numeric' });
const PLACES = { 1: 'First', 2: 'Second', 3: 'Third' };

// Who pays whom, once a league with that rule and no amount is over.
function treats(data) {
  const pairs = payersIn(data.format, data.table.length);
  if (!data.over || !pairs || data.amounts || data.table.length < 2) return '';
  const alone = (p) => data.table.filter((x) => x.position === p.position).length === 1;
  const lines = [];
  for (let i = 0; i < pairs; i++) {
    const top = data.table[i], bottom = data.table.at(-1 - i);
    if (alone(top) && alone(bottom)) lines.push(`<li>${face(bottom.username)}<span><strong>${safe(bottom.username)}</strong> treats <strong>${safe(top.username)}</strong></span></li>`);
  }
  return `<section class="card stack treats"><h2>Who treats whom</h2>${lines.length ? `<ul>${lines.join('')}</ul>` : ''}
    <p>${lines.length ? 'Decide the treat between yourselves.' : ''} ${lines.length < pairs ? `${lines.length ? 'The other places are' : 'It’s'} tied, so play again to settle it.` : ''}</p></section>`;
}

// What everyone puts in, and who gets what.
function money(data) {
  const shares = sharesOf(data.format), players = data.table.length, amount = data.amounts?.[0] ?? 0;
  const line = (who, text) => `<li>${data.over && who.username ? face(who.username) : ''}<span><strong>${safe(who.username ?? who)}</strong> ${text}</span></li>`;
  const card = (title, lines, note) => `<section class="card stack treats"><div class="row between"><h2>${title}</h2>${amount ? '<span class="demo">Play money</span>' : ''}</div>
    ${amount ? `<p>${plural(players, 'player')} × ${naira(amount)} = <strong>${naira(amount * players)}</strong></p>` : ''}
    ${lines.length ? `<ul>${lines.join('')}</ul>` : ''}<p>${note}</p>${amount ? `<p>${pay.demo}</p>` : ''}</section>`;
  if (!amount) {
    return data.over && ['split2', 'split3'].includes(data.format) && players >= shares.length
      ? card('Who gets what', shareOut(shares, data.table).map((p) => line(p, `gets ${Number(p.percent.toFixed(1))}%`)), 'Ties share equally.') : '';
  }
  const before = `${data.format === 'own' ? '' : `${ties(data.format, data.closest)} `}${pay.how}`;
  const after = !data.staked ? 'This league started before wallets, so no play money moved.'
    : data.paid ? 'Paid into their wallets.' : 'Going into their wallets in the next few minutes.';
  if (isDuel(data)) {
    const winner = data.over && players > 1 && data.table[1].position === 2 && data.table[0];
    const pot = `<p>2 × ${naira(amount)} = <strong>${naira(amount * 2)}</strong></p>`;
    return `<section class="card stack treats"><div class="row between"><h2>The bet</h2><span class="demo">Play money</span></div>${pot}
      ${data.over && !winner ? '' : `<ul>${line(winner || 'The winner', `gets ${naira(amount * 2)}`)}</ul>`}
      <p>${!data.over ? `${ties('duel', data.closest)}${players < 2 ? ' If nobody accepts, yours comes back after the last match.' : ''}`
        : winner ? after : `${players < 2 ? 'Nobody accepted, so the money goes back.' : 'It’s a draw, so you both get your money back.'} ${after}`}</p><p>${pay.demo}</p>
      ${!data.staked || data.over || data.paid ? '' : serverNow() < data.cancelUntil ? `<p>Changed your mind? You have until ${when(data.cancelUntil)}.</p><button class="dark" id="cancel">Take my money back</button>`
        : '<p><strong>Locked in.</strong> It’s too late to take your money back.</p>'}</section>`;
  }
  const least = Math.max(shares?.length ?? 0, payersIn(data.format, players) ? 2 : 0);
  if (players < least) return card('Who gets what', [], `This rule needs at least ${least} players. ${data.over ? `Everyone gets their money back. ${data.staked ? '' : after}` : before}`);
  const pairs = payersIn(data.format, players);
  if (!shares && !pairs) return card('The money', [], `${pay.own}${data.over ? '' : ` ${before}`}`);
  if (!data.over) {
    return card('Who gets what', shares ? shares.map((percent, i) => line(PLACES[i + 1], `gets ${naira(Math.floor(amount * players * percent / 100 + 1e-6))}`))
      : [...['First', 'Second'].slice(0, pairs).map((x) => line(x, `gets ${naira(amount * 2)}`)), line(pairs > 1 ? 'The last two' : 'Last', 'get nothing'.replace('get', pairs > 1 ? 'get' : 'gets')),
        line('Everyone else', `gets ${naira(amount)} back`)], before);
  }
  const got = payouts(data.format, data.table, amount);
  if (shares) return card('Who gets what', got.filter((p) => p.gets).map((p) => line(p, `gets ${naira(p.gets)}`)), `${after} Ties share equally.`);
  const up = got.filter((p) => p.gets > amount), down = got.filter((p) => p.gets < amount);
  return card('Who gets what', [...up.map((p) => line(p, `gets ${naira(p.gets)}`)), ...down.map((p) => line(p, `loses ${naira(amount - p.gets)}`)),
    ...(got.length > up.length + down.length ? [line(up.length ? 'Everyone else' : 'Everyone', `gets ${naira(amount)} back`)] : [])],
    `${up.length ? '' : 'Everyone is level, so nobody pays. '}${after}${up.length ? ' Ties share equally.' : ''}`);
}

// "Sunday Ballers" becomes "Sunday Ballers, round 2", then round 3.
function nextRound(name) {
  const [, base, n] = /^(.*?)(?:, round (\d+))?$/.exec(name);
  const end = `, round ${Number(n ?? 1) + 1}`;
  return base.slice(0, 40 - end.length) + end;
}

// Remembers who uses this device, so the right menu shows straight away next time. Logging out forgets it.
function remember(name) { try { if (name) localStorage.setItem('me', name); else localStorage.removeItem('me'); } catch { /* storage is off */ } }
function remembered() { try { return localStorage.getItem('me'); } catch { return null; } }

function drawNav() {
  if (ready) remember(me);
  const here = location.hash.split('/')[1] ?? '';
  if (here === 'dashboard') {
    const menu = deskMenu(), at = location.hash.split('/')[2] ?? '';
    const item = ([path, name, text, , n], i) => `<a href="#/dashboard${path && '/' + path}"${path === at || (!i && !menu.some((x) => x[0] === at)) ? ' aria-current="page"' : ''}>${icon(name)}<span>${text}${n ? ` <b class="count">${n}</b>` : ''}</span></a>`;
    $('#nav').innerHTML = menu.map(item).join('') + (menu.length ? `<a class="to-site" href="#/">${icon('home')}<span>Go to the site</span></a>` : '<a href="#/">Go to the site</a>');
    $('#tabs').innerHTML = menu.map(item).join('');
    document.body.classList.toggle('tabbed', !!menu.length);
    document.body.classList.add('at-desk');
    return;
  }
  document.body.classList.remove('at-desk');
  const link = (path, name, text) => `<a href="#/${path}"${here === path ? ' aria-current="page"' : ''}>${icon(name)}<span>${text}</span></a>`;
  $('#nav').innerHTML = me
    ? `${link('', 'home', 'Home')}${link('explore', 'find', 'Discover')}${link('new', 'add', 'Create')}${link('top', 'cup', 'National League')}<a class="to-wallet bell" href="#/notifications"${here === 'notifications' ? ' aria-current="page"' : ''}></a>${MONEY ? `<a class="to-wallet" href="#/wallet" aria-label="Your wallet"${here === 'wallet' ? ' aria-current="page"' : ''}>${icon('wallet')}<span>Wallet</span></a>` : ''}${link('history', 'clock', 'My Record')}${menuGoal()}<button class="sound" data-sound="menu"></button><a class="me" href="#/account"${here === 'account' ? ' aria-current="page"' : ''}>${face(me)}<span>${safe(me)}</span></a>`
    : `<a class="extra" href="#/explore">Discover</a><a class="extra" href="#/top">National League</a><a href="#/login">Log in</a><a class="button small" href="#/signup">Sign up</a>`;
  $('#tabs').innerHTML = me ? link('', 'home', 'Home') + link('explore', 'find', 'Discover') + link('new', 'add', 'Create') + link('top', 'cup', 'National') + link('account', 'person', 'Account') : '';
  document.body.classList.toggle('tabbed', !!me);
  drawSound();
  drawBell();
}

// The dashboard for the people who run the site. Its file only loads when someone opens it.
let deskMenu = () => [];
async function dashboard(section) {
  const file = await import('./owner.js');
  const draw = await file.desk({ $, page, api, safe, icon, face, hero, secret, onSubmit, attempt, ask, notice, copy, show, when }, section);
  deskMenu = file.deskMenu;
  return () => { drawNav(); draw(); };
}

// Adds this visit to the day's totals: where it came from, phone or computer, and which pages were opened. It never says who.
const VISIT_ENDS = 30 * 60_000;
function countVisit(name, id, trouble) {
  if (name === 'dashboard' || name === 'stop') return;
  const pageName = !name ? (me ? 'home' : 'front') : name === 'join' && id ? 'invite' : name;
  try {
    const now = serverNow(), old = JSON.parse(sessionStorage.getItem('visit') ?? 'null'), fresh = !old || now - old.time > VISIT_ENDS;
    const visit = { time: now, pages: fresh ? [] : old.pages }, mark = (trouble ? '!' : '') + pageName, body = { page: pageName }, tag = new URLSearchParams(location.search).get('from');
    if (trouble) body.trouble = true;
    if (fresh) {
      const today = new Date(now + 3_600_000).toISOString().slice(0, 10), last = localStorage.getItem('last-visit');
      const site = document.referrer && new URL(document.referrer).hostname;
      const SITES = [['whatsapp', /whatsapp/], ['instagram', /instagram/], ['facebook', /facebook|fb\.|messenger/], ['tiktok', /tiktok/], ['x', /^t\.co$|twitter|(^|\.)x\.com$/], ['telegram', /telegram|^t\.me$/], ['youtube', /youtu/], ['search', /google|bing|yahoo|duckduckgo/]];
      body.start = true;
      body.from = tag ? tag : site && site !== location.hostname ? SITES.find(([, is]) => is.test(site))?.[0] ?? 'other'
        : name === 'join' && id ? 'invite' : name === 'result' ? 'result' : matchMedia('(display-mode: standalone)').matches || navigator.standalone ? 'app' : 'direct';
      body.device = matchMedia('(pointer: coarse)').matches ? Math.min(screen.width, screen.height) < 600 ? 'phone' : 'tablet' : 'computer';
      if (last !== today) body.who = last ? 'back' : 'new';
      localStorage.setItem('last-visit', today);
    }
    if (tag) window.history.replaceState(null, '', location.pathname + location.hash); // so a link copied from here doesn't carry it on
    if (!visit.pages.includes(mark)) { visit.pages.push(mark); fetch('/api/visit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => {}); }
    sessionStorage.setItem('visit', JSON.stringify(visit));
  } catch { /* storage is off, so this visit isn't counted */ }
}
for (const type of ['error', 'unhandledrejection']) window.addEventListener(type, () => { const [, name = '', id] = location.hash.split('/'); if (ready) countVisit(name, id, true); });

// The sound switch: in the menu on a computer, and on the Account page everywhere.
function drawSound() {
  document.querySelectorAll('[data-sound]').forEach((b) => {
    b.innerHTML = b.dataset.sound === 'menu' ? `${icon(soundOn() ? 'sound' : 'quiet')}<span>${soundOn() ? 'Sound is on' : 'Sound is off'}</span>` : soundOn() ? 'Turn sound off' : 'Turn sound on';
  });
}
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('[data-sound]')) return;
  setSound(!soundOn());
  drawSound();
  play('pick');
});

// The bell at the top, with how many notices are new. It looks again on every page and every two minutes while the site is open.
let unseen = 0;
function drawBell() {
  const bell = $('.bell');
  if (!bell) return;
  bell.setAttribute('aria-label', unseen ? `Notifications, ${unseen} new` : 'Notifications');
  bell.innerHTML = `${icon('bell')}<span>Notifications</span>${unseen ? `<b>${unseen > 9 ? '9+' : unseen}</b>` : ''}`;
}
async function checkBell(list) {
  if (!me) return;
  try { unseen = (list ?? await api('/news')).length; drawBell(); } catch { /* the next look will do */ }
}
setInterval(() => { if (!document.hidden) checkBell(); }, 120_000);

// A WhatsApp message to players who haven't finished. The person sending it picks the chat, because we don't have phone numbers.
const remindLink = (names, league, code, one) => `https://wa.me/?text=${encodeURIComponent(`${names}, you still have ${one ? plural(one, 'match') : 'matches'} to predict in "${league}". Oya, lock in before kick-off! ${HOME}/#/join/${code}`)}`;
const remindButton = (n) => (n.remind ? `<a class="button small" href="${remindLink(n.remind.names, n.remind.name, n.remind.code)}" target="_blank" rel="noopener">Remind on WhatsApp</a>` : '');

async function notifications() {
  const list = await api('/news?all=1');
  if (list.some((n) => !n.seen)) api('/news', { upTo: list[0].id }).then(() => checkBell(), () => {});
  return () => {
    page.innerHTML = hero('Notifications', 'What’s been happening in your leagues.') + `<div class="wide"><div class="wrap">${list.length ? `<div class="card"><div class="row between clear-all"><h2>Latest</h2><button class="plain" id="clear-all">Clear all</button></div><ul class="lines notices">${list.map((n) => `<li class="${n.seen ? '' : 'new'}${n.remind ? ' tall' : ''}">
        <span><strong>${safe(n.title)}</strong> ${safe(n.text)}<span class="soft">${n.seen ? '' : '<b>New</b>, '}${when(n.time)}</span></span><span class="row">${remindButton(n)}${n.league ? `<a class="button quiet small" href="#/league/${n.league}">Open</a>` : ''}</span><button class="plain clear" data-clear="${n.id}" aria-label="Clear this notification">${icon('close')}</button></li>`).join('')}</ul></div>`
      : '<div class="card empty"><h2>No notifications</h2><p>You’ll hear when a league locks before its first match, gets a new name or is deleted. If you made the league, you’ll also hear when someone joins, leaves or hasn’t finished predicting.</p></div>'}</div></div>`;
    // Clearing only tidies this list. Matches left to predict still show on Home.
    const clear = async (what) => { await api('/news', { clear: true, ...what }); await show(); checkBell(); };
    document.querySelectorAll('[data-clear]').forEach((b) => { b.onclick = () => attempt(b, () => clear({ id: Number(b.dataset.clear) })); });
    if ($('#clear-all')) $('#clear-all').onclick = (e) => attempt(e.target, async () => {
      if (await ask('Clear all notifications?', 'They’ll be gone from this list for good. Your leagues and predictions stay as they are.', 'Clear all')) await clear({ upTo: list[0].id });
    });
  };
}

const hero = (title, text, extra = '', side = '') => `<section class="hero${side ? ' hosted' : ''}"><div class="wrap"><div>
  <h1>${title}</h1>${text ? `<p>${text}</p>` : ''}${extra}</div>${side}</div></section>`;
const tieCard = (kind) => `<details class="card"><summary>If there’s a tie</summary>${tieGuide(kind)}</details>`;
const isDuel = (l) => l.kind === 'duel';

// An example of a finished match, to show what the game looks like. It is drawn when a page needs it, because the club badges arrive after this file.
const example = () => `<div class="example" role="group" aria-label="An example of a finished match">
  <div class="card"><p class="soft row between"><span>Premier League, full time</span><b class="label">Example</b></p>
    <div class="sides"><span>${badge('Chelsea')}Chelsea</span><span class="final">2-1</span><span>${badge('Arsenal')}Arsenal</span></div>
    <div class="said"><span>${face('Ada')}Ada said 2-1</span><b class="chip p5">+5</b></div>
    <div class="said"><span>${face('Tobi')}Tobi said 1-0</span><b class="chip p3">+3</b></div>
    <div class="said"><span>${face('Kemi')}Kemi said 0-2</span><b class="chip p0">0</b></div></div></div>`;
// The points and the example always go together, before and after logging in.
const pointsBlock = () => `<section class="block"><h2>How points work</h2><div class="split scored">${points}${example()}</div></section>`;
const pointsCard = () => `<details class="card"><summary>How points work</summary>${points}${example()}</details>`;
const scoring = () => `${pointsBlock()}<section class="block"><h2>If there’s a tie</h2>${tieGuide()}</section>`;

// How long until something: "45 minutes", "5 hours", "1 day 4 hours", "6 days".
function until(time) {
  const minutes = Math.ceil((time - serverNow()) / 60_000), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
  return minutes < 60 ? plural(minutes, 'minute') : hours < 24 ? plural(hours, 'hour')
    : plural(days, 'day') + (days < 3 && hours % 24 ? ` ${plural(hours % 24, 'hour')}` : '');
}
const dayOf = (time) => new Date(time).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
// l.first is the first kick-off, l.end the last one, l.next the next one, and l.loose the first one without a set time.
const startText = (l) => (l.first > serverNow() ? (noTime({ status: l.loose === l.first ? 'SCHEDULED' : '', kickoff: l.first }) ? `Starts ${dayOf(l.first)}, time not set yet` : `${l.short ? 'Starts' : 'First match starts'} in ${until(l.first)}`)
  : l.next > serverNow() ? `Already started. Next match in ${until(l.next)}` : 'Already started');
function timing(l, guest) {
  const midnight = (time) => new Date(time).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(l.end) - midnight(l.first)) / 86_400_000) + 1;
  return `<div class="timing">${icon('clock')}${guest ? joinTime(l) : ''}<div>${guest ? '' : `<strong data-start="${safe(JSON.stringify({ first: l.first, next: l.next, loose: l.loose }))}">${startText(l)}</strong>`}
    <span>${days === 1 ? `${dayOf(l.first)}, 1 day` : `${dayOf(l.first)} to ${dayOf(l.end)}, ${days} days`}</span></div></div>`;
}
// The last moment to join comes first, because it is half an hour before the first match. Kick-off stands below it.
const JOIN_STOP = 30 * 60_000; // the same as LOCK in src/news.js, which is what the server goes by
const hour = (time) => new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
function joinText({ first, loose }) {
  const stop = first - JOIN_STOP;
  if (serverNow() >= stop) return `<strong>Closed. Nobody can join now</strong><span>First kick-off: ${at(first)}</span>`;
  if (noTime({ status: loose === first ? 'SCHEDULED' : '', kickoff: first })) return `<strong>Join before ${dayOf(first)}</strong><span>Kick-off time not set yet</span>`;
  return `<strong>Join by ${at(stop)}</strong><span>First kick-off ${dayOf(stop) === dayOf(first) ? hour(first) : when(first)}. ${until(stop)} left</span>`;
}
const joinTime = ({ first, loose }, look) => `<div${look ? ` class="${look}"` : ''} data-join="${safe(JSON.stringify({ first, loose }))}">${joinText({ first, loose })}</div>`;
setInterval(() => document.querySelectorAll('[data-join]').forEach((x) => { const now = joinText(JSON.parse(x.dataset.join)); if (x.innerHTML !== now) x.innerHTML = now; }), 20_000);
// Keeps the countdowns right while a page stays open.
setInterval(() => document.querySelectorAll('[data-start]').forEach((x) => { x.textContent = startText(JSON.parse(x.dataset.start)); }), 20_000);

// Home names one deadline. When that moment passes, it asks again, so it never shows a lock that is over.
setInterval(() => {
  const line = $('[data-turn]');
  if (!line || document.hidden || Number(line.dataset.turn) > serverNow() || !untouched()) return;
  line.removeAttribute('data-turn');
  show();
}, 10_000);

// The card for a league or one-on-one, on Home and Discover. From top to bottom: what it is, when it starts, who is in, then the small facts.
const stats = (list) => `<dl class="stats">${list.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
const entry = (l) => (l.amounts?.[0] ? ['Play money', `${naira(l.amounts[0])}`] : ['Entry', 'Free']);
const panel = (strong, text) => `<div class="when"><strong>${strong}</strong><span>${text}</span></div>`;
function cardBody(l, time) {
  const now = serverNow(), waiting = time.first > now, duel = isDuel(l);
  const canJoin = time.first - 30 * 60_000 > now, full = duel ? !!l.opponent : l.members >= l.most;
  const days = Math.round((new Date(time.end).setHours(0, 0, 0, 0) - new Date(time.first).setHours(0, 0, 0, 0)) / 86_400_000) + 1;
  const loose = noTime({ status: time.loose === time.first ? 'SCHEDULED' : '', kickoff: time.first });
  const start = `<span data-start="${safe(JSON.stringify({ first: time.first, next: time.next, loose: time.loose, short: true }))}">${startText({ ...time, short: true })}</span>`;
  // What matters most comes first: your next deadline, then your place. Someone who isn't in yet sees the last moment to join.
  const place = l.you && `${th(l.you.spot)} of ${l.members}`, guest = l.todo === undefined, [lock, later] = l.locks ?? [];
  const info = l.todo ? panel(`${plural(l.todo, 'match')} left`, `${safe(l.missing.home)} v ${safe(l.missing.away)}. ${saveBy(l.missing)}`)
    : guest && canJoin ? joinTime(time, 'when')
    : !guest && !place && !duel && lock ? panel(nextLock(lock), `${lockMatch(lock)}${later ? SEPARATE : ''} ${l.saved} of ${l.matches} saved.`)
    : !guest && waiting && !duel && !loose ? panel(`${l.saved} of ${l.matches} saved`, `First kick-off ${at(time.first)}.`)
    : place && !duel ? panel(`You’re ${place}, ${plural(l.you.points, 'point')}`, `${time.live ? 'A match is being played now' : `${time.done} of ${plural(l.matches, 'match')} finished`}${lock ? `. ${nextLock(lock)}: ${lockMatch(lock)}` : ''}`)
    : waiting ? panel(`${full && !duel ? '<b>Filled up!</b>' : ''}${start}`, loose ? 'Time not set yet' : `Kick-off: ${when(time.first)}${canJoin && !full && !duel ? `. Friends can join until ${hour(time.first - JOIN_STOP)}` : ''}`)
    : panel(`${time.done} of ${plural(l.matches, 'match')} finished`, time.live ? 'A match is being played now' : time.next ? `Next match in ${until(time.next)}` : 'Waiting for the final score');
  const who = duel ? `<p class="versus-line"><strong>${l.opponent ? `You v ${safe(l.opponent)}` : canJoin || waiting ? 'Waiting for someone to accept' : 'Nobody accepted in time'}</strong></p>`
    : canJoin ? places(l) : place && l.todo ? `<div class="places"><span class="row between"><strong>You’re ${place}</strong><b>${plural(l.you.points, 'point')}</b></span></div>` : `<div class="places"><span class="row between"><strong>${plural(l.members, 'player')} in</strong><b>Locked in</b></span></div>`;
  return `${info}${who}${stats([entry(l), ['Matches', l.matches], ['Lasts', plural(days, 'day')]])}`;
}
const openCard = (l) => `<li class="card game${l.mine ? ' mine' : ''}"><div class="game-top"><span class="by">${face(l.owner)}<span>${safe(l.owner)}</span></span>${l.mine ? '<span class="own-tag">Yours</span>' : ''}</div>
  <div><h3>${safe(l.name)}</h3>${l.about ? `<p class="about">${safe(l.about)}</p>` : ''}</div>
  ${cardBody(l, l)}
  <div class="game-end"><a class="button quiet" href="#/${l.mine ? `league/${l.id}` : `join/${safe(l.code)}`}">${l.mine ? 'Open league' : 'See matches'}<span class="unseen"> in ${safe(l.name)}</span></a>
  ${me && !l.mine ? `<button class="plain" data-report="${safe(l.code)}" data-name="${safe(l.name)}">Report<span class="unseen"> ${safe(l.name)}</span></button>` : ''}</div></li>`;

// WHO DEY RUN THE BOARD? Real champions who said yes, or a place that is waiting for one. The picture is always marked as an example.
const EXAMPLE_WIN = { name: 'Weekend Ballers', kind: 'league', over: true, matches: [], players: 8,
  table: [{ username: 'Ada', position: 1, spot: 1, points: 13, exact: 2, difference: 1, winner: 0 }, { username: 'Tobi', position: 2, spot: 2, points: 9, exact: 1, difference: 1, winner: 1 }] };
const championList = (list) => `<ul class="wins">${list.map((c) => `<li><span class="place m1">1</span><span class="with-face">${face(c.username)}<span>${safe(c.username)}<span class="soft">${c.kind === 'national' ? `National League, ${safe(c.name)}` : safe(c.name)}</span>
  <span class="soft">${plural(c.points, 'point')}, first of ${c.players}</span></span></span></li>`).join('')}</ul>`;
const runTheBoard = (list) => `<section class="block"><h2>Who Dey Run the Board?</h2><div class="split run"><div class="card stack">
    ${list.length ? `<h3>Boarders, make una clap!</h3>${championList(list)}<p class="soft">These champions said yes to being here.</p>`
      : '<h3>This spot dey wait for a champion.</h3><p>Win a public league or the National League and we’ll ask if you want your name here. Private leagues are never shown here or on Discover.</p>'}
    <p>Every champion also gets a card to post on WhatsApp Status or drop in the group chat.</p>
    <div class="row"><a class="button" href="#/new/league">Start a League</a><a class="button quiet" href="#/top">National League</a></div></div>
  <figure class="sample"><div id="sample"></div><figcaption><b class="label">Example</b> A champion’s card for WhatsApp</figcaption></figure></div></section>`;
async function drawSample() {
  const box = $('#sample'), logo = await cardParts();
  if (!box?.isConnected) return;
  const canvas = drawCard(EXAMPLE_WIN, ADDRESS, logo);
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Example champion card: Ada wins Weekend Ballers with 13 points');
  box.replaceChildren(canvas);
}

// Ozibaba, the host of the front page. The browser takes only the size it needs.
const host = `<picture class="host"><source type="image/webp" srcset="/ozibaba-hero-360.webp 360w, /ozibaba-hero-small.webp 543w, /ozibaba-hero-760.webp 760w, /ozibaba-hero.webp 1086w" sizes="(max-width: 720px) 48vw, (max-width: 1234px) 44vw, 543px"><img src="/ozibaba-hero.png" width="1086" height="1448" alt="Ozibaba smiles and points at you in his blue Comeboard jersey." fetchpriority="high" decoding="async"></picture>`;
// Ozibaba saying one short line. Never next to prediction boxes or tables.
const fanSays = (picture, alt, words) => `<div class="fan-says"><img src="/ozibaba-${picture}.webp" alt="Ozibaba, ${alt}" width="96" height="96"><p class="shout">${words}</p></div>`;

// The signature line with Ozibaba beside it. Someone who is logged in hears their own name first. Long names get smaller letters, so they never reach his hand.
// M and W are wide letters, so they count for more.
const nameSize = (name) => { const long = name.length + (name.match(/[mw]/gi) ?? []).length * .6; return long > 24 ? ' long-3' : long > 13 ? ' long-2' : long > 9 ? ' long-1' : ''; };
const front = (details, name = '') => `<section class="hero front${name ? ' mine' : ''}"><div class="wrap"><h1>${name ? `<span class="called${nameSize(name)}">${safe(name)},</span> ` : ''}${safe(name ? headline[0].toLowerCase() + headline.slice(1) : headline).split(/(?<=sure|,) /).map((line) => `<span>${line}</span>`).join(' ')}</h1>${host}
      <div class="details">${details}</div></div></section>`;

// Someone new already sees the top of this page (start.js puts it there), so only the rest is added below it.
const landingNews = () => Promise.all([api('/explore'), api('/champions').catch(() => [])]);
let early;
async function landing() {
  const [all, champions] = await (early ?? landingNews()), open = all.slice(0, 3);
  early = null;
  return () => {
    const first = page.querySelector('.first'), top = first ? '' : front(`<p class="lead">${safe(shout)}</p><p>${safe(intro)}</p><div class="row"><a class="button" href="#/new/league">Start a League</a>
      <a class="button light" href="#/join">Join a League</a></div><a class="find" href="#/explore">No code? Find a league</a>`);
    const rest = `<div class="wide"><div class="wrap blocks">${how}${pointsBlock()}
        ${open.length ? `<section class="block"><div class="row between"><h2>Open to everyone</h2><a class="all" href="#/explore">See all</a></div>
          <ul class="cards">${open.map(openCard).join('')}</ul></section>` : ''}${about}${runTheBoard(champions)}<section class="block">${tieCard()}</section></div></div>`;
    if (first) { first.classList.remove('first'); first.insertAdjacentHTML('afterend', rest); } else page.innerHTML = top + rest;
    // The example card takes work to draw, so it waits until someone is close to it. Its space is already kept.
    const near = new IntersectionObserver(([x]) => { if (x.isIntersecting) { near.disconnect(); drawSample(); } }, { rootMargin: '500px' });
    near.observe($('#sample'));
  };
}

// The way in for someone with a code, or someone still looking for a league. It works before logging in too.
const codeForm = (extra = '') => `<form id="join" class="card joinbar${extra}"><label>Got an invite code?<input class="code" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABC123" required></label><button>Preview league</button></form>`;
// People paste the code with spaces around it, in small letters, or paste the whole invite. All of them work.
const readCode = (text) => (/join\/([a-z0-9]{6})/i.exec(text)?.[1] ?? /\bcode:?\s*([a-z0-9]{6})\b/i.exec(text)?.[1] ?? text.replace(/[^a-z0-9]/gi, '')).toUpperCase();
const onCode = () => onSubmit('#join', async (form) => {
  const code = readCode(form.code);
  if (code.length !== 6) throw new Error(`An invite code has 6 letters and numbers. You typed ${code.length}.`);
  $('#join [name=code]').value = code;
  await api('/invite/' + encodeURIComponent(code)); // a wrong code says so here, without leaving the page
  go('/join/' + encodeURIComponent(code));
});
function joinPage() {
  page.innerHTML = hero('Join a League', 'Type the code your friend sent you. If they sent a link, just tap it. You’ll see the league before you decide.')
    + `<div class="wide"><div class="wrap split">${codeForm()}
      <section class="card stack"><h2>No code?</h2><p>Public leagues are open to everyone, and so is the National League.</p>
        <div class="row"><a class="button quiet" href="#/explore">Find a public league</a><a class="button quiet" href="#/top">National League</a></div></section></div></div>`;
  onCode();
}

// Discover loads a few leagues at a time and fetches more as people scroll down.
const PAGE = 12; // the same number as DISCOVER_PAGE in src/app.js
async function explore() {
  const first = await api('/explore');
  return () => {
    page.innerHTML = hero('Discover', 'Public leagues anyone can join. Look inside before you decide.', me ? '<p><a class="light-link" href="#/history">Looking for one that ended? See My Record</a></p>' : '')
      + `<div class="wide"><div class="wrap stack">${first.length ? `<h2 class="unseen">Open leagues</h2><ul class="cards" id="open"></ul><p id="more" class="soft" role="status"></p><button class="quiet" id="again" hidden>Try again</button>`
        : `<div class="opener-room"><section class="opener"><div><h2><span>Oga, na you</span> <span>go open the</span> <span>board today!</span></h2>
          <p>No public league is open right now. Start one, and anyone can find it here and join.</p><a class="button" href="#/new/league">Start a public league</a></div><span class="out"><img src="/ozibaba.webp" alt="Ozibaba, holding up two fingers and then one" width="600" height="962"></span></section></div>`}</div></div>`;
    if (!first.length) return;
    const box = $('#open'), more = $('#more'), again = $('#again');
    let skip = 0, busy = false, done = false;
    const seen = new Set();
    const add = (list) => {
      skip += list.length;
      done = list.length < PAGE;
      // The order can change while someone scrolls, so never show the same one twice.
      const fresh = list.filter((l) => !seen.has(l.code));
      fresh.forEach((l) => seen.add(l.code));
      box.insertAdjacentHTML('beforeend', fresh.map(openCard).join(''));
      more.textContent = !done ? 'Loading more…' : seen.size ? 'That’s everything for now.' : 'Nothing here right now.';
    };
    const watch = new IntersectionObserver(([x]) => { if (x.isIntersecting) load(); }, { rootMargin: '500px' });
    // Looking again from the start also covers a tall screen that still has room after one page.
    const look = () => { watch.disconnect(); if (!done) watch.observe(more); };
    async function load() {
      if (busy || done) return;
      busy = true;
      try {
        const list = await api(`/explore?skip=${skip}`);
        add(list);
        busy = false;
        look();
      } catch {
        busy = false;
        watch.disconnect();
        more.textContent = 'Couldn’t load more. Check your connection.';
        again.hidden = false;
      }
    }
    again.onclick = () => { again.hidden = true; more.textContent = 'Loading more…'; load(); };
    box.onclick = (e) => {
      const b = e.target.closest('[data-report]');
      if (b) attempt(b, () => report(b.dataset.report, b.dataset.name));
    };
    add(first);
    look();
  };
}

// Remembers an invite someone said yes to while they sign up, even if they go through Google first. amount is what they agreed to put in.
const saveInvite = (code, amount = '') => { try { code ? sessionStorage.setItem('invite', `${code}|${amount}`) : sessionStorage.removeItem('invite'); } catch { /* storage is off */ } };
const readInvite = () => { try { return (sessionStorage.getItem('invite') ?? '').split('|'); } catch { return ['']; } };
const savedInvite = () => readInvite()[0];
// The page someone wanted when we asked them to sign up or log in, so they land there afterwards.
const saveNext = (path) => { try { if (path) sessionStorage.setItem('next', path); else sessionStorage.removeItem('next'); } catch { /* storage is off */ } };
// It is always a page of this site: it only ever stands after the # in our own address, and anything odd is ignored.
const savedNext = () => { try { const path = sessionStorage.getItem('next') ?? ''; return /^(\/[\w%-]+)+$/.test(path) ? path : ''; } catch { return ''; } };
// Why we ask someone to sign up or log in, from the page they wanted.
const whyIn = (league) => { const [, page, id] = savedNext().split('/'); return { new: 'start a league', top: 'play in the National League', league: 'open this league', join: id ? `join ${league ? safe(league) : 'this league'}` : '' }[page] ?? ''; };
async function accept(code, amount) {
  if (!await afford(amount)) return false;
  const { id } = await api('/join', { code, amount });
  go('/league/' + id);
  cheer('start');
  notice('You’re in. Now predict your scores.');
  return true;
}
async function enter() {
  ({ role, hasEmail } = await api('/me'));
  const [code, amount] = readInvite(), next = savedNext();
  saveInvite('');
  saveNext('');
  if (!code) return go(next || '/');
  // They already said yes, so don't ask again. If something changed since, show the invite and say why.
  try { if (await accept(code, amount ? Number(amount) : undefined)) return; } catch (error) { notice(error.message); }
  go('/join/' + code);
}

const inviteCard = (l) => `<div class="card invited"><span class="kind ${l.kind}">${isDuel(l) ? 'One-on-one' : 'League'}</span>
  <h2>${safe(l.owner)} ${isDuel(l) ? 'is challenging you' : 'wants you in'}${isDuel(l) ? '' : ` ${safe(l.name)}`}</h2>${l.about ? `<p>${safe(l.about)}</p>` : ''}
  ${facts(l)}<p><strong>You said yes.</strong> Create an account or log in, and you’re in.</p></div>`;

const quickButtons = () => (signIn.length ? `${signIn.map((n) => `<a class="button quiet" href="/api/auth/${n}">${LOGOS[n]}Continue with ${NAMES[n]}</a>`).join('')}<p class="or">or</p>` : '');
const USERNAME_RULE = '<span class="soft">3 to 20 letters, numbers or underscores. Other players see it.</span>';
const newPassword = (label) => `<label>${label}${secret('name="password" autocomplete="new-password" minlength="8" required', label)}<span class="soft">At least 8 characters</span></label>`;

// Phones often reload a page after a look at the inbox. This remembers which email we sent a code to, so people
// come back to the code page. The password is never kept.
function saveAsk(ask) {
  try { if (ask) sessionStorage.setItem('code', JSON.stringify({ email: ask.email, reason: ask.reason, until: serverNow() + 15 * 60_000 })); else sessionStorage.removeItem('code'); } catch {}
}
function savedAsk(reason) {
  try {
    const { until, ...ask } = JSON.parse(sessionStorage.getItem('code')) ?? {};
    return ask.reason === reason && until > serverNow() ? ask : null;
  } catch { return null; }
}

// THE EMAIL. It is optional, and only saved once they type the code we sent to it, so a wrong one is never kept.
const EMAIL_WHY = 'For match reminders, and to get back in if you forget your password. Other players never see it.';
async function checkSpelling(email) {
  const meant = emailMeant(email);
  return meant && await ask('Is your email right?', `You typed ${email.trim()}. Did you mean ${meant}?`, 'Yes, fix it', '', 'No, mine is right') ? meant : email.trim();
}
// After signing up. recovery: the code to show if they skip this.
function emailCode(ask, recovery) {
  drawNav();
  const skip = async () => { saveAsk(null); if (recovery) showCode(recovery); else await enter(); };
  codePage({ ask, title: 'Check your email', finish: async (code) => {
    await api('/email/confirm', { ...ask, code });
    saveAsk(null);
    await enter();
    notice('Your email is saved.');
  }, other: () => emailAgain(ask.email, recovery), skip });
}
function emailAgain(email, recovery) {
  page.innerHTML = `<div class="stage"><section class="card stack narrow"><h1>Fix your email</h1><p>Check every letter. We’ll send a new code.</p>
    <form id="email" class="stack"><label>Email<input name="email" type="email" autocomplete="email" maxlength="254" value="${safe(email)}" required></label><button>Send the code</button></form>
    <button class="plain" id="skip">Skip for now</button></section></div>`;
  $('#skip').onclick = (e) => attempt(e.target, async () => { saveAsk(null); if (recovery) showCode(recovery); else await enter(); });
  onSubmit('#email', async (form) => {
    const ask = { email: await checkSpelling(form.email), reason: 'add' };
    await api('/email/code', ask);
    emailCode(ask, recovery);
  });
}

// wanted: the name of the league someone was looking at before they chose Log in or Sign up.
function account(signup, invite, wanted) {
  page.innerHTML = `<div class="stage"><div class="stack narrow">${signup ? fanSays('welcome', 'smiling and welcoming you', 'I be Ozibaba. <span class="then"><span>You’re welcome!</span> <span>Oya, come board.</span></span>') : ''}${invite ? inviteCard(invite) : ''}
    <section class="card stack"><h1>${signup ? 'Create your account' : 'Welcome back'}</h1>${invite ? '' : whyIn() ? `<p class="why-in">${signup ? 'Create your account' : 'Log in'} to ${whyIn(wanted)}.</p>` : signup ? `<p>${afterSignup}</p>` : ''}
      ${quickButtons()}
      <form id="account" class="stack">
        <label>Username<input name="username" maxlength="${signup ? 20 : 254}" autocomplete="username" autocapitalize="none" spellcheck="false"${signup ? ' minlength="3" pattern="[A-Za-z0-9_]{3,20}" title="3 to 20 letters, numbers or underscores"' : ''} required>${signup ? USERNAME_RULE : ''}</label>
        ${signup ? newPassword('Password') : `<div class="field"><label>Password${secret('name="password" autocomplete="current-password" minlength="8" required')}</label><a href="#/forgot">Forgot password?</a></div>`}
        ${signup && mail ? `<label>Email (optional)<input name="email" type="email" autocomplete="email" maxlength="254"><span class="soft">${EMAIL_WHY}</span></label>` : ''}
        ${signup ? `<p class="soft">Next, we’ll show you a recovery code. Keep it with your username. If you forget your password, ${mail ? 'you’ll need that code or an email on your account' : 'that code is the way back in'}. Without ${mail ? 'either one' : 'it'}, we may not be able to get you back in.</p>` : ''}
        <button>${signup ? 'Sign up' : 'Log in'}</button></form>
      <div class="row between links"><a href="#/${signup ? 'login' : 'signup'}">${signup ? 'I already have an account' : 'Create an account'}</a></div>
      ${signup ? '' : '<div class="cant"><h2>Can’t access your account?</h2><div class="row between links"><a href="#/forgot-username">Forgot username?</a><a href="#/lost-code">I lost my code</a></div></div>'}</section></div></div>`;
  onSubmit('#account', async (form) => {
    const email = signup && form.email?.trim() ? await checkSpelling(form.email) : '';
    const key = form.username.includes('@') ? undefined : await passwordKey(form.username, form.password);
    const done = await api(signup ? '/signup' : '/login', { username: form.username, key, ...(email ? { email } : {}) });
    me = done.username;
    if (!signup) return await enter();
    if (!email) return showCode(done.recovery);
    const ask = { email, reason: 'add' };
    // The account is made already, so a problem with the email never stops them from playing.
    try { await api('/email/code', ask); emailCode(ask, done.recovery); } catch (error) { showCode(done.recovery); notice(`${error.message} You can add your email later on your Account page.`); }
  });
}

// Asks for the six-digit code we just emailed. ask is what to send again for another code.
function codePage({ ask, title, text = '', fields = '', button = 'Continue', finish, other, skip }) {
  page.innerHTML = `<div class="stage"><section class="card stack narrow"><h1>${title}</h1>
    <p>${text || `We sent a six-digit code to <strong>${safe(ask.email)}</strong>. It works for 15 minutes.`} Can’t see it? Look in your spam folder.</p>
    <form id="code" class="stack">${fields ? `<input type="text" name="username" value="${safe(ask.email)}" autocomplete="username" hidden>` : ''}
      <label>Code<input class="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="123456" required></label>
      ${fields}<button>${button}</button></form>
    <button class="plain" id="again">Send a new code</button><button class="plain" id="other">${other ? 'Wrong email? Fix it' : 'Use a different email'}</button>${skip ? '<button class="plain" id="skip">Skip for now</button>' : ''}</section></div>`;
  if (!ask.key) saveAsk(ask);
  window.scrollTo(0, 0);
  $('#code [name=code]').focus({ preventScroll: true });
  onSubmit('#code', async (form) => { await finish(form.code, form); saveAsk(null); });
  $('#again').onclick = (e) => attempt(e.target, async () => { await api('/email/code', ask); notice('Sent. Use the newest code.'); });
  $('#other').onclick = () => { saveAsk(null); if (other) other(); else show(); };
  if (skip) $('#skip').onclick = (e) => attempt(e.target, skip);
}

// For someone new whose sign-in company gave us no email.
function newcomerEmail() {
  const askCode = (ask) => codePage({ ask, title: 'Check your email', finish: async (code) => {
    const done = await api('/email/confirm', { ...ask, code });
    if (!done.username) return go('/username');
    me = done.username;
    await enter();
  } });
  const waiting = savedAsk('link');
  if (waiting) return askCode(waiting);
  page.innerHTML = `<div class="stage"><section class="card stack narrow"><h1>What’s your email?</h1><p>You’ll use it to get back in, and for important messages about your account. Other players never see it.</p>
    <form id="email" class="stack"><label>Email<input name="email" type="email" autocomplete="email" maxlength="254" required></label><button>Continue</button></form></section></div>`;
  onSubmit('#email', async (form) => {
    const ask = { email: form.email.trim(), reason: 'link' };
    await api('/email/code', ask);
    askCode(ask);
  });
}

// Shows a recovery code. The site cannot show the same one again.
function showCode(code) {
  drawNav();
  page.innerHTML = `<div class="stage"><section class="card stack narrow"><h1>Save your recovery code</h1>
    <p>If you forget your password, this code is the way back in. We can’t show it again, so copy it somewhere safe. If you lose both, we may not be able to get you back in.</p>
    <output class="ticket">${safe(code)}</output>
    <div class="row"><button class="quiet" id="copy-code">Copy code</button><button class="quiet" id="keep-code">Save as a file</button></div>
    <label class="check"><input type="checkbox" id="kept"><span>I’ve kept it somewhere safe</span></label>
    <button id="saved" aria-describedby="kept">Continue</button></section></div>`;
  window.scrollTo(0, 0);
  $('#copy-code').onclick = () => copy(code, 'Code copied. Paste it somewhere safe.');
  $('#keep-code').onclick = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([`Comeboard (${ADDRESS})\r\nUsername: ${me}\r\nRecovery code: ${code}\r\n\r\nKeep this private. Nobody from Comeboard will ever ask for it.\r\n`], { type: 'text/plain' }));
    link.download = 'comeboard-recovery-code.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    notice('Saved with your downloads.');
  };
  $('#saved').onclick = (e) => {
    if (!$('#kept').checked) { $('#kept').focus(); return notice('Keep the code first, then tick the box. We can’t show it again.'); }
    attempt(e.target, enter);
  };
}
async function copy(text, done) {
  try { await navigator.clipboard.writeText(text); notice(done); } catch { notice('Copy this: ' + text); }
}

// Forgotten password, or a first password for someone who joined with Google, Facebook or Apple.
function forgot(email = '') {
  const askCode = (ask) => codePage({ ask, title: 'Choose a new password', text: `If <strong>${safe(ask.email)}</strong> has an account, a six-digit code is on its way. It works for 15 minutes.`,
    fields: newPassword('New password'), button: 'Save password',
    finish: async (code, { password }) => {
      const { username, ticket } = await api('/email/confirm', { ...ask, code });
      me = (await api('/email/confirm', { email: ask.email, reason: 'chosen', ticket, key: await passwordKey(username, password) })).username;
      await enter();
      notice(`Password saved. Your username is ${me}.`);
    } });
  const waiting = savedAsk('reset');
  if (waiting) return askCode(waiting);
  page.innerHTML = `<div class="stage"><section class="card stack narrow"><h1>${me ? 'Choose a password' : 'Reset your password'}</h1>
    <p>We’ll email you a code, then you choose a new password.${me ? '' : ' We’ll show you your username too.'}${signIn.length && !me ? ` This also works if you joined with ${signIn.map((n) => NAMES[n]).join(', ').replace(/, ([^,]*)$/, ' or $1')} and want a password.` : ''}</p>
    <form id="forgot" class="stack"><label>Email<input name="email" type="email" autocomplete="username" maxlength="254" value="${safe(email)}" required></label><button>Email me a code</button></form>
    ${me ? '<button class="plain" id="back">Back to my account</button>' : '<div class="row between links"><a href="#/login">Back to log in</a></div><div class="cant"><h2>No email on your account?</h2><a class="button quiet" href="#/forgot/code">Use my recovery code</a></div>'}</section></div>`;
  if (me) $('#back').onclick = () => go('/account');
  onSubmit('#forgot', async (form) => {
    const ask = { email: form.email.trim(), reason: 'reset' };
    await api('/email/code', ask);
    askCode(ask);
  });
}

// From the link at the bottom of an email. It needs a tap, because some inboxes open every link by themselves.
function stopEmails(token) {
  page.innerHTML = `<div class="stage"><section class="card stack narrow"><h1>Stop these emails?</h1><p>We’ll stop the match reminders and league results. Your account and your leagues stay the same.</p>
    <button id="stop">Stop the emails</button><a href="#/">Keep them</a></section></div>`;
  $('#stop').onclick = (e) => attempt(e.target, async () => {
    await api('/stop', { token });
    page.innerHTML = `<div class="stage"><section class="card stack narrow"><h1>Emails are off</h1><p>Changed your mind? Turn them on again on your Account page.</p><a class="button" href="#/">Go to Comeboard</a></section></div>`;
  });
}

// The older way back in, for accounts without an email.
function useRecoveryCode() {
  page.innerHTML = `<div class="stage"><section class="card stack narrow"><h1>Reset your password</h1>
    <p>Enter the recovery code you saved when you signed up.</p>
    <form id="reset" class="stack">
      <label>Username<input name="username" autocomplete="username" autocapitalize="none" maxlength="20" required></label>
      <label>Recovery code<input class="code" name="code" autocomplete="off" maxlength="24" placeholder="XXXX-XXXX-XXXX-XXXX" required></label>
      ${newPassword('New password')}
      <button>Change password</button></form>
    <p class="soft">Ten wrong tries pause this for 15 minutes. ${signIn.length ? `Connected ${signIn.map((n) => NAMES[n]).join(' or ')}? Log in with it instead. ` : ''}</p>
    <div class="row between links"><a href="#/lost-code">I lost my recovery code</a><a href="#/${mail ? 'forgot' : 'login'}">${mail ? 'Use my email instead' : 'Back to log in'}</a></div></section></div>`;
  onSubmit('#reset', async (form) => {
    const done = await api('/reset', { username: form.username, code: form.code, key: await passwordKey(form.username, form.password) });
    me = done.username;
    showCode(done.recovery);
    notice('Password changed. This is your new recovery code.');
  });
}

// HELP FOR PEOPLE WHO CAN'T GET IN. Nothing here says whether an account exists, and nobody gets in with only a username.
// support is the contact in SUPPORT_CONTACT. Without one, no contact is shown.
const askPeople = () => (support ? `<a class="button quiet" href="${safe(support)}"${support.startsWith('https') ? ' target="_blank" rel="noopener"' : ''}>Ask for help</a>${support.startsWith('mailto:') ? `<p>Or write to <strong>${safe(support.slice(7))}</strong></p>` : ''}` : '');
const NEVER = '<p class="soft">Nobody from Comeboard will ever ask for your password or your recovery code.</p>';
function lostCode() {
  page.innerHTML = `<div class="stage"><section class="card stack narrow help"><h1>I lost my recovery code</h1>
    <p>It’s the 16 letters and numbers we showed you when you signed up. It lets you choose a new password if you forget the old one.</p>
    ${mail ? '<h2>Your email is on your account</h2><p>You don’t need the old code. We’ll email you a new one. Put it in, choose a new password, and we’ll show you your username too.</p><a class="button" href="#/forgot">Email me a code</a>' : ''}
    <h2>You still know your password</h2><p>You’re fine. ${me ? 'Open' : 'Log in, open'} Account and make a new code. The old one stops working.</p>
    <a class="button${mail ? ' quiet' : ''}" href="#/${me ? 'account' : 'login'}">${me ? 'Open Account' : 'Log in'}</a>
    <h2>${mail ? 'You lost both, and your account has no email' : 'You lost both'}</h2><p>We can’t let someone in with only a username, because other players can see it. ${support ? 'Ask us for help. We’ll first check that it’s really you. If we can’t be sure, you’ll need a new account.' : 'If you know the person who runs Comeboard, ask them. They’ll first check that it’s really you, so they may say no. If nobody can check, you’ll need a new account.'}</p>
    ${askPeople()}${NEVER}</section></div>`;
}
function forgotUsername() {
  page.innerHTML = `<div class="stage"><section class="card stack narrow help"><h1>Forgot your username?</h1>
    <p>It’s the name other players see. We can’t look it up here, because then anyone could.</p>
    ${mail ? '<h2>Your email is on your account</h2><p>We’ll email you a code, then show you your username.</p><a class="button quiet" href="#/forgot">Use my email</a>' : ''}
    <h2>Find it yourself</h2><ul><li>Open an invite or result link from one of your leagues. Your name is in the list.</li><li>Ask a friend who is in a league with you.</li><li>Look in the saved passwords on your phone or browser.</li></ul>
    ${support ? `<h2>Still stuck?</h2>${askPeople()}` : ''}${NEVER}
    <a class="button" href="#/login">Back to log in</a></section></div>`;
}

function pickUsername() {
  page.innerHTML = `<div class="stage"><section class="card stack narrow"><h1>Pick a username</h1><p>This is the name other players know you by.</p>
    <form id="pick" class="stack"><label>Username<input name="username" autocomplete="off" autocapitalize="none" maxlength="20" required>${USERNAME_RULE}</label>
    <button>Start playing</button></form></section></div>`;
  onSubmit('#pick', async (form) => { me = (await api('/username', { username: form.username })).username; await enter(); });
}

const ROLES = { owner: 'Site owner', admin: 'Admin' };
async function myAccount() {
  const [data, reminding] = await Promise.all([api('/account'), device().catch(() => null)]);
  return () => {
    page.innerHTML = hero(`<span class="with-face">${face(me)}${safe(me)}</span>`, '', role ? `<span class="kind duel">${ROLES[role]}</span>` : '') + `<div class="wide"><div class="wrap split">
      ${role ? `<section class="card stack"><h2>${role === 'owner' ? 'You run this site' : 'You’re an admin'}</h2><p>${role === 'owner' ? 'Answer reports, lock players out and choose who helps you.' : 'Answer reports and lock players out.'} Nobody else sees this.</p><a class="button" href="#/dashboard">Open admin</a></section>` : ''}
      <section class="card stack" data-app hidden><h2>Get the app</h2><p>${APP_WORDS}</p><button data-get-app>Add it</button></section>
      <section class="card stack"><h2>Kick-about</h2><p>Beat the keeper as many times as you can in 60 seconds. It works without internet too.</p><a class="button" href="#/play">Play</a></section>
      <section class="card stack"><h2>Sound</h2><p>Soft sounds when you pick, save and win. On some phones it also vibrates.</p><button class="quiet" data-sound="account"></button></section>
      <section class="card stack"><h2>Reminders</h2>
        <p>${reminding ? 'On for this device. We’ll tell you about an hour before a match you haven’t predicted, in your leagues or the National League.'
          : canRemind ? 'Get a notification about an hour before a match you haven’t predicted, in your leagues or the National League.'
          : 'This browser can’t show reminders. On iPhone, open the site in Safari, tap Share, then Add to Home Screen, and open it from there.'}</p>
        ${reminding ? '<div class="row"><button class="quiet" id="remind-test">Send a test</button><button class="quiet" id="remind-off">Turn off</button></div>'
          : canRemind ? '<button id="remind-on">Turn on reminders</button>' : ''}</section>
      ${data.email || mail ? `<section class="card stack"><h2>Email and password</h2>
        <p>${data.email ? `Your email is <strong>${safe(data.email)}</strong>. Only you can see it. You log in with your username, ${safe(me)}.` : EMAIL_WHY}</p>
        ${data.email && mail ? `<p>${data.mailed ? 'Emails are on. We write only when you still have matches to predict: once a week at most for your leagues, and the evening before and again 3 hours before the National League if you play it. We also tell you when a league ends.' : 'Emails about matches and leagues are off. A code you ask for still comes.'}</p><button class="quiet" id="mail-reminders">${data.mailed ? 'Turn off these emails' : 'Turn on emails'}</button>` : ''}
        ${mail ? `<details${data.email ? '' : ' open'}><summary>${data.email ? 'Change my email' : 'Add my email'}</summary><form id="add-email" class="stack">
          <label>${data.email ? 'New email' : 'Email'}<input name="email" type="email" autocomplete="email" maxlength="254" required></label>
          ${data.hasPassword ? `<label>Your password${secret('name="password" autocomplete="current-password" required', 'Your password')}</label>` : ''}<button>Email me a code</button></form></details>
          ${data.email ? `<button class="quiet" id="password">${data.hasPassword ? 'Change my password' : 'Create a password'}</button>` : ''}` : ''}</section>` : ''}
      ${data.email ? '' : `<section class="card stack"><h2>Recovery code</h2>
        <p>${data.hasCode ? 'You have one saved. Lost it? Make a new one and the old one stops working.' : 'You don’t have one yet. Make one so you can get back in if you forget your password.'}</p>
        <form id="recovery" class="stack">${data.hasPassword ? `<input type="text" name="username" value="${safe(me)}" autocomplete="username" hidden>
          <label>Your password${secret('name="password" autocomplete="current-password" required', 'Your password')}</label>` : ''}
          <button class="quiet">Make a new code</button></form></section>`}
      <section class="card stack">${signIn.length ? `<h2>Quick log in</h2>${signIn.map((n) => data.connected.includes(n)
          ? `<p class="with-face">${LOGOS[n]}${NAMES[n]} is connected</p>` : `<a class="button quiet" href="/api/auth/${n}">${LOGOS[n]}Connect ${NAMES[n]}</a>`).join('')}` : ''}
        ${MONEY ? `<h2>Wallet</h2><a class="button quiet" href="#/wallet">${icon('wallet')}Open my wallet</a>` : ''}
        <h2>My Record</h2><a class="button quiet" href="#/history">See ended leagues</a>
        <h2>Trophies</h2><a class="button quiet" href="#/player/${safe(me)}">See my profile</a>
        <h2>Leave this device</h2><button class="quiet" id="logout">Log out</button>
        <button class="plain" id="delete">Delete my account</button></section></div></div>`;
    showApp();
    drawSound();
    if ($('#add-email')) onSubmit('#add-email', async (form) => {
      const ask = { email: await checkSpelling(form.email), reason: 'add', ...(data.hasPassword ? { key: await passwordKey(me, form.password) } : {}) };
      await api('/email/code', ask);
      codePage({ ask, title: 'Check your email', finish: async (code) => {
        await api('/email/confirm', { ...ask, code });
        hasEmail = true;
        go('/account');
        notice('Your email is saved.');
      } });
    });
    if ($('#password')) $('#password').onclick = () => { forgot(data.email); window.scrollTo(0, 0); };
    if ($('#recovery')) onSubmit('#recovery', async (form) => showCode((await api('/recovery', data.hasPassword ? { key: await passwordKey(me, form.password) } : {})).recovery));
    const press = (selector, action) => { if ($(selector)) $(selector).onclick = (e) => attempt(e.target, action); };
    press('#mail-reminders', async () => { await api('/mail-reminders', { on: !data.mailed }); await show(); notice(data.mailed ? 'Emails are off.' : 'Emails are on.'); });
    press('#remind-on', async () => { await remindersOn(); await show(); });
    press('#remind-off', async () => { await remindersOff(); await show(); notice('Reminders are off.'); });
    press('#remind-test', async () => { await api('/push/test', { endpoint: reminding.endpoint }); notice('Sent. It should appear in a few seconds.'); });
    $('#delete').onclick = (e) => attempt(e.target, async () => {
      if (!await ask('Delete your account?', 'Your email and password stop working straight away, and other players will see “deleted” instead of your name. You can’t undo this.', 'Delete my account',
        data.hasPassword ? `<label>Your password${secret('id="delete-password" autocomplete="current-password"', 'Your password')}</label>` : '')) return;
      const key = data.hasPassword ? await passwordKey(me, $('#delete-password').value) : undefined;
      await remindersOff().catch(() => {});
      await api('/delete-account', { key });
      me = null;
      go('/');
      notice('Your account is deleted.');
    });
    $('#logout').onclick = (e) => attempt(e.target, async () => { await remindersOff().catch(() => {}); await api('/logout', {}); dropDrafts(); me = null; go('/'); });
  };
}

// Told to everyone before and after they join a league. count is only known once they are in.
const lockRule = (time, stake, count) => `<section class="card"><p>${serverNow() < time
  ? `<strong>${stake ? 'Your stake is protected.' : 'You can change your mind.'}</strong> You can leave${stake ? ' and get it back' : ''} until ${at(time)}. After that nobody can join or leave, and the person who made the league can’t delete it.`
  : `<strong>Everyone is locked in.</strong> ${count ? `${plural(count, 'player')} ${count === 1 ? 'is' : 'are'} officially in. ` : ''}Nobody can join or leave now, and the person who made the league can’t delete it.`}</p></section>`;

// What people see before they join: the matches, the players and the money. Links, codes and Discover all open this.
async function look(code) {
  const l = await api('/invite/' + encodeURIComponent(code)), duel = isDuel(l), amount = l.amounts?.[0];
  if (l.joined && me) return () => location.replace('#/league/' + l.id); // so Back doesn’t bounce here again
  if (duel && !DUELS && !l.joined) return chooseLeague;
  if (!l.fixtures.length || (duel && l.closed)) throw new Error(l.closed);
  const upcoming = l.fixtures.filter((m) => m.kickoff > serverNow());
  const time = { first: l.fixtures[0].kickoff, end: l.fixtures.at(-1).kickoff, next: upcoming[0]?.kickoff, loose: l.fixtures.find((m) => m.status === 'SCHEDULED')?.kickoff };
  const days = Map.groupBy ? Map.groupBy(l.fixtures, (m) => dayOf(m.kickoff)) : l.fixtures.reduce((all, m) => all.set(dayOf(m.kickoff), [...all.get(dayOf(m.kickoff)) ?? [], m]), new Map());
  const middle = (m) => (m.homeScore !== null && m.awayScore !== null ? `${m.homeScore}-${m.awayScore}` : 'v');
  const clock = (m) => label(m) ?? (noTime(m) ? 'Time not set yet' : new Date(m.kickoff).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
  return () => {
    page.innerHTML = hero(duel ? `${safe(l.owner)} ${MONEY ? 'wants to bet with you' : 'is challenging you'}` : safe(l.name), [duel ? safe(l.name) : `Started by ${safe(l.owner)}`, l.about && safe(l.about), deal({ ...l, about: '' })].filter(Boolean).join('<br>'), `${duel || l.closed ? '' : `<p><strong>Free to play.</strong> Predict ${plural(l.matches, 'match')}. Whoever has the most points at the end wins.</p>`}${timing(time, !duel && !l.closed)}`)
      + `<div class="wide"><div class="wrap split league matches-first">
        <aside class="stack">
          <section class="card stack"><h2>${duel ? `Who you’re ${MONEY ? 'betting with' : 'playing'}` : 'Players'}</h2>${duel ? '' : l.closed ? `<p><strong>${plural(l.members, 'player')} in</strong></p>` : places(l)}<p class="names">${l.players.map((p) => (me ? playerLink(p) : `<span class="with-face">${face(p.username)}${safe(p.username)}</span>`)).join('')}</p></section>
          ${MONEY ? money({ ...l, table: duel ? [...l.players, {}] : l.players, over: false, staked: false }) : ''}
          ${l.dare ? `<section class="card stack treats"><h2>The dare</h2><p>${dareFor(duel)}:</p><p class="dare">${safe(l.dare)}</p><p>${dareRule(duel)}</p></section>` : ''}
          ${duel ? `<section class="card"><p>You both predict the score, and more points wins. ${!MONEY ? '' : serverNow() < l.cancelUntil ? 'You can take your money back until 30 minutes before the first match.' : 'The first match starts in less than 30 minutes, so you can’t take your money back after this.'}</p></section>` : ''}
          ${!duel && !l.closed ? lockRule(time.first - 30 * 60_000, !!amount) : ''}
          ${!duel && !l.public && !l.closed ? `<section class="card"><p><strong>This league is private.</strong> It’s never on Discover. Your scores stay secret until each match starts. ${PRIVATE_RESULT}</p></section>` : ''}
          ${pointsCard()}${tieCard({ duel })}</aside>
        <section class="stack"><h2>${plural(l.matches, 'match')}</h2>
          <div class="card fixtures">${[...days].map(([day, list]) => `<h3>${day}</h3><ul>${list.map((m) => `<li><span class="time">${clock(m)}</span>
            <span><strong>${safe(m.home)} ${middle(m)} ${safe(m.away)}</strong><span class="soft">${safe(m.competition)}</span></span></li>`).join('')}</ul>`).join('')}</div></section></div>
        <div class="bar ask row wrap">${l.closed ? `<span>${safe(l.closed)}</span><a class="button quiet" href="#/explore">See other leagues</a>`
            : `<span class="soft">${amount ? duel ? `${naira(amount)}, play money, 18+` : `${naira(amount)} from your wallet. Play money only, 18+.` : 'Free to play'}</span>
            ${l.public ? '<a class="button quiet" href="#/explore">Back to Discover</a>' : me ? '<a class="button quiet" href="#/">Not now</a>' : ''}${me ? '' : '<a class="button quiet" href="#/login">Log in</a>'}<button id="in">${me ? 'Join league' : 'Sign up to join'}</button>`}</div></div>`;
    if (l.closed) return;
    $('#in').onclick = (e) => attempt(e.target, async () => {
      if (!me) { saveInvite(code, amount); return go('/signup'); }
      await accept(code, amount);
    });
  };
}

// How something ended, in one sentence. l comes from /api/history.
const nth = (n) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
function ending(l) {
  const [first] = l.winners, one = l.winners.find((w) => w.you);
  if (l.players < 2) return `You played alone and got ${plural(l.points, 'point')}.`;
  if (!first.points) return 'Nobody got a point.';
  if (l.level === l.players) return `It ended level, with ${plural(first.points, 'point')} each.`;
  if (one) return l.level > 1 ? `You shared first place with ${plural(l.points, 'point')}.` : `You won with ${plural(l.points, 'point')}.`;
  const names = l.level > 1 ? `${plural(l.level, 'player')} shared first place` : `${safe(first.username)} won`;
  return `${names} with ${plural(first.points, 'point')}. You came ${nth(l.spot)} with ${l.points}.`;
}
const dateOf = (time) => new Date(time).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const oldName = (l) => (l.oldName ? `<p class="soft">New name. It was “${safe(l.oldName)}”.</p>` : '');
// Where they finished, as a medal. Nobody gets one for playing alone, or when nobody got a point.
function medal(l) {
  if (l.players < 2 || !l.winners[0].points) return '';
  if (l.level === l.players) return '<span class="medal even"><b>Level</b></span>';
  return `<span class="medal${l.spot < 4 ? ` m${l.spot}` : ''}">${l.spot === 1 ? icon('cup') : ''}<b>${nth(l.spot)}</b><span>place</span></span>`;
}
const endedCard = (l) => `<li><a class="card game ended-card" href="#/league/${l.id}"><div class="ended-top"><div><p class="ended-when">${isDuel(l) ? 'One-on-one' : 'League'}<span>Ended ${dateOf(l.ended)}</span></p>
    <h3>${safe(l.name)}</h3>${oldName(l)}</div>${medal(l)}</div>
  <div class="ended-body"><p class="ending">${ending(l)}</p>
  <dl class="ended-nums">${[['Players', l.players], ['Matches', l.matches], ...(!MONEY ? [['Points', l.points], ['Exact', l.exact]] : l.money ? [['Play money', `<span class="${l.money > 0 ? 'credit' : 'debit'}">${l.money > 0 ? '+' : '−'}${naira(Math.abs(l.money))}</span>`]] : [])].map(([name, n]) => `<div><dt>${name}</dt><dd>${n}</dd></div>`).join('')}</dl>
  <span class="see">See scores and table</span></div></a></li>`;

// Every league and one-on-one that has ended.
async function history() {
  const [first, mine] = await Promise.all([api('/history'), MONEY ? null : api('/titles?best=1')]);
  return () => {
    page.innerHTML = hero('My Record', 'Everything you played that has ended. Tap one to see every score, prediction and the final table.', mine && first.length ? `<ul class="totals">${[[mine.titles, 'Titles'], DUELS ? [mine.duels, 'One-on-one wins'] : [mine.played, 'Leagues played'], [mine.best, 'Best points total']].map(([n, text]) => `<li><b>${n}</b><span>${text}</span></li>`).join('')}</ul>` : '')
      + `<div class="wide"><div class="wrap stack">${first.length ? '<ul class="cards" id="ended"></ul><button class="quiet" id="older" hidden>Show older</button>'
        : '<div class="card empty"><h2>Nothing has ended yet</h2><p>When all the matches in a league are over, it moves here and stays here.</p><a class="button" href="#/">Go to my leagues</a></div>'}</div></div>`;
    if (!first.length) return;
    let shown = 0;
    const add = (list) => {
      shown += list.length;
      $('#ended').insertAdjacentHTML('beforeend', list.map(endedCard).join(''));
      $('#older').hidden = list.length < 20; // HISTORY_PAGE in src/app.js
    };
    $('#older').onclick = (e) => attempt(e.target, async () => add(await api('/history?skip=' + shown)));
    add(first);
  };
}

// On a computer, Home has two columns: your games, and a side column for the small cards. On a phone everything is one list.
const TWO_COLUMNS = matchMedia('(min-width: 1200px)');
let homeCards = []; // the cards on Home, in the order a phone shows them
function arrangeHome() {
  const box = $('#home');
  if (!box) return;
  if (!TWO_COLUMNS.matches) return box.replaceChildren(...homeCards);
  const column = (name, some) => { const div = document.createElement('div'); div.className = name; div.append(...some); return div; };
  const left = homeCards.filter((c) => c.matches('.unfinished, #games')), side = homeCards.filter((c) => c.matches('.side'));
  box.replaceChildren(column('blocks', left), column('stack', side), ...homeCards.filter((c) => !left.includes(c) && !side.includes(c)));
}
TWO_COLUMNS.addEventListener('change', arrangeHome);

// The titles someone has won, with their newest trophy.
const trophyName = (t) => t.kind === 'duel' ? `One-on-one win${t.name ? `: ${safe(t.name)}` : ''}` : t.kind === 'national' ? `National League, ${safe(t.name)}`
  : t.kind === 'month' ? 'Best on the whole site' : t.name ? safe(t.name) : 'A private league';
const titlesCard = ({ titles, latest }) => `<a class="card row between purse side" href="#/player/${safe(me)}"><span class="with-face"><span class="coin">${icon('cup')}</span><span>My titles<span class="soft">${latest
  ? `Latest: ${trophyName(latest)}${latest.place > 1 ? `, ${nth(latest.place)} place` : ''}` : 'Win a league where 3 or more people predict'}</span></span></span><strong data-count="${titles}">${titles}</strong></a>`;

let showing = 'all'; // which button is pressed on Home: all, playing or coming
async function home() {
  const [all, own, news, nation] = await Promise.all([api('/leagues'), api(MONEY ? '/wallet' : '/titles'), api('/news').catch(() => []), api('/national').catch(() => null)]);
  const games = all.filter((g) => !g.over);
  return () => {
    const todo = games.reduce((n, g) => n + g.todo, 0);
    // The card at the top already says what is left to predict, so that notice only shows under the bell.
    const latest = news.filter((n) => n.type !== 'todo');
    // Leagues that still need scores come first, the soonest deadline on top. The rest keep the order they arrive in: the one you entered last comes first.
    const unfinished = games.filter((g) => g.todo).sort((a, b) => a.due - b.due);
    games.splice(0, games.length, ...unfinished, ...games.filter((g) => !g.todo));
    // The National League is only something to finish for people who started this weekend.
    const mineToDo = nation && inNational(nation) ? toPredict(nation).sort((a, b) => a.kickoff - b.kickoff) : [], more = mineToDo.length;
    // The one match to do next: whichever closes first, in your leagues or in the National League if you play it.
    const [soonest] = [...unfinished.map((g) => ({ ...g.missing, where: g.name, link: `league/${g.id}/finish` })), ...mineToDo.slice(0, 1).map((m) => ({ ...m, where: 'National League', link: 'top/finish' }))].sort((a, b) => a.kickoff - b.kickoff);
    // With nothing missing, the next pick that closes, so nobody thinks the first lock closes them all.
    const [lock] = [...games.flatMap((g) => (g.locks ?? []).slice(0, 1).map((m) => ({ ...m, where: g.name, link: `league/${g.id}` }))), ...(nation ? nation.matches.filter(canEdit).sort(byKickoff).slice(0, 1).map((m) => ({ ...m, where: 'National League', link: 'top' })) : [])].sort(byKickoff);
    const turn = soonest ? [soonest.kickoff - JOIN_STOP, soonest.kickoff].find((t) => t > serverNow()) : lock && lock.kickoff - JOIN_STOP;
    const [ahead] = games.filter((g) => g.time.next).sort((a, b) => a.time.next - b.time.next);
    const started = (g) => g.time.first <= serverNow();
    // The same look as My Record. The round badge says the one thing that matters now: your place, or how many scores are missing, or that all are in.
    const badge = (g) => {
      const placed = g.you && !isDuel(g) && g.members > 1;
      if (placed) return `<span class="medal${g.you.points && g.you.spot < 4 ? ` m${g.you.spot}` : ''}"><b>${th(g.you.spot)}</b><span>${g.time.live ? 'right now' : 'so far'}</span></span>`;
      if (g.todo) return `<span class="medal left"><b>${g.todo}</b><span>to predict</span></span>`;
      return started(g) ? '' : '<span class="medal even"><b>Done</b><span>scores in</span></span>';
    };
    const row = (g) => `<li><a class="card game ended-card home-card" href="#/league/${g.id}"><div class="ended-top"><div><p class="ended-when">${isDuel(g) ? 'One-on-one' : g.public ? 'Public league' : 'Private league'}</p>
        <h3>${safe(g.name)}</h3>${!isDuel(g) && g.about ? `<p class="about">${safe(g.about)}</p>` : ''}${oldName(g)}
        ${g.time.live || (g.todo && g.you) ? `<p class="tags">${g.time.live ? '<span class="live">Live now</span>' : ''}${g.todo && g.you ? `<span class="todo">${g.todo} to predict</span>` : ''}</p>` : ''}</div>${badge(g)}</div>
      <div class="ended-body">${cardBody(g, g.time)}<span class="see">${g.todo ? 'Predict now' : started(g) ? 'See scores and table' : 'Open league'}</span></div></a></li>`;
    const playing = games.filter(started), coming = games.filter((g) => !started(g));
    const list = (some, empty) => `<section class="block">${some.length ? `<ul class="cards">${some.map(row).join('')}</ul>` : `<div class="card empty"><p>${empty}</p><a class="button quiet" href="#/explore">Find a league</a></div>`}</section>`;
    page.innerHTML = front(`<p class="lead">${todo + more ? `${plural(todo + more, 'match')} left to predict` : games.length ? 'All your scores are in. You don ready to show yourself?' : DUELS ? 'Start a league, or challenge your friend.' : 'Start a league, or join one.'}</p>
        ${soonest ? `<p class="next-up" data-turn="${turn}">${todo + more > 1 ? 'First: ' : ''}<strong>${safe(soonest.home)} v ${safe(soonest.away)}</strong> in ${safe(soonest.where)}. ${saveBy(soonest)}</p>`
          : lock ? `<p class="next-up" data-turn="${turn}"><strong>${nextLock(lock)}</strong><br>${lockMatch(lock).replace(/ Kick/, ` In ${safe(lock.where)}. Kick`)} <a class="light-link" href="#/${lock.link}">Check or edit</a></p>`
          : ahead ? `<p class="next-up">Next kick-off: <strong>${at(ahead.time.next)}</strong> in ${safe(ahead.name)}. <a class="light-link" href="#/league/${ahead.id}">Open league</a></p>` : ''}
        <div class="row">${todo || more ? `<a class="button" href="#/${soonest.link}">Finish now</a><a class="button light" href="#/new/league">Start a League</a><a class="button ghost" href="#/join">Join a League</a>` : '<a class="button" href="#/new/league">Start a League</a><a class="button light" href="#/join">Join a League</a><a class="button ghost" href="#/explore">Discover Leagues</a>'}${DUELS ? '<a class="button ghost" href="#/new/duel">Challenge your friend</a>' : ''}</div>`, me[0].toUpperCase() + me.slice(1))
      + `<div class="wide"><div class="wrap blocks" id="home">
        ${unfinished.length > 1 ? `<section class="card unfinished"><h2>${unfinished.length} leagues need your scores</h2><ul>${unfinished.slice(0, 3).map((g) => `<li><span><strong>${safe(g.name)}</strong>
          <span>${plural(g.todo, 'match')} left. ${safe(g.missing.home)} v ${safe(g.missing.away)}: ${saveBy(g.missing).replace(/^Save/, 'save')}</span></span><a class="button" href="#/league/${g.id}/finish">Finish now<span class="unseen"> in ${safe(g.name)}</span></a></li>`).join('')}</ul>
          ${unfinished.length > 3 ? `<p>And ${unfinished.length - 3} more below, marked in red.</p>` : ''}</section>` : ''}
        <div class="stack" id="games"></div>
        ${latest.slice(0, 1).map((n) => `<section class="card row between side"><p><strong>${safe(n.title)}</strong> ${safe(n.text)} ${latest.length > 1 ? `<a href="#/notifications">See all ${latest.length}</a>` : n.league ? `<a href="#/league/${n.league}">Open</a>` : ''}</p><span class="row">${remindButton(n)}<button class="quiet small" data-news="${n.id}">OK</button></span></section>`).join('')}
        ${MONEY ? `<a class="card row between purse side" href="#/wallet"><span class="with-face"><span class="coin">${icon('wallet')}</span><span>Your wallet<span class="soft">Play money</span></span></span><strong data-count="${own.balance}">${naira(own.balance)}</strong></a>` : ''}
        ${nation ? nationalCard(nation) : ''}
        ${MONEY ? '' : titlesCard(own)}
        ${codeForm(' side')}
        ${role ? `<a class="card row between purse side" href="#/dashboard"><span class="with-face"><span class="coin">${icon('chart')}</span><span>Your dashboard<span class="soft">${role === 'owner' ? 'Visitors, players and what to improve' : 'Help run Comeboard'}</span></span></span></a>` : ''}
        ${mail && !hasEmail ? '<section class="card row between side"><p><strong>Add your email.</strong> We’ll remind you before kick-off, and it’s how you get back in if you forget your password.</p><a class="button" href="#/account">Add my email</a></section>' : ''}
        ${canRemind && Notification.permission === 'default' ? '<section class="card row between side" id="remind-card"><p><strong>Never miss a kick-off.</strong> Get a reminder before matches you haven’t predicted.</p><button id="remind-on">Turn on reminders</button></section>' : ''}
        ${how}${about}${scoring()}</div></div>`;
    homeCards = [...$('#home').children];
    arrangeHome();
    // One set of buttons for every stage. The first three change the list below, and Ended opens History.
    const over = all.length - games.length;
    const drawGames = () => {
      const pill = (id, text, n) => `<button class="pill" data-show="${id}" aria-pressed="${showing === id}">${text} <span class="count">${n}</span></button>`;
      $('#games').innerHTML = `<h2>Your leagues</h2>${all.length ? `<div class="row stages" role="group" aria-label="Choose which games to see">${pill('all', 'All', games.length)}${pill('playing', 'Playing now', playing.length)}${pill('coming', 'Not started', coming.length)}
          <a class="button pill" href="#/history">Ended <span class="count">${over}</span></a></div>` : ''}
        <div class="blocks">${showing === 'playing' ? list(playing, 'Nothing is being played right now.')
          : showing === 'coming' ? list(coming, 'Nothing is waiting to start.')
            : list(games, all.length ? 'Nothing is running right now. Create something new, or look on Discover.' : `Nothing yet. Start a league, ${DUELS ? 'challenge your friend, ' : ''}or find a public league.`)}</div>`;
      document.querySelectorAll('[data-show]').forEach((b) => { b.onclick = () => { showing = b.dataset.show; drawGames(); $(`[data-show=${showing}]`).focus(); }; });
    };
    drawGames();
    document.querySelectorAll('[data-news]').forEach((b) => { b.onclick = () => attempt(b, async () => { await api('/news', { id: Number(b.dataset.news) }); await show(); }); });
    if ($('#remind-on')) $('#remind-on').onclick = (e) => attempt(e.target, async () => { await remindersOn(); $('#remind-card').remove(); });
    onCode();
  };
}

// Play money only. When real payments exist, "add" and "withdraw" are the two places to connect them.
async function myWallet() {
  const { balance, playing, lines } = await api('/wallet');
  const WHAT = { add: 'Added', withdraw: 'Practice withdrawal', stake: 'Stake', back: 'Stake returned', win: 'Winnings', cancel: 'Called off, stake returned' };
  // Money in is a green credit, and money out is a red debit. The words and signs say it too, for people who can't tell the colours apart.
  const line = (l) => `<li><span>${WHAT[l.kind]}<span class="soft">${l.name ? (l.league ? `<a href="#/league/${l.league}">${safe(l.name)}</a>, ` : `${safe(l.name)}, `) : ''}${when(l.time)}</span></span>
    <span class="${l.amount > 0 ? 'credit' : 'debit'}"><b>${l.amount > 0 ? '+' : '−'}${naira(Math.abs(l.amount))}</b><span>${l.amount > 0 ? 'Credit' : 'Debit'}</span></span></li>`;
  const form = (id, title, text, button) => `<form id="${id}" class="card stack"><h2>${title}</h2><p>${text}</p>
    <label>Amount (₦)<input name="amount" inputmode="numeric" maxlength="10" autocomplete="off" placeholder="For example 1000" required></label><button${id === 'add' ? '' : ' class="quiet"'}>${button}</button></form>`;
  return () => {
    page.innerHTML = hero(`<span class="with-face"><span class="coin">${icon('wallet')}</span>Your wallet</span>`, 'Play money only. None of it is real.', `<p class="balance">${naira(balance)}</p>${playing > 0 ? `<p>${naira(playing)} more is in leagues that aren’t over yet.</p>` : ''}`)
      + `<div class="wide"><div class="wrap split"><div class="stack">
        ${form('add', 'Add play money', 'It’s free, and it appears straight away.', 'Add')}
        ${form('withdraw', 'Practise a withdrawal', 'This takes play money out of your wallet. Nothing is sent to a bank, and we never ask for your bank details.', 'Withdraw')}</div>
      <section class="card stack"><h2>Transactions</h2>${lines.length ? `<ul class="lines">${lines.map(line).join('')}</ul>` : ''}
        <p class="soft">${lines.length < 50 ? 'Everyone starts with ₦10,000 of play money.' : 'Showing the latest 50.'}</p></section></div></div>`;
    for (const [id, done] of [['add', 'added to your wallet.'], ['withdraw', 'taken out. This was practice, so nothing was sent.']]) {
      onSubmit('#' + id, async (f) => {
        const text = f.amount.replace(/[₦,\s]/g, '');
        if (!/^\d+$/.test(text) || !Number(text)) throw new Error('Write the amount as a whole number, like 1000.');
        await api('/wallet/' + id, { amount: Number(text) });
        await show();
        notice(`${naira(Number(text))} ${done}`);
      });
    }
  };
}

const toPredict = (data) => data.matches.filter(unpredicted);
// Nobody has to play the National League. Its matches only count as something to finish once you have predicted one this weekend.
const inNational = (data) => data.ready && data.matches.some((m) => m.mine);

// The way in from Home. It says what is left to do, or how you are doing.
function nationalCard(data) {
  const todo = data.ready ? toPredict(data) : [], you = data.weekend?.you, playing = inNational(data);
  const text = todo.length && !playing ? `${plural(todo.length, 'match')} this weekend` : you && !todo.length ? `${plural(you.points, 'point')} this weekend` : data.ready ? `Weekend ${data.week} of 4` : 'New matches every Tuesday';
  return `<a class="card row between purse side" href="#/top${todo.length && playing ? '/finish' : ''}"><span class="with-face"><span class="coin blue">${icon('cup')}</span><span>National League<span class="soft">${text}</span></span></span>
    ${todo.length && playing ? `<span class="todo">${todo.length} to predict</span>` : todo.length ? '<span class="invite-tag">View</span>' : you ? `<strong>${th(you.spot)}</strong>` : ''}</a>`;
}

// The Comeboard National League: the same matches for everyone, every weekend.
let nationalView = 'weekend'; // which table is showing: weekend or season
async function national(view) {
  const data = await api('/national' + (view === 'table' ? '?full=1' : ''));
  if (view === 'champion') return () => nationalChampion(data);
  if (view === 'table') return () => nationalTable(data);
  for (const m of data.matches) if (m.mine) m.mine.username = me;
  const { matches } = data, over = matches.every((m) => !m.open && !['IN_PLAY', 'PAUSED', 'TIMED', 'SCHEDULED'].includes(m.status));
  // Your first saved score is what lets you in. Looking at the page never does.
  const JOINING = 'Saving your first prediction enters you in this weekend’s National League. It’s free.';
  const topLine = () => (toPredict(data).length && !inNational(data) ? `<strong>${plural(toPredict(data).length, 'match')} this weekend.</strong> ${JOINING}${matches.some((m) => !m.open && m.kickoff <= serverNow()) ? ' Matches that have already started would count as missed.' : ''}`
    : !data.ready || over ? toPredict(data).length ? leftText(matches) : 'New matches arrive on Tuesday.' : leftText(matches));
  return () => {
    const open = toPredict(data).length, you = data.weekend?.you, waiting = !data.ready || over;
    const [soonest] = toPredict(data).sort((a, b) => a.kickoff - b.kickoff);
    const line = !me ? `The same matches for everyone, every weekend. It’s free.${soonest ? `<br><strong>${plural(open, 'match')} to predict.</strong> First one: ${saveBy(soonest).replace(/^Save/, 'save')}` : ''}` : topLine();
    page.innerHTML = hero('National League', `${matches.length ? `<strong class="ended">Season ${data.season}, weekend ${data.week} of 4</strong><br>` : ''}<span id="left">${line}</span>`,
        me ? '' : `<div class="row"><a class="button" href="#/signup">Join for free</a>${open ? '<button class="light" id="see-matches">See this weekend’s matches</button>' : ''}</div>`)
      + `<div class="wide"><div class="wrap split league national${open || !matches.length ? ' matches-first' : ''}"><div id="my-place"></div>
        <aside class="stack"><section class="card stack" id="table"></section>
          ${data.last ? `<a class="card row between purse" href="#/top/champion"><span class="with-face"><span class="coin">${icon('crown')}</span><span>${safe(data.last.table[0].username)}<span class="soft">Season ${data.last.season} champion</span></span></span><strong>${plural(data.last.table[0].points, 'point')}</strong></a>` : ''}
          ${seasonCard(data)}<section class="card stack"><h2>How it works</h2><ul class="how">
            <li><b>Same matches</b><span>Everyone predicts the same games, Friday to Sunday.</span></li>
            <li><b>Best 3 of 4</b><span>A season is 4 weekends. Your best 3 count, so you can miss one.</span></li>
            <li><b>Secret scores</b><span>Nobody here can see or copy yours.</span></li>
            <li><b>Top 3 win</b><span>They keep a trophy for good, once 10 people play a season.</span></li></ul></section>
          ${pointsCard()}${tieCard({ season: true })}</aside>
        <section class="stack" id="matches"><h2 tabindex="-1">${data.ready || !matches.length ? 'This weekend' : 'Last weekend'}</h2>
          ${matches.length ? `<form id="predict"><div class="stack">${matches.map((m) => drawMatch(me ? m : { ...m, open: false }, [], m.id, !me)).join('')}</div>
            ${me && (open || matches.some(canEdit)) ? `<div class="bar row between"><span class="soft" role="status"></span><button>${inNational(data) ? 'Save scores' : 'Join and save scores'}</button></div>` : ''}</form>`
            : '<div class="card empty"><h2>The matches are on their way</h2><p>Every Tuesday, 10 of the weekend’s biggest games appear here.</p></div>'}
          <section class="invite" id="invite"><div><h2>Invite your friends</h2><p>Make dem come gain recognition and bragging rights. Anyone with the link can join, and it’s free.</p></div>${nationalInvite(' light', 'ghost')}</section></section></div></div>`;
    $('#invite [data-copy]').onclick = copyNational;
    if ($('#see-matches')) $('#see-matches').onclick = () => { $('#matches').scrollIntoView(); $('#matches h2').focus({ preventScroll: true }); };
    const drawTable = () => {
      const { list, you: mine, players } = nationalList(data);
      $('#my-place').innerHTML = myPlace({ list, you: mine, players, live: data.live, buttons: '<button id="share-table">Share</button>' });
      if ($('#share-table')) $('#share-table').onclick = (e) => attempt(e.target, () => shareNational(data));
      $('#table').innerHTML = `<div><h2>Who Sabi Ball Pass?</h2>${list.length ? `<p class="soft">${nationalName(data)}</p>` : ''}</div>${nationalPills()}
        ${list.length ? `<ol class="ranks">${list.map((p) => `<li class="${rowClass(p)}" data-row="${safe(p.username)}"><span class="place${p.points && p.spot < 4 ? ` m${p.spot}` : ''}">${p.spot}</span>
            <span class="name">${who(p)}${crown(p)}${moveTag(p.moved)}</span>${p.exact ? `<span class="soft">${p.exact} exact</span>` : ''}<b>${p.points}</b></li>`).join('')}</ol><a class="button" href="#/top/table">${icon('grow')} See the full table</a>`
          : `<p>${data.players ? `<strong>${plural(data.players, 'player')} in.</strong> ` : ''}The table starts with the first score of the weekend.</p>`}
        ${levelNote(list, nationalOver(data))}${data.live && list.length ? LIVE_NOTE : ''}`;
      slideRows('national/' + nationalView, list);
      onPills(drawTable);
    };
    if (data.last && data.last.table.some((p) => p.you && p.position === 1) && firstTime('national/' + data.last.season)) return location.replace('#/top/champion');
    drawTable();
    if (!matches.length) return; // before the very first weekend
    keepFresh(data, national);
    if (me) scoreForm({ matches, hint: 'Only you can see these', draw: (m) => drawMatch(m, [], m.id), send: (body) => api('/national', body, SAVE_WAIT), latest: () => api('/national'), top: topLine, join: JOINING,
      joined: () => { if (firstTime(`joined/${me}/${data.season}`)) callFriends(data.matches.filter((m) => m.mine).length, toPredict(data).length); } });
  };
}

// The short link people can say and type. public/national.html gives it its own picture on WhatsApp, and leads here.
const NATIONAL_LINK = `${HOME}/national`;
const nationalText = `You say you sabi ball? Come join the Comeboard National League!

Predict the weekend’s matches, climb the table, gain recognition and collect your bragging rights.

The top 3 of the season keep a trophy for good, once 10 people play.

If e sure for you, come predict. Na free.
${NATIONAL_LINK}`;
const nationalInvite = (look, second) => `<div class="row"><a class="button${look}" href="https://wa.me/?text=${encodeURIComponent(nationalText)}" target="_blank" rel="noopener">Share on WhatsApp</a>
            <button type="button" class="${second}" data-copy>Copy link</button></div>`;
const copyNational = () => copy(NATIONAL_LINK, 'Link copied.');
// Once a season, just after the first saved score.
async function callFriends(saved, left) {
  const box = document.createElement('div');
  box.className = 'call';
  box.innerHTML = `<p><strong>Now call your friends.</strong> Make we see who sabi ball pass.</p>${nationalInvite('', 'quiet')}`;
  // The message at the bottom of the screen can't be seen behind this box, so the button says it.
  box.querySelector('[data-copy]').onclick = async (e) => { const button = e.target; await copyNational(); button.textContent = $('#notice').textContent; };
  $('#confirm-yes').classList.add('quiet'); // sharing is the yellow button here
  await ask('You’re in the National League!', left ? `${plural(saved, 'score')} saved. ${left} left to predict.` : 'All your scores are in.', left ? 'Keep predicting' : 'Done', box, '');
  $('#confirm-yes').classList.remove('quiet');
}

// Your weekends so far this season, which ones count, and why one is left out. The choice itself is made in src/national.js.
function seasonCard(data) {
  const weeks = data.weeks ?? [];
  if (!weeks.length) return '';
  const out = weeks.find((w) => !w.counts), kept = weeks.filter((w) => w.counts), now = (w) => w.week === data.week && !nationalOver({ ...data, week: 4 });
  // The weekend that stayed in by the smallest margin is the one it lost to.
  const beat = out && kept.reduce((a, b) => ((b.points - a.points || b.exact - a.exact || b.difference - a.difference || b.winner - a.winner || a.off - b.off) < 0 ? b : a));
  const week = (p) => `weekend ${p.week}`, why = !out ? '' : !out.came ? `You didn’t play weekend ${out.week}${now(out) ? ' yet' : ''}, so it’s the one left out.`
    : out.points < beat.points ? `Weekend ${out.week} has your fewest points, so it’s the one left out.`
      : `Weekends ${[out.week, beat.week].sort().join(' and ')} both have ${plural(out.points, 'point')}. ${tieReason(beat, out, week) || 'They’re level on everything, so it makes no difference which one is left out.'}${tieReason(beat, out, week) ? ` So weekend ${out.week} is left out.` : ''}`;
  return `<section class="card stack"><h2>Your season</h2><ul class="weeks">${weeks.map((w) => `<li${w.counts ? '' : ' class="left-out"'}><span>Weekend ${w.week}<span class="soft">${w.counts ? now(w) ? 'Counts so far' : 'Counts' : 'Left out'}</span></span><b>${w.came ? plural(w.points, 'point') : now(w) ? 'No points yet' : 'Not played'}</b></li>`).join('')}</ul>
    <p class="soft">${why || 'Your best 3 weekends count. After weekend 4, the weakest one is left out.'}${why && weeks.some(now) ? ' It can still change before the weekend ends.' : ''}</p></section>`;
}
const LIVE_NOTE = '<p class="soft"><strong>A match is being played.</strong> The table moves with every goal, and can still change until full time.</p>';
// The table someone chose, with their own row even when they are further down.
function nationalList(data) {
  const { list = [], you } = data[nationalView === 'weekend' ? 'weekend' : 'all'] ?? {};
  return { list, you: you && { ...you, username: me, you: true }, players: you?.players ?? list.length };
}
const nationalPills = () => `<div class="row stages" role="group" aria-label="Choose a table">${[['weekend', 'This weekend'], ['season', 'Season']].map(([id, text]) => `<button class="pill" data-table="${id}" aria-pressed="${nationalView === id}">${text}</button>`).join('')}</div>`;
const onPills = (draw) => document.querySelectorAll('[data-table]').forEach((b) => { b.onclick = () => { nationalView = b.dataset.table; draw(); $(`[data-table=${nationalView}]`).focus(); }; });
// The weekend's table is final after its last match, and the season's after the last match of weekend 4.
const nationalOver = (data) => data.matches.length > 0 && !data.matches.some((m) => ['IN_PLAY', 'PAUSED', 'TIMED', 'SCHEDULED'].includes(m.status)) && (nationalView === 'weekend' || data.week === 4);
const nationalName = (data) => tableName(nationalOver(data), nationalList(data).list.length);
const nationalNote = (data) => `${nationalList(data).list.length ? `${nationalName(data)}, s` : 'S'}eason ${data.season}, ${nationalView === 'weekend' ? `weekend ${data.week} of 4` : 'best 3 weekends'}`;
const shareNational = (data) => {
  const { list, you, players } = nationalList(data);
  return shareCard({ name: 'National League', kind: 'league', format: 'top3', over: false, note: nationalNote(data), players, matches: [], table: you && !list.some((p) => p.you) ? [...list, you] : list });
};
function nationalTable(data) {
  const { list, you, players } = nationalList(data);
  fullTable({ title: 'National League', note: nationalNote(data), back: '#/top', list, you, players, live: data.live, medals: 3, pills: nationalPills(), empty: 'The table starts with the first score of the weekend.' });
  slideRows('national/' + nationalView, list);
  onPills(() => nationalTable(data));
  if ($('#share-table')) $('#share-table').onclick = (e) => attempt(e.target, () => shareNational(data));
  if (data.matches.length) keepFresh(data, () => national('table'));
}
function nationalChampion({ last, front }) {
  if (!last) throw new Error('There’s no National League champion yet. The first season is still going.');
  const people = last.table.filter((p) => p.position === 1), name = `National League, Season ${last.season}`;
  celebration({ title: name, people, players: last.players, back: '#/top', table: '#/top/table', front, source: `national:${last.season}` });
  $('#share-win').onclick = (e) => attempt(e.target, () => shareCard({ name, kind: 'league', over: true, format: 'top3', players: last.players, matches: [], table: last.table }));
}

async function player(name) {
  const p = await api('/players/' + encodeURIComponent(name)), { career: c } = p;
  // What it was won against. Older ones may not know any more.
  const story = (t) => t.kind === 'month' ? monthName(t.name)
    : [t.kind !== 'duel' && t.players && `<b>${th(t.place)} of ${plural(t.players, 'player')}</b>`, t.points && plural(t.points, 'point'), t.picks && plural(t.picks, 'match')].filter(Boolean).join(' · ') || `<b>${PLACES[t.place]} place</b>`;
  const tile = (value, text) => `<li><b>${value}</b><span>${text}</span></li>`;
  const rate = c.leagues >= 5 ? `${Math.round((c.won / c.leagues) * 100)}%` : '–';
  return () => {
    page.innerHTML = hero(`<span class="with-face">${face(p.username)}${safe(p.username)}</span>`,
        p.national ? `<strong class="ended">${th(p.national.spot)} of ${p.national.players}</strong> in the National League` : 'Not in the National League yet') + `<div class="wide"><div class="wrap split">
      <div class="stack"><section class="card stack"><div class="level"><span class="shield">${c.level}</span><div><h2>${c.title}</h2><p class="soft">Level ${c.level}${c.left ? `, ${c.left} more for level ${c.level + 1}` : ', the highest there is'}</p></div></div>
          <div class="places"><progress max="100" value="${Math.round(c.done * 100)}" aria-label="On the way to the next level"></progress></div>
          <p class="soft">Levels show experience. Each finished match you predicted gives 10, a finished league 20, and a full National League weekend 30.</p></section>
        <section class="card stack"><h2>Stats</h2><ul class="tiles">
          ${tile(c.matches, 'Matches scored')}${tile(c.exact, 'Exact scores')}${tile(c.leagues, 'Leagues finished')}${tile(c.won, 'Leagues won')}${tile(rate, 'Win rate')}${tile(p.best ? th(p.best.position) : '–', 'Best national finish')}</ul>
          ${c.saved ? `<p class="soft">${c.waiting ? `<strong>${plural(c.waiting, 'prediction')} awaiting results.</strong> ` : ''}These numbers only count matches that have ended${c.settled > c.matches ? ', in leagues with at least one other player' : ''}.</p>` : ''}
          ${c.leagues < 5 ? '<p class="soft">The win rate shows after 5 finished leagues with 3 or more players.</p>' : ''}</section></div>
      <section class="card stack"><h2>Trophies</h2><ul class="cabinet">
        <li><b class="place m1">${p.first}</b>First</li><li><b class="place m2">${p.second}</b>Second</li>
        <li><b class="place m3">${p.third}</b>Third</li>${DUELS || p.duels ? `<li><b class="place">${p.duels}</b>One-on-one</li>` : ''}</ul>
        ${p.trophies.length ? `<ul class="wins">${p.trophies.map((t) => `<li><span class="place m${t.place}">${t.place}</span>
        <span>${trophyName(t)}<span class="soft">${story(t)}</span><span class="soft">${new Date(t.time).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</span></span></li>`).join('')}</ul>`
        : `<p>${p.you ? 'Nothing yet. Win a league and it shows here.' : 'Nothing yet.'}</p>`}
        <p class="soft">Trophies stay for good. A league needs 3 people who predict for a winner’s trophy, and 5 for second and third. People who join and never predict don’t count.</p></section></div></div>`;
  };
}

// Only opens for the person named as SITE_OWNER in .env.
// Where old one-on-one links and invites lead now. It is drawn in place, so Back still works.
function chooseLeague() {
  saveInvite(''); saveNext('');
  page.innerHTML = hero('Choose Your League', 'Comeboard now runs free leagues. Start one with friends or join a league.') + `<div class="wide"><div class="wrap ways">
    <article class="way way-league"><h2>Start a League</h2><p>Pick the matches, share one link and let everyone predict.</p><a class="button light" href="#/new/league">Start a League</a></article>
    <article class="way way-duel"><h2>Join a League</h2><p>Use the code your friend sent you, or find a public league.</p><a class="button dark" href="#/join">Join a League</a></article></div></div>`;
}

function choose() {
  page.innerHTML = hero('What are you starting?', '') + `<div class="wide"><div class="wrap ways">
    <article class="way way-league"><h2>League</h2><p>For a group. Up to 100 players and one table.</p><a class="button light" href="#/new/league">Start a League</a></article>
    <article class="way way-duel"><h2>One-on-one</h2><p>${MONEY ? 'A private bet between you and a friend you know. The winner takes both stakes.' : 'A private challenge between you and a friend. The winner takes the bragging rights.'}</p><a class="button dark" href="#/new/duel">Challenge your friend</a></article></div></div>`;
}

const FEWEST = 5, MOST_PICKS = 30; // matches in a league, the same numbers as in src/app.js
// The dates people can filter by. A week starts on Monday. Days are written 2027-01-02, as the date boxes do.
const dayText = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayOfMatch = (m) => (noTime(m) ? new Date(m.kickoff).toISOString().slice(0, 10) : dayText(new Date(m.kickoff)));
const fromDay = (text) => new Date(`${text}T12:00`);
const sayDay = (text, more) => fromDay(text).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...more });
const sayDays = (from, to) => (from === to ? sayDay(from) : `${from.slice(0, 7) === to.slice(0, 7) ? fromDay(from).getDate() : sayDay(from)} – ${sayDay(to)}`);
function weeks() {
  const today = new Date(), day = (n) => dayText(new Date(today.getFullYear(), today.getMonth(), today.getDate() + n)), sunday = (7 - today.getDay()) % 7;
  return { week: [day(0), day(sunday)], next: [day(sunday + 1), day(sunday + 7)] };
}

// Dates and countries narrow the list down, in any order. Picks are kept when you move between them.
const PICK_PAGE = 20;
function matchPicker(box, matches, picked, changed) {
  let country = '', competition = '', shown = PICK_PAGE, dates = 'all', from = '', to = '';
  const range = () => (dates === 'all' ? ['', ''] : dates === 'choose' ? [from, to] : weeks()[dates]);
  const ranked = [...matches].sort((a, b) => a.rank - b.rank); // the order in src/matches.js
  const countries = [...new Set(ranked.map((m) => m.country))];
  const inside = (c) => [...new Set(ranked.filter((m) => m.country === c).map((m) => m.competition))];
  const pill = (kind, value, text, on) => `<button type="button" class="pill" data-${kind}="${safe(value)}" aria-pressed="${on}">${safe(text)}</button>`;
  const draw = () => {
    const mine = country === 'picked', every = country === 'all', [first, last] = range();
    const list = matches.filter((m) => mine ? picked.has(m.id) : (every || m.competition === competition) && (!first || dayOfMatch(m) >= first) && (!last || dayOfMatch(m) <= last));
    const page = list.slice(0, shown), days = [...new Set(page.map(dayOfMatch))], left = list.filter((m) => !picked.has(m.id)).length;
    const all = !mine && list.length > 1 && (left ? picked.size + left <= MOST_PICKS : true);
    const { week, next } = weeks(), date = (id, text, soft) => `<button type="button" class="pill" data-dates="${id}" aria-pressed="${dates === id}">${text}${soft ? ` <span>${soft}</span>` : ''}</button>`;
    box.innerHTML = `${mine ? '' : `<h3>Which dates?</h3><div class="row filters" role="group" aria-label="Dates">${date('all', 'All dates')}${date('week', 'This week', sayDays(...week))}${date('next', 'Next week', sayDays(...next))}${date('choose', 'Choose dates')}</div>
      ${dates === 'choose' ? `<div class="row dates"><label>From<input type="date" data-day="from" min="${week[0]}" value="${from}"></label><label>To<input type="date" data-day="to" min="${from || week[0]}" value="${to}"></label></div>` : ''}`}
      <h3>Which country?</h3><div class="row filters" id="countries" role="group" aria-label="Country">${pill('country', 'all', 'All countries', every)}${countries.map((c) => pill('country', c, c, c === country)).join('')}
        ${picked.size || mine ? pill('country', 'picked', 'My picks', mine) : ''}</div>
      ${!country ? '<p class="card empty">Tap “This week” or a country, and the matches appear here.</p>' : `
      ${mine || every || competition === country ? '' : `<div class="row filters" role="group" aria-label="Competition">${inside(country).map((c) => pill('competition', c, c, c === competition)).join('')}</div>`}
      <div class="row between"><p class="soft">${mine ? 'The matches you picked' : !list.length ? 'No matches on these dates. Try other dates or another country.' : plural(list.length, 'match') + (first || last ? first && last ? `, ${sayDays(first, last)}` : first ? ` from ${sayDay(first)}` : ` until ${sayDay(last)}` : ' to come')}</p>
        ${all ? `<button type="button" class="quiet" data-all>${left ? `Pick all ${list.length}` : 'Unpick all'}</button>` : ''}</div>
      ${days.map((day) => `<h3 class="day">${sayDay(day, { weekday: 'long', month: 'long', ...(day.slice(0, 4) === week[0].slice(0, 4) ? {} : { year: 'numeric' }) })}</h3>
      <ul class="matches">${page.filter((m) => dayOfMatch(m) === day).map((m) => `<li><label class="card pick">
        <input type="checkbox" value="${safe(m.id)}"${picked.has(m.id) ? ' checked' : ''}><span><span class="teams"><span>${badge(m.home)}${safe(m.home)}</span><span>${badge(m.away)}${safe(m.away)}</span></span>
        <span class="soft">${mine || every ? safe(m.competition) + ', ' : ''}${starts(m)}</span></span></label></li>`).join('')}</ul>`).join('')}
      ${list.length > shown ? '<button type="button" class="quiet" data-more>Show more matches</button>' : ''}`}`;
  };
  box.onclick = (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    const { country: c, competition: k, dates: d } = button.dataset, before = shown;
    if (d) {
      if (d === 'choose' && dates !== 'choose' && !from) [from, to] = weeks()[dates] ?? [weeks().week[0], weeks().next[1]];
      dates = d; country ||= 'all'; shown = PICK_PAGE;
    } else if ('all' in button.dataset) {
      const [first, last] = range(), list = matches.filter((m) => (country === 'all' || m.competition === competition) && (!first || dayOfMatch(m) >= first) && (!last || dayOfMatch(m) <= last));
      const add = list.some((m) => !picked.has(m.id));
      for (const m of list) if (add) picked.add(m.id); else picked.delete(m.id);
      changed();
    } else if (c) { country = c; competition = inside(c)[0]; shown = PICK_PAGE; }
    else if (k) { competition = k; shown = PICK_PAGE; }
    else shown += PICK_PAGE;
    draw();
    // Drawing again loses the keyboard's place, so put it back.
    if (d || 'all' in button.dataset) return box.querySelector(d ? `[data-dates=${d}]` : '[data-all]')?.focus({ preventScroll: true });
    (c || k ? [...box.querySelectorAll('.pill')].find((p) => c ? p.dataset.country === c : p.dataset.competition === k)
      : box.querySelectorAll('.matches input')[before])?.focus({ preventScroll: true });
  };
  box.onchange = (e) => {
    const { value, checked, dataset } = e.target;
    if (dataset.day) {
      if (dataset.day === 'from') { from = value; if (to && to < from) to = from; } else { to = value; if (from && to && from > to) from = to; }
      shown = PICK_PAGE;
      draw();
      return box.querySelector(`[data-day=${dataset.day}]`).focus({ preventScroll: true });
    }
    if (checked) picked.add(value); else picked.delete(value);
    changed();
    const tab = box.querySelector('[data-country=picked]');
    if (!tab && picked.size) box.querySelector('#countries').insertAdjacentHTML('beforeend', pill('country', 'picked', 'My picks', false));
    else if (tab && !picked.size && country !== 'picked') tab.remove();
    const all = box.querySelector('[data-all]');
    if (all) all.textContent = [...box.querySelectorAll('.matches input')].every((i) => i.checked) && !box.querySelector('[data-more]') ? 'Unpick all' : all.textContent.replace('Unpick all', `Pick all ${box.querySelectorAll('.matches input').length}`);
  };
  draw();
  // Shows every match picked so far, whichever date or country it came from, to check or take off.
  return () => {
    if (picked.size) { country = 'picked'; shown = PICK_PAGE; draw(); }
    box.scrollIntoView({ block: 'start' });
    (box.querySelector('[data-country=picked]') ?? box.querySelector('button')).focus({ preventScroll: true });
  };
}

// old: the ID of a finished league, when this is a rematch.
// The same words wherever someone makes, joins or shares a private league. The rule itself is in src/app.js.
const PRIVATE_RESULT = 'When it ends, any player can share a result link. Anyone with that link can see the final table and the winner’s predictions.';

// Private or public: what each one does, and why someone would choose it. With null, neither is chosen yet.
const whoCanJoin = (isPublic) => [
  ['private', 'lock', 'Private', `It’s never on Discover. Only people with your link or code can see it and join. ${PRIVATE_RESULT}`, 'Best for playing with just your friends.'],
  ['public', 'world', 'Public', 'It’s listed on Discover, where anyone can find it and join.', 'Best for getting more players without inviting everyone yourself.'],
].map(([value, picture, name, what, why]) => `<label class="pick who"><input type="radio" name="who" value="${value}"${isPublic !== null && (value === 'public') === !!isPublic ? ' checked' : ''}>
  <span><b>${icon(picture)}${name}</b><span class="soft">${what}</span><span class="why">${why}</span></span></label>`).join('');

// Ozibaba leaning in from the top of the Start a League page. He stays above the form, away from the matches.
const cheerer = '<span class="cheerer"><img src="/ozibaba.webp" alt="Ozibaba, holding up two fingers and then one" width="600" height="962"></span>';

async function create(kind, old) {
  if (kind !== 'duel' || !DUELS) kind = 'league';
  const [matches, last] = await Promise.all([api('/matches'), old && api('/leagues/' + encodeURIComponent(old))]);
  const duel = kind === 'duel';
  const again = last ? last.table.filter((p) => !p.you).map((p) => p.username) : [];
  return () => {
    page.innerHTML = hero(last ? 'Play again' : duel ? 'Challenge your friend' : 'Start a League', last ? 'Same players, new matches. Everyone starts from zero.' : duel ? `A private ${MONEY ? 'bet' : 'challenge'} between you and someone you know, wherever you both are.` : `Give it a name, choose who can join, then pick at least ${FEWEST} matches. It’s free.`, '', last || duel ? '' : cheerer)
      + `<div class="wide"><form id="new" class="wrap stack">
      <div class="split"><section class="card stack">
        <label>${duel ? 'Challenge name' : 'League name'}<input name="name" minlength="2" maxlength="40" placeholder="${duel ? 'Weekend showdown' : 'Sunday Ballers'}" value="${safe(last ? nextRound(last.name) : '')}" required></label>
        ${MONEY ? `<h2>${duel ? 'Your bet' : 'What are the rules?'}</h2>` : ''}<p class="soft">${duel ? 'Only people you give the link or code to can see it. The first one to say yes is in.' : MONEY ? 'People see this before they join.' : 'It’s free for everyone. Whoever tops the table is the champion.'}</p>${MONEY ? ruleChoices(kind, last?.about, last?.format, last?.amounts) : ''}</section>
      ${again.length ? `<section class="card stack"><h2>Playing again</h2><p class="names">${again.map((n) => `<span class="with-face">${face(n)}${safe(n)}</span>`).join('')}</p>
        <p class="soft">${!MONEY ? 'They’re added for you, and will see it on their home page.' : duel ? 'Send them the link once it’s made, so they can accept the new bet.' : 'They’re added for you, and will see it on their home page. If you set an amount, send them the link instead, so everyone agrees first.'}</p></section>` : ''}
      ${duel ? '' : `<section class="card stack" id="choose" role="radiogroup" aria-labelledby="choose-title" aria-describedby="choose-error"><h2 id="choose-title">Private or public?</h2>
        <p class="must" id="choose-error" role="alert" hidden></p>
        <p class="soft">Choose one. You can change it later, until 30 minutes before the first match.</p>${whoCanJoin(null)}${limitBox(last?.most)}</section>`}
      </div>
      <div class="row between"><h2>Pick the matches</h2>${samples ? '<span class="soft">Made-up sample matches</span>' : ''}</div>
      ${matches.length ? '<div id="picker" class="stack"></div>' : '<p class="card empty">No matches to pick yet. Check back soon.</p>'}
      ${MONEY ? '' : `<details class="card" id="dare"${duel ? '' : ' hidden'}><summary>Add a dare (optional)</summary><div class="stack"><p class="soft">It’s for ${duel ? 'the loser' : 'whoever finishes last'}, just for fun. ${dareRule(duel)}${duel ? '' : ' Only private leagues can have one.'}</p>${dareChoices(duel, last?.dare)}</div></details>`}
      <section class="card stack" id="review" hidden></section>
      <div class="bar row between"><button type="button" class="plain" id="count">${duel ? '0 matches picked' : `Pick at least ${FEWEST} matches`}</button><button id="make">${last ? 'Start next round' : duel ? 'Create challenge' : 'Create league'}</button></div>
    </form></div>`;
    const picked = new Set();
    if (!duel) {
      watchLimit();
      const box = $('#choose'), error = $('#choose-error');
      box.addEventListener('change', (e) => { if (e.target.name === 'who') { box.classList.remove('missing'); error.hidden = true; if ($('#dare')) $('#dare').hidden = e.target.value === 'public'; if (!last) $('#make').textContent = `Create ${e.target.value} league`; } });
      // Nobody makes a league without deciding who can see it. The browser asks for a missing name first, because that comes before it.
      $('#make').addEventListener('click', (e) => {
        if (box.querySelector('[name=who]:checked') || !$('#new [name=name]').checkValidity()) return;
        e.preventDefault();
        box.classList.add('missing');
        error.hidden = false;
        error.textContent = 'Please choose first. Do you want everyone to find this league on Discover, or only people you invite?';
        box.querySelector('[name=who]').focus({ preventScroll: true });
        box.scrollIntoView();
      });
    }
    // Everything once more before the button, so nobody makes a league they didn't mean to.
    const review = () => {
      const list = matches.filter((m) => picked.has(m.id)).sort((a, b) => a.kickoff - b.kickoff), [first] = list, form = $('#new'), who = form.querySelector('[name=who]:checked')?.value, box = $('#review');
      box.hidden = duel || list.length < FEWEST;
      if (box.hidden) return;
      const dare = MONEY || who !== 'private' ? '' : $('[name=dare]:checked')?.value === 'own' ? form.querySelector('[name=own-dare]').value.trim() : dares[$('[name=dare]:checked')?.value] ?? '';
      const line = (name, value) => `<div><dt>${name}</dt><dd>${value}</dd></div>`, missing = '<b class="must">Not chosen yet</b>';
      box.innerHTML = `<h2>Check your league</h2><dl class="review">${line('Name', safe(form.querySelector('[name=name]').value.trim()) || missing)}${line('Who can join', who === 'public' ? 'Public. Anyone can find it on Discover' : who ? 'Private. Only people with your link or code' : missing)}
        ${line('Players', form.querySelector('[name=most]').value ? `Up to ${safe(form.querySelector('[name=most]').value)}, you included` : missing)}${line('First deadline', noTime(first) ? `Before ${dayOf(first.kickoff)}` : `${at(first.kickoff - JOIN_STOP)}. After that nobody can join`)}
        ${who === 'private' && !MONEY ? line('Dare', safe(dare) || 'No dare') : ''}${line('Entry', 'Free')}</dl>
        <details${box.querySelector('details')?.open ? ' open' : ''}><summary>${plural(list.length, 'match')}</summary><ul class="lines">${list.map((m) => `<li><span><strong>${safe(m.home)} v ${safe(m.away)}</strong><span class="soft">${starts(m)}</span></span></li>`).join('')}</ul></details>`;
    };
    $('#new').addEventListener('input', review);
    $('#new').addEventListener('change', review);
    let showPicked = () => {};
    $('#count').onclick = () => showPicked();
    if (matches.length) showPicked = matchPicker($('#picker'), matches, picked, () => {
      review();
      const short = duel ? 0 : FEWEST - picked.size;
      $('#count').textContent = `${plural(picked.size, 'match')} picked${short > 0 ? `, ${short} more to go` : picked.size > MOST_PICKS ? `. The most is ${MOST_PICKS}` : ''}`;
    });
    onSubmit('#new', async (form) => {
      const rule = MONEY ? readRule(kind) : { dare: form.who === 'public' ? '' : readDare(duel) };
      if (!picked.size && duel) throw new Error('Pick at least one match.');
      if (!duel && picked.size < FEWEST) throw new Error(`Pick at least ${FEWEST} matches. You have ${picked.size} so far.`);
      if (picked.size > MOST_PICKS) throw new Error(`Pick at most ${MOST_PICKS} matches. You have ${picked.size}.`);
      if (!await afford(rule.amounts?.[0])) return;
      go('/league/' + (await api('/leagues', {
        kind, rematch: last?.id, name: form.name, ...rule, public: form.who === 'public', most: form.most, matches: [...picked] })).id + '/ready');
      cheer('start');
    });
  };
}

const LABELS = { IN_PLAY: 'Playing now', PAUSED: 'Half-time', FINISHED: 'Full time', POSTPONED: 'Postponed',
  CANCELLED: 'Cancelled, no points', SUSPENDED: 'Suspended', AWARDED: 'Awarded, no points' };

// A match that should be over, but whose result hasn't reached us. The service that sends results is sometimes slow.
const isLate = (m) => ['TIMED', 'IN_PLAY', 'PAUSED'].includes(m.status) && m.kickoff < serverNow() - 150 * 60_000;
const label = (m) => (isLate(m) ? 'Waiting for the result' : m.status === 'TIMED' && m.kickoff <= serverNow() ? 'Started' : LABELS[m.status]);

// A saved score can still be changed for a while. The server decides how long.
const canEdit = (m) => m.open && !!m.mine && serverNow() < m.editUntil;
// A match without a score of yours that you can still predict.
const unpredicted = (m) => m.open && !m.mine && serverNow() < m.kickoff;
// What is left for this player to predict, and when the first of those closes.
function leftText(matches) {
  const left = matches.filter(unpredicted).sort((a, b) => a.kickoff - b.kickoff), [next] = left;
  if (!next) {
    const [lock, later] = matches.filter(canEdit).sort(byKickoff);
    if (lock) return `<strong>${savedOf(matches)}.</strong> <strong>${nextLock(lock)}.</strong> ${lockMatch(lock)}${later ? SEPARATE : ''}`;
    const [first] = matches.filter((m) => m.open).sort(byKickoff);
    return first ? `<strong>${savedOf(matches)}.</strong> Next kick-off: ${starts(first)}${noTime(first) ? '' : ` ${zone(first.kickoff)}`}.` : '';
  }
  return `<strong>${plural(left.length, 'match')} left to predict</strong>. ${left.length > 1 ? 'First: ' : ''}<strong>${safe(next.home)} v ${safe(next.away)}</strong>. ${saveBy(next)}`;
}
// When to save a score by: 30 minutes before kick-off, because after that it can't be changed. A first score is still taken until kick-off.
function saveBy(m) {
  const stop = m.kickoff - JOIN_STOP;
  if (noTime(m)) return `Save by ${dayOf(m.kickoff)}.`;
  return serverNow() < stop ? `Save by ${at(stop)}, in ${until(stop)}.` : `Kick-off is ${at(m.kickoff)}, in ${until(m.kickoff)}. Save it now. You can’t change it after.`;
}
// The next saved pick that can still be changed, and when it stops. Every match has its own moment, so one lock never closes the rest.
const byKickoff = (a, b) => a.kickoff - b.kickoff;
const kickOff = (m) => (dayOf(m.kickoff) === dayOf(m.kickoff - JOIN_STOP) ? `${hour(m.kickoff)} ${zone(m.kickoff)}` : at(m.kickoff));
const nextLock = (m) => (noTime(m) ? `Next pick: ${dayOf(m.kickoff)}` : `Next pick locks ${at(m.kickoff - JOIN_STOP)}`);
const lockMatch = (m) => `${safe(m.home)} v ${safe(m.away)}. ${noTime(m) ? 'Kick-off time not set yet.' : `Kick-off ${kickOff(m)}.`}`;
const SEPARATE = ' Each match locks separately.';
// "5 of 5 saved". Matches that were called off don't count.
const savedOf = (matches) => { const real = matches.filter((m) => !['CANCELLED', 'AWARDED', 'POSTPONED'].includes(m.status)); return `${real.filter((m) => m.mine).length} of ${real.length} saved`; };

// Each match shows two predictions, and See more opens the rest. Lists that were opened stay open when the page refreshes itself.
const PICKS_SHOWN = 2;
const moreText = (key, n) => `${opened.has(key) ? 'See less' : `See ${n} more`}${icon('down')}`;
document.addEventListener('click', (e) => {
  const button = e.target.closest?.('[data-more-picks]');
  if (!button) return;
  const key = button.dataset.morePicks, rest = [...button.previousElementSibling.children].slice(PICKS_SHOWN);
  if (!opened.delete(key)) opened.add(key);
  rest.forEach((row) => { row.hidden = !opened.has(key); });
  button.setAttribute('aria-expanded', opened.has(key));
  button.innerHTML = moreText(key, rest.length);
});

// table: the league table, best player first. key: a name for this match's list.
// watching: someone looking at a shared result, who never had anything to predict.
// How everyone voted, in the National League. Shown once the match has started.
function crowdBar({ crowd, home, away }) {
  const all = crowd[0] + crowd[1] + crowd[2];
  if (!all) return '';
  const part = crowd.map((n) => Math.round((n / all) * 100));
  return `<div class="crowd"><p class="soft">How everyone voted</p><ul><li><b>${part[0]}%</b>${safe(home)}</li><li><b>${part[1]}%</b>Draw</li><li><b>${part[2]}%</b>${safe(away)}</li></ul>
    <svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="8" class="c-away"/><rect width="${part[0] + part[1]}" height="8" class="c-draw"/><rect width="${part[0]}" height="8" class="c-home"/></svg></div>`;
}

function drawMatch(m, table, key, watching = false) {
  const hasScore = m.homeScore !== null && m.awayScore !== null;
  const edit = canEdit(m), enter = unpredicted(m) || edit;
  const box = (side, team) => `<input inputmode="numeric" pattern="[0-9]*" maxlength="2" data-side="${side}" aria-label="${safe(team)} goals" aria-describedby="state-${safe(m.id)}" autocomplete="off"${edit ? ` value="${m.mine[side]}"` : ''}>`;
  const middle = enter ? `<div>${box('home', m.home)}${box('away', m.away)}</div>`
    : hasScore ? `<span class="final">${m.homeScore}-${m.awayScore}</span>` : '<span class="soft">v</span>';
  const live = ['IN_PLAY', 'PAUSED'].includes(m.status) && !isLate(m);
  const reason = (p) => (p.points === null ? '' : `<span class="soft">${{ 5: 'Exact score', 3: 'Right winner and goal difference', 1: 'Right winner', 0: 'Wrong result' }[p.points]}${live ? ', so far' : ''}</span>`);
  const pick = (p, i) => `<li class="said"${i >= PICKS_SHOWN && !opened.has(key) ? ' hidden' : ''}><span>${face(p.username)}<span>${p === m.mine ? 'You' : safe(p.username)} said ${p.home}-${p.away}${reason(p)}</span></span>${p.points === null ? '' : `<b class="chip p${p.points}">${p.points ? '+' : ''}${p.points}</b>`}</li>`;
  // You first, then whoever got the most points on this match. Before there are points, whoever is higher in the table.
  const place = new Map(table.map((p, i) => [p.username, i]));
  const others = [...m.others].sort((a, b) => (b.points ?? 0) - (a.points ?? 0) || place.get(a.username) - place.get(b.username));
  // Before kick-off your own score has one line of its own: saved and open, or locked.
  const picks = m.open && serverNow() < m.kickoff ? [] : [m.mine, ...others].filter(Boolean), rest = picks.length - PICKS_SHOWN;
  return `<article class="card match"${enter ? ` data-match="${safe(m.id)}" tabindex="-1" aria-label="${safe(m.home)} against ${safe(m.away)}"` : ''}>
    <p class="soft row between"><span>${safe(m.competition)}</span><span${live ? ' class="live"' : ''}>${label(m) ?? starts(m)}</span></p>
    <div class="sides"><span>${badge(m.home)}${safe(m.home)}</span>${middle}<span>${badge(m.away)}${safe(m.away)}</span></div>
    ${isLate(m) ? '<p class="soft">The result hasn’t reached us yet. The table updates by itself when it does.</p>' : ''}
    ${!enter && !m.mine && !watching ? `<p class="soft">You didn’t predict this one.${hasScore && !live ? ' It’s 0 points.' : ''}</p>` : ''}
    ${enter ? `<div class="state" id="state-${safe(m.id)}"></div>` : ''}${m.note ? `<p class="state failed">${icon('close')}<span>${safe(m.note)}</span></p>` : ''}
    ${!enter && m.open && m.mine && serverNow() < m.kickoff ? `<p class="state locked">${icon('lock')}<span><b>Locked.</b> Your prediction is ${m.mine.home}-${m.mine.away}.</span></p>` : ''}
    ${m.waiting ? `<p class="soft">${plural(m.waiting, 'other player')} predicted this. Scores stay secret until kick-off.</p>` : ''}
    ${m.crowd ? crowdBar(m) : ''}
    ${picks.length ? `<div class="said-by"><ul class="picks">${picks.map(pick).join('')}</ul>
      ${rest > 0 ? `<button type="button" class="plain see-more" data-more-picks="${safe(key)}" aria-expanded="${opened.has(key)}">${moreText(key, rest)}</button>` : ''}</div>` : ''}</article>`;
}

// The big score at the top of a one-on-one.
function versus(data) {
  const you = data.table.find((p) => p.you), them = data.table.find((p) => !p.you);
  const side = (p, name) => `<div>${p ? face(p.username) : '<span class="face" aria-hidden="true">?</span>'}<strong>${name}</strong>
    <span>${p ? `${p.predicted} of ${data.matches.length} predicted` : 'Share the link below'}</span></div>`;
  const won = them && you.position < them.position, why = them && edge(you, them);
  const result = !data.over || !them ? '' : you.position === them.position ? 'It’s a draw.' : `${won ? 'You won' : `${safe(them.username)} won`}${why ? `, with ${why}.` : won ? '!' : '.'}`;
  return `<div class="versus">${side(you, 'You')}<b>${you.points}-${them?.points ?? 0}</b>${side(them, them ? safe(them.username) : 'Waiting')}</div>${result ? `<p class="result">${result}</p>` : ''}`;
}

// The result at the top of a league that is over.
function finalLine(data) {
  const you = data.table.find((p) => p.you), top = data.table.filter((p) => p.position === 1);
  return ending({ players: data.table.length, points: you.points, spot: you.spot, level: top.length, winners: top });
}

// What friends see when someone shares a result link. No account needed.
async function result(code) {
  const l = await api('/result/' + encodeURIComponent(code)), duel = isDuel(l), [first] = l.table, { off } = columns(l.table);
  const names = l.winners.map(safe).join(' and ');
  const line = !first.points ? 'Nobody got a point.' : !l.winners.length ? `It ended level, with ${plural(first.points, 'point')} each.`
    : l.level > l.winners.length ? `${l.level} players shared first place with ${plural(first.points, 'point')}.` : l.table.length < 2 ? `${names} got ${plural(first.points, 'point')}.`
      : `${names} won with ${plural(first.points, 'point')}${duel && edge(l.table[0], l.table[1]) ? ` and ${edge(l.table[0], l.table[1])}` : ''}.`;
  return () => {
    page.innerHTML = hero(safe(l.name), `<strong class="ended">${line}</strong><br>Final result, straight from Comeboard. Players can’t change it.`, `<div class="row"><a class="button" href="#/${me ? 'new' : 'signup'}">Think you can do better? Play</a></div>`)
      + `<div class="wide"><div class="wrap split league"><aside class="stack"><section class="card"><h2>Final table</h2>
          <div class="grid"><table><thead><tr><th>#</th><th>Player</th><th>PTS</th><th>EXT</th><th>DIF</th><th>WIN</th><th>${off ? 'OFF' : 'WRG'}</th></tr></thead><tbody>
          ${l.table.map((p) => `<tr><td><span class="place${l.winners.includes(p.username) ? ' m1' : ''}">${p.spot}</span></td><td><span class="with-face">${face(p.username)}${safe(p.username)}</span></td><td>${p.points}</td><td>${p.exact}</td><td>${p.difference}</td><td>${p.winner}</td><td>${off ? p.off : p.wrong}</td></tr>`).join('')}</tbody></table></div>
          ${keyFor({ off, wrong: !off })}${offNote(l.table)}</section></aside>
        <section class="stack"><h2>${l.winners.length ? `What ${names} predicted` : 'Matches'}</h2>
          ${l.matches.map((m, i) => drawMatch({ ...m, id: '', open: false, mine: null, others: m.picks }, l.table, `${code}/${i}`, true)).join('')}</section></div></div>`;
  };
}

// True only once on this device, so a win is celebrated by itself one time. The celebration can always be opened again.
function firstTime(id) {
  try {
    const seen = JSON.parse(localStorage.getItem('won') ?? '[]');
    if (seen.includes(id)) return false;
    localStorage.setItem('won', JSON.stringify([...seen, id].slice(-50)));
    return true;
  } catch { return false; }
}

// What the table is called: "Final table" only once the very last match has ended.
const tableName = (over, going) => (over ? 'Final table' : going ? 'Ongoing table' : 'Table');
const scored = (m) => ['FINISHED', 'IN_PLAY', 'PAUSED'].includes(m.status) && m.homeScore !== null;

// The link and the WhatsApp message that invite people to a league.
const inviteLink = (data) => `${HOME}/#/join/${data.code}`;
function inviteText(data) {
  const duel = isDuel(data), link = inviteLink(data);
  return duel ? `I’m challenging you on Comeboard: "${data.name}".${data.about ? ` ${data.about}.` : ''}${data.amounts ? ` ${price(data)}` : ''}${data.dare ? ` The dare for the loser: ${data.dare.replace(/\.$/, '')}.` : ''} ${headline} ${link}`
    : `${headline} Join my league "${data.name}" on Comeboard and predict the scores. It’s free.${data.amounts ? ` ${deal(data)}` : ''}${data.dare ? ` The dare for last place: ${data.dare.replace(/\.$/, '')}.` : ''}${noTime(data.matches[0]) ? '' : ` Join by ${at(data.lockedFrom)}. First kick-off ${hour(data.matches[0].kickoff)}.`} Code: ${data.code} ${link}`;
}
const shareButtons = (data, main) => `<a class="button${main ? '' : ' light'}" href="https://wa.me/?text=${encodeURIComponent(inviteText(data))}" target="_blank" rel="noopener">Share on WhatsApp</a>
            <button class="ghost" id="copy">Copy link</button>`;

async function league(id, view) { // view: 'table', 'champion', 'ready' just after making it, or 'finish' to go straight to the first match without a score
  const data = await api('/leagues/' + encodeURIComponent(id)), here = `#/league/${data.id}`;
  const title = tableName(data.over, data.matches.some(scored));
  for (const p of data.table) p.won = data.over && p.position === 1;
  if (view === 'table') return () => {
    const you = data.table.find((p) => p.you);
    fullTable({ title: safe(data.name), note: data.over ? title : `<strong>${title}</strong>, ${data.matches.filter((m) => m.status === 'FINISHED').length} of ${plural(data.matches.length, 'match')} finished`, back: here, list: data.table, you, players: data.table.length, live: data.live, over: data.over, medals: medalsIn(data.format) });
    slideRows(here, data.table);
    $('#share-table').onclick = (e) => attempt(e.target, () => shareCard(data));
    keepFresh(data, () => league(id, 'table'));
  };
  if (view === 'ready' && !data.over) return () => {
    const todo = data.matches.filter(unpredicted).length;
    page.innerHTML = hero(`${safe(data.name)} is ready!`, todo ? `You’re in. Predict your ${plural(todo, 'match')} first, then call your people.` : 'Your scores are in. Now call your people.', `<div class="row"><a class="button" href="${here}${todo ? '/finish' : ''}">${todo ? 'Make my predictions' : 'Open league'}</a></div>`)
      + `<div class="wide"><div class="wrap"><section class="invite ready"><div><h2>Invite your friends</h2><output>${safe(data.code)}</output>${joinTime({ first: data.matches[0].kickoff, loose: data.matches.find((m) => m.status === 'SCHEDULED')?.kickoff }, 'join-time')}</div>
        <div class="row">${shareButtons(data)}</div><p>${data.public ? 'It’s on Discover too, so anyone can join.' : `Only people with the link or the code can see it. ${PRIVATE_RESULT}`}</p></section></div></div>`;
    $('#copy').onclick = () => copy(inviteLink(data), 'Link copied.');
  };
  if (view === 'champion') return () => {
    if (!champion(data)) throw new Error(data.over ? 'Nobody came out on top in this one.' : 'This one isn’t over yet.');
    celebration({ title: safe(data.name), people: data.table.filter((p) => p.position === 1), players: data.table.length, duel: isDuel(data), back: here, table: `${here}/table`, front: data.front, source: `league:${data.id}` });
    $('#share-win').onclick = (e) => attempt(e.target, () => shareCard(data));
  };
  return () => {
    // The first time a winner opens a finished league, it celebrates.
    if (champion(data)?.you && firstTime(data.id)) return location.replace(`${here}/champion`);
    const duel = isDuel(data);
    const link = inviteLink(data);
    const open = data.matches.filter((m) => m.open && !m.mine).length;
    const canPlay = data.owner && data.matches.some((m) => m.sample && m.status === 'TIMED');
    const canInvite = data.matches.every((m) => m.kickoff > serverNow()) && (duel || serverNow() < data.lockedFrom) && (!duel || data.table.length < 2);
    const full = !duel && data.table.length >= data.most;
    const started = data.matches.some((m) => m.kickoff <= serverNow());
    const late = data.table.filter((p) => !p.you && p.missing), LATE_SHOWN = 5;
    const lateRow = (p) => `<li><span class="with-face">${face(p.username)}<span>${safe(p.username)}<span class="soft">${p.predicted ? `${plural(p.missing, 'match')} left` : 'Nothing picked yet'}</span></span></span>
      <a class="button quiet small" href="${remindLink(p.username, data.name, data.code, p.missing)}" target="_blank" rel="noopener" aria-label="Remind ${safe(p.username)} on WhatsApp">WhatsApp</a></li>`;
    const hasResults = data.table.length > 1 && data.matches.some(scored);
    const canRematch = data.over && (duel ? DUELS && data.table.length > 1 : data.owner);
    const won = champion(data)?.you;
    const bet = duel && data.staked; // a bet is called off for both, so nobody leaves or is removed
    const locked = serverNow() >= data.lockedFrom; // 30 minutes before the first match
    const canDelete = data.owner && !bet && !locked;
    const others = bet || locked ? [] : data.table.filter((p) => !p.you);
    // The winner's first button is sharing. For everyone else it is playing again.
    const both = [canRematch && `<a class="button${won ? ' ghost' : ''}" href="#/new/${data.kind}/${data.id}">Play again</a>`,
      hasResults && `<button class="${canRematch && !won ? 'ghost' : ''}" id="share">${won ? 'Share my win' : `Share ${data.over ? 'the result' : 'the score'}`}</button>`].filter(Boolean);
    const proof = hasResults && data.over ? '<button class="ghost" id="proof">Copy result link</button>' : '';
    const buttons = both.length ? `<div class="row">${(won ? both.reverse() : both).join('')}${proof}</div>` : '';
    // While you still have matches to predict, they come first and the invite waits below them.
    const invite = !canInvite || full ? '' : `<section class="invite"><div><h2>${duel ? 'Send the challenge' : 'Invite your friends'}</h2><output>${safe(data.code)}</output>${duel ? '' : joinTime({ first: data.matches[0].kickoff, loose: data.matches.find((m) => m.status === 'SCHEDULED')?.kickoff }, 'join-time')}</div>
          ${!duel && data.table.length < 2 ? fanSays('doubt', 'raising one eyebrow', 'Na only you dey here? Call your people!') : ''}
          <div class="row">${shareButtons(data, true)}</div></section>`;
    page.innerHTML = hero(safe(data.name), [data.over && !duel && `<strong class="ended">Ended. ${finalLine(data)}</strong>`, data.about && safe(data.about), price(data), data.renamed && `New name. It was “${safe(data.renamed.old)}” until ${safe(data.renamed.username)} changed it on ${when(data.renamed.time)}.`, leftText(data.matches) && `<span id="left">${leftText(data.matches)}</span>`].filter(Boolean).join('<br>'), (duel ? versus(data) : '') + buttons)
      + `<div class="wide"><div class="wrap split league${data.over ? '' : ' matches-first'}">
        ${hasResults && !duel ? myPlace({ list: data.table, you: data.table.find((p) => p.you), players: data.table.length, live: data.live, over: data.over,
          buttons: `<a class="button" href="${here}/table">${icon('grow')} Full table</a>${champion(data) ? `<a class="button quiet" href="${here}/champion">Champion</a>` : ''}` }) : ''}
        ${open ? '' : invite}
        <section class="stack"><h2>${open ? 'Predict your scores' : 'Matches'}</h2>
          <form id="predict"><div class="stack">${data.matches.map((m) => drawMatch(m, data.table, `${data.id}/${m.id}`)).join('')}</div>
          ${open || data.matches.some(canEdit) ? `<div class="bar row between"><span class="soft" role="status"></span><button>Save scores</button></div>` : ''}</form>
          ${canPlay ? '<div class="card stack"><p class="soft">These are made-up matches. When everyone has predicted, give them random results to see the points.</p><button class="quiet" id="play">Play sample matches</button></div>' : ''}
          ${open ? invite : ''}
        </section>
        <aside class="stack">${MONEY ? treats(data) + money(data) : data.over ? dareCard(data) : ''}${duel && !hasResults ? '' : `<section class="card"><h2>${title}</h2>
          ${grid(data.table, medalsIn(data.format))}
          ${keyFor(columns(data.table))}${offNote(data.table)}
          ${levelNote(data.table, data.over)}
          ${data.live ? LIVE_NOTE : ''}
          <p class="soft">${MONEY ? ties(duel ? 'duel' : data.amounts ? data.format : '', data.closest) : 'Same points? Open “If there’s a tie” below.'}</p>${data.over || duel ? '' : `<p class="soft">${TROPHIES}</p>`}</section>`}
          ${MONEY || data.over ? '' : dareCard(data)}
          ${canInvite && full ? `<section class="card"><h2>This league is full</h2><p>All ${data.most} places are taken, so nobody else can join.${data.owner ? ' To invite more people, choose a higher number in League settings below.' : ''}</p></section>` : ''}
          ${late.length ? `<section class="card stack"><h2>Still to predict</h2><ul class="lines late">${late.slice(0, LATE_SHOWN).map(lateRow).join('')}</ul>
            ${late.length > LATE_SHOWN ? `<details><summary>See ${late.length - LATE_SHOWN} more</summary><ul class="lines late">${late.slice(LATE_SHOWN).map(lateRow).join('')}</ul></details>` : ''}
            ${late.length > 1 ? `<a class="button quiet" href="${remindLink(late.map((p) => p.username).join(', '), data.name, data.code)}" target="_blank" rel="noopener">Remind everyone on WhatsApp</a>` : ''}</section>` : ''}
          ${!MONEY && data.owner && !started && (duel || !data.public) ? `<button class="quiet" id="edit-dare">${data.dare ? 'Change the dare' : 'Add a dare'}</button>` : ''}
          ${MONEY && data.owner && !started && !((duel || data.amounts) && data.table.length > 1) ? `<button class="quiet" id="rules">Change the ${duel ? 'bet' : 'rules'}</button>` : ''}
          ${!duel && !data.over ? lockRule(data.lockedFrom, data.staked, data.table.length) : ''}
          ${pointsCard()}
          ${tieCard({ duel, closest: data.closest })}
          ${data.owner && canInvite && !duel ? `<section class="card stack settings"><h2>League settings</h2>
            <div id="who" role="radiogroup" aria-label="Who can join"><div class="toggle">${[['private', 'lock', 'Private'], ['public', 'world', 'Public']].map(([value, picture, name]) => `<label><input type="radio" name="who" value="${value}"${(value === 'public') === !!data.public ? ' checked' : ''}><span>${icon(picture)}${name}</span></label>`).join('')}</div>
              <p class="soft">${data.public ? 'Anyone can find it on Discover and join.' : `Only people with your link or code can see it and join. ${PRIVATE_RESULT}`} You can switch until ${when(data.lockedFrom)}.</p></div>
            <form class="stack" id="limit">${limitBox(data.most)}<div><button class="quiet">Save the number</button></div></form></section>` : ''}
          <details class="card manage"><summary>${data.owner ? 'Manage league' : 'Report or leave'}</summary><ul>
            ${data.table.filter((p) => !p.you).map((p) => `<li><span class="with-face">${face(p.username)}<span>${safe(p.username)}</span></span><span class="row">
              ${data.owner && others.includes(p) ? `<button class="quiet small" data-remove="${safe(p.username)}">Remove</button>` : ''}
              <button class="plain" data-player="${safe(p.username)}">Report</button></span></li>`).join('') || '<li class="soft">Nobody else is here yet.</li>'}
            ${data.removed.map((n) => `<li><span class="soft">${safe(n)} (removed)</span><button class="quiet small" data-allow="${safe(n)}">Let back in</button></li>`).join('')}</ul>
            ${data.owner ? '' : `<div class="row"><button class="quiet small" id="report">Report this ${duel ? 'challenge' : 'league'}</button>
              ${bet || locked ? '' : `<button class="quiet small" id="leave">Leave</button>`}</div>`}
            ${data.owner && !locked && !data.renamed ? `<div class="row"><button class="quiet small" id="rename">Change the name</button></div><p class="soft">You can do this once, until ${when(data.lockedFrom)}.</p>` : ''}
            ${canDelete ? `<div class="row"><button class="quiet small" id="delete">Delete this ${duel ? 'challenge' : 'league'}</button></div><p class="soft">You can delete it until ${when(data.lockedFrom)}, 30 minutes before the first match.</p>`
              : data.owner && !bet && !data.over ? '<p class="soft">It can’t be deleted any more, because it’s less than 30 minutes to the first match or it has started.</p>' : ''}</details></aside></div></div>`;

    const click = (selector, action) => document.querySelectorAll(selector).forEach((b) => { b.onclick = () => attempt(b, () => action(b)); });
    click('#rules', async () => {
      if (!await ask(duel ? 'Change the bet' : 'Change the rules', duel ? 'You can do this until your friend accepts.' : 'You can do this until the first match starts.', 'Save', ruleChoices(data.kind, data.about, data.format, data.amounts))) return;
      const rule = readRule(data.kind);
      if (!await afford(rule.amounts?.[0], data.staked ? data.amounts?.[0] : 0)) return;
      await api(`/leagues/${data.id}/rules`, rule);
      await show();
      notice(duel ? 'Bet saved.' : 'Rules saved.');
    });
    click('#edit-dare', async () => {
      if (!await ask(data.dare ? 'Change the dare' : 'Add a dare', `It’s for ${duel ? 'the loser' : 'whoever finishes last'}, just for fun. ${dareRule(duel)}`, 'Save', dareChoices(duel, data.dare))) return;
      const { dare } = await api(`/leagues/${data.id}/dare`, { dare: readDare(duel) });
      await show();
      notice(dare ? 'Dare saved.' : 'No dare in this one.');
    });
    click('[data-pass]', async (b) => {
      const { passed } = await api(`/leagues/${data.id}/pass`, { pass: !!b.dataset.pass });
      await show();
      notice(passed ? 'No wahala. You passed on the dare.' : 'You’re in on the dare.');
    });
    if (hasResults) slideRows(here, data.table);
    keepFresh(data);
    click('#share', () => shareCard(data));
    click('#proof', async () => {
      if (!await ask('Copy the result link?', `Anyone who has the link can see this league’s name, the final table with everyone’s usernames, and the winner’s predictions, without an account.${data.public ? '' : ' This is a private league, so make sure your friends are fine with that.'}`, 'Copy the link')) return;
      const link = await resultLink(data);
      try { await navigator.clipboard.writeText(link); notice('Copied. Anyone with this link sees the final table and the winner’s predictions.'); }
      catch { await ask('Your result link', 'Press and hold the link to copy it.', 'Done', `<p><a href="${safe(link)}">${safe(link)}</a></p>`); }
    });
    click('#report', () => report(data.code, data.name));
    click('[data-player]', (b) => report(data.code, b.dataset.player, b.dataset.player));
    click('[data-remove]', async (b) => {
      const username = b.dataset.remove;
      if (!await ask(`Remove ${username}?`, `They leave the table and can’t rejoin unless you let them back in.${data.staked && data.amounts ? ' Their stake goes back to their wallet.' : ''}`, 'Remove')) return;
      await api(`/leagues/${data.id}/remove`, { username });
      await show();
      notice(`${username} was removed.`);
    });
    click('[data-allow]', async (b) => {
      await api(`/leagues/${data.id}/allow`, { username: b.dataset.allow });
      await show();
      notice(`${b.dataset.allow} can join again with the invite.`);
    });
    click('#cancel', async () => {
      const friend = data.table.find((p) => !p.you), mine = naira(data.amounts[0]);
      if (!await ask('Take your money back?', friend ? `This ends the bet for both of you. ${mine} goes back to your wallet, and ${friend.username} gets theirs back too.`
        : `${mine} goes back to your wallet, and nobody can accept this bet any more.`, 'Take it back', '', 'Keep the bet')) return;
      await api(`/leagues/${data.id}/cancel`, {});
      go('/wallet');
      notice(`${mine} is back in your wallet.`);
    });
    click('#rename', async () => {
      if (!await ask('Change the name?', `Every player will be told that you changed “${data.name}”, and will see both names. You can only change it once, so check the spelling.`, 'Change it',
        `<label>New name<input id="new-name" maxlength="40" autocomplete="off" value="${safe(data.name)}"></label>`)) return;
      const { name } = await api(`/leagues/${data.id}/rename`, { name: $('#new-name').value });
      await show();
      checkBell();
      notice(`It’s now called ${name}.`);
    });
    click('#delete', async () => {
      if (!await ask(`Delete ${data.name}?`, `It disappears for ${data.table.length > 1 ? `all ${data.table.length} players` : 'you'}.${data.staked ? ' Everyone gets their stake back.' : ''} You can’t undo this yourself.`, 'Delete it', '', 'Keep it')) return;
      await api(`/leagues/${data.id}/delete`, {});
      scores = null;
      go('/');
      notice(`${data.name} was deleted.`);
    });
    click('#leave', async () => {
      if (!await ask(`Leave ${data.name}?`, `You can come back with the invite. Your saved scores stay.${data.staked && data.amounts ? ' Your stake goes back to your wallet.' : ''}`, 'Leave')) return;
      await api(`/leagues/${data.id}/remove`, { username: me });
      scores = null;
      go('/');
    });
    if ($('#limit')) {
      watchLimit();
      onSubmit('#limit', async (form) => {
        const { most } = await api(`/leagues/${data.id}/limit`, { most: form.most });
        await show();
        notice(`Saved. Up to ${most} players can be in this league.`);
      });
    }
    if (canInvite && !full) $('#copy').onclick = () => copy(link, 'Link copied.');
    if ($('#who')) $('#who').onchange = async (e) => {
      const box = $('#who'), want = e.target.value === 'public';
      const lock = (on) => box.querySelectorAll('input').forEach((x) => { x.disabled = on; });
      const back = () => { box.querySelector(`[value=${want ? 'private' : 'public'}]`).checked = true; };
      if (want && data.dare && !await ask('Make it public?', 'Dares are only for private leagues, so this one will be removed.', 'Make it public')) return back();
      lock(true); // one change at a time
      try {
        await api(`/leagues/${data.id}/public`, { public: want });
        await show();
        notice(want ? 'It’s public now. Anyone can find it on Discover.' : 'It’s private now, and off the Discover page.');
      } catch (error) {
        back();
        notice(error.message);
      }
      lock(false);
      $('#who :checked')?.focus({ preventScroll: true });
    };
    if (canPlay) $('#play').onclick = (e) => attempt(e.target, async () => {
      if (!await ask('Play the sample matches?', 'They will all finish with random scores, and nobody can predict them after that.', 'Play them')) return;
      await api(`/leagues/${data.id}/play-samples`, {});
      await show();
    });
    scoreForm({ matches: data.matches, hint: 'Secret until kick-off', draw: (m) => drawMatch(m, data.table, `${data.id}/${m.id}`), send: (body) => api(`/leagues/${data.id}/predictions`, body, SAVE_WAIT), latest: () => api(`/leagues/${data.id}`) });
  };
}

// THE SCORE BOXES, in a league and in the National League. Every match says where it stands: not predicted, not saved yet, saving, saved, not saved or locked.
// A match only says "Saved" after the server has said so. scores: the boxes on the page right now, or null.
const SAVE_WAIT = 30_000; // sending the same scores twice is safe, so on a bad network we stop waiting and let them try again
const MOST_GOALS = 20; // the same number as in src/app.js
let scores = null;
// draw: gives the card of one match. send: posts to the server. hint: what the bar says when there is nothing to save.
// latest: asks the server for the matches again.
// top: what the line at the top of the page says when nothing is waiting. join: for someone whose first score also lets them in.
function scoreForm({ matches, draw, send, latest, hint, top = () => leftText(matches), join = '', joined }) {
  const form = $('#predict'), bar = form.querySelector('.bar');
  if (!bar) return;
  const rows = () => [...form.querySelectorAll('[data-match]')], matchOf = (row) => matches.find((m) => m.id === row.dataset.match);
  const boxes = (row) => [...row.querySelectorAll('.sides input')], typedIn = (row) => boxes(row).map((i) => i.value.trim());
  const said = (m) => `${m.mine.home}-${m.mine.away}`;
  const failed = new Map(), busy = new Map(); // match to why it failed, and match to 'saving' or 'removing'
  // The one list everything goes by: the match, the bar, the line at the top, the warning before leaving and what is kept on the phone.
  const waiting = () => rows().filter((r) => !['none', 'saved'].includes(stateOf(r)));
  const score = (m) => m.mine && { home: m.mine.home, away: m.mine.away };
  const clash = new Set(); // matches where something newer was saved from another tab or phone
  const draftKey = `draft:${me}:${location.hash.split('/').slice(0, 3).join('/')}`;
  let drawn = ''; // what the line at the top says now
  let unsure = false; // the network went while saving, so we don't know yet what the server has
  let running = null; // the save that is on its way, so pressing Save again never sends twice

  // An empty box is never a 0, and a 0 is a real score.
  function stateOf(row) {
    const m = matchOf(row), typed = typedIn(row), empty = typed.filter((x) => x === '').length;
    if (busy.has(m.id)) return busy.get(m.id);
    if (empty === 2) return m.mine ? 'cleared' : 'none';
    if (empty || !typed.every((x) => /^\d+$/.test(x))) return 'half';
    if (typed.some((x) => Number(x) > MOST_GOALS)) return 'high';
    if (m.mine && Number(typed[0]) === m.mine.home && Number(typed[1]) === m.mine.away) return 'saved';
    return failed.has(m.id) ? 'failed' : m.mine ? 'changed' : 'new';
  }
  function paint(row) {
    const m = matchOf(row), state = stateOf(row), line = row.querySelector('.state');
    const restore = m.mine ? `<button type="button" class="plain" data-restore>Restore ${said(m)}</button>` : '';
    const typed = typedIn(row), last = m.mine ? ` Last saved ${said(m)}.` : '', empty = typed.findIndex((x) => x === '');
    const [look, picture, words, buttons = ''] = {
      none: ['none', '', `<b>No prediction yet.</b> ${saveBy(m)}`],
      half: ['unsaved', 'clock', `<b>Enter ${safe(empty === 1 ? m.away : m.home)}’s score.</b>${last}`, restore],
      high: ['unsaved', 'clock', `<b>The most is ${MOST_GOALS} goals.</b>${last}`, restore],
      new: ['unsaved', 'clock', `<b>Not saved yet.</b> ${saveBy(m)}`],
      changed: ['unsaved', 'clock', `<b>Unsaved change</b> · Last saved ${m.mine && said(m)}`, restore],
      cleared: ['unsaved', 'clock', `<b>You cleared this one.</b> ${m.mine && said(m)} still counts unless you remove it.`, `${restore}<button type="button" class="plain" data-remove-score>Remove prediction</button>`],
      saving: ['none', 'clock', '<b>Saving…</b>'],
      removing: ['none', 'clock', '<b>Removing…</b>'],
      failed: clash.has(m.id) ? ['failed', 'close', `<b>${m.mine && said(m)} was saved from another tab or phone.</b> ${typed.join('-')} isn’t saved.`, `${restore}<button type="button" class="plain" data-again>Save ${typed.join('-')}</button>`]
        : ['failed', 'close', `<b>Couldn’t save ${typed.join('-')}.</b>${last}`, `<button type="button" class="plain" data-again>Retry</button>${restore}`],
      saved: ['saved', 'check', `<b>Saved ${m.mine && said(m)}</b> · ${noTime(m) ? 'You can still edit it' : `Edit until ${at(m.editUntil)}`}`],
    }[state];
    if (row.dataset.state !== state || ['failed', 'saved', 'half', 'changed', 'none', 'new'].includes(state)) {
      line.className = `state ${look}`;
      line.innerHTML = `${picture ? icon(picture) : ''}<span>${words}</span>${buttons ? `<span class="row">${buttons}</span>` : ''}`;
    }
    row.dataset.state = state;
    boxes(row).forEach((box, i) => {
      box.readOnly = busy.has(m.id);
      if ((state === 'half' && typed[i] === '') || (state === 'high' && Number(typed[i]) > MOST_GOALS)) box.setAttribute('aria-invalid', 'true'); else box.removeAttribute('aria-invalid');
    });
  }
  function paintBar() {
    const all = rows().map(stateOf), n = waiting().length, sending = busy.size > 0;
    const ready = all.filter((x) => ['new', 'changed', 'failed'].includes(x)).length, has = matches.some((m) => m.mine);
    const text = sending ? 'Saving…' : n ? `${n} unsaved change${n === 1 ? '' : 's'}` : has ? savedOf(matches) : hint;
    const words = bar.querySelector('span'), button = bar.querySelector('button'), first = join && !has;
    const label = first ? `Join and save ${ready ? plural(ready, 'score') : 'scores'}` : ready ? `Save ${plural(ready, 'change')}` : 'Save scores';
    if (button.textContent !== label) button.textContent = label;
    button.classList.toggle('calm', !n);
    // Heard once: new changes here, and how a save ended from the message on the screen.
    if (words.textContent !== text) {
      words.setAttribute('aria-live', (n && words.textContent !== 'Saving…') || sending ? 'polite' : 'off');
      words.textContent = text;
    }
    words.classList.toggle('pending', n > 0 && !sending);
    button.disabled = sending;
    keepDrafts();
    bar.hidden = !all.length;
    const left = $('#left');
    if (!left) return;
    const filed = matches.filter((m) => m.mine && !['CANCELLED', 'AWARDED', 'POSTPONED'].includes(m.status)).length, next = matches.filter(unpredicted).sort(byKickoff)[0];
    const now = !n ? top() : `<strong>${plural(n, 'unsaved change')}.</strong> ${filed ? `${plural(filed, 'prediction')} on file. Your last saved ${filed === 1 ? 'score still counts' : 'scores still count'}.` : 'Only saved scores count.'}${
      first ? ` ${join}` : next ? ` Still to save: <strong>${safe(next.home)} v ${safe(next.away)}</strong>. ${saveBy(next)}` : ''}`;
    if (drawn === now) return;
    const before = left.offsetHeight, above = left.getBoundingClientRect().bottom < 0;
    left.innerHTML = drawn = now;
    // iPhones don't hold the page still by themselves when something above the screen grows.
    if (above && !CSS.supports('overflow-anchor', 'auto')) scrollBy(0, left.offsetHeight - before);
  }
  // Draws one match again, when its boxes have to go.
  function redraw(row) {
    const m = matchOf(row), box = document.createElement('div');
    box.innerHTML = draw(m);
    const fresh = box.firstElementChild;
    row.replaceWith(fresh);
    if (fresh.dataset.match) paint(fresh);
  }
  function settle(row, [home, away]) { // the server has this score now
    const m = matchOf(row);
    m.mine = { ...m.mine, username: me, you: true, home, away, points: null };
    m.note = '';
    if (!canEdit(m)) return redraw(row);
    boxes(row).forEach((box, i) => { box.value = box.defaultValue = [home, away][i]; });
    paint(row);
  }
  // Scores typed but not saved stay on this phone for a while, in case it closes the tab while someone is in WhatsApp. They are never shown as saved.
  function keepDrafts() {
    try {
      const list = waiting().map((r) => [r.dataset.match, typedIn(r)]);
      if (list.length) sessionStorage.setItem(draftKey, JSON.stringify({ time: Date.now(), list })); else sessionStorage.removeItem(draftKey);
    } catch { /* storage is off */ }
  }
  // Asks the server what it has now: after the network was gone, and when someone comes back with something unsaved.
  async function check() {
    if (running || busy.size) return;
    const now = (await latest()).matches;
    for (const fresh of now) {
      const m = matches.find((x) => x.id === fresh.id), row = m && rows().find((r) => matchOf(r) === m);
      if (!row || !form.isConnected) continue;
      const clean = ['none', 'saved'].includes(stateOf(row)), same = JSON.stringify(score(m)) === JSON.stringify(score(fresh)) && m.kickoff === fresh.kickoff && m.status === fresh.status && m.open === fresh.open;
      Object.assign(m, { kickoff: fresh.kickoff, editUntil: fresh.editUntil, status: fresh.status, open: fresh.open, mine: fresh.mine && { ...fresh.mine, username: me } });
      if (same) continue;
      if (clean) redraw(row); else paint(row);
    }
    unsure = false;
    paintBar();
  }
  function shut(row, note) { // this match can't be changed any more
    const m = matchOf(row);
    if (m.mine) m.editUntil = 0; else m.open = false;
    m.note = note;
    redraw(row);
  }
  const show = (row) => { row.scrollIntoView({ block: 'center', behavior: LESS_MOVEMENT.matches ? 'auto' : 'smooth' }); };

  async function save() {
    if (unsure) await check().catch(() => {});
    const list = [];
    for (const row of rows()) {
      const state = stateOf(row);
      if (state === 'half' || state === 'high') {
        show(row);
        (boxes(row).find((i) => i.value.trim() === '') ?? boxes(row)[0]).focus({ preventScroll: true });
        notice(state === 'half' ? `Enter ${typedIn(row)[0] === '' ? matchOf(row).home : matchOf(row).away}’s score, or clear both boxes.` : `The most is ${MOST_GOALS} goals for one team.`);
        return false;
      }
      if (['new', 'changed', 'failed'].includes(state)) list.push({ row, m: matchOf(row), score: typedIn(row).map(Number) });
    }
    const cleared = () => {
      const row = rows().find((r) => stateOf(r) === 'cleared');
      if (!row) return true;
      show(row);
      row.querySelector('[data-restore]').focus({ preventScroll: true });
      notice('You cleared a saved score. Restore it, or remove it for good.');
      return false;
    };
    if (!list.length) {
      const ok = cleared();
      if (ok) notice(matches.some((m) => m.mine) ? `Nothing new to save. ${savedOf(matches)}.` : 'Type a score first, then save.');
      return ok;
    }
    const late = list.filter(({ m }) => !m.mine && serverNow() >= m.editUntil).length;
    if (late && !await ask(`Save ${plural(list.length, 'score')}?`, `Kick-off is less than 30 minutes away for ${plural(late, 'match')}, so you can’t change ${late === 1 ? 'that score' : 'those scores'} after this.`, 'Save')) return false;
    for (const { row, m } of list) { busy.set(m.id, 'saving'); paint(row); }
    paintBar();
    let kept, held;
    try {
      ({ matches: kept, held = [] } = await send({ predictions: list.map(({ m, score: [home, away] }) => ({ match: m.id, home, away, was: score(m) })) }));
    } catch (error) {
      unsure = !!error.offline;
      for (const { row, m } of list) { busy.delete(m.id); failed.set(m.id, true); paint(row); }
      paintBar();
      notice(`${list.length > 1 ? `Couldn’t save ${list.length} scores` : 'Couldn’t save'}. ${error.message} What you typed is still here.`);
      wrong($('#notice'));
      return false;
    }
    let lost = 0, newer = 0;
    for (const { row, m, score } of list) {
      busy.delete(m.id);
      failed.delete(m.id);
      clash.delete(m.id);
      const has = held.find((h) => h.match === m.id);
      // The same score is already there: an earlier try did arrive, and only its answer was lost.
      if (kept.includes(m.id) || (has && has.home === score[0] && has.away === score[1])) { settle(row, score); continue; }
      if (has) m.mine = { ...m.mine, username: me, you: true, home: has.home, away: has.away, points: null };
      if (has && canEdit(m)) { newer++; clash.add(m.id); failed.set(m.id, true); paint(row); }
      else { lost++; shut(row, `${score.join('-')} was not saved, because this match had already closed.${m.mine ? ` ${said(m)} counts.` : ''}`); }
    }
    paintBar();
    const done = list.length - lost - newer, left = matches.filter(unpredicted).length;
    if (done) cheer('save');
    notice([done && `${plural(done, 'score')} saved.`, lost && `${done ? lost : 'Not'} ${done ? 'not ' : ''}saved: it’s too close to kick-off.`, newer && `${newer} not saved: a different score was saved from another tab or phone.`,
      !lost && !newer && (left ? `${left} left to predict.` : 'All your scores are in.')].filter(Boolean).join(' '));
    return !lost && !newer && cleared();
  }
  const send1 = () => (running ??= save().finally(() => { running = null; }));
  async function remove(row) {
    const m = matchOf(row);
    if (!await ask('Remove your prediction?', `${m.home} against ${m.away}: ${said(m)} will be gone. You can predict it again until kick-off. Without a score, it counts as a missed match.`, 'Remove prediction', '', 'Keep it')) return;
    busy.set(m.id, 'removing');
    paint(row);
    paintBar();
    try {
      await send({ remove: m.id });
      busy.delete(m.id);
      m.mine = null;
      redraw(row);
      notice('Prediction removed.');
      rows().find((r) => matchOf(r) === m)?.focus({ preventScroll: true });
    } catch (error) {
      busy.delete(m.id);
      paint(row);
      notice(`Not removed. ${error.message}`);
    }
    paintBar();
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const before = matches.some((m) => m.mine);
    if (await send1() && !before && form.isConnected && matches.some((m) => m.mine)) joined?.();
  });
  form.addEventListener('input', (e) => {
    const row = e.target.closest('[data-match]');
    if (!row) return;
    if (/\D/.test(e.target.value)) e.target.value = e.target.value.replace(/\D/g, '');
    failed.delete(row.dataset.match);
    clash.delete(row.dataset.match);
    paint(row);
    paintBar();
  });
  form.addEventListener('click', (e) => {
    const button = e.target.closest('[data-restore], [data-remove-score], [data-again]'), row = button?.closest('[data-match]');
    if (!row) return;
    if ('again' in button.dataset) return void send1();
    if ('removeScore' in button.dataset) return void remove(row);
    const m = matchOf(row);
    failed.delete(m.id);
    clash.delete(m.id);
    boxes(row).forEach((box, i) => { box.value = [m.mine.home, m.mine.away][i]; });
    paint(row);
    paintBar();
    boxes(row)[0].focus({ preventScroll: true });
  });
  // Matches close while the page stays open. The server decides; this keeps the page honest about it.
  const timer = setInterval(() => {
    if (!form.isConnected) return clearInterval(timer);
    for (const row of rows()) {
      const m = matchOf(row);
      if (busy.has(m.id) || canEdit(m) || unpredicted(m)) continue;
      const typed = typedIn(row), unsaved = !['none', 'saved', 'cleared'].includes(stateOf(row));
      shut(row, unsaved ? `${typed.every(Boolean) ? `${typed.join('-')} was` : 'What you typed was'} not saved before this match closed.${m.mine ? ` ${said(m)} counts.` : ''}` : '');
    }
    paintBar();
  }, 5000);

  let drafts = [];
  try {
    const { time, list } = JSON.parse(sessionStorage.getItem(draftKey)) ?? {};
    if (Date.now() - time < 12 * 3_600_000) drafts = list;
  } catch { /* nothing kept */ }
  rows().forEach(paint);
  scores = {
    save: send1,
    check,
    discard() { try { sessionStorage.removeItem(draftKey); } catch { /* storage is off */ } },
    // How many matches have something the server doesn't.
    dirty: () => (form.isConnected ? waiting().length : 0),
    typed: () => waiting().map((r) => [r.dataset.match, typedIn(r)]),
    put(list) {
      for (const [id, typed] of list) {
        const row = rows().find((r) => r.dataset.match === id);
        if (!row) continue;
        boxes(row).forEach((box, i) => { box.value = typed[i]; });
        paint(row);
      }
      paintBar();
    },
    // Goes to the match that closes first and has no score.
    jump() {
      const next = matches.filter(unpredicted).sort((a, b) => a.kickoff - b.kickoff)[0], row = next && rows().find((r) => matchOf(r) === next);
      if (!row) return false;
      row.scrollIntoView({ block: 'center' });
      row.classList.add('here');
      setTimeout(() => row.classList.remove('here'), 2500);
      (boxes(row).find((i) => i.value === '') ?? row).focus({ preventScroll: true });
      return true;
    },
  };
  if (drafts.length) {
    scores.put(drafts);
    if (scores.dirty()) notice('We kept the scores you typed. They aren’t saved yet.');
  }
  paintBar();
}
// An upright phone with its keyboard open has room for one match and the Save bar. This puts the match someone is typing in right above the bar.
function makeRoom() {
  const row = document.activeElement?.matches?.('#predict input') && document.activeElement.closest('[data-match]'), bar = $('#predict .bar');
  if (!row || !bar || innerWidth > 500 || innerHeight > 500) return;
  const top = row.querySelector('.sides').getBoundingClientRect().top - 8, low = row.querySelector('.state').getBoundingClientRect().bottom + 8 - bar.getBoundingClientRect().top;
  if (top < 0 || low > 0) scrollBy({ top: Math.min(low, top), behavior: 'instant' });
}
window.addEventListener('resize', () => setTimeout(makeRoom, 120));
document.addEventListener('focusin', () => setTimeout(makeRoom, 120));
// Back on the network, or back from WhatsApp: see what the server really has.
window.addEventListener('online', () => scores?.check().catch(() => {}));
document.addEventListener('visibilitychange', () => { if (!document.hidden && scores?.dirty()) scores.check().catch(() => {}); });

const dropDrafts = () => { try { Object.keys(sessionStorage).filter((k) => k.startsWith('draft:')).forEach((k) => sessionStorage.removeItem(k)); } catch { /* storage is off */ } };
// Asks before unsaved scores would be lost. True when it's fine to go.
async function mayLeave() {
  if (!scores?.dirty()) return true;
  if ($('#confirm').open) return false;
  const answer = await ask('Save before you go?', `${plural(scores.dirty(), 'match')} ${scores.dirty() === 1 ? 'has a change' : 'have changes'} you haven’t saved. Only saved scores count.`, 'Save and leave', '', 'Keep editing', 'Discard changes');
  // A save that was already on its way doesn't have what was typed after it, so those go in a second one.
  if (answer === 'yes') return await scores.save() && (!scores.dirty() || await scores.save());
  if (answer === 'other') { scores.discard(); scores = null; $('#notice').textContent = ''; }
  return answer === 'other';
}
document.addEventListener('click', async (e) => {
  const link = e.target.closest?.('a[href]');
  if (!link || link.target === '_blank' || link.hasAttribute('download') || e.ctrlKey || e.metaKey || e.shiftKey || !scores?.dirty()) return;
  e.preventDefault();
  e.stopPropagation();
  if (await mayLeave()) location.href = link.href;
}, true);
// Closing the page or refreshing it. The browser shows its own words here.
window.addEventListener('beforeunload', (e) => { if (scores?.dirty()) { e.preventDefault(); e.returnValue = true; } });

// While a match is being played, gets the new scores every 30 seconds without a refresh, and at once when someone comes back to the page.
// Before that, it waits for the next kick-off.
let freshTimer, freshNow = null;
document.addEventListener('visibilitychange', () => { if (!document.hidden) freshNow?.(); });
function keepFresh(data, again = () => league(data.id)) {
  const drawn = visit;
  const playing = data.matches.some((m) => m.kickoff <= serverNow() + 60_000 && !['FINISHED', 'CANCELLED', 'AWARDED', 'POSTPONED'].includes(m.status));
  const wait = playing ? 30_000 : Math.min(...data.matches.map((m) => m.kickoff).filter((t) => t > serverNow())) - serverNow();
  clearTimeout(freshTimer);
  freshNow = null;
  if (wait > 86_400_000) return;
  const look = async () => {
    clearTimeout(freshTimer);
    freshNow = null;
    if (visit !== drawn) return;
    const busy = document.hidden || scores?.dirty() || $('#confirm').open || $('.manage')?.open
      || [...document.querySelectorAll('#predict input')].some((i) => i.value !== i.defaultValue || i === document.activeElement);
    if (busy) return keepFresh(data, again);
    const y = scrollY;
    try { const draw = await again(); if (visit === drawn) { draw(); scrollTo(0, y); } } catch { keepFresh(data, again); }
  };
  if (playing) freshNow = look;
  freshTimer = setTimeout(look, wait);
}

// Moving between pages: a deeper page slides in, going back slides out, and the rest fade. The menus stay still.
const TABS = ['', 'explore', 'top', 'account', 'new'];
const depth = () => { const [, name = '', id] = location.hash.split('/'); return TABS.includes(name) && !id ? 0 : 1; };
let lastDepth = depth();
const LESS_MOVEMENT = matchMedia('(prefers-reduced-motion: reduce)');
async function change(draw, how) {
  if (!how || !document.startViewTransition || LESS_MOVEMENT.matches || document.hidden) return draw();
  document.documentElement.dataset.move = how;
  const move = document.startViewTransition(draw);
  move.ready.catch(() => {}); // skipped, because the next page is already on its way
  move.finished.catch(() => {});
  await move.updateCallbackDone;
}

// Grey shapes where the page will be, for when the network is slow.
const bones = `<div role="status" aria-label="Loading"><section class="hero"><div class="wrap"><span class="bone big"></span><span class="bone"></span></div></section>
  <div class="wide"><div class="wrap"><div class="cards">${'<div class="card stack"><span class="bone"></span><span class="bone big"></span><span class="bone box"></span><span class="bone"></span></div>'.repeat(3)}</div></div></div></div>`;
function offlinePage() {
  const none = !navigator.onLine;
  page.innerHTML = `<div class="stage"><section class="card stack game-card"><h1>${none ? 'You’re offline' : 'The network is too slow'}</h1>
    <p>Your saved scores are safe. Score some goals while you wait.</p>
    ${gameBox}<button id="retry" class="quiet">Try again</button></section></div>`;
  startGame(page);
  $('#retry').onclick = (e) => attempt(e.target, () => show());
}
window.addEventListener('online', () => {
  if (!$('#retry')) return;
  if (!playing()) return show();
  // Never stop someone in the middle of a game.
  page.querySelector('h1').textContent = 'You’re back online';
  $('#retry').textContent = 'Leave the game';
  notice('You’re back online. Finish your game first if you like.');
});
// The X goes back to the page the game was opened from. Someone who opened the game's own link goes to Home instead.
function gamePage(moved) {
  if (!window.history.state) window.history.replaceState({ back: moved }, '');
  page.innerHTML = `<div class="stage"><section class="card stack game-card"><div class="game-head"><h1>Kick-about</h1><button type="button" class="leave-game" id="leave-game" aria-label="Close the game and go back">${icon('close')}</button></div>${gameBox}</section></div>`;
  $('#leave-game').onclick = () => { if (window.history.state?.back) window.history.back(); else go('/'); };
  startGame(page);
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#confirm').open) $('#leave-game')?.click(); });

async function begin() {
  [{ username: me, samples, signIn, role, mail, hasEmail, support = '' }, badges] = await Promise.all([api('/me'), api('/badges').catch(() => ({}))]);
  ready = true;
}

// Decides which page to draw from the address. Ignores slow answers for a page already left.
// moved: someone went to another page, instead of the same page being drawn again.
let visit = 0;
const TITLE = document.title;
async function show(moved = false) {
  const mine = ++visit, opening = !ready;
  const [, name = '', id, extra] = location.hash.split('/');
  const now = depth();
  const first = opening && !!page.querySelector('.first');
  let how = first ? '' : opening ? 'fade' : !moved ? '' : now > lastDepth ? 'in' : now < lastDepth ? 'out' : 'fade';
  lastDepth = now;
  drawNav();
  const slow = how && setTimeout(() => {
    if (mine !== visit) return;
    page.innerHTML = bones;
    window.scrollTo(0, 0);
    how = 'fade';
  }, opening ? 700 : 300);
  try {
    if (first) { early = landingNews(); early.catch(() => {}); }
    if (opening) { await begin(); drawNav(); }
    countVisit(name, id);
    checkBell();
    let draw;
    if (name === 'join' && id) {
      if (!me) saveNext(location.hash.slice(1)); // Sign up and Log in at the top bring them back to this invite
      draw = await look(decodeURIComponent(id));
    } else if (name === 'join') draw = joinPage;
    else if (name === 'result' && id) draw = await result(decodeURIComponent(id));
    else if (name === 'explore') { if (!me) saveNext(''); draw = await explore(); }
    else if (name === 'new' && id === 'duel' && !DUELS) draw = chooseLeague; // old links, before anyone is asked to log in
    else if (name === 'top') { if (!me) saveNext('/top'); draw = await national(id); }
    else if (name === 'dashboard' || name === 'admin' || name === 'reports') {
      if (name !== 'dashboard') return location.replace('#/dashboard/reports');
      draw = await dashboard(id);
    } else if (name === 'play') draw = () => gamePage(moved);
    else if (name === 'stop') draw = () => stopEmails(id);
    else if (name === 'signin-failed') throw new Error(`Signing in didn’t finish. Try again, or use your username and password.`);
    else if (name === 'signin-exists') throw new Error('You already have an account with that email. Log in to it first, then connect this one on your Account page.');
    else if (name === 'forgot') draw = mail && id !== 'code' ? () => forgot() : useRecoveryCode;
    else if (name === 'lost-code') draw = lostCode;
    else if (name === 'forgot-username') draw = forgotUsername;
    else if (name === 'signin-used') throw new Error('That account is already connected to another player.');
    else if (me && !hasEmail && ['', 'signup'].includes(name) && savedAsk('add')) draw = () => emailCode(savedAsk('add')); // the phone loaded the page again
    else if (me) {
      if (savedInvite() || (!name && savedNext())) return await enter();
      draw = await (name === 'league' ? league(id, extra) : name === 'account' ? myAccount() : name === 'wallet' && MONEY ? myWallet() : name === 'history' ? history() : name === 'notifications' ? notifications() : name === 'player' && id ? player(id)
        : name === 'new' ? (id || !DUELS ? create(id, extra) : choose) : home());
    } else if (name === 'username') draw = pickUsername;
    else if (name === 'email') draw = newcomerEmail;
    else if (name === 'login' || name === 'signup' || ['new', 'league', 'account', 'wallet', 'history', 'notifications', 'player'].includes(name)) {
      if (!['login', 'signup'].includes(name)) saveNext(location.hash.slice(1));
      const invite = savedInvite();
      const details = invite && await api('/invite/' + encodeURIComponent(invite)).catch(() => null);
      const [, toJoin, code] = invite ? [] : savedNext().split('/');
      const wanted = toJoin === 'join' && code ? await api('/invite/' + code).then((l) => l.name, () => '') : '';
      draw = () => account(name === 'signup' || name === 'new', details, wanted);
    } else { saveInvite(''); saveNext(''); draw = await landing(); }
    clearTimeout(slow);
    if (mine !== visit) return;
    await change(() => {
      if (mine !== visit) return;
      document.body.classList.toggle('bare', ['table', 'champion'].includes(name === 'league' ? extra : name === 'top' ? id : ''));
      const typed = !moved && scores?.typed(); // the same page drawn again keeps what was being typed
      scores = null;
      draw();
      if (typed) scores?.put(typed);
      const h1 = [...page.querySelector('h1')?.childNodes ?? []].map((x) => x.querySelector?.('.face')?.parentElement.lastChild.textContent ?? x.textContent).join('').trim(); // without the letter in the coloured circle
      document.title = name && h1 ? `${h1} | Comeboard` : TITLE;
      if (moved) window.scrollTo(0, 0);
      dress(page, !!how);
    }, how);
  } catch (error) {
    clearTimeout(slow);
    if (mine !== visit) return;
    if (error.offline) return how || $('#retry') ? offlinePage() : notice(error.message); // keep a page someone is already reading
    document.body.classList.remove('bare');
    page.innerHTML = `<div class="stage"><section class="card stack narrow"><h1>That didn’t work</h1><p>${safe(error.message)}</p>
      <a class="button" href="#/">Go to the home page</a></section></div>`;
    saveInvite('');
  }
}
window.addEventListener('hashchange', async (e) => {
  // Back was pressed with unsaved scores: put this page's address back, ask, and only then go.
  if (scores?.dirty()) {
    window.history.pushState(null, '', e.oldURL);
    if (await mayLeave()) window.history.back();
    return;
  }
  await show(true);
  if (toUnfinished()) return;
  window.scrollTo(0, 0);
  page.focus({ preventScroll: true });
});
// Links that end in /finish open a league at the first match without a score. The address then goes back to the ordinary one.
function toUnfinished() {
  const [, , id, last] = location.hash.split('/');
  if (last !== 'finish' && id !== 'finish') return false;
  window.history.replaceState(window.history.state, '', location.hash.replace(/\/finish$/, ''));
  return !!scores?.jump();
}

// True when nothing would be lost by drawing the page again: nothing typed or ticked, no box open, and no recovery code showing.
const untouched = () => !playing() && !$('#confirm').open && !$('.ticket') && !$('#code') && !document.activeElement?.matches('input, textarea, select')
  && ![...page.querySelectorAll('input, textarea')].some((i) => (['checkbox', 'radio'].includes(i.type) ? i.checked !== i.defaultChecked : i.value !== i.defaultValue));

// An app stays open in the background, so coming back to it gets the newest scores.
let left = 0, cameBack = serverNow(), newVersion = false;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { left = serverNow(); return; }
  cameBack = serverNow();
  if (newVersion && untouched()) return location.reload();
  navigator.serviceWorker?.getRegistration('/').then((x) => x?.update()).catch(() => {});
  if (serverNow() - left > 60_000 && ready && untouched() && ['', 'league', 'top', 'notifications'].includes(location.hash.split('/')[1] ?? '')) show();
});

// sw.js keeps the site's files on the device, so it opens quickly. When there is a new version, it's used straight away
// if the page has just been opened, or the next time someone comes back.
if ('serviceWorker' in navigator) {
  let had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had) { had = true; return; }
    newVersion = true;
    if (serverNow() - cameBack < 10_000 && untouched()) location.reload();
  });
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  // Someone tapped a reminder while the site was open. Scores they are still typing stay on the screen.
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.page === '/#/top' && untouched()) location.hash = '#/top'; });
}

startPlay(() => !!me);
me = remembered();
$('#footer').innerHTML = footer;
show().then(toUnfinished);
