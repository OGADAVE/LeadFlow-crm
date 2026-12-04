import { verifyIdToken } from '../lib/verifyIdToken.js';
import { getDoc } from '../lib/firestore.js';
import { runGoogleSheetsSync } from './syncGoogleSheets.js';

/** POST /api/google/sync-now — admin-only manual sync; returns the caller's own company result. */
export async function handleGoogleSheetsSyncNow(request, env) {
  let uid;
  try {
    ({ uid } = await verifyIdToken(request, env));
  } catch {
    return json({ error: 'Unauthorized' }, 401);
  }
  const profile = await getDoc(env, `userProfiles/${uid}`);
  if (!profile || profile.role !== 'admin') return json({ error: 'Only admins can trigger this.' }, 403);

  const { results } = await runGoogleSheetsSync(env);
  return json(results.find((r) => r.companyId === profile.companyId) || { status: 'skipped', reason: 'Not connected or sync not enabled.' });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}
