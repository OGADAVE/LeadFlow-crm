import { verifyIdToken } from '../lib/verifyIdToken.js';
import { getDoc } from '../lib/firestore.js';
import { runDueCampaigns } from './sendCampaign.js';

/**
 * POST /api/trigger-due-campaigns
 * Lets an admin run the scheduled-campaigns scan on demand instead of
 * waiting for the hourly Cloudflare Cron Trigger — same logic, just now.
 */
export async function handleTriggerDueCampaigns(request, env) {
  let callerUid;
  try {
    ({ uid: callerUid } = await verifyIdToken(request, env));
  } catch (err) {
    return json({ error: 'Unauthorized' }, 401);
  }

  const callerProfile = await getDoc(env, `userProfiles/${callerUid}`);
  if (!callerProfile || callerProfile.role !== 'admin') {
    return json({ error: 'Only admins can trigger this.' }, 403);
  }

  const result = await runDueCampaigns(env);
  return json(result);
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}
