// The job that runs every minute: fetch scores, send reminders, pay winners in play money, give out trophies and run the National League.
import { matchesOn, syncLater, syncMatches, syncOpenScores, syncRound } from './matches.js';
import { countPoints, runNational } from './national.js';
import { sendMailReminders, sendResults } from './mail-reminders.js';
import { sendNews } from './news.js';
import { sendReminders } from './push.js';
import { giveTrophies } from './trophies.js';
import { payWinners, returnStakes } from './wallet.js';
import { MONEY } from '../public/words.js';

// When scores last arrived, and what went wrong if they didn't. It helps to find out why a result is late.
const heard = (db, now, problem = '') => db.run("INSERT INTO settings VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value", problem ? 'scores-problem' : 'scores-heard', `${new Date(now).toISOString()} ${problem}`.trim());

// Scores are fetched every minute while matches are being played, and every 5 minutes otherwise.
// The quiet minutes in between are used to load the rest of the season, bit by bit.
export async function tick(db, key, minute, now = Date.now(), get = fetch, { mail = null, address = '' } = {}) {
  let updated = null;
  if (key) {
    try {
      if (minute % 5 === 3) updated = await syncOpenScores(db, Math.floor(minute / 5), now, get);
      else if (minute % 5 === 0 || await matchesOn(db, now)) { updated = await syncMatches(db, key, now, get); await heard(db, now); }
      else if (minute % 2) updated = await syncRound(db, (minute - 1) / 2, now, get);
      else updated = await syncLater(db, key, minute / 2, now, get);
    } catch (error) { console.error('Could not update matches:', error.message); await heard(db, now, error.message).catch(() => {}); }
  }
  const buzzed = await sendReminders(db, now, get);
  // Emails wait for a minute without phone reminders, to stay inside Cloudflare's free limits.
  if (!buzzed) try { await sendMailReminders(db, mail, address, now); } catch (error) { console.error('Could not send reminder emails:', error.message); }
  if (minute % 5 === 1) try { await sendResults(db, mail, address, now); } catch (error) { console.error('Could not send the league results:', error.message); }
  try { await sendNews(db, now, get); } catch (error) { console.error('Could not send the notices:', error.message); }
  try { await payWinners(db, now); if (!MONEY) await returnStakes(db, now); } catch (error) { console.error('Could not pay the winners:', error.message); }
  if (minute % 5 === 0) {
    await giveTrophies(db, now);
    try { await runNational(db, now); } catch (error) { console.error('Could not update the National League:', error.message); }
  } else {
    // In between, its table still follows every goal.
    try { await countPoints(db, now); } catch (error) { console.error('Could not count the National League:', error.message); }
  }
  return updated;
}
