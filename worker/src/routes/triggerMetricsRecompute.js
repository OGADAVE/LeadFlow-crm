import { verifyIdToken } from '../lib/verifyIdToken.js';
import { getDoc } from '../lib/firestore.js';
import { recomputeConsultantMetrics } from './recomputeConsultantMetrics.js';

/**
 * POST /api/trigger-metrics-recompute
 * Lets an admin run the consultant metrics recompute on demand instead of
 * waiting for the hourly Cron tick.
 */
export async function handleTriggerMetricsRecompute(request, env) {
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

  const result = await recomputeConsultantMetrics(env);
  return json(result);
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}
