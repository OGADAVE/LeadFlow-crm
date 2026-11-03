import { verifyIdToken } from '../lib/verifyIdToken.js';
import { getDoc } from '../lib/firestore.js';
import { runCampaignSend } from './sendCampaign.js';

/**
 * POST /api/send-campaign-now
 * Body: { campaignId }
 * Admin-only. Sends a campaign immediately, regardless of any scheduledAt
 * it might have — used for the "Send now" button on a draft or scheduled
 * campaign.
 */
export async function handleSendCampaignNow(request, env) {
  let callerUid;
  try {
    ({ uid: callerUid } = await verifyIdToken(request, env));
  } catch (err) {
    return json({ error: 'Unauthorized' }, 401);
  }

  const callerProfile = await getDoc(env, `userProfiles/${callerUid}`);
  if (!callerProfile || callerProfile.role !== 'admin') {
    return json({ error: 'Only admins can send campaigns.' }, 403);
  }

  const { campaignId } = await request.json();
  if (!campaignId) {
    return json({ error: 'campaignId is required.' }, 400);
  }

  try {
    const result = await runCampaignSend(env, callerProfile.companyId, campaignId);
    return json({ success: true, ...result });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}
