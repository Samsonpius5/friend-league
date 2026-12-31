// The fun parts: cards that follow the mouse, a ball to kick, celebrations and sounds. The site works the same without them.
const CALM = matchMedia('(prefers-reduced-motion: reduce)'); // people who asked their device for less movement
const MOUSE = matchMedia('(hover: hover) and (pointer: fine)');
const WIDE = matchMedia('(min-width: 1000px)');

// SOUNDS. All made here with simple notes, so there is nothing to download. Change SOUNDS to change them.
let on = true, audio = null, out = null;
try { on = localStorage.getItem('sound') !== 'off'; } catch { /* storage is off */ }
export const soundOn = () => on;
export function setSound(value) {
  on = value;
  try { localStorage.setItem('sound', on ? 'on' : 'off'); } catch { /* storage is off */ }
}
// Browsers only allow sound after someone has pressed something.
function wake() {
  if (!on) return;
  if (!audio && window.AudioContext) {
    audio = new AudioContext();
    out = audio.createGain();
    out.gain.value = 0.7;
    out.connect(audio.destination);
  }
  if (audio?.state === 'suspended') audio.resume().catch(() => {});
}
function note(from, start, length, volume, { to = from, type = 'sine', trill = 0 } = {}) {
  const t = audio.currentTime + start, wave = audio.createOscillator(), gain = audio.createGain();
  wave.type = type;
  wave.frequency.setValueAtTime(from, t);
  wave.frequency.exponentialRampToValueAtTime(to, t + length);
  if (trill) {
    const shake = audio.createOscillator(), depth = audio.createGain();
    shake.frequency.value = trill;
    depth.gain.value = 110;
    shake.connect(depth).connect(wave.frequency);
    shake.start(t);
    shake.stop(t + length);
  }
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  wave.connect(gain).connect(out);
  wave.start(t);
  wave.stop(t + length + 0.02);
}
function crowd(length, volume, pitch) {
  const size = Math.floor(audio.sampleRate * length), noise = audio.createBuffer(1, size, audio.sampleRate), data = noise.getChannelData(0);
  for (let i = 0; i < size; i++) data[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * Math.min(1, (i / size) * 1.02)) ** 0.7;
  const source = audio.createBufferSource(), filter = audio.createBiquadFilter(), gain = audio.createGain();
  source.buffer = noise;
  filter.type = 'bandpass';
  filter.frequency.value = pitch;
  filter.Q.value = 0.7;
  gain.gain.value = volume;
  source.connect(filter).connect(gain).connect(out);
  source.start();
}
const SOUNDS = {
  hover: () => note(1150, 0, 0.03, 0.012),
  tap: () => note(540, 0, 0.06, 0.07, { to: 360, type: 'triangle' }),
  pick: () => { note(620, 0, 0.07, 0.08); note(930, 0.05, 0.1, 0.08); },
  drop: () => note(560, 0, 0.1, 0.07, { to: 300 }),
  save: () => [523, 659, 784].forEach((f, i) => note(f, i * 0.08, 0.22, 0.09, { type: 'triangle' })),
  whistle: () => { note(2150, 0, 0.14, 0.05, { trill: 38 }); note(2150, 0.2, 0.5, 0.06, { trill: 38 }); },
  win: () => { crowd(2.4, 0.16, 900); [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.13, i === 3 ? 0.7 : 0.2, 0.1, { type: 'triangle' })); },
  kick: () => { note(170, 0, 0.12, 0.3, { to: 48 }); crowd(0.03, 0.12, 1800); },
  post: () => { note(900, 0, 0.25, 0.09, { type: 'triangle' }); note(1370, 0, 0.18, 0.05); },
  bounce: () => note(150, 0, 0.09, 0.14, { to: 70 }),
  goal: () => { crowd(1.1, 0.14, 900); [659, 784, 1047].forEach((f, i) => note(f, i * 0.09, 0.22, 0.09, { type: 'triangle' })); },
  wrong: () => { note(230, 0, 0.12, 0.08, { type: 'triangle' }); note(180, 0.11, 0.18, 0.08, { type: 'triangle' }); },
};
const last = {};
let allowed = () => true;
export function play(name) {
  if (!on || audio?.state !== 'running' || document.hidden || !allowed()) return;
  if (audio.currentTime - (last[name] ?? -1) < 0.07) return;
  last[name] = audio.currentTime;
  try { SOUNDS[name](); } catch { /* a missing sound never stops the site */ }
}
const buzz = (ms) => { if (on && !MOUSE.matches && allowed()) navigator.vibrate?.(ms); };

// CONFETTI. Bursts from where someone last pressed.
const COLOURS = ['#ffdc05', '#0037f5', '#ff5340', '#7de0c3', '#ffffff'];
let press = null, sheet = null, bits = [];
function confetti(count, place) {
  if (CALM.matches || document.hidden) return;
  if (!sheet) {
    sheet = document.createElement('canvas');
    sheet.className = 'confetti';
    sheet.setAttribute('aria-hidden', 'true');
    document.body.append(sheet);
  }
  sheet.width = innerWidth;
  sheet.height = innerHeight;
  const running = bits.length > 0;
  for (let i = 0; i < count; i++) {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2, speed = 6 + Math.random() * 11;
    bits.push({ x: place.x, y: place.y, vx: Math.cos(angle) * speed * 0.9, vy: Math.sin(angle) * speed, spin: Math.random() * 6, turn: (Math.random() - 0.5) * 0.35,
      size: 6 + Math.random() * 6, colour: COLOURS[i % COLOURS.length], round: i % 4 === 0, life: 1 });
  }
  if (!running) requestAnimationFrame(fall);
}
let before = 0;
function fall(now) {
  const step = Math.min(2, before && now - before < 200 ? (now - before) / 16.7 : 1), ink = sheet.getContext('2d');
  before = now;
  ink.clearRect(0, 0, sheet.width, sheet.height);
  bits = bits.filter((b) => b.life > 0 && b.y < sheet.height + 20);
  for (const b of bits) {
    b.vy += 0.36 * step;
    b.vx *= 0.985 ** step;
    b.x += b.vx * step;
    b.y += b.vy * step;
    b.spin += b.turn * step;
    b.life -= 0.0095 * step;
    ink.save();
    ink.globalAlpha = Math.min(1, b.life * 3);
    ink.fillStyle = b.colour;
    ink.translate(b.x, b.y);
    ink.rotate(b.spin);
    ink.scale(1, Math.abs(Math.cos(b.spin * 1.7)) * 0.8 + 0.2);
    if (b.round) { ink.beginPath(); ink.arc(0, 0, b.size / 2, 0, 7); ink.fill(); } else ink.fillRect(-b.size / 2, -b.size / 3, b.size, b.size / 1.5);
    ink.restore();
  }
  if (bits.length) requestAnimationFrame(fall); else { before = 0; sheet.remove(); sheet = null; }
}

// save: scores saved. start: a league was made or joined. win: someone opens a league they won, for the first time.
// goal: a goal in the menu or in the game, at the place given.
export function cheer(kind, where) {
  const place = where ?? press ?? { x: innerWidth / 2, y: innerHeight * 0.7 };
  if (kind === 'save') { play('save'); buzz(15); confetti(36, place); }
  if (kind === 'start') { play('whistle'); buzz([20, 60, 40]); confetti(80, place); }
  if (kind === 'goal') { play('goal'); buzz([20, 40, 40]); confetti(45, place); }
  if (kind === 'win') {
    play('win');
    buzz([30, 60, 30, 60, 80]);
    confetti(110, { x: innerWidth * 0.2, y: innerHeight * 0.75 });
    setTimeout(() => confetti(110, { x: innerWidth * 0.8, y: innerHeight * 0.75 }), 250);
  }
}
export function wrong(box) {
  play('wrong');
  buzz(40);
  if (!CALM.matches) box.animate([0, -7, 6, -4, 2, 0].map((x) => ({ marginLeft: `${x * 2}px` })), { duration: 320 });
}
const bump = (x, size = 1.18) => { if (x && !CALM.matches) x.animate([{ scale: 1 }, { scale: size }, { scale: 1 }], { duration: 220, easing: 'ease-out' }); };

// THE BALL. It lies on the blue pitch on a computer, and rolls away when the mouse runs into it.
export const BALL_LINES = ['M50 33l16 12-6 19H40l-6-19z', 'M50 33V14M66 45l18-7M60 64l12 16M40 64L28 80M34 45l-18-7',
  'M36 0h28l-3 11-11 6-11-6zM103 26l-9 26-10-6-3-12 9-10zM88 92l-24 12-1-14 9-10 12 1zM12 92l24 12 1-14-9-10-12 1zM-3 26l9 26 10-6 3-12-9-10z'];
const BALL = `<svg viewBox="0 0 100 100" aria-hidden="true"><defs><clipPath id="ball-edge"><circle cx="50" cy="50" r="47"/></clipPath></defs><circle cx="50" cy="50" r="47" fill="#fff"/><g clip-path="url(#ball-edge)" fill="#00056f" stroke="#00056f" stroke-width="3" stroke-linejoin="round"><path d="${BALL_LINES[0]}"/><path d="${BALL_LINES[1]}" fill="none"/><path d="${BALL_LINES[2]}"/></g><circle cx="50" cy="50" r="47" fill="none" stroke="#c5d0f2" stroke-width="2"/></svg>`;
const R = 21;
const ball = { box: null, el: null, x: 0.5, y: 0.5, from: 0, to: 0, vx: 0, vy: 0, turn: 0, rolling: false };
function placeBall() {
  ball.el.style.transform = `translate(${ball.px - R}px, ${ball.py - R}px) rotate(${ball.turn}deg)`;
}
function roll() {
  const { box } = ball;
  if (!box?.isConnected) { ball.rolling = false; return; }
  const { from, to } = ball, h = box.clientHeight;
  ball.px += ball.vx;
  ball.py += ball.vy;
  if (ball.px < from || ball.px > to) { ball.px = Math.min(Math.max(ball.px, from), to); ball.vx *= -0.75; }
  if (ball.py < R || ball.py > h - R) { ball.py = Math.min(Math.max(ball.py, R), h - R); ball.vy *= -0.75; }
  ball.turn += (ball.vx + ball.vy * 0.3) * 2.6;
  ball.vx *= 0.982;
  ball.vy *= 0.982;
  ball.x = (ball.px - from) / (to - from);
  ball.y = ball.py / h;
  placeBall();
  if (Math.hypot(ball.vx, ball.vy) > 0.08) requestAnimationFrame(roll); else ball.rolling = false;
}
// The ball stays on the empty grass, so it never covers words or buttons.
function grass(box) {
  const edge = box.getBoundingClientRect(), words = document.createRange();
  let from = 0, to = edge.width;
  box.querySelectorAll('h1, p, .row, .versus, .timing, .kind, .example, .host, .cheerer').forEach((x) => {
    words.selectNodeContents(x);
    const r = (x.matches('h1, p') ? words : x).getBoundingClientRect();
    if (!r.width) return;
    if ((r.left + r.right) / 2 - edge.left < edge.width / 2) from = Math.max(from, r.right - edge.left); else to = Math.min(to, r.left - edge.left);
  });
  return [from + R + 16, to - R - 16];
}
function addBall() {
  const box = document.querySelector('.hero');
  box?.querySelector('.ball')?.remove();
  if (loose || !box || !MOUSE.matches || !WIDE.matches || CALM.matches) return;
  [ball.from, ball.to] = grass(box);
  if (ball.to - ball.from < 90) return;
  ball.el = document.createElement('span');
  ball.el.className = 'ball';
  ball.el.innerHTML = BALL;
  box.prepend(ball.el);
  Object.assign(ball, { box, vx: 0, vy: 0, px: ball.from + ball.x * (ball.to - ball.from), py: Math.min(Math.max(ball.y * box.clientHeight, R), box.clientHeight - R) });
  placeBall();
}
// How close the mouse came to a point since the last look. A fast mouse jumps, so this checks the whole line it moved along.
let mouse = null;
function hit(was, now, x, y) {
  const mx = now.x - was.x, my = now.y - was.y, gone = Math.hypot(mx, my);
  const along = gone ? Math.min(1, Math.max(0, ((x - was.x) * mx + (y - was.y) * my) / gone ** 2)) : 1;
  const dx = x - was.x - mx * along, dy = y - was.y - my * along, far = Math.hypot(dx, dy) || 1;
  return { far, gone, nx: dx / far, ny: dy / far, mx: gone ? mx / gone : 0, my: gone ? my / gone : 0 };
}
function kick(e) {
  const now = { x: e.clientX, y: e.clientY }, was = mouse ?? now;
  mouse = now;
  if (loose) return kickLoose(was, now);
  if (!ball.box?.isConnected || !ball.el?.isConnected) return;
  const edge = ball.box.getBoundingClientRect(), h = hit(was, now, edge.left + ball.px, edge.top + ball.py);
  if (h.far > R + 8) return;
  const power = Math.min(15, 3 + h.gone * 0.35);
  if (Math.hypot(ball.vx, ball.vy) < 5) play('kick');
  ball.vx = (h.nx * 0.6 + h.mx * 0.6) * power;
  ball.vy = (h.ny * 0.6 + h.my * 0.6) * power;
  if (ball.vy > 5 && ball.vy > Math.abs(ball.vx)) return drop(ball.vx, ball.vy); // knocked down, out of the blue
  if (!ball.rolling) { ball.rolling = true; requestAnimationFrame(roll); }
}

// THE LOOSE BALL. Knock it down (or press it) and it falls out of the blue. It bounces on cards and on the menu,
// the mouse kicks it back up, and there is a goal in the menu. Left alone for a few seconds, it goes home.
let loose = null;
const LEDGES = '#page .card, #page .bar, #page .way, #nav a:not(.goal), #nav .sound';
function drop(vx, vy) {
  if (loose || !ball.el?.isConnected) return;
  const edge = ball.box.getBoundingClientRect();
  loose = { x: edge.left + ball.px, y: edge.top + ball.py, vx, vy, turn: ball.turn, still: 0, kicked: 0, before: 0, look: 0, ledges: [], el: ball.el };
  loose.el.classList.add('loose');
  document.body.append(loose.el);
  document.body.classList.add('ball-out');
  requestAnimationFrame(tumble);
}
export function ballHome() {
  if (!loose) return;
  loose.el.remove();
  loose = null;
  document.body.classList.remove('ball-out');
  ball.x = ball.y = 0.5;
  addBall();
}
function kickLoose(was, now) {
  const h = hit(was, now, loose.x, loose.y), time = performance.now();
  if (h.far > R + 6 || time - loose.kicked < 110) return;
  loose.kicked = time;
  loose.still = 0;
  const power = Math.min(24, 6 + h.gone * 0.45);
  loose.vx = (h.nx * 0.5 + h.mx * 0.7) * power;
  loose.vy = (h.ny * 0.5 + h.my * 0.7) * power - 5; // always a little up, so it's easy to keep in the air
  play('kick');
}
function tumble(now) {
  const b = loose;
  if (!b) return;
  const part = Math.min(2, b.before ? (now - b.before) / 16.7 : 1), W = document.documentElement.clientWidth, H = innerHeight, feet = b.y + R;
  b.before = now;
  if (b.look-- <= 0) { b.ledges = [...document.querySelectorAll(LEDGES)]; b.look = 20; } // the page can change under the ball
  b.vy = Math.min(24, b.vy + 0.55 * part);
  b.vx *= 0.996 ** part;
  b.x += b.vx * part;
  b.y += b.vy * part;
  if (b.x < R || b.x > W - R) { b.x = Math.min(Math.max(b.x, R), W - R); b.vx *= -0.8; }
  if (b.y < R) { b.y = R; b.vy = Math.abs(b.vy) * 0.6; }
  let floor = H;
  if (b.vy > 0) for (const x of b.ledges) {
    const edge = x.getBoundingClientRect();
    if (edge.width && b.x > edge.left && b.x < edge.right && feet <= edge.top + 3 && b.y + R >= edge.top) floor = Math.min(floor, edge.top);
  }
  if (b.y + R >= floor) {
    b.y = floor - R;
    if (b.vy > 5) play('bounce');
    b.vy = b.vy < 1.6 ? 0 : b.vy * -0.62;
    b.vx *= 0.985 ** part;
  }
  b.turn += b.vx * 2.6 * part;
  b.el.style.transform = `translate(${b.x - R}px, ${b.y - R}px) rotate(${b.turn}deg)`;
  const net = document.querySelector('#nav .goal .net')?.getBoundingClientRect();
  if (net?.width && b.x > net.left + 8 && b.x < net.right - 8 && b.y > net.top + 10 && b.y < net.bottom) {
    let n = 1;
    try { n += Number(localStorage.getItem('menu-goals')) || 0; localStorage.setItem('menu-goals', n); } catch { /* storage is off */ }
    cheer('goal', { x: b.x, y: b.y });
    bump(document.querySelector('#nav .goal .net'), 1.15);
    const words = document.querySelector('#nav .goal [data-scored]');
    if (words) words.textContent = scored(n);
    return ballHome();
  }
  b.still = Math.hypot(b.vx, b.vy) < 0.9 ? b.still + part : 0;
  if (b.still > 300) return ballHome(); // about five seconds
  requestAnimationFrame(tumble);
}
const scored = (n) => (n ? `${n} scored here` : 'Play the game');
// The goal in the menu. Pressing it opens the game.
export function menuGoal() {
  let n = 0;
  try { n = Number(localStorage.getItem('menu-goals')) || 0; } catch { /* storage is off */ }
  return `<a class="goal" href="#/play"><span class="net"></span><span class="say"><strong>Kick-about</strong><small data-scored>${scored(n)}</small></span><span class="aim">Kick it in here!</span></a>`;
}

// THE MOUSE. Cards lean towards it, and a soft light follows it.
const LIT = '.game, .match, .matches .card, .way, .purse, .example .card, .hero', LEAN = '.game, .way, .example .card';
let lit = null, move = null;
function follow() {
  const e = move;
  move = null;
  kick(e);
  const now = e.target.closest?.(LIT) ?? null;
  if (lit && lit !== now) ['--rx', '--ry', '--x', '--y'].forEach((name) => lit.style.removeProperty(name));
  lit = now;
  if (!lit) return;
  const edge = lit.getBoundingClientRect(), x = (e.clientX - edge.left) / edge.width, y = (e.clientY - edge.top) / edge.height;
  lit.style.setProperty('--x', `${(x * 100).toFixed(1)}%`);
  lit.style.setProperty('--y', `${(y * 100).toFixed(1)}%`);
  if (CALM.matches || !lit.matches(LEAN)) return;
  lit.style.setProperty('--rx', `${((0.5 - y) * 7).toFixed(2)}deg`);
  lit.style.setProperty('--ry', `${((x - 0.5) * 7).toFixed(2)}deg`);
}

const HOVERS = '#nav a, #nav button, #tabs a, .game, .matches .pick, .pill, .way .button, .hero .button';
// isMember: says if someone is logged in. Visitors don't hear anything, because they can't see the switch.
export function startPlay(isMember) {
  allowed = isMember;
  addEventListener('resize', addBall);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') ballHome(); });
  addEventListener('pointerdown', (e) => {
    if (loose || !ball.el?.isConnected || e.pointerType !== 'mouse') return;
    const edge = ball.box.getBoundingClientRect();
    if (Math.hypot(edge.left + ball.px - e.clientX, edge.top + ball.py - e.clientY) < R + 6) { play('kick'); drop((Math.random() - 0.5) * 6, -10); }
  }, { passive: true });
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, wake, { capture: true, passive: true });
  addEventListener('pointerdown', (e) => { press = { x: e.clientX, y: e.clientY }; }, { capture: true, passive: true });
  if (MOUSE.matches) {
    addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; if (!move) requestAnimationFrame(follow); move = e; }, { passive: true });
    document.addEventListener('pointerover', (e) => {
      const x = e.target.closest?.(HOVERS);
      if (x && !x.contains(e.relatedTarget)) play('hover');
    }, { passive: true });
  }
  document.addEventListener('click', (e) => { if (e.target.closest?.('button, .button, #nav a, #tabs a, a.game, summary')) play('tap'); }, true);
  document.addEventListener('change', (e) => {
    const { type, checked } = e.target;
    if (type === 'checkbox') { play(checked ? 'pick' : 'drop'); if (checked) { buzz(10); bump(e.target, 1.35); } bump(document.querySelector('#count')); }
    if (type === 'radio') { play('pick'); bump(e.target, 1.25); }
  });
  document.addEventListener('input', (e) => { if (e.target.dataset?.side && e.target.value) { play('tap'); bump(e.target, 1.12); } });
}

// Called each time a page is drawn. arriving: someone just came to it, so its cards come in one after the other.
let settle;
export function dress(page, arriving) {
  addBall();
  if (!arriving || CALM.matches) return;
  clearTimeout(settle);
  page.classList.add('fresh');
  settle = setTimeout(() => page.classList.remove('fresh'), 1000);
  page.querySelectorAll('[data-count]').forEach((x) => {
    const end = Number(x.dataset.count), text = x.textContent, began = performance.now();
    const tick = (now) => {
      const part = Math.min(1, (now - began) / 600);
      x.textContent = part < 1 ? '₦' + Math.round(end * (1 - (1 - part) ** 3)).toLocaleString('en-NG') : text;
      if (part < 1 && x.isConnected) requestAnimationFrame(tick);
    };
    if (end > 0) requestAnimationFrame(tick);
  });
}
