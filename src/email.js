// Sends emails through Brevo (https://www.brevo.com). It is off until BREVO_API_KEY and EMAIL_FROM are in .env.
// To use another email company, change only this file.
export const EMAIL_SETTINGS = ['BREVO_API_KEY', 'EMAIL_FROM'];

const plain = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function createMail(env = {}, get = fetch) {
  const key = env.BREVO_API_KEY?.trim(), from = env.EMAIL_FROM?.trim();
  if (!key || !from) return null;
  // lines: the paragraphs. code: shown large in the middle, when there is one. button: a link. stop: the link that ends these emails.
  return async ({ to, subject, lines, code, button, stop }) => {
    const [first, ...rest] = lines;
    const reply = await get('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: 'Comeboard', email: from }, to: [{ email: to }], subject,
        ...(stop && { headers: { 'List-Unsubscribe': `<${stop}>` } }),
        textContent: [first, code, ...rest, button && `${button.text}: ${button.url}`, stop && `Stop these emails: ${stop}`].filter(Boolean).join('\n\n'),
        htmlContent: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#00056f;max-width:480px">
          <p><strong>Comeboard</strong></p><p>${plain(first)}</p>
          ${code ? `<p style="font-size:34px;font-weight:bold;letter-spacing:6px">${plain(code)}</p>` : ''}
          ${rest.map((line) => `<p>${plain(line)}</p>`).join('')}
          ${button ? `<p><a href="${plain(button.url)}" style="display:inline-block;padding:14px 24px;border-radius:14px;background:#ffdc05;color:#00056f;font-weight:bold;text-decoration:none">${plain(button.text)}</a></p>` : ''}
          ${stop ? `<p style="font-size:13px;color:#53608a">You get this because you added your email on Comeboard. <a href="${plain(stop)}" style="color:#53608a">Stop these emails</a></p>` : ''}</div>`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!reply.ok) throw new Error(`The email service answered ${reply.status}`);
  };
}
