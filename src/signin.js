// "Continue with Google", "Continue with Facebook" and "Continue with Apple".
// Each one is switched on by putting its settings in .env. We ask for an ID number and the email, nothing else.
// whoIs answers { subject, email, sure }. email is only given when that company has checked it.
// sure: the company runs that mailbox itself, so the email alone proves who owns an account here.
const PROVIDERS = {
  google: {
    page: 'https://accounts.google.com/o/oauth2/v2/auth',
    scope: 'openid email',
    async whoIs({ id, secret, code, back, get }) {
      const person = await tokenOwner('https://oauth2.googleapis.com/token', { id, secret, code, back, get });
      const email = isTrue(person.email_verified) ? person.email : null;
      return { subject: person.sub, email, sure: !!email && (!!person.hd || /@gmail\.com$/i.test(email)) };
    },
  },
  facebook: {
    page: 'https://www.facebook.com/dialog/oauth',
    scope: 'public_profile',
    async whoIs({ id, secret, code, back, get }) {
      const graph = async (path, values) => read(await get(`https://graph.facebook.com/${path}?${new URLSearchParams(values)}`,
        { signal: AbortSignal.timeout(10_000) }));
      const { access_token } = await graph('oauth/access_token', { client_id: id, client_secret: secret, code, redirect_uri: back });
      // Facebook doesn't promise that an email was checked, so we ask for it ourselves and send a code.
      return { subject: (await graph('me', { fields: 'id', access_token })).id, email: null, sure: false };
    },
  },
  apple: {
    page: 'https://appleid.apple.com/auth/authorize',
    scope: 'email',
    extra: { response_mode: 'form_post' }, // Apple insists on this when it is asked for the email
    async whoIs({ id, secret, code, back, get }) {
      const person = await tokenOwner('https://appleid.apple.com/auth/token', { id, secret: await appleSecret(id, secret), code, back, get });
      const email = isTrue(person.email_verified) ? person.email : null;
      return { subject: person.sub, email, sure: /@(icloud|me|mac|privaterelay\.appleid)\.com$/i.test(email ?? '') };
    },
  },
};
const isTrue = (value) => value === true || value === 'true';

async function read(reply) {
  if (!reply.ok) throw new Error(`Sign-in service answered ${reply.status}`);
  return reply.json();
}
const fromBase64 = (text) => atob(text.replaceAll('-', '+').replaceAll('_', '/'));

// Swaps the one-time code for the person's details.
async function tokenOwner(address, { id, secret, code, back, get }) {
  const reply = await read(await get(address, { method: 'POST',
    body: new URLSearchParams({ client_id: id, client_secret: secret, code, redirect_uri: back, grant_type: 'authorization_code' }),
    signal: AbortSignal.timeout(10_000) }));
  // This comes straight from the company over https, so its signature needs no extra check.
  const person = JSON.parse(fromBase64(reply.id_token.split('.')[1]));
  if (person.aud !== id) throw new Error('The sign-in service answered for a different site');
  return person;
}

// Apple has no fixed secret. Each time we sign a short note with the private key from the Apple Developer page.
async function appleSecret(id, { team, keyId, key }) {
  const base64url = (value) => btoa(value).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  const now = Math.floor(Date.now() / 1000);
  const note = [{ alg: 'ES256', kid: keyId }, { iss: team, iat: now, exp: now + 300, aud: 'https://appleid.apple.com', sub: id }]
    .map((part) => base64url(JSON.stringify(part))).join('.');
  const bytes = Uint8Array.from(atob(key.replace(/-----[^-]+-----|\\n|\s/g, '')), (c) => c.charCodeAt(0));
  const signer = await crypto.subtle.importKey('pkcs8', bytes, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signer, new TextEncoder().encode(note));
  return `${note}.${base64url(String.fromCharCode(...new Uint8Array(signature)))}`;
}

// The names of the settings in .env.
export const SIGN_IN_SETTINGS = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'FACEBOOK_CLIENT_ID', 'FACEBOOK_CLIENT_SECRET',
  'APPLE_CLIENT_ID', 'APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY'];

export function createSignIn(env = {}, get = fetch) {
  const value = (name) => env[name]?.trim();
  const ready = {};
  for (const name of ['google', 'facebook']) {
    const id = value(`${name.toUpperCase()}_CLIENT_ID`), secret = value(`${name.toUpperCase()}_CLIENT_SECRET`);
    if (id && secret) ready[name] = { id, secret };
  }
  const [id, team, keyId, key] = ['CLIENT_ID', 'TEAM_ID', 'KEY_ID', 'PRIVATE_KEY'].map((x) => value('APPLE_' + x));
  if (id && team && keyId && key) ready.apple = { id, secret: { team, keyId, key } };
  return {
    names: Object.keys(ready),
    has: (name) => Object.hasOwn(ready, name),
    address: (name, back, state) => `${PROVIDERS[name].page}?${new URLSearchParams({
      client_id: ready[name].id, redirect_uri: back, response_type: 'code', scope: PROVIDERS[name].scope, state, ...PROVIDERS[name].extra })}`,
    async whoIs(name, code, back) {
      const person = await PROVIDERS[name].whoIs({ ...ready[name], code, back, get: (...a) => get(...a) });
      if (!person.subject) throw new Error('The sign-in service sent no ID');
      return { ...person, subject: String(person.subject), email: person.email?.trim().toLowerCase() || null };
    },
  };
}
