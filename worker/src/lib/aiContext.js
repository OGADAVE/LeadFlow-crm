const EVENT_DESCRIPTIONS = {
  lead_created: 'Lead was created',
  email_sent: 'An email was sent to them',
  email_opened: 'They opened an email',
  email_clicked: 'They clicked a link in an email',
  brochure_downloaded: 'They downloaded a brochure',
  whatsapp_clicked: 'A WhatsApp conversation was opened with them',
  status_changed: 'Their pipeline stage changed',
  inspection_booked: 'They booked a site inspection'
};

function describeEvent(event) {
  return EVENT_DESCRIPTIONS[event.type] || event.type;
}

/**
 * Shared fact-extraction used by both the email writer and the recommend-
 * next-action prompt — only ever includes fields that actually exist in
 * Firestore, never a placeholder or a guess.
 */
function buildLeadFacts({ lead, property, consultant, options }) {
  const facts = {};
  if (lead.fullName) facts.leadName = lead.fullName;
  if (lead.status) facts.pipelineStage = lead.status.replace('_', ' ');
  if (lead.budget) facts.leadBudget = `₦${lead.budget.toLocaleString()}`;
  if (lead.lastContactDate) facts.lastContactDate = new Date(lead.lastContactDate).toDateString();
  if (property?.name) facts.propertyName = property.name;
  if (property?.location) facts.propertyLocation = property.location;
  if ((!options || options?.mentionPrice) && property?.priceFrom) {
    facts.propertyPrice = `₦${property.priceFrom.toLocaleString()}${property.priceTo ? ` – ₦${property.priceTo.toLocaleString()}` : ''}`;
  }
  if (consultant?.name) facts.consultantName = consultant.name;
  return facts;
}

/**
 * Turns the company's AI Brand Voice settings (Company Settings page) into a
 * prompt section. Only ever includes fields that were actually filled in —
 * an empty brand voice produces no section at all, never a placeholder.
 */
function buildBrandVoiceSection(brandVoice) {
  if (!brandVoice) return '';
  const lines = [];
  if (brandVoice.brandName) lines.push(`Brand: ${brandVoice.brandName}`);
  if (brandVoice.targetAudience) lines.push(`Target audience: ${brandVoice.targetAudience}`);
  if (brandVoice.preferredGreeting) lines.push(`Preferred greeting style: ${brandVoice.preferredGreeting}`);
  if (brandVoice.avoidPhrases) lines.push(`Avoid: ${brandVoice.avoidPhrases}`);
  if (brandVoice.preferredCta) lines.push(`Prefer this kind of call-to-action when it fits: ${brandVoice.preferredCta}`);
  if (brandVoice.signature) lines.push(`Sign off with:\n${brandVoice.signature}`);
  return lines.length ? `COMPANY BRAND VOICE:\n${lines.join('\n')}` : '';
}

/**
 * Builds the system + user prompt for the AI email writer, using ONLY facts
 * that actually exist in the CRM. This is the production-level requirement
 * from the spec: the AI must never invent a price, date, location, or any
 * other detail — if something isn't in LEADFLOW, the prompt simply omits it
 * and instructs the model not to guess.
 */
export function buildEmailContext({ lead, property, consultant, timelineEvents, purpose, tone, cta, options, regenerateInstruction, previousDraft, brandVoice }) {
  const facts = buildLeadFacts({ lead, property, consultant, options });
  const recentActivity = (timelineEvents || []).slice(0, 5).map(describeEvent);
  const effectiveTone = brandVoice?.tone || tone;

  const systemPrompt = `You are an email-writing assistant inside LeadFlow, a CRM used by Nigerian real estate consultants.

CRITICAL RULES — these override everything else:
1. Only use facts explicitly provided in the LEAD FACTS section below. NEVER invent a price, date, location, discount, availability, or any other specific detail.
2. If a detail relevant to the email isn't provided (e.g. no price was given), do not mention it and do not make one up. If the email would clearly need it, add a bracketed note like "[confirm current price before sending]" instead of guessing.
3. Write in a warm, professional tone appropriate for a Nigerian real estate consultant — not generic corporate boilerplate, not overly casual.
4. Stay focused on the stated objective and tone below.
5. If a COMPANY BRAND VOICE section is given, follow it — it reflects how this specific company wants to sound, and takes priority over generic style choices.
6. Output ONLY the email: a single line starting with "Subject:" followed by the email body. No preamble, no explanation of what you did.`;

  const userPromptParts = [
    `LEAD FACTS:\n${JSON.stringify(facts, null, 2)}`,
    `RECENT ACTIVITY:\n${recentActivity.length ? recentActivity.join('\n') : 'No recorded activity yet.'}`,
    `OBJECTIVE: ${purpose}`,
    `TONE: ${effectiveTone}`,
    `CALL TO ACTION: ${cta}`
  ];

  const brandVoiceSection = buildBrandVoiceSection(brandVoice);
  if (brandVoiceSection) userPromptParts.push(brandVoiceSection);

  if (options?.includeWhatsappCta) {
    userPromptParts.push('Include a brief line inviting them to continue the conversation on WhatsApp.');
  }
  if (options?.useUrgency) {
    userPromptParts.push('Light urgency is acceptable ONLY if genuinely supported by the facts above — never fabricate scarcity or a deadline.');
  } else {
    userPromptParts.push('Do not use urgency, pressure, or scarcity language.');
  }
  if (options?.length) {
    userPromptParts.push(`Target length: ${options.length}.`);
  }
  if (regenerateInstruction) {
    if (previousDraft?.subject || previousDraft?.body) {
      userPromptParts.push(
        `PREVIOUS DRAFT TO REVISE:\nSubject: ${previousDraft.subject || ''}\n${previousDraft.body || ''}`
      );
    }
    userPromptParts.push(`REVISION INSTRUCTION: ${regenerateInstruction}`);
  }

  return { systemPrompt, userPrompt: userPromptParts.join('\n\n') };
}

/**
 * Parses the model's raw text output (expected format: "Subject: ...\n\n<body>")
 * into { subject, body }. Falls back gracefully if the model didn't follow
 * the format exactly, rather than throwing.
 */
export function parseEmailOutput(rawText) {
  const lines = (rawText || '').trim().split('\n');
  const subjectLineIdx = lines.findIndex((l) => /^subject:/i.test(l.trim()));

  if (subjectLineIdx === -1) {
    return { subject: '', body: rawText.trim() };
  }

  const subject = lines[subjectLineIdx].replace(/^subject:/i, '').trim();
  const body = lines.slice(subjectLineIdx + 1).join('\n').trim();
  return { subject, body };
}

/**
 * Builds the prompt for "Recommend Next Action" — the proactive assistant
 * that looks at a lead's full picture (stage, budget, property, recent
 * activity) and suggests what the consultant should do, not just drafts
 * something they already decided to send. Same grounding discipline as the
 * email writer: only real facts, asked to return strict JSON so the
 * frontend can render it as a structured card rather than free text.
 */
export function buildRecommendationContext({ lead, property, consultant, timelineEvents, brandVoice }) {
  const facts = buildLeadFacts({ lead, property, consultant });
  const recentActivity = (timelineEvents || []).slice(0, 8).map(describeEvent);

  const systemPrompt = `You are a sales-strategy assistant inside LeadFlow, a CRM used by Nigerian real estate consultants. Given a lead's current facts and recent activity, recommend ONE specific next action for the consultant to take.

CRITICAL RULES:
1. Only reason from the facts explicitly given below. Never invent a price, date, discount, or detail not provided.
2. Base the recommendation on real signals in the data (time since last contact, pipeline stage, what they've engaged with) — don't give generic advice that ignores the specifics given.
3. If a COMPANY BRAND VOICE section is given, let it shape the suggested "approach" (tone/angle) — it reflects how this specific company wants to sound.
4. Respond with ONLY a JSON object, no markdown fences, no explanation outside the JSON, matching exactly this shape:
{"action": "short imperative headline, e.g. 'Follow up today'", "reason": "1-2 sentences explaining why, grounded in the facts given", "channel": "email" or "whatsapp" or "call", "approach": "1-2 sentences on tone/angle to take — e.g. ask for feedback rather than push for payment"}`;

  const userPromptParts = [
    `LEAD FACTS:\n${JSON.stringify(facts, null, 2)}`,
    `RECENT ACTIVITY (most recent first):\n${recentActivity.length ? recentActivity.join('\n') : 'No recorded activity yet.'}`
  ];

  const brandVoiceSection = buildBrandVoiceSection(brandVoice);
  if (brandVoiceSection) userPromptParts.push(brandVoiceSection);

  return { systemPrompt, userPrompt: userPromptParts.join('\n\n') };
}

/**
 * Parses the model's JSON recommendation output. Falls back to a raw-text
 * shape if the model didn't return valid JSON, rather than throwing —
 * the frontend can still show something useful either way.
 */
export function parseRecommendationOutput(rawText) {
  const cleaned = (rawText || '').trim().replace(/^```json\s*/i, '').replace(/```$/, '').trim();
  try {
    const parsed = JSON.parse(cleaned);
    return {
      action: parsed.action || '',
      reason: parsed.reason || '',
      channel: parsed.channel || '',
      approach: parsed.approach || ''
    };
  } catch (err) {
    return { action: '', reason: '', channel: '', approach: '', raw: cleaned };
  }
}
