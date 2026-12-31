// Draws the result picture people share on WhatsApp. It is made on the visitor's own phone or computer.
import { edge, headline } from './words.js';

// The two WhatsApp templates in the brand book: one for a chat (1080 x 1350) and one for Status (1080 x 1920).
const FONT = '"DM Sans", system-ui, Arial, sans-serif';
const LOUD = '"Barlow Condensed", Impact, sans-serif';
const YELLOW = '#ffdc05', INK = '#080e33';
const FACES = [YELLOW, '#ff6652', '#7de0c3', '#8fb0ff', '#ffb3dc', '#0f7a6c']; // same order as .f0 to .f5 in style.css

// The person to celebrate once it is over: the sharer if they won or tied for first, otherwise whoever won.
// Nobody is picked when no one scored, everyone is level or a one-on-one was drawn.
export function champion(data) {
  const top = data.table.filter((p) => p.position === 1);
  if (!data.over || data.table.length < 2 || top.length === data.table.length || !top[0].points) return null;
  return top.find((p) => p.you) ?? top[0];
}
// data is a league as the site sends it; site is the address printed at the bottom, and logo the picture from logo.svg. tall is for Status.
export function drawCard(data, site, logo, tall = false) {
  const canvas = document.createElement('canvas');
  const W = canvas.width = 1080, H = canvas.height = tall ? 1920 : 1350;
  const c = canvas.getContext('2d');

  // Writes text, making it smaller until it fits.
  const write = (text, x, y, { size, width = W - 160, weight = 700, colour = '#fff', align = 'left', font = FONT }) => {
    c.fillStyle = colour;
    c.textAlign = align;
    if ('letterSpacing' in c) c.letterSpacing = font === FONT ? `${-size * 0.03}px` : '0px';
    do c.font = `${weight} ${size}px ${font}`; while (c.measureText(text).width > width && (size -= 2) > 22);
    c.fillText(text, x, y, width);
  };
  const box = (x, y, w, h, r, colour) => { c.fillStyle = colour; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };
  const face = (name, x, y, r) => {
    const n = [...name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 6;
    c.fillStyle = FACES[n];
    c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    write(name[0].toUpperCase(), x, y + r * 0.36, { size: r, align: 'center', colour: n === 5 ? '#fff' : INK });
  };

  const light = c.createLinearGradient(0, 0, W * 0.7, H);
  light.addColorStop(0, '#0037f5'); light.addColorStop(0.48, '#0012b5'); light.addColorStop(1, '#00056f');
  c.fillStyle = light; c.fillRect(0, 0, W, H);
  c.strokeStyle = '#81a5ff40'; c.lineWidth = 4;
  const middle = tall ? 1017 : 734;
  c.beginPath(); c.arc(W / 2, middle, tall ? 456 : 372, 0, 7); c.moveTo(0, middle); c.lineTo(W, middle); c.stroke();

  const tilt = (x, y, degrees, draw) => { c.save(); c.translate(x, y); c.rotate(degrees * Math.PI / 180); draw(); c.restore(); };

  // The logo
  if (logo?.naturalWidth) c.drawImage(logo, ...(tall ? [70, 112, 244, 122] : [60, 41, 200, 100]));
  else write('Comeboard', 70, tall ? 190 : 110, { size: 42, width: 400 });
  const hero = champion(data);
  if (hero) { drawChampion(); return canvas; }

  c.save();
  if (tall) c.translate(0, 190); // Status hides the very top and bottom behind its own buttons
  write(data.name, 80, 240, { size: 104, weight: 'italic 700', font: LOUD });

  if (data.kind === 'duel') {
    const [a, b] = data.table;
    write(!data.over ? 'Score so far' : a.position === b.position ? 'It’s a draw' : `${a.username} wins${edge(a, b) && `, with ${edge(a, b)}`}`, 80, 300, { size: 46, weight: 700 });
    face(a.username, 270, 590, 125); face(b.username, 810, 590, 125);
    write(a.username, 270, 790, { size: 50, width: 430, align: 'center' });
    write(b.username, 810, 790, { size: 50, width: 430, align: 'center' });
    write(`${a.points}-${b.points}`, W / 2, 1010, { size: 250, font: LOUD, align: 'center', colour: YELLOW });
    if (data.about) write(data.about, W / 2, 1110, { size: 42, weight: 700, align: 'center' });
  } else {
    const top = data.table.slice(0, 5);
    const you = data.table.find((p) => p.you);
    if (you && !top.includes(you)) top[4] = you;
    write(data.note ?? (data.over ? 'Final table' : 'Ongoing table'), 80, 300, { size: 46, weight: 700 });
    top.forEach((p, i) => {
      const y = 370 + i * 158, first = p.spot <= ({ top3: 3, pairs: 2, split2: 2, split3: 3 }[data.format] ?? 1) && p.points > 0;
      box(80, y, W - 160, 138, 34, first && p.spot === 1 ? YELLOW : p.you ? '#cfdcff' : '#ffffff');
      write(String(p.spot), 140, y + 88, { size: 54, weight: 700, align: 'center', width: 70, colour: INK });
      face(p.username, 240, y + 69, 42);
      write(p.username, 310, y + 86, { size: 48, width: 400, colour: INK });
      const wide = c.measureText(p.username).width; // still in the size the name was written in
      if (first && (p.spot === 1 || p.won)) crown(310 + Math.min(wide, 400) + 44, y + 88, 0.55);
      else if (p.moved) write(`${p.moved > 0 ? '▲' : '▼'} ${Math.abs(p.moved)}`, 310 + Math.min(wide, 400) + 24, y + 84, { size: 34, width: 90, colour: p.moved > 0 ? '#0a7a38' : '#c4271a' });
      write(`${p.points} pts`, W - 120, y + 88, { size: 54, weight: 700, align: 'right', width: 220, colour: INK });
    });
  }
  c.restore();
  const mine = data.kind !== 'duel' && data.table.find((p) => p.you), end = tall ? 1480 : 1222;
  write(mine ? `I’m ${mine.spot}${{ 1: 'st', 2: 'nd', 3: 'rd' }[mine.spot % 100 > 10 && mine.spot % 100 < 14 ? 0 : mine.spot % 10] ?? 'th'} of ${data.players ?? data.table.length}. ${headline}` : headline, 80, end, { size: 46 });
  write(site, 80, end + 60, { size: 40, colour: YELLOW });
  return canvas;

  // x is the middle and y the bottom.
  function crown(x, y, size) {
    c.save(); c.translate(x, y); c.scale(size, size); c.fillStyle = INK; c.strokeStyle = INK; c.lineWidth = 9; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(-46, 0); c.lineTo(-55, -42); c.lineTo(-26, -24); c.lineTo(0, -54); c.lineTo(26, -24); c.lineTo(55, -42); c.lineTo(46, 0); c.closePath(); c.fill(); c.stroke(); c.restore();
  }

  // The winner's card, from the brand's champion template: two tilted cards, with the champion on the front one.
  function drawChampion() {
    const duel = data.kind === 'duel', loser = data.table.find((p) => p.position > 1);
    const joint = data.table.filter((p) => p.position === 1).length > 1;
    const shade = (blur, y) => { c.shadowColor = '#050b2499'; c.shadowBlur = blur; c.shadowOffsetY = y; };
    const calm = () => { c.shadowColor = 'transparent'; };

    const size = tall ? 1.17 : 0.97, y0 = tall ? 1010 : 733;
    // Confetti made of tiny cards, kept to the sides so it never covers words.
    [[60, 440, 20, 0], [150, 610, -35, 1], [48, 780, 60, 2], [128, 930, 12, 3], [70, 1075, -20, 0], [1012, 440, -18, 2],
      [940, 545, 40, 0], [1030, 690, 10, 1], [962, 880, -50, 3], [1022, 1010, 25, 0], [905, 1085, 70, 1], [965, 385, 15, 3]]
      .forEach(([x, y, turn, n]) => tilt(x, y * (tall ? 1.28 : 1), turn, () => box(-13, -19, 26, 38, 7, [YELLOW, '#ffffff', '#ff6652', '#52ebcf'][n])));

    write(duel ? 'One-on-one' : `${data.players ?? data.table.length} Boarders`, W - 62, tall ? 188 : 105, { size: tall ? 42 : 36, align: 'right', width: 300 });

    write(duel ? 'Winner' : joint ? 'Joint champion' : 'Champion', W / 2, tall ? 412 : 281, { size: tall ? 200 : 168, align: 'center', width: W - 140 });
    write(data.name, W / 2, tall ? 511 : 361, { size: tall ? 64 : 54, align: 'center', colour: YELLOW });

    // The two cards
    shade(60, 26);
    const shine = (x1, y1, x2, y2, ...stops) => { const g = c.createLinearGradient(x1, y1, x2, y2); stops.forEach(([at, colour]) => g.addColorStop(at, colour)); return g; };
    tilt(590, y0, 9, () => { c.scale(size, size); box(-275, -325, 550, 650, 56, shine(100, 0, 275, 60, [0, '#c8d1eb'], [1, '#ffffff'])); });
    tilt(528, y0, -3.5, () => {
      c.scale(size, size);
      box(-285, -335, 570, 670, 56, shine(-285, -335, 0, 335, [0, '#ffea43'], [0.67, YELLOW], [1, '#ffd509']));
      calm();
      c.save(); c.beginPath(); c.roundRect(-285, -335, 570, 670, 56); c.clip();
      c.strokeStyle = '#ffffff4d'; c.lineWidth = 4;
      c.beginPath(); c.arc(0, -335, 330, 0, 7); c.moveTo(-285, -5); c.lineTo(285, -5); c.stroke();
      c.restore();
      // Crown
      crown(0, -266, 1);
      c.beginPath(); c.arc(0, -165, 92, 0, 7); c.fillStyle = '#ffffff'; c.fill();
      face(hero.username, 0, -165, 81);
      write(hero.username, 0, -6, { size: 74, weight: 700, align: 'center', width: 490, colour: INK });
      write(duel ? `${hero.points}-${loser.points}` : String(hero.points), 0, 132, { size: 172, weight: 700, align: 'center', width: 490, colour: INK });
      write(duel ? `against ${loser.username}` : hero.points === 1 ? 'point' : 'points', 0, 174, { size: 38, weight: 700, align: 'center', width: 480, colour: INK });
      c.fillStyle = '#080e3326'; c.fillRect(-235, 200, 470, 3);
      [['Exact scores', hero.exact], ['Goal difference', hero.difference], ['Right winner', hero.winner]].forEach(([label, n], i) => {
        write(`${n}`, -170 + i * 170, 254, { size: 48, weight: 700, align: 'center', width: 150, colour: INK });
        write(label, -170 + i * 170, 288, { size: 24, weight: 700, align: 'center', width: 162, colour: INK });
      });
    });
    calm();

    // Where they finished. Nobody else is named, because nobody asked them.
    const why = duel && edge(hero, loser), line = why ? `Level on points, won with ${why}` : duel ? '' : `${joint ? 'Joint 1st' : '1st'} in the league`;
    if (line) {
      const y = tall ? 1406 : 1051, k = tall ? 1.18 : 1;
      c.font = `700 ${38 * k}px ${FONT}`;
      const w = Math.min(W - 80, c.measureText(line).width + 90);
      shade(30, 12); box((W - w) / 2, y, w, 84 * k, 42 * k, '#ffffff'); calm();
      write(line, W / 2, y + 55 * k, { size: Math.round(38 * k), align: 'center', width: w - 70, colour: INK });
    }
    write(headline, W / 2, tall ? 1620 : 1232, { size: tall ? 60 : 52, align: 'center' });
    write(site, W / 2, tall ? 1695 : 1299, { size: tall ? 48 : 42, align: 'center', colour: YELLOW });
  }
}
