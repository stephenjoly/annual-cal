const escapeHtml = (text: string) => text.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
export async function sendMagicLinkEmail({ apiKey, from, to, link, fetchImpl = fetch }: {
  apiKey: string; from: string; to: string; link: string; fetchImpl?: typeof fetch;
}): Promise<void> {
  const safeLink = escapeHtml(link);
  let response: Response;
  try {
    response = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject: 'Sign in to Annual Cal',
        text: `Sign in to Annual Cal\n\nOpen this single-use link to sign in:\n${link}\n\nThis link expires in 15 minutes. If you did not request it, you can ignore this email.`,
        html: `<html><body style="font-family:Arial,sans-serif;color:#292923;background:#faf9f6;padding:32px"><main style="max-width:480px;margin:auto"><h1 style="font-size:24px;font-weight:500">Sign in to Annual Cal</h1><p>Your calendar is ready when you are.</p><p><a href="${safeLink}" style="display:inline-block;padding:12px 20px;background:#303d32;color:#fff;border-radius:4px;text-decoration:none">Sign in to Annual Cal</a></p><p>This single-use link expires in 15 minutes.</p><p>If the button does not work, open this link:<br><a href="${safeLink}">${safeLink}</a></p><p>If you did not request this email, you can ignore it.</p></main></body></html>` }),
    });
  } catch { throw new Error('Unable to reach the sign-in email service'); }
  if (!response.ok) throw new Error(`Sign-in email service rejected the request (HTTP ${response.status})`);
}
