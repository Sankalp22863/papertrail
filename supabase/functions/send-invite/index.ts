// Supabase Edge Function: emails an invite created by public.create_invite (see supabase/groups.sql).
// Set up: see README ("Email invites"). Needs the RESEND_API_KEY secret; SITE_URL and INVITE_FROM are optional.
import {createClient} from 'npm:@supabase/supabase-js@2';
import {inviteEmail} from '../_shared/invite-email.js';

const cors = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS'};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers: {...cors, 'Content-Type': 'application/json'}});

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', {headers: cors});
  if (req.method !== 'POST') return reply({error: 'Use POST.'}, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL')!, anon = Deno.env.get('SUPABASE_ANON_KEY')!, service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const resendKey = Deno.env.get('RESEND_API_KEY');
    // The link always points at our own site, never at anything the browser sends.
    const site = (Deno.env.get('SITE_URL') || 'https://papertrail.blog').replace(/\/+$/, '');
    const from = Deno.env.get('INVITE_FROM') || 'papertrail <pleasejoin@papertrail.blog>';
    if (!resendKey) return reply({error: 'Email sending is not set up yet.'}, 503);

    const asCaller = createClient(url, anon, {global: {headers: {Authorization: req.headers.get('Authorization') || ''}}});
    const {data: {user}} = await asCaller.auth.getUser();
    if (!user) return reply({error: 'Sign in first.'}, 401);
    const {invite_id} = await req.json().catch(() => ({}));
    if (typeof invite_id !== 'string') return reply({error: 'Missing invite.'}, 400);

    // Re-read the invite with full rights and check it belongs to the caller and is still live.
    const db = createClient(url, service);
    const {data: invite} = await db.from('invites').select('id,token,email,kind,target_name,expires_at,emailed_at,accepted_at,cancelled_at')
      .eq('id', invite_id).eq('inviter', user.id).maybeSingle();
    if (!invite || invite.accepted_at || invite.cancelled_at || new Date(invite.expires_at) < new Date()) return reply({error: 'This invite is no longer active.'}, 400);
    if (invite.emailed_at && Date.now() - new Date(invite.emailed_at).getTime() < 10 * 60 * 1000) return reply({error: 'This invite was emailed a few minutes ago.'}, 429);

    const {data: profile} = await db.from('profiles').select('display_name,handle').eq('id', user.id).maybeSingle();
    const inviterName = profile?.display_name || (profile?.handle ? `@${profile.handle}` : '') || 'A papertrail reader';
    const mail = inviteEmail({inviterName, kind: invite.kind, targetName: invite.target_name, link: `${site}/?invite=${invite.token}`, expiresAt: invite.expires_at});

    const sent = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json'},
      body: JSON.stringify({from, to: [invite.email], subject: mail.subject, html: mail.html, text: mail.text}),
    });
    if (!sent.ok) return reply({error: `The email service did not accept the message (${sent.status}).`}, 502);
    await db.from('invites').update({emailed_at: new Date().toISOString()}).eq('id', invite.id);
    return reply({sent: true});
  } catch {
    return reply({error: 'Could not send the email.'}, 500);
  }
});
