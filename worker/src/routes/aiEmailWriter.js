import { verifyIdToken } from '../lib/verifyIdToken.js';
import { getDoc, listDocs } from '../lib/firestore.js';
import { generateAIText } from '../lib/aiProvider.js';
import { buildEmailContext, parseEmailOutput } from '../lib/aiContext.js';

/**
 * POST /api/ai/generate-email
 * Body: { leadId, purpose, tone, cta, options, regenerateInstruction? }
 *
 * Fetches the lead, its property, assigned consultant, and recent timeline
 * — all scoped to the CALLER's own company (the lead is fetched at
 * companies/{callerProfile.companyId}/leads/{leadId}, so there's no way to
 * pull another company's lead through this route even if you knew its ID).
 * Builds a grounded prompt from only the facts that actually exist, then
 * asks the configured AI provider to draft the email.
 */
export async function handleGenerateEmail(request, env) {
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

  const { leadId, purpose, tone, cta, options, regenerateInstruction, previousDraft } = await request.json();
  if (!leadId || !purpose) {
    return json({ error: 'leadId and purpose are required.' }, 400);
  }

  const companyId = callerProfile.companyId;

  const lead = await getDoc(env, `companies/${companyId}/leads/${leadId}`);
  if (!lead) {
    return json({ error: 'Lead not found.' }, 404);
  }

  const [property, consultant, timelineEvents, company] = await Promise.all([
    lead.interestedPropertyId
      ? getDoc(env, `companies/${companyId}/properties/${lead.interestedPropertyId}`)
      : Promise.resolve(null),
    lead.assignedConsultantId
      ? getDoc(env, `companies/${companyId}/consultants/${lead.assignedConsultantId}`)
      : Promise.resolve(null),
    listDocs(env, `companies/${companyId}/leads/${leadId}`, 'timeline', {
      orderByField: 'createdAt',
      direction: 'DESCENDING',
      limitCount: 5
    }),
    getDoc(env, `companies/${companyId}`)
  ]);

  const { systemPrompt, userPrompt } = buildEmailContext({
    lead,
    property,
    consultant,
    timelineEvents,
    purpose,
    tone: tone || 'professional',
    cta: cta || 'Reply to this email',
    options: options || {},
    regenerateInstruction,
    previousDraft,
    brandVoice: company?.aiBrandVoice
  });

  let rawText;
  try {
    rawText = await generateAIText(env, { systemPrompt, userPrompt });
  } catch (err) {
    return json({ error: `AI generation failed: ${err.message}` }, 502);
  }

  const { subject, body } = parseEmailOutput(rawText);
  return json({ subject, body });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}
