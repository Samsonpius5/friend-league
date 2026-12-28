// Passes every visit to the site. See ../wrangler.jsonc.
export default { fetch: (request, env) => env.SITE.fetch(request) };
