import { getAllDocsCollectionGroup, patchDoc } from '../lib/firestore.js';

/**
 * Recomputes assignedLeadCount/conversionRate for every consultant across
 * every company, from the actual current lead data — replacing the fields
 * that were previously only computed client-side on every render (fine at
 * small scale, but meant the "stored" fields on the consultant doc were
 * always stale/unused). Runs on the same hourly Cron tick as the sequence
 * sender and campaign scan; also exposed as a manual-trigger route.
 *
 * Single-batch reads (getAllDocsCollectionGroup caps at 5000 docs) — see
 * that function's own doc comment for why real pagination isn't built yet.
 */
export async function recomputeConsultantMetrics(env) {
  const [consultants, leads] = await Promise.all([
    getAllDocsCollectionGroup(env, 'consultants'),
    getAllDocsCollectionGroup(env, 'leads')
  ]);

  let updated = 0;

  for (const consultant of consultants) {
    const assigned = leads.filter(
      (l) => l.companyId === consultant.companyId && l.assignedConsultantId === consultant.id
    );
    const closed = assigned.filter((l) => l.status === 'closed');
    const conversionRate = assigned.length ? Math.round((closed.length / assigned.length) * 100) : 0;

    // Skip the write entirely if nothing actually changed — avoids
    // needless Firestore writes on every single hourly tick for consultants
    // whose numbers haven't moved.
    if (consultant.assignedLeadCount === assigned.length && consultant.conversionRate === conversionRate) {
      continue;
    }

    await patchDoc(env, `companies/${consultant.companyId}/consultants/${consultant.id}`, {
      assignedLeadCount: assigned.length,
      conversionRate
    });
    updated += 1;
  }

  return { consultantsChecked: consultants.length, updated };
}
