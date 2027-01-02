// The words that explain the site. Change the text here; keep the <tags> around it.

// Play money and wallets. false hides all of it: every league is free, and a dare takes the money's place.
// Nothing is deleted, so true brings it back exactly as it was.
export const MONEY = false;
// One-on-one ("Challenge your friend"). false hides it, so Comeboard is all about leagues. It belongs with money, so true brings it back.
export const DUELS = false;

// The site's own address, for pictures and links that people share.
export const ADDRESS = 'comeboardng.com';
export const headline = 'If e sure for you, come board!'; // the signature line. It never changes
// The front page also stands in index.html, so it shows at once. Change these three lines there too; npm test checks it.
export const shout = 'Everybody sabi ball for group chat. Make we see who sabi am pass.';
export const intro = 'Turn your football group chat into a league. Predict scores, climb the table and let everybody know who sabi ball pass. Completely free.';
export const afterSignup = 'Once you’re in, you can start or join a league, predict scores and climb the table. It’s free.';

export const about = `<section class="block"><h2>Choose Your ${DUELS ? 'Challenge' : 'League'}</h2>
  <div class="ways">
    <article class="way way-league"><h3>${DUELS ? 'League' : 'Your own league'}</h3>
      <p>Pick the matches, share one link and let everyone predict. The table updates as the scores come in.</p>
      <a class="button light" href="#/new/league">Start a League</a></article>
    ${DUELS ? `<article class="way way-duel"><h3>One-on-one</h3>
      <p>${MONEY ? 'A private bet between you and a friend you know, wherever you both are. You each put in the same play money, and the winner takes it all.' : 'A private challenge between you and a friend, wherever you both are. The winner takes the bragging rights.'}</p>
      <a class="button dark" href="#/new/duel">Challenge your friend</a></article>` : `<article class="way way-duel"><h3>National League</h3>
      <p>One big league for everybody. The same matches every weekend, and one table to climb.</p>
      <a class="button dark" href="#/top">See the National League</a></article>`}
  </div></section>`;

// Two short ways in: for someone who got an invite, and for someone who starts a league.
export const how = `<section class="block"><h2>How it works</h2><div class="routes">
  <article class="card"><h3>You got an invite</h3><ol class="steps" role="list">
    <li><h4>Open the invite</h4><p>See the league, its matches and who’s in before you join.</p></li>
    <li><h4>Predict scores</h4><p>You can change a score until 30 minutes before kick-off. Nobody sees it until the match starts, so nobody can copy.</p></li>
    <li><h4>Follow the table</h4><p>It moves as the goals go in. When the last match ends, whoever is on top is the champion.</p></li></ol></article>
  <article class="card"><h3>You’re starting one</h3><ol class="steps" role="list">
    <li><h4>Pick matches</h4><p>Choose the dates, then at least 5 real games from the top leagues, up to the end of the season.</p></li>
    <li><h4>Invite friends</h4><p>Send one link to your WhatsApp group. Or make the league public, so anyone can join.</p></li>
    <li><h4>Follow the table</h4><p>You predict too. The table adds everybody’s points by itself.</p></li></ol></article></div></section>`;

// The ready-made rules people can tap. Add, change or remove lines here.
// format decides what the site does at the end:
//   'winner', 'top3', 'split2' and 'split3' share out what everyone put in. shares: the percent for each place.
//   'lastfirst' and 'pairs' move the money of the last one or two people to the top one or two.
// amount: true shows a box for what each person puts in. Every rule has it except "Free to play".
export const rules = {
  league: [
    { title: 'Free to play', text: 'Bragging rights dey at stake.', format: 'fun' },
    { title: 'Winner takes all', text: 'First place takes everything.', format: 'winner', shares: [100], amount: true },
    { title: 'Top 2 share it', text: 'First takes 60% and second takes 40% of the total.', format: 'split2', shares: [60, 40], amount: true },
    { title: 'Top 3 share it', text: 'First takes 60%, second 30% and third 10% of the total. Needs 3 players.', format: 'split3', shares: [60, 30, 10], amount: true },
    { title: 'Top 3 are recognised', text: 'First, second and third all count, and share any money equally.', format: 'top3', shares: [100 / 3, 100 / 3, 100 / 3], amount: true },
    { title: 'Last pays first', text: 'The last person\u2019s money goes to first. Everyone else gets theirs back.', format: 'lastfirst', amount: true },
    { title: 'Bottom two pay the top two', text: 'Last pays first, and second-last pays second. Everyone else gets theirs back. Needs 4 players.', format: 'pairs', amount: true },
  ],
};

// Whether a league's rules are one of the ready-made ones about money. "Winner takes all" had other words before.
export const aboutMoney = (about) => rules.league.some((r) => r.amount && about?.startsWith(`${r.title}. `));

// The ready-made dares people can tap. Add, change or remove lines here. Keep them free to do, and kind.
// In a one-on-one, "champion" becomes "winner".
export const dares = [
  'Wear the champion\u2019s club colours for 3 days. A digital jersey counts.',
  'Use the champion\u2019s club badge as your profile picture for a day.',
  'Post \u201cYou sabi ball pass me\u201d on your WhatsApp Status.',
  'Send a voice note hailing the champion.',
];
export const dareRule = (duel) => `Anyone can pass on the dare and still win. ${duel ? 'If it\u2019s a draw' : 'If last place is tied'}, there\u2019s no dare.`;

export const sharesOf = (format) => rules.league.find((r) => r.format === format)?.shares;

// How many people at the bottom pay someone at the top.
export const payersIn = (format, players) => ({ lastfirst: 1, pairs: players >= 4 ? 2 : 1 }[format] ?? 0);

// Who is ahead when two people have the same points. The order itself is in src/scoring.js.
// closest: false for leagues made before the closest scores counted.
export const TIE = 'Same points? More exact scores wins, then more right goal differences, then more right winners';
export const ties = (format, closest = true) => `${TIE}${closest ? ', then the closest scores (fewest goals off)' : ''}.${format === 'duel' ? ` If all of that is equal, ${MONEY ? 'you both get your money back' : 'it\u2019s a draw'}.`
  : sharesOf(format) ? ' If all of that is equal, they share the money equally.'
    : payersIn(format, 4) ? ' If all of that is equal, they share it: people tied for last split what last pays, and people tied for first split what first gets.' : ''}`;
// Why a is above b when they have the same points: the first check that separates them. '' when nothing does.
export function tieReason(a, b, name = (p) => p.username) {
  const [k, words] = [['exact', 'exact scores'], ['difference', 'right goal differences'], ['winner', 'right winners'], ['off']].find(([x]) => a[x] !== undefined && b[x] !== undefined && a[x] !== b[x]) ?? [];
  if (a.points !== b.points || !k) return '';
  const was = (p) => (name(p) === 'You' ? 'you were' : `${name(p)} was`), has = (p) => (name(p) === 'You' ? 'you have' : `${name(p)} has`), up = (t) => t[0].toUpperCase() + t.slice(1);
  return k === 'off' ? `${up(was(a))} ${a.off} goals off and ${was(b)} ${b.off}. Fewer is better.`.replace(/\b1 goals/, '1 goal') : `${up(has(a))} ${a[k]} ${words} and ${has(b)} ${b[k]}.`.replace(/\b1 (exact score|right goal difference|right winner)s/, '1 $1');
}
// What put a above b, for the result of a one-on-one.
export const edge = (a, b) => (a.points !== b.points ? '' : a.exact !== b.exact ? 'more exact scores'
  : a.difference !== b.difference ? 'more right goal differences' : a.winner !== b.winner ? 'more right winners' : 'closer scores');

// What people read wherever there is an amount. The wallet only holds play money, so keep the demo line
// until real payments work: without it people would think they had paid, or were owed money.
export const pay = {
  how: 'Your stake leaves your wallet when you join. When the results are in, the site pays the winners.',
  demo: 'Play money only: no real money is taken or paid.',
  duel: 'You both predict the score, and whoever gets more points wins. Say you pick Man United and your friend picks Chelsea: if Man United win, you take it all. If you both pick the same team, the closer score wins. ' + ties('duel') + ' Changed your mind? Either of you can take your money back until 30 minutes before the first match.',
  own: 'The site can\u2019t tell who wins with your own rules, so everyone gets their stake back at the end.',
};

// Who gets what percent. Players who tie split the shares of the places they cover.
export function shareOut(shares, table) {
  return table.map((p) => {
    const tied = table.filter((x) => x.position === p.position).length;
    const percent = shares.slice(p.position - 1, p.position - 1 + tied).reduce((a, b) => a + b, 0) / tied;
    return { username: p.username, percent };
  }).filter((p) => p.percent > 0);
}

// What each person gets back when everyone put in the same amount. Whole naira only.
export function payouts(format, table, amount) {
  const shares = sharesOf(format);
  if (shares && table.length >= shares.length) {
    const got = shareOut(shares, table);
    return table.map((p) => ({ username: p.username,
      gets: Math.floor(amount * table.length * (got.find((g) => g.username === p.username)?.percent ?? 0) / 100 + 1e-6) }));
  }
  // The last places each pay one amount and the first places each receive one. Players who tie split what their places
  // pay or receive, so two people tied for last pay half each. If everyone ties, nobody pays.
  const pairs = table.length > 1 ? payersIn(format, table.length) : 0;
  const place = (i) => (i < pairs ? 1 : 0) - (i >= table.length - pairs ? 1 : 0);
  return table.map((p) => {
    const tied = table.map((x, i) => (x.position === p.position ? place(i) : null)).filter((x) => x !== null);
    return { username: p.username, gets: Math.floor(amount + amount * tied.reduce((a, b) => a + b, 0) / tied.length + 1e-6) };
  });
}

// What the short names at the top of the league table mean. off and wrong: whether the table has those columns.
export const keyFor = ({ off, wrong }) => `<dl class="key">
  <dt>PTS</dt><dd>Total points</dd>
  <dt>EXT</dt><dd>Exact scores, 5 points each</dd>
  <dt>DIF</dt><dd>Right winner and goal difference, 3 points each</dd>
  <dt>WIN</dt><dd>Right winner only, 1 point each</dd>
  ${wrong ? '<dt class="wrg">WRG</dt><dd class="wrg">Wrong or missed, no points</dd>' : ''}
  ${off ? '<dt>OFF</dt><dd>Goals off, only used for ties. Fewer is better, and a missed match is 10 off</dd>' : ''}</dl>`;

export const points = `<ul class="points">
  <li><b class="p5">5</b><div>Exact score (EXT)<span>You said 2-0, it ended 2-0</span></div></li>
  <li><b class="p3">3</b><div>Right winner and goal difference (DIF)<span>You said 3-1, it ended 2-0. A draw counts too: you said 1-1, it ended 2-2</span></div></li>
  <li><b class="p1">1</b><div>Right winner only (WIN)<span>You said 5-0, it ended 2-0</span></div></li>
  <li><b class="p0">0</b><div>Wrong winner (WRG)<span>You said 1-3, it ended 2-0. The gap is right, but the other team won. A match you didn\u2019t predict is 0 too</span></div></li></ul>`;

// What happens when players have the same points, step by step. The order itself is in src/scoring.js, and the 10 is MOST_OFF there.
// closest: false for older leagues, which don't use goals off. season: true for the National League.
export const offGuide = `<details class="off"><summary>What is OFF (goals off)?</summary><div class="stack">
    <p>How far your scores were from the real ones, added up. It never changes your points. We only look at it when players are level on everything else, and <strong>fewer is better</strong>.</p>
    <p>You said <b>2-1</b>, it ended <b>0-2</b>.<br>2 goals off for one team, 1 for the other: <b>3 off</b>.</p>
    <p>Didn\u2019t predict a match? You get 0 points and <b>10 off</b>. That way skipping a match never helps, and one match is never more than that. Saying 0-0 is a real prediction, not a missed one.</p>
    <p>Say Ada and Tobi both have 15 points, and everything else is level too. Ada is <b>7 off</b> and Tobi is <b>9 off</b>, so Ada is higher.</p></div></details>`;
export const tieGuide = ({ duel = false, closest = true, season = false } = {}) => `<div class="tie"><p>When players have the same points, we check these one by one. We stop as soon as someone is ahead.</p>
  <ol role="list"><li>More exact scores (EXT)</li><li>More right goal differences (DIF)</li><li>More right winners (WIN)</li>${closest ? '<li>Fewer goals off (OFF)</li>' : ''}</ol>
  ${closest ? offGuide : ''}
  ${season ? '<p>Only your best 3 weekends count, for points and for goals off. To find your best, we compare your weekends by points first, then by the checks above, so with the same points the weekend with fewer exact scores goes, and so on. The weekend left out takes its goals off with it. If you miss a second weekend, that one counts: 0 points and <b>10 off</b> for each match.</p>' : ''}
  <p>Still level after that? ${duel ? 'It\u2019s a draw.' : 'They share the place.'}</p></div>`;

export const footer = `<div class="wrap"><p class="sign">${headline}</p><p><strong>Comeboard</strong> is a free football prediction game for friends.
  ${MONEY ? 'Wallets hold play money only: no real money is taken or paid out.' : 'Every league is free, and nobody plays for money here.'}</p><p>Match data from football-data.org, and OpenLigaDB. Badges belong to their clubs. Scores can arrive a little late.</p><p><a href="/privacy">Your privacy</a></p></div>`;

// Spots a slip in the part after the @, such as gmial.com, and gives back the email they probably meant.
const MAIL_NAMES = ['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'icloud.com', 'live.com'];
const ALSO_REAL = ['ymail.com', 'mail.com', 'email.com', 'gmx.com', 'aol.com', 'me.com', 'googlemail.com', 'rocketmail.com', 'zoho.com', 'proton.me', 'yahoo.co.uk', 'hotmail.co.uk', 'live.co.uk'];
function slips(a, b) { // how many letters have to change
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length];
}
export function emailMeant(email) {
  const [name, site = ''] = email.trim().toLowerCase().split('@');
  if (!site || MAIL_NAMES.includes(site) || ALSO_REAL.includes(site)) return '';
  const near = MAIL_NAMES.find((x) => slips(site, x) <= (x.length > 8 ? 2 : 1));
  return near ? `${name}@${near}` : '';
}
