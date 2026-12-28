// Draws the result picture people share on WhatsApp. It is made on the visitor's own phone or computer.
import { edge } from './words.js';

const FONT = '"Segoe UI Variable Display", system-ui, "Segoe UI", Roboto, sans-serif';
const FACES = ['#ffcf33', '#ff8172', '#7de0c3', '#8fb0ff', '#ffb3dc', '#0f7a6c']; // same order as .f0 to .f5 in style.css

// The person to celebrate once it is over: the sharer if they won or tied for first, otherwise whoever won.
// Nobody is picked when no one scored, everyone is level or a one-on-one was drawn.
export function champion(data) {
  const top = data.table.filter((p) => p.position === 1);
  if (!data.over || data.table.length < 2 || top.length === data.table.length || !top[0].points) return null;
  return top.find((p) => p.you) ?? top[0];
}
// The exact score they called with the most goals in it, because that is the hardest to guess.
function bestCall(data, name) {
  return data.matches.filter((m) => [m.mine, ...m.others].some((p) => p && p.points === 5 && (p.you ? data.table.find((x) => x.you).username : p.username) === name))
    .sort((a, b) => b.homeScore + b.awayScore - a.homeScore - a.awayScore)[0];
}

// data is a league as the site sends it; site is the address printed at the bottom, and logo the picture from logo.svg.
export function drawCard(data, site, logo) {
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

  const tilt = (x, y, degrees, draw) => { c.save(); c.translate(x, y); c.rotate(degrees * Math.PI / 180); draw(); c.restore(); };

  // The logo
  if (logo?.naturalWidth) c.drawImage(logo, 76, 34, 187, 92);
  else write('Comeboard', 80, 115, { size: 42, weight: 800, width: 400 });
  const hero = champion(data);
  if (hero) { drawChampion(); return canvas; }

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
    write(data.note ?? (data.over ? 'Final table' : 'Table so far'), 80, 300, { size: 46, weight: 600 });
    top.forEach((p, i) => {
      const y = 370 + i * 158, first = p.position <= ({ top3: 3, pairs: 2, split2: 2, split3: 3 }[data.format] ?? 1) && p.points > 0;
      box(80, y, W - 160, 138, 34, first && p.position === 1 ? '#ffcf33' : p.you ? '#cfdcff' : '#ffffff');
      write(String(p.position), 140, y + 88, { size: 54, weight: 800, align: 'center', width: 70, colour: '#0a1433' });
      face(p.username, 240, y + 69, 42);
      write(p.username, 310, y + 86, { size: 48, width: 400, colour: '#0a1433' });
      const wide = c.measureText(p.username).width; // still in the size the name was written in
      if (first && p.position === 1) crown(310 + Math.min(wide, 400) + 44, y + 88, 0.55);
      else if (p.moved) write(`${p.moved > 0 ? '▲' : '▼'} ${Math.abs(p.moved)}`, 310 + Math.min(wide, 400) + 24, y + 84, { size: 34, width: 90, colour: p.moved > 0 ? '#0a7a38' : '#c4271a' });
      write(`${p.points} pts`, W - 120, y + 88, { size: 54, weight: 800, align: 'right', width: 220, colour: '#0a1433' });
    });
  }
  const mine = data.kind !== 'duel' && data.table.find((p) => p.you);
  write(mine ? `I’m ${mine.position}${{ 1: 'st', 2: 'nd', 3: 'rd' }[mine.position % 100 > 10 && mine.position % 100 < 14 ? 0 : mine.position % 10] ?? 'th'} of ${data.players ?? data.table.length}. Think you know ball?` : 'Think you know ball?', 80, 1235, { size: 46 });
  write(site, 80, 1290, { size: 34, weight: 500, colour: '#dfe7ff' });
  return canvas;

  // x is the middle and y the bottom.
  function crown(x, y, size) {
    c.save(); c.translate(x, y); c.scale(size, size); c.fillStyle = '#0a1433'; c.strokeStyle = '#0a1433'; c.lineWidth = 9; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(-46, 0); c.lineTo(-55, -42); c.lineTo(-26, -24); c.lineTo(0, -54); c.lineTo(26, -24); c.lineTo(55, -42); c.lineTo(46, 0); c.closePath(); c.fill(); c.stroke(); c.restore();
  }

  // The winner's card: two tilted cards in the logo's colours, with the champion on the front one.
  function drawChampion() {
    const NIGHT = '#0a1433', duel = data.kind === 'duel', loser = data.table.find((p) => p.position > 1);
    const joint = data.table.filter((p) => p.position === 1).length > 1;
    const shade = (blur, y) => { c.shadowColor = '#050b2499'; c.shadowBlur = blur; c.shadowOffsetY = y; };
    const calm = () => { c.shadowColor = 'transparent'; };

    // Confetti made of tiny cards, kept to the sides so it never covers words.
    [[60, 470, 20, 0], [150, 610, -35, 1], [48, 780, 60, 2], [128, 930, 12, 3], [70, 1075, -20, 0], [1012, 440, -18, 2],
      [940, 545, 40, 0], [1030, 690, 10, 1], [962, 880, -50, 3], [1022, 1010, 25, 0], [905, 1085, 70, 1], [872, 420, 15, 3]]
      .forEach(([x, y, turn, n]) => tilt(x, y, turn, () => box(-13, -19, 26, 38, 7, ['#ffcf33', '#ffffff', '#ff5340', '#7de0c3'][n])));

    write(duel ? 'One-on-one' : `${data.players ?? data.table.length} players`, W - 80, 115, { size: 36, weight: 600, align: 'right', width: 300, colour: '#dfe7ff' });

    write(duel ? 'Winner' : joint ? 'Joint champion' : 'Champion', W / 2, 268, { size: 150, weight: 900, align: 'center' });
    write(data.name, W / 2, 366, { size: 52, align: 'center', colour: '#ffcf33' });

    // The two cards
    shade(60, 26);
    tilt(590, 752, 9, () => box(-275, -325, 550, 650, 56, '#ffffff'));
    tilt(520, 752, -5, () => {
      box(-285, -335, 570, 670, 56, '#ffcf33');
      calm();
      c.save(); c.beginPath(); c.roundRect(-285, -335, 570, 670, 56); c.clip();
      c.strokeStyle = '#0a143314'; c.lineWidth = 6;
      c.beginPath(); c.arc(0, -335, 330, 0, 7); c.stroke();
      c.restore();
      // Crown
      crown(0, -266, 1);
      c.beginPath(); c.arc(0, -165, 92, 0, 7); c.fillStyle = '#ffffff'; c.fill();
      face(hero.username, 0, -165, 81);
      write(hero.username, 0, -6, { size: 74, weight: 900, align: 'center', width: 490, colour: NIGHT });
      write(duel ? `${hero.points}-${loser.points}` : String(hero.points), 0, 128, { size: 152, weight: 900, align: 'center', width: 490, colour: NIGHT });
      write(duel ? `against ${loser.username}` : hero.points === 1 ? 'point' : 'points', 0, 174, { size: 38, weight: 650, align: 'center', width: 480, colour: NIGHT });
      c.fillStyle = '#0a143326'; c.fillRect(-235, 200, 470, 3);
      [['Exact scores', hero.exact], ['Goal difference', hero.difference], ['Right winner', hero.winner]].forEach(([label, n], i) => {
        write(`${n}`, -170 + i * 170, 254, { size: 48, weight: 900, align: 'center', width: 150, colour: NIGHT });
        write(label, -170 + i * 170, 288, { size: 24, weight: 650, align: 'center', width: 162, colour: NIGHT });
      });
    });
    calm();

    // Their best call, or who they beat
    const call = bestCall(data, hero.username);
    const beaten = data.players ? data.players - 1 : data.table.filter((p) => p.position > 1).length, why = duel && edge(hero, loser);
    const line = why ? `Level on points, won with ${why}` : call ? `Called it: ${call.home} ${call.homeScore}-${call.awayScore} ${call.away}`
      : duel ? '' : `Finished ahead of ${beaten > 1 ? `${beaten} others` : loser.username}`;
    if (line) {
      c.font = `750 40px ${FONT}`;
      const w = Math.min(W - 80, c.measureText(line).width + 90);
      shade(30, 12); box((W - w) / 2, 1086, w, 86, 43, '#ffffff'); calm();
      write(line, W / 2, 1143, { size: 40, weight: 750, align: 'center', width: w - 70, colour: NIGHT });
    }
    write('Think you know ball? Come and prove it.', W / 2, 1240, { size: 46, weight: 800, align: 'center' });
    write(site, W / 2, 1296, { size: 36, weight: 650, align: 'center', colour: '#ffcf33' });
  }
}
