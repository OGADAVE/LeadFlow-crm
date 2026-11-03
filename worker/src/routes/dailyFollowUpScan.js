import { getDueFollowUps, getDoc, patchDoc, addDoc, listDocs } from '../lib/firestore.js';
import { generateAIText } from '../lib/aiProvider.js';
import { buildEmailContext, parseEmailOutput } from '../lib/aiContext.js';

/**
 * Generates an AI follow-up draft for one lead and saves it directly on the
 * lead doc (pendingFollowUpDraft) — the LeadProfile UI shows a banner when
 * this field is present, letting the consultant review/edit/send it via the
 * same AI Email Writer panel used for on-demand drafts. One AI failure here
 * never breaks the notification — the scan falls back to just notifying
 * without a draft if generation fails.
 */
async function generateFollowUpDraft(env, companyId, leadId, lead, brandVoice) {
  const [property, consultant, timelineEvents] = await Promise.all([
    lead.interestedPropertyId ? getDoc(env, `companies/${companyId}/properties/${lead.interestedPropertyId}`) : null,
    lead.assignedConsultantId ? getDoc(env, `companies/${companyId}/consultants/${lead.assignedConsultantId}`) : null,
    listDocs(env, `companies/${companyId}/leads/${leadId}`, 'timeline', {
      orderByField: 'createdAt',
      direction: 'DESCENDING',
      limitCount: 5
    })
  ]);

  const { systemPrompt, userPrompt } = buildEmailContext({
    lead,
    property,
    consultant,
    timelineEvents,
    purpose: 'Follow up — this lead has a follow-up due and has not been recently contacted',
    tone: 'Professional',
    cta: 'Reply or confirm continued interest',
    options: { length: 'Short' },
    brandVoice
  });

  const rawText = await generateAIText(env, { systemPrompt, userPrompt });
  const { subject, body } = parseEmailOutput(rawText);

  await patchDoc(env, `companies/${companyId}/leads/${leadId}`, {
    pendingFollowUpDraft: { subject, body, generatedAt: new Date() }
  });
}

/**
 * Finds every lead across every company with a follow-up due (and not
 * already closed/lost), attempts to generate an AI draft for each one, then
 * writes ONE summary notification per company — not one per lead, which
 * would spam the bell. Called from the Worker's scheduled() handler (daily)
 * and also exposed as a manual-trigger HTTP route for testing.
 *
 * Note: this calls the AI provider once per due lead with no concurrency
 * limit or batching — fine at the lead volumes this app is built for, but
 * worth revisiting (rate limits, execution time) if that ever changes.
 */
export async function runDailyFollowUpScan(env) {
  const now = new Date();
  const dueLeads = await getDueFollowUps(env, now);

  const byCompany = {};
  for (const lead of dueLeads) {
    if (!byCompany[lead.companyId]) byCompany[lead.companyId] = [];
    byCompany[lead.companyId].push(lead);
  }

  const results = [];
  for (const [companyId, leads] of Object.entries(byCompany)) {
    let draftsGenerated = 0;
    const company = await getDoc(env, `companies/${companyId}`);

    for (const lead of leads) {
      try {
        await generateFollowUpDraft(env, companyId, lead.leadId, lead, company?.aiBrandVoice);
        draftsGenerated += 1;
      } catch (err) {
        // AI generation failing for one lead shouldn't block the notification
        // below — the consultant still finds out the follow-up is due, they
        // just won't have an AI draft waiting for that particular lead.
      }
    }

    await addDoc(env, `companies/${companyId}/notifications`, {
      type: 'followup_due',
      message:
        draftsGenerated > 0
          ? `${leads.length} lead${leads.length === 1 ? ' has' : 's have'} a follow-up due — ${draftsGenerated} AI draft${draftsGenerated === 1 ? '' : 's'} ready to review`
          : `${leads.length} lead${leads.length === 1 ? ' has' : 's have'} a follow-up due`,
      leadId: null,
      read: false,
      createdAt: now
    });
    results.push({ companyId, dueCount: leads.length, draftsGenerated });
  }

  return { totalDueLeads: dueLeads.length, companiesNotified: results.length, results };
}
