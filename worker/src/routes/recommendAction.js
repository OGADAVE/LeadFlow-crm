import { verifyIdToken } from '../lib/verifyIdToken.js';
import { getDoc, listDocs } from '../lib/firestore.js';
import { generateAIText } from '../lib/aiProvider.js';
import { buildRecommendationContext, parseRecommendationOutput } from '../lib/aiContext.js';

/**
 * POST /api/ai/recommend-action
 * Body: { leadId }
 *
 * The proactive half of the AI Sales Assistant vision — not "write me an
 * email" but "what should I do about this lead, and why." Same
 * company-scoping and grounding discipline as the email writer: the lead is
 * fetched at companies/{callerProfile.companyId}/leads/{leadId}, so there's
 * no way to target another company's lead through this route.
 */
export async function handleRecommendAction(request, env) {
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

  const { leadId } = await request.json();
  if (!leadId) {
    return json({ error: 'leadId is required.' }, 400);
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
      limitCount: 8
    }),
    getDoc(env, `companies/${companyId}`)
  ]);

  const { systemPrompt, userPrompt } = buildRecommendationContext({
    lead,
    property,
    consultant,
    timelineEvents,
    brandVoice: company?.aiBrandVoice
  });

  let rawText;
  try {
    rawText = await generateAIText(env, { systemPrompt, userPrompt });
  } catch (err) {
    return json({ error: `AI generation failed: ${err.message}` }, 502);
  }

  const recommendation = parseRecommendationOutput(rawText);
  return json(recommendation);
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}
