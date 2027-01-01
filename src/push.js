// Reminders before kick-off, using the free "web push" built into phones and browsers.
// We send an empty message; public/sw.js on the device then writes the words.
const HOUR = 3_600_000;
const REMIND_BEFORE = HOUR;     // how long before kick-off to remind people
const PEOPLE_AT_ONCE = 15;      // keeps each run inside Cloudflare's free limits; the rest go a minute later
const DEVICES_EACH = 2;

const text = (value) => new TextEncoder().encode(value);
const encode = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const CURVE = { name: 'ECDSA', namedCurve: 'P-256' };

// Only the real push services, so nobody can make our site send requests somewhere else.
export function isPushAddress(value) {
  let url;
  try { url = new URL(value); } catch { return false; }
  return url.protocol === 'https:' && !url.port && !url.username && value.length < 1000
    && /^(fcm\.googleapis\.com|([a-z0-9-]+\.)+push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)+notify\.windows\.com)$/.test(url.hostname);
}

// The site's own signing key. Made the first time it is needed.
export async function pushKey(db) {
  const read = () => db.get("SELECT value FROM settings WHERE name = 'push-key'");
  let row = await read();
  if (!row) {
    const pair = await crypto.subtle.generateKey(CURVE, true, ['sign', 'verify']);
    const value = JSON.stringify({ open: encode(await crypto.subtle.exportKey('raw', pair.publicKey)),
      secret: await crypto.subtle.exportKey('jwk', pair.privateKey) });
    await db.run("INSERT INTO settings VALUES ('push-key', ?) ON CONFLICT DO NOTHING", value);
    row = await read();
  }
  return JSON.parse(row.value);
}

// Sends to a list of { endpoint, site } and forgets devices that no longer exist. Returns how many worked.
export async function sendPush(db, devices, now = Date.now(), get = fetch) {
  if (!devices.length) return 0;
  const { open, secret } = await pushKey(db);
  const key = await crypto.subtle.importKey('jwk', secret, CURVE, false, ['sign']);
  const passes = new Map(); // one signed pass per push service
  const pass = (aud, sub) => {
    const id = aud + ' ' + sub;
    if (!passes.has(id)) passes.set(id, (async () => {
      const body = [{ typ: 'JWT', alg: 'ES256' }, { aud, sub, exp: Math.floor(now / 1000) + 12 * 3600 }]
        .map((part) => encode(text(JSON.stringify(part)))).join('.');
      return `${body}.${encode(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text(body)))}`;
    })());
    return passes.get(id);
  };
  const results = await Promise.all(devices.map(async ({ endpoint, site }) => {
    try {
      const reply = await get(endpoint, { method: 'POST', signal: AbortSignal.timeout(10_000), headers: {
        TTL: '3000', Urgency: 'high', Authorization: `vapid t=${await pass(new URL(endpoint).origin, site)}, k=${open}` } });
      if ([404, 410].includes(reply.status)) await db.run('DELETE FROM devices WHERE endpoint = ?', endpoint);
      else if (!reply.ok) console.error(`A reminder was refused: ${reply.status}`);
      return reply.ok;
    } catch (error) { console.error('A reminder failed:', error.message); return false; }
  }));
  return results.filter(Boolean).length;
}

// The National League. People playing this weekend hear about every match they missed. Before the first match of a weekend,
// so does anyone who played in the last 4 weekends, and on the first weekend of a season everyone does, as an invitation.
export const national = (table, invite) => `SELECT d.user_id id FROM matches m JOIN national_matches n ON n.match_id = m.id JOIN national_rounds r ON r.friday = n.friday
    CROSS JOIN (SELECT DISTINCT user_id FROM ${table}) d
    WHERE m.kickoff > ? AND m.kickoff <= ? AND m.kickoff < n.friday + 4 * 86400000 AND m.status IN ('TIMED','SCHEDULED')
      AND NOT EXISTS (SELECT 1 FROM suspended s WHERE s.user_id = d.user_id)
      AND NOT EXISTS (SELECT 1 FROM reminded x WHERE x.user_id = d.user_id AND x.match_id = m.id)
      AND NOT EXISTS (SELECT 1 FROM national_picks p WHERE p.user_id = d.user_id AND p.match_id = m.id)
      AND (EXISTS (SELECT 1 FROM national_matches k JOIN national_picks p ON p.match_id = k.match_id WHERE k.friday = n.friday AND p.user_id = d.user_id)
        OR ((${invite ? 'r.week = 1 OR' : ''} EXISTS (SELECT 1 FROM national_matches k JOIN national_picks p ON p.match_id = k.match_id
            WHERE k.friday >= n.friday - 28 * 86400000 AND k.friday < n.friday AND p.user_id = d.user_id))
          AND NOT EXISTS (SELECT 1 FROM national_matches k JOIN matches e ON e.id = k.match_id
            WHERE k.friday = n.friday AND e.kickoff < m.kickoff AND e.status NOT IN ('POSTPONED','CANCELLED','SUSPENDED'))))`;

// Everyone in a table (devices or mail_on) with an unpredicted match soon: in their own leagues or the National League (unpredicted),
// or only in their own leagues (own). Each part needs the start and end of the time to look at.
export const unpredicted = (table) => `${own(table)}
    UNION ${national(table, true)}`;
export const own = (table) => `SELECT me.user_id id FROM matches m
    JOIN league_matches x ON x.match_id = m.id JOIN members me ON me.league_id = x.league_id
    WHERE m.kickoff > ? AND m.kickoff <= ? AND m.status IN ('TIMED','SCHEDULED')
      AND EXISTS (SELECT 1 FROM ${table} d WHERE d.user_id = me.user_id)
      AND NOT EXISTS (SELECT 1 FROM suspended s WHERE s.user_id = me.user_id)
      AND NOT EXISTS (SELECT 1 FROM reminded r WHERE r.user_id = me.user_id AND r.match_id = m.id)
      AND NOT EXISTS (SELECT 1 FROM predictions p WHERE p.league_id = x.league_id AND p.user_id = me.user_id AND p.match_id = m.id)`;

// Reminds everyone who has an unpredicted match starting within the hour.
export async function sendReminders(db, now = Date.now(), get = fetch) {
  const people = await db.all(`${unpredicted('devices')} LIMIT ${PEOPLE_AT_ONCE}`, now, now + REMIND_BEFORE, now, now + REMIND_BEFORE);
  if (!people.length) return 0;
  // One reminder covers everything in the next 3 hours, so nobody gets a string of them.
  await db.batch(people.map(({ id }) => [`INSERT INTO reminded SELECT ?, m.id FROM matches m WHERE m.kickoff > ? AND m.kickoff <= ?
    AND (EXISTS (SELECT 1 FROM national_matches WHERE match_id = m.id)
      OR EXISTS (SELECT 1 FROM league_matches x JOIN members me ON me.league_id = x.league_id WHERE x.match_id = m.id AND me.user_id = ?))
    ON CONFLICT DO NOTHING`, id, now, now + 3 * HOUR, id]));
  const devices = await db.all(`SELECT endpoint, site FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY rowid DESC) n
    FROM devices WHERE user_id IN (${people.map(() => '?')})) WHERE n <= ${DEVICES_EACH}`, ...people.map((p) => p.id));
  return sendPush(db, devices, now, get);
}
