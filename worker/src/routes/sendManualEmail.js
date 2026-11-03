import { verifyIdToken } from '../lib/verifyIdToken.js';
import { getDoc, addDoc } from '../lib/firestore.js';
import { sendBrevoEmail } from '../lib/brevo.js';
import { injectTracking } from '../lib/emailTracking.js';

/**
 * POST /api/send-manual-email
 * Body: { leadId, subject, body }
 *
 * For one-off emails a consultant writes or AI-drafts and reviews before
 * sending — distinct from the automated sequence engine. Same tracking
 * (open pixel + click rewriting) and same timeline/notification logging,
 * so a manually sent email shows up identically to a sequence email in the
 * lead's history and in Analytics.
 */
export async function handleSendManualEmail(request, env) {
  let callerUid;
  try {
    ({ uid: callerUid } = await verifyIdToken(request, env));
  } catch (err) {
    return json({ error: 'Unauthorized' }, 401);
  }

  const callerProfile = await getDoc(env, `userProfiles/${callerUid}`);
  if (!callerProfile) {
    return json({ error: 'No workspace found for this account.' }, 403);
  }

  const { leadId, subject, body } = await request.json();
  if (!leadId || !subject || !body) {
    return json({ error: 'leadId, subject, and body are required.' }, 400);
  }

  const companyId = callerProfile.companyId;
  const lead = await getDoc(env, `companies/${companyId}/leads/${leadId}`);
  if (!lead) {
    return json({ error: 'Lead not found.' }, 404);
  }
  if (!lead.email) {
    return json({ error: 'This lead has no email address on file.' }, 400);
  }

  const now = new Date();
  const html = body.replace(/\n/g, '<br/>');

  try {
    await sendBrevoEmail(env, {
      to: lead.email,
      name: lead.fullName,
      subject,
      html: injectTracking(html, { workerUrl: env.WORKER_URL, companyId, leadId })
    });
  } catch (err) {
    return json({ error: `Send failed: ${err.message}` }, 502);
  }

  await addDoc(env, `companies/${companyId}/leads/${leadId}/timeline`, {
    type: 'email_sent',
    meta: { manual: true },
    createdAt: now,
    actorUserId: callerUid
  });

  await addDoc(env, `companies/${companyId}/notifications`, {
    type: 'email_sent',
    message: `Email sent to ${lead.fullName}`,
    leadId,
    userId: lead.assignedConsultantId || null,
    read: false,
    createdAt: now
  });

  return json({ success: true });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}
