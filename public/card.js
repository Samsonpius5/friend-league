// Draws the result picture people share on WhatsApp. It is made on the visitor's own phone or computer.
import { edge } from './words.js';

const FONT = '"Segoe UI Variable Display", system-ui, "Segoe UI", Roboto, sans-serif';
const FACES = ['#ffcf33', '#ff8172', '#7de0c3', '#8fb0ff', '#ffb3dc', '#0f7a6c']; // same order as .f0 to .f5 in style.css

// data is a league as the site sends it; site is the address printed at the bottom.
export function drawCard(data, site) {
  const canvas = document.createElement('canvas');
  const W = canvas.width = 1080, H = canvas.height = 1350;
  const c = canvas.getContext('2d');

  // Writes text, making it smaller until it fits.
  const write = (text, x, y, { size, width = W - 160, weight = 700, colour = '#fff', align = 'left' }) => {
    c.fillStyle = colour;
    c.textAlign = align;
    do c.font = `${weight} ${size}px ${FONT}`; while (c.measureText(text).width > width && (size -= 2) > 22);
    c.fillText(text, x, y, width);
  };
  const box = (x, y, w, h, r, colour) => { c.fillStyle = colour; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };
  const face = (name, x, y, r) => {
    const n = [...name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 6;
    c.fillStyle = FACES[n];
    c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    write(name[0].toUpperCase(), x, y + r * 0.36, { size: r, align: 'center', colour: n === 5 ? '#fff' : '#0a1433' });
  };

  const light = c.createRadialGradient(800, 0, 0, 800, 0, 1500);
  light.addColorStop(0, '#1d4dff'); light.addColorStop(0.45, '#1233b8'); light.addColorStop(1, '#0a1433');
  c.fillStyle = light; c.fillRect(0, 0, W, H);
  c.strokeStyle = '#ffffff1f'; c.lineWidth = 5;
  c.beginPath(); c.arc(W / 2, 700, 390, 0, 7); c.moveTo(0, 700); c.lineTo(W, 700); c.stroke();

  write('Friend League', 80, 120, { size: 40, colour: '#ffcf33' });
  write(data.name, 80, 225, { size: 84, weight: 800 });

  if (data.kind === 'duel') {
    const [a, b] = data.table;
    write(!data.over ? 'Score so far' : a.position === b.position ? 'It’s a draw' : `${a.username} wins${edge(a, b) && `, with ${edge(a, b)}`}`, 80, 300, { size: 46, weight: 600 });
    face(a.username, 270, 590, 125); face(b.username, 810, 590, 125);
    write(a.username, 270, 790, { size: 50, width: 430, align: 'center' });
    write(b.username, 810, 790, { size: 50, width: 430, align: 'center' });
    write(`${a.points}-${b.points}`, W / 2, 1010, { size: 210, weight: 800, align: 'center', colour: '#ffcf33' });
    if (data.about) write(data.about, W / 2, 1110, { size: 42, weight: 600, align: 'center' });
  } else {
    const top = data.table.slice(0, 5);
    const you = data.table.find((p) => p.you);
    if (you && !top.includes(you)) top[4] = you;
    write(data.over ? 'Final table' : 'Table so far', 80, 300, { size: 46, weight: 600 });
    top.forEach((p, i) => {
      const y = 370 + i * 158, first = p.position <= ({ top3: 3, pairs: 2, split2: 2, split3: 3 }[data.format] ?? 1) && p.points > 0;
      box(80, y, W - 160, 138, 34, first ? '#ffcf33' : '#ffffff');
      write(String(p.position), 140, y + 88, { size: 54, weight: 800, align: 'center', width: 70, colour: '#0a1433' });
      face(p.username, 240, y + 69, 42);
      write(p.username, 310, y + 86, { size: 48, width: 480, colour: '#0a1433' });
      write(`${p.points} pts`, W - 120, y + 88, { size: 54, weight: 800, align: 'right', width: 220, colour: '#0a1433' });
    });
  }
  write('Think you know ball?', 80, 1235, { size: 46 });
  write(site, 80, 1290, { size: 34, weight: 500, colour: '#dfe7ff' });
  return canvas;
}
