// The job that runs every minute: fetch scores, send reminders and give out trophies.
import { matchesOn, syncMatches } from './matches.js';
import { sendReminders } from './push.js';
import { giveTrophies } from './trophies.js';

// Scores are fetched every minute while matches are being played, and every 5 minutes otherwise.
export async function tick(db, key, minute, now = Date.now(), get = fetch) {
  let updated = null;
  if (key && (minute % 5 === 0 || await matchesOn(db, now))) {
    try { updated = await syncMatches(db, key, now, get); }
    catch (error) { console.error('Could not update matches:', error.message); }
  }
  await sendReminders(db, now, get);
  if (minute % 5 === 0) await giveTrophies(db, now);
  return updated;
}
