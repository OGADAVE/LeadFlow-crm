import { verifyIdToken } from '../lib/verifyIdToken.js';
import { getDoc, setDoc } from '../lib/firestore.js';
import { buildGoogleAuthUrl } from '../lib/googleSheets.js';

/**
 * POST /api/google/oauth-init (admin only). Creates a one-time state token
 * tied to this admin's company and returns the Google consent URL. The
 * frontend does the full-page redirect itself (this is called via fetch,
 * which needs the Authorization header a plain navigation can't carry).
 */
export async function handleGoogleOAuthInit(request, env) {
  let uid;
  try {
    ({ uid } = await verifyIdToken(request, env));
  } catch {
    return json({ error: 'Unauthorized' }, 401);
  }
  const profile = await getDoc(env, `userProfiles/${uid}`);
  if (!profile || profile.role !== 'admin') return json({ error: 'Only admins can connect integrations.' }, 403);

  const state = crypto.randomUUID();
  await setDoc(env, `oauthStates/${state}`, { companyId: profile.companyId, uid, createdAt: new Date() });
  return json({ authUrl: buildGoogleAuthUrl(env, state) });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}
