// Sends emails through Brevo (https://www.brevo.com). It is off until BREVO_API_KEY and EMAIL_FROM are in .env.
// To use another email company, change only this file.
export const EMAIL_SETTINGS = ['BREVO_API_KEY', 'EMAIL_FROM'];

const plain = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function createMail(env = {}, get = fetch) {
  const key = env.BREVO_API_KEY?.trim(), from = env.EMAIL_FROM?.trim();
  if (!key || !from) return null;
  // lines: the paragraphs. code: shown large after the first one, when there is one. facts: short lines in a box, for what must be clear.
  // button: a link. stop: the link that ends these emails. host: Ozibaba is speaking, so he signs it. Codes and warnings come from Comeboard itself.
  return async ({ to, subject, lines, code, facts = [], button, stop, host }) => {
    const [first, ...rest] = lines;
    const reply = await get('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: host ? 'Ozibaba from Comeboard' : 'Comeboard', email: from }, to: [{ email: to }], subject,
        ...(stop && { headers: { 'List-Unsubscribe': `<${stop}>` } }),
        textContent: [first, code, facts.join('\n'), ...rest, button && `${button.text}: ${button.url}`, host && 'If e sure for you, come board!\nOzibaba', stop && `Stop these emails: ${stop}`].filter(Boolean).join('\n\n'),
        htmlContent: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#00056f;max-width:480px">
          <p style="margin:0 0 20px;padding:14px 20px;border-radius:14px;background:#00056f;color:#ffffff;font-size:22px;font-weight:bold;font-style:italic">COME<span style="color:#ffdc05">BOARD</span></p><p>${plain(first)}</p>
          ${code ? `<p style="font-size:34px;font-weight:bold;letter-spacing:6px">${plain(code)}</p>` : ''}
          ${facts.length ? `<p style="padding:14px 18px;border-radius:14px;background:#e6ebff;line-height:1.7">${facts.map((fact) => `<strong>${plain(fact)}</strong>`).join('<br>')}</p>` : ''}
          ${rest.map((line) => `<p>${plain(line)}</p>`).join('')}
          ${button ? `<p><a href="${plain(button.url)}" style="display:inline-block;padding:14px 24px;border-radius:14px;background:#ffdc05;color:#00056f;font-weight:bold;text-decoration:none">${plain(button.text)}</a></p>` : ''}
          ${host ? '<p><strong><em>If e sure for you, come board!</em></strong><br>Ozibaba</p>' : ''}
          ${stop ? `<p style="font-size:13px;color:#53608a">You get this because you added your email on Comeboard. <a href="${plain(stop)}" style="color:#53608a">Stop these emails</a></p>` : ''}</div>`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!reply.ok) throw new Error(`The email service answered ${reply.status}`);
  };
}
