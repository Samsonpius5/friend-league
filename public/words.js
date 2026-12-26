// The words that explain the site. Change the text here; keep the <tags> around it.

export const headline = 'Prove you know ball.';
export const intro = 'Predict football scores with your friends. Play in a league or face one person, and see who really gets it right. It’s free.';

export const about = `<section class="block"><h2>Two ways to play</h2>
  <div class="ways">
    <article class="way way-league"><h3>League</h3>
      <p>Pick the matches, share one link and let everyone predict. The table updates as the scores come in.</p>
      <a class="button light" href="#/new/league">Create a league</a></article>
    <article class="way way-duel"><h3>One-on-one</h3>
      <p>You against one friend, on the matches you choose. Decide what the loser has to do, then settle it.</p>
      <a class="button dark" href="#/new/duel">Challenge a friend</a></article>
  </div></section>
<section class="block"><h2>How it works</h2>
  <ol class="steps">
    <li><h3>Pick the matches</h3><p>Choose real games from the next 7 days.</p></li>
    <li><h3>Send the link</h3><p>Share it on WhatsApp, or make it public so anyone can join.</p></li>
    <li><h3>Predict the scores</h3><p>Lock them in before kick-off. Nobody sees yours until the match starts.</p></li>
  </ol></section>`;

// The ready-made rules people can tap. Add, change or remove lines here.
// format decides what the site does at the end:
//   'top3' highlights the first three, 'pairs' the first two, and the others only first place.
//   'lastfirst' and 'pairs' also show who treats whom, and can carry naira amounts.
export const rules = {
  league: [
    { title: 'Just for fun', text: 'No prize, only bragging rights.', format: 'fun' },
    { title: 'Winner takes all', text: 'Only first place counts.', format: 'winner' },
    { title: 'Top 3 are recognised', text: 'First, second and third all count.', format: 'top3' },
    { title: 'Last treats first', text: 'The last person treats the first person.', format: 'lastfirst', amounts: ['Last gives first'] },
    { title: 'Bottom two treat the top two', text: 'Last treats first, and second-last treats second. Needs 4 players.', format: 'pairs', amounts: ['Last gives first', 'Second-last gives second'] },
  ],
  duel: [
    { title: 'Bragging rights', text: 'Winner gets to talk.' },
    { title: 'Loser buys suya', text: 'Settle it when you next meet.' },
    { title: 'Loser wears the winner\u2019s jersey', text: 'For a whole day.' },
    { title: 'Loser posts the winner', text: 'On their WhatsApp status, with praise.' },
  ],
};

export const points = `<ul class="points">
  <li><b class="p5">5</b><div>Exact score<span>You said 2-0, it ended 2-0</span></div></li>
  <li><b class="p3">3</b><div>Right goal difference<span>You said 3-1, it ended 2-0</span></div></li>
  <li><b class="p1">1</b><div>Right winner only<span>You said 5-0, it ended 2-0</span></div></li>
  <li><b class="p0">0</b><div>Wrong result<span>You said 0-1, it ended 2-0</span></div></li></ul>`;

export const footer = `<div class="wrap"><p><strong>Friend League</strong> is a free football prediction game for friends.
  No money is taken or paid out.</p><p>Match data from football-data.org. Scores can arrive a little late.</p></div>`;
