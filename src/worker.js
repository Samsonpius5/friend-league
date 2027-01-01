// Runs the same site on Cloudflare. server.js does this job on an ordinary computer.
import { createApp } from './app.js';
import { createSignIn } from './signin.js';
import { createMail } from './email.js';
import { tick } from './tick.js';

// Same four functions as src/db.js, using Cloudflare's SQLite database (D1).
function openD1(d1) {
  const prepare = ([sql, ...values]) => d1.prepare(sql).bind(...values);
  const result = (r) => ({ id: r.meta.last_row_id, changes: r.meta.changes });
  return {
    all: async (...query) => (await prepare(query).all()).results,
    get: async (...query) => (await prepare(query).first()) ?? undefined,
    run: async (...query) => result(await prepare(query).run()),
    batch: async (list) => (list.length ? (await d1.batch(list.map(prepare))).map(result) : []),
  };
}

export default {
  fetch(request, env, context) {
    // Old links keep working: the browser carries what comes after the # (such as an invite code) to the new address.
    // Only the front page moves. Phones with reminders from the old address still ask it for their news.
    const url = new URL(request.url);
    if (url.pathname === '/') {
      return env.ADDRESS && url.origin !== env.ADDRESS
        ? new Response(null, { status: 302, headers: { location: env.ADDRESS + '/' + (/^\?from=[a-z]{1,20}$/.exec(url.search)?.[0] ?? ''), 'cache-control': 'no-store' } }) : env.ASSETS.fetch(request);
    }
    return createApp({ db: openD1(env.DB), useSamples: !env.FOOTBALL_DATA_KEY, signIn: createSignIn(env), siteOwner: env.SITE_OWNER, support: env.SUPPORT_CONTACT,
      mail: createMail(env), background: (work) => context.waitUntil(work) })(request);
  },
  // Cloudflare calls this every minute (see "crons" in wrangler.jsonc).
  async scheduled(event, env) {
    await tick(openD1(env.DB), env.FOOTBALL_DATA_KEY, Math.floor(event.scheduledTime / 60_000), Date.now(), fetch, { mail: createMail(env), address: env.ADDRESS });
  },
};
