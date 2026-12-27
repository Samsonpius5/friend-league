// Sends emails through Brevo (https://www.brevo.com). It is off until BREVO_API_KEY and EMAIL_FROM are in .env.
// To use another email company, change only this file.
export const EMAIL_SETTINGS = ['BREVO_API_KEY', 'EMAIL_FROM'];

const plain = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function createMail(env = {}, get = fetch) {
  const key = env.BREVO_API_KEY?.trim(), from = env.EMAIL_FROM?.trim();
  if (!key || !from) return null;
  // lines: the paragraphs. code: shown large in the middle, when there is one.
  return async ({ to, subject, lines, code }) => {
    const [first, ...rest] = lines;
    const reply = await get('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: 'Friend League', email: from }, to: [{ email: to }], subject,
        textContent: [first, code, ...rest].filter(Boolean).join('\n\n'),
        htmlContent: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#0a1433;max-width:480px">
          <p><strong>Friend League</strong></p><p>${plain(first)}</p>
          ${code ? `<p style="font-size:34px;font-weight:bold;letter-spacing:6px">${plain(code)}</p>` : ''}
          ${rest.map((line) => `<p>${plain(line)}</p>`).join('')}</div>`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!reply.ok) throw new Error(`The email service answered ${reply.status}`);
  };
}
