// Runs the same site on Cloudflare. server.js does this job on an ordinary computer.
import { createApp } from './app.js';
import { syncMatches } from './matches.js';
import { createSignIn } from './signin.js';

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
  fetch(request, env) {
    return createApp({ db: openD1(env.DB), useSamples: !env.FOOTBALL_DATA_KEY, signIn: createSignIn(env), siteOwner: env.SITE_OWNER })(request);
  },
  // Cloudflare calls this every few minutes (see "crons" in wrangler.jsonc).
  async scheduled(event, env) {
    if (env.FOOTBALL_DATA_KEY) await syncMatches(openD1(env.DB), env.FOOTBALL_DATA_KEY);
  },
};
