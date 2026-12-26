// "Continue with Google" and "Continue with Facebook".
// Each one is switched on by putting its ID and secret in .env. We only ask for an ID number,
// never for the person's email or contacts.
const PROVIDERS = {
  google: {
    page: 'https://accounts.google.com/o/oauth2/v2/auth',
    scope: 'openid',
    async whoIs({ id, secret, code, back, get }) {
      const reply = await read(await get('https://oauth2.googleapis.com/token', { method: 'POST',
        body: new URLSearchParams({ client_id: id, client_secret: secret, code, redirect_uri: back, grant_type: 'authorization_code' }),
        signal: AbortSignal.timeout(10_000) }));
      // This comes straight from Google over https, so its signature needs no extra check.
      const part = reply.id_token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
      const person = JSON.parse(atob(part));
      if (person.aud !== id) throw new Error('Google answered for a different site');
      return person.sub;
    },
  },
  facebook: {
    page: 'https://www.facebook.com/dialog/oauth',
    scope: 'public_profile',
    async whoIs({ id, secret, code, back, get }) {
      const graph = async (path, values) => read(await get(`https://graph.facebook.com/${path}?${new URLSearchParams(values)}`,
        { signal: AbortSignal.timeout(10_000) }));
      const { access_token } = await graph('oauth/access_token', { client_id: id, client_secret: secret, code, redirect_uri: back });
      return (await graph('me', { fields: 'id', access_token })).id;
    },
  },
};

async function read(reply) {
  if (!reply.ok) throw new Error(`Sign-in service answered ${reply.status}`);
  return reply.json();
}

// The names of the settings in .env, for example GOOGLE_CLIENT_ID.
export const SIGN_IN_SETTINGS = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'FACEBOOK_CLIENT_ID', 'FACEBOOK_CLIENT_SECRET'];

export function createSignIn(env = {}, get = fetch) {
  const ready = {};
  for (const name of Object.keys(PROVIDERS)) {
    const id = env[`${name.toUpperCase()}_CLIENT_ID`]?.trim();
    const secret = env[`${name.toUpperCase()}_CLIENT_SECRET`]?.trim();
    if (id && secret) ready[name] = { id, secret };
  }
  return {
    names: Object.keys(ready),
    has: (name) => Object.hasOwn(ready, name),
    address: (name, back, state) => `${PROVIDERS[name].page}?${new URLSearchParams({
      client_id: ready[name].id, redirect_uri: back, response_type: 'code', scope: PROVIDERS[name].scope, state })}`,
    async whoIs(name, code, back) {
      const subject = await PROVIDERS[name].whoIs({ ...ready[name], code, back, get: (...a) => get(...a) });
      if (!subject) throw new Error('The sign-in service sent no ID');
      return String(subject);
    },
  };
}
