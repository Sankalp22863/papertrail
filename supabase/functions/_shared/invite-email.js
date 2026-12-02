// The invite email, shared by the send-invite function (Deno), the app's "open in email app"
// fallback, and the unit tests (Node). Plain JavaScript with no imports so all three can load it.

const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
// Names come from users: keep them short and on one line.
const clean = (s, max) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** What the invite is for, in words. */
export function inviteWhat(kind, targetName) {
  const name = clean(targetName, 80);
  if (kind === 'group') return name ? `the group “${name}”` : 'a reading group';
  if (kind === 'project') return name ? `the project “${name}”` : 'a research project';
  return 'papertrail';
}

/** Subject, HTML, and plain-text bodies for an invite. `link` must come from the configured site URL. */
export function inviteEmail({inviterName, kind, targetName, link, expiresAt}) {
  const who = clean(inviterName, 80) || 'A friend';
  const what = inviteWhat(kind, targetName);
  const until = expiresAt ? new Date(expiresAt).toUTCString().slice(0, 16) : 'in 7 days';
  const subject = clean(kind === 'friend' ? `${who} invited you to papertrail` : `${who} invited you to ${what} on papertrail`, 150);
  const lead = kind === 'friend'
    ? `${who} wants to read papers with you on papertrail, a shared research reading library.`
    : `${who} invited you to ${what} on papertrail, a shared research reading library.`;
  const text = `${lead}\n\nAccept the invite: ${link}\n\nSign in with the Google account for this email address. The link works once and expires ${until}.\nIf you weren't expecting this, you can ignore this email.`;
  const html = `<!doctype html><html><body style="margin:0;background:#0a0c0b;font-family:ui-monospace,Menlo,Consolas,monospace;color:#f3f6f4">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0a0c0b;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;background:#0f1211;border:1px solid #222826;padding:28px">
<tr><td style="font-size:18px;font-weight:700;color:#7ee787;padding-bottom:18px">~/ papertrail</td></tr>
<tr><td style="font-size:15px;line-height:1.6;padding-bottom:22px">${escapeHtml(lead)}</td></tr>
<tr><td style="padding-bottom:22px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#7ee787;color:#0a0c0b;text-decoration:none;font-weight:700;padding:11px 18px;border-radius:2px">Accept invite</a></td></tr>
<tr><td style="font-size:12px;line-height:1.6;color:#a7b1ac">Sign in with the Google account for this email address. The link works once and expires ${escapeHtml(until)}.<br>If the button doesn't work, open: <span style="color:#79c0ff;word-break:break-all">${escapeHtml(link)}</span><br><br>If you weren't expecting this, you can ignore this email.</td></tr>
</table></td></tr></table></body></html>`;
  return {subject, html, text};
}
