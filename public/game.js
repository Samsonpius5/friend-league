// Kick-about: score as many goals as you can in 60 seconds. It needs no internet, so it also shows when the network is down.
import { BALL_LINES, ballHome, cheer, play } from './play.js';

const SECONDS = 60, R = 20, LINE = 74; // LINE: how far down the goal line is
const GRASS = 26; // room under the ball for a finger
const PULL = 0.13, FASTEST = 17;
const shapes = BALL_LINES.map((d) => new Path2D(d));

let running = false;
export const playing = () => running;
const best = () => { try { return Number(localStorage.getItem('kickabout')) || 0; } catch { return 0; } };
const keep = (n) => { try { localStorage.setItem('kickabout', n); } catch { /* storage is off */ } };
const goalsText = (n) => `${n} ${n === 1 ? 'goal' : 'goals'}`;

export const gameBox = `<div class="kickabout"><div class="tally"><span>Goals <b data-goals>0</b></span><span>Time <b data-time>${SECONDS}</b></span><span>Best <b data-best>0</b></span></div>
  <div class="pitch"><canvas tabindex="0" role="img" aria-label="A football game. Press the up arrow to shoot, and left or right to move the ball."></canvas>
  <div class="over" hidden><strong></strong><span></span><button>Play again</button></div></div>
  <p class="soft">${matchMedia('(pointer: coarse)').matches ? 'Swipe the ball past the keeper.' : 'Run your mouse into the ball and kick it past the keeper.'}</p></div>`;

export function startGame(box) {
  ballHome();
  running = false;
  const area = box.querySelector('.kickabout'), canvas = box.querySelector('canvas'), ink = canvas.getContext('2d'), over = box.querySelector('.over');
  const show = (name, value) => { box.querySelector(`[data-${name}]`).textContent = value; };
  let W, H, goals = 0, time = SECONDS, moving = false, before = 0, clock = 0, flash = 0, lastKick = 0, finger = null;
  const ball = { x: 0, y: 0, vx: 0, vy: 0, turn: 0 };
  const mouth = () => Math.min(250, W * 0.52);

  function size() {
    const old = W;
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    const sharp = Math.min(devicePixelRatio || 1, 2);
    canvas.width = W * sharp;
    canvas.height = H * sharp;
    ink.setTransform(sharp, 0, 0, sharp, 0, 0);
    if (old) ball.x *= W / old; else spot();
    draw();
  }
  function spot() { Object.assign(ball, { x: W / 2, y: H - R - GRASS, vx: 0, vy: 0 }); }

  // The keeper, then one more defender for every three goals, up to three.
  function players() {
    const pace = 1 + Math.min(goals, 14) * 0.09, swing = (speed, wide, start = 0) => W / 2 + Math.sin(clock * speed * pace + start) * wide;
    return [{ x: swing(0.03, mouth() / 2 - 20), y: LINE + 24, r: 21, colour: '#ffcf33', keeper: true },
      ...[[0.021, 0.36, 1, 0.46], [0.026, 0.3, 3, 0.62], [0.017, 0.4, 5, 0.36]].slice(0, Math.floor(goals / 3))
        .map(([speed, wide, start, down]) => ({ x: swing(speed, W * wide, start), y: H * down, r: 18, colour: '#ff5340' }))];
  }
  // Bounces the ball off something round.
  function bounce(x, y, r, lively) {
    const dx = ball.x - x, dy = ball.y - y, far = Math.hypot(dx, dy) || 1, gap = R + r - far;
    if (gap <= 0) return false;
    const nx = dx / far, ny = dy / far, into = ball.vx * nx + ball.vy * ny;
    ball.x += nx * gap;
    ball.y += ny * gap;
    if (into < 0) { ball.vx -= (1 + lively) * into * nx; ball.vy -= (1 + lively) * into * ny; }
    return into < -2;
  }

  function step(part) {
    ball.vy += PULL * part;
    const slow = 0.992 ** part;
    ball.vx *= slow;
    ball.vy *= slow;
    ball.x += ball.vx * part;
    ball.y += ball.vy * part;
    ball.turn += (ball.vx + ball.vy * 0.3) * 0.05 * part;
    if (ball.x < R || ball.x > W - R) { ball.x = Math.min(Math.max(ball.x, R), W - R); ball.vx *= -0.8; }
    if (ball.y > H - R - GRASS) { ball.y = H - R - GRASS; ball.vy = Math.abs(ball.vy) < 1 ? 0 : ball.vy * -0.5; ball.vx *= 0.97; }
    const half = mouth() / 2, inside = Math.abs(ball.x - W / 2) < half;
    if (bounce(W / 2 - half, LINE, 5, 0.8) || bounce(W / 2 + half, LINE, 5, 0.8)) play('post');
    if (!inside && ball.y < LINE + R) { ball.y = LINE + R; ball.vy = Math.abs(ball.vy) * 0.7; }
    for (const p of players()) if (bounce(p.x, p.y, p.r, 0.7)) play('drop');
    if (inside && ball.y < LINE - 8) goal();
  }
  function goal() {
    goals++;
    show('goals', goals);
    flash = 55;
    const edge = canvas.getBoundingClientRect();
    cheer('goal', { x: edge.left + ball.x, y: edge.top + LINE });
    spot();
  }
  function finish() {
    running = false;
    const record = goals > best();
    if (record) { keep(goals); show('best', goals); cheer('win'); } else play('whistle');
    over.querySelector('strong').textContent = record ? `New best: ${goalsText(goals)}!` : goalsText(goals);
    over.querySelector('span').textContent = record ? 'Nobody can stop you.' : goals ? `Your best is ${goalsText(best())}.` : 'The keeper is laughing at you.';
    over.hidden = false;
  }
  function again() {
    goals = 0; time = SECONDS; flash = 0; clock = 0;
    show('goals', 0);
    show('time', SECONDS);
    over.hidden = true;
    spot();
    draw();
    canvas.focus({ preventScroll: true });
  }

  function loop(now) {
    if (!canvas.isConnected) { running = false; removeEventListener('resize', size); return; }
    if (!running) { moving = false; draw(); return; }
    const part = Math.min(2.5, before ? (now - before) / 16.7 : 1); // a hidden page doesn't use up the time
    before = now;
    clock += part;
    flash -= part;
    const left = Math.ceil(time);
    time -= part / 60;
    if (Math.ceil(time) !== left) show('time', Math.max(0, Math.ceil(time)));
    for (let i = 0; i < 3; i++) step(part / 3); // small steps, so a fast ball never jumps through a player
    if (time <= 0) finish();
    draw();
    requestAnimationFrame(loop);
  }
  function kick(vx, vy) {
    const now = performance.now();
    if (!over.hidden || now - lastKick < 110) return;
    lastKick = now;
    const speed = Math.hypot(vx, vy), most = Math.min(1, FASTEST / speed);
    ball.vx = vx * most;
    ball.vy = vy * most;
    play('kick');
    running = true;
    if (!moving) { moving = true; before = 0; requestAnimationFrame(loop); }
  }

  const place = (e) => { const edge = canvas.getBoundingClientRect(); return { x: e.clientX - edge.left, y: e.clientY - edge.top, at: e.timeStamp }; };
  // The whole game area listens, because a swipe often starts just below the pitch.
  // Pressing beside the ball pushes it away from there.
  area.onpointerdown = (e) => {
    finger = place(e);
    const dx = ball.x - finger.x, dy = ball.y - finger.y, far = Math.hypot(dx, dy);
    if (far < R + 40) kick(far < 8 ? 0 : (dx / far) * 13, far < 8 ? -13 : (dy / far) * 13);
  };
  // Running into the ball sends it the way the mouse or finger was going.
  area.onpointermove = (e) => {
    const was = finger, now = finger = place(e);
    if (!was || now.at - was.at > 200) return;
    const mx = now.x - was.x, my = now.y - was.y, gone = Math.hypot(mx, my);
    if (!gone) return;
    const along = Math.min(1, Math.max(0, ((ball.x - was.x) * mx + (ball.y - was.y) * my) / gone ** 2));
    const dx = ball.x - was.x - mx * along, dy = ball.y - was.y - my * along, far = Math.hypot(dx, dy) || 1;
    if (far > R + (e.pointerType === 'mouse' ? 4 : 14)) return;
    const power = 6 + (gone / Math.max(4, now.at - was.at)) * 7;
    kick(((mx / gone) + (dx / far) * 0.25) * power, ((my / gone) + (dy / far) * 0.25) * power);
  };
  area.onpointerleave = area.onpointerup = area.onpointercancel = (e) => { if (e.type !== 'pointerup' || e.pointerType !== 'mouse') finger = null; };
  canvas.onkeydown = (e) => {
    const way = { ArrowUp: [ball.vx * 0.5, -14], ' ': [ball.vx * 0.5, -14], ArrowLeft: [-5, ball.vy], ArrowRight: [5, ball.vy] }[e.key];
    if (!way) return;
    e.preventDefault();
    if (ball.y > H * 0.55) kick(...way);
  };
  over.querySelector('button').onclick = again;

  function draw() {
    const circle = (x, y, r) => { ink.beginPath(); ink.arc(x, y, r, 0, 7); };
    const light = ink.createRadialGradient(W * 0.75, 0, 0, W * 0.75, 0, H * 1.5), half = mouth() / 2, left = W / 2 - half;
    light.addColorStop(0, '#1d4dff'); light.addColorStop(0.5, '#1233b8'); light.addColorStop(1, '#0a1433');
    ink.fillStyle = light;
    ink.fillRect(0, 0, W, H);
    ink.strokeStyle = '#ffffff2b';
    ink.lineWidth = 3;
    ink.beginPath();
    ink.moveTo(0, LINE); ink.lineTo(W, LINE);
    ink.rect(left - 45, LINE, half * 2 + 90, 90);
    ink.stroke();
    circle(W / 2, H + 10, 100); ink.stroke();
    // Net and posts
    ink.fillStyle = flash > 0 ? '#ffcf3355' : '#ffffff14';
    ink.fillRect(left, 14, half * 2, LINE - 14);
    ink.strokeStyle = '#ffffff4d';
    ink.lineWidth = 1;
    ink.beginPath();
    for (let x = left; x <= left + half * 2 + 1; x += (half * 2) / 16) { ink.moveTo(x, 14); ink.lineTo(x, LINE); }
    for (let y = 14; y < LINE; y += 15) { ink.moveTo(left, y); ink.lineTo(left + half * 2, y); }
    ink.stroke();
    ink.strokeStyle = '#fff';
    ink.lineWidth = 7;
    ink.lineCap = ink.lineJoin = 'round';
    ink.beginPath(); ink.moveTo(left, LINE); ink.lineTo(left, 14); ink.lineTo(left + half * 2, 14); ink.lineTo(left + half * 2, LINE); ink.stroke();
    for (const p of players()) {
      ink.fillStyle = '#fff';
      if (p.keeper) for (const side of [-1, 1]) { circle(p.x + side * (p.r + 3), p.y + 3, 7); ink.fill(); }
      ink.fillStyle = p.colour;
      circle(p.x, p.y, p.r); ink.fill();
      ink.fillStyle = ink.strokeStyle = '#0a1433';
      ink.lineWidth = 2.5;
      const look = Math.max(-3, Math.min(3, (ball.x - p.x) / 30)); // they watch the ball
      for (const side of [-6, 6]) { circle(p.x + side + look, p.y - 2, 2.6); ink.fill(); }
      ink.beginPath();
      if (p.keeper && flash > 0) ink.arc(p.x + look, p.y + 12, 5, Math.PI * 1.15, Math.PI * 1.85); else ink.arc(p.x + look, p.y + 4, 5, Math.PI * 0.15, Math.PI * 0.85);
      ink.stroke();
    }
    // Ball
    ink.save();
    ink.translate(ball.x, ball.y);
    ink.fillStyle = '#050a1f66';
    ink.beginPath(); ink.ellipse(3, 7, R, R * 0.92, 0, 0, 7); ink.fill();
    ink.fillStyle = '#fff';
    circle(0, 0, R); ink.fill(); ink.clip();
    ink.rotate(ball.turn);
    ink.scale(R / 47, R / 47);
    ink.translate(-50, -50);
    ink.fillStyle = ink.strokeStyle = '#0a1433';
    ink.lineWidth = 3;
    ink.fill(shapes[0]); ink.stroke(shapes[1]); ink.fill(shapes[2]);
    ink.restore();
    if (flash > 0) {
      ink.fillStyle = '#ffcf33';
      ink.textAlign = 'center';
      ink.font = `900 ${Math.min(76, W / 5)}px "Segoe UI Variable Display", system-ui, "Segoe UI", Roboto, sans-serif`;
      ink.fillText('GOAL!', W / 2, H * 0.55);
    }
  }
  show('best', best());
  addEventListener('resize', size);
  size();
}
