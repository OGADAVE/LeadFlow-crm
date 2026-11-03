import { getDoc, patchDoc, addDoc, queryDocs, getDueCampaigns } from '../lib/firestore.js';
import { sendBrevoEmail } from '../lib/brevo.js';
import { injectTracking } from '../lib/emailTracking.js';

function personalize(text, { fullName, consultantName, propertyName }) {
  return (text || '')
    .replace(/{{fullName}}/g, fullName || '')
    .replace(/{{consultantName}}/g, consultantName || 'your consultant')
    .replace(/{{propertyName}}/g, propertyName || 'this property');
}

/**
 * Resolves a campaign's audience filter into the actual matching leads, then
 * sends the campaign's template to each one with the same tracking a
 * sequence email gets. Used by both the immediate "Send now" HTTP route and
 * the scheduled Cron scan for campaigns booked for a future time.
 */
export async function runCampaignSend(env, companyId, campaignId) {
  const campaignPath = `companies/${companyId}/campaigns/${campaignId}`;
  const campaign = await getDoc(env, campaignPath);
  if (!campaign) {
    throw new Error('Campaign not found.');
  }

  const template = await getDoc(env, `companies/${companyId}/emailTemplates/${campaign.templateId}`);
  if (!template) {
    await patchDoc(env, campaignPath, { status: 'failed' });
    throw new Error('Campaign template no longer exists.');
  }

  let property = null;
  if (campaign.propertyId) {
    property = await getDoc(env, `companies/${companyId}/properties/${campaign.propertyId}`);
  }

  const filters = [];
  if (campaign.audienceSource && campaign.audienceSource !== 'all') {
    filters.push({ field: 'source', value: campaign.audienceSource });
  }
  if (campaign.audienceStatus && campaign.audienceStatus !== 'all') {
    filters.push({ field: 'status', value: campaign.audienceStatus });
  }
  if (campaign.audiencePropertyId) {
    filters.push({ field: 'interestedPropertyId', value: campaign.audiencePropertyId });
  }

  const leads = await queryDocs(env, `companies/${companyId}`, 'leads', { filters });
  const now = new Date();
  let sentCount = 0;

  for (const lead of leads) {
    if (!lead.email) continue;

    let consultantName = null;
    if (lead.assignedConsultantId) {
      const consultant = await getDoc(env, `companies/${companyId}/consultants/${lead.assignedConsultantId}`);
      consultantName = consultant?.name;
    }

    const personalizeArgs = { fullName: lead.fullName, consultantName, propertyName: property?.name };

    try {
      await sendBrevoEmail(env, {
        to: lead.email,
        name: lead.fullName,
        subject: personalize(template.subject, personalizeArgs),
        html: injectTracking(personalize(template.htmlBody, personalizeArgs), {
          workerUrl: env.WORKER_URL,
          companyId,
          leadId: lead.id,
          templateId: campaign.templateId,
          campaignId
        })
      });

      await addDoc(env, `companies/${companyId}/leads/${lead.id}/timeline`, {
        type: 'email_sent',
        meta: { templateId: campaign.templateId, campaignId },
        createdAt: now,
        actorUserId: 'system'
      });

      sentCount += 1;
    } catch (err) {
      // One lead failing to send shouldn't abort the whole campaign —
      // move on, the final counts will just reflect the shortfall.
    }
  }

  await patchDoc(env, campaignPath, {
    status: 'sent',
    sentAt: now,
    recipientCount: leads.length,
    sentCount
  });

  await addDoc(env, `companies/${companyId}/notifications`, {
    type: 'campaign_sent',
    message: `Campaign "${campaign.name}" sent to ${sentCount} of ${leads.length} matching leads`,
    leadId: null,
    read: false,
    createdAt: now
  });

  return { recipientCount: leads.length, sentCount };
}

/**
 * Scans every company for campaigns scheduled to send that are now due,
 * and sends each one. Called from the Worker's scheduled() handler.
 */
export async function runDueCampaigns(env) {
  const now = new Date();
  const due = await getDueCampaigns(env, now);
  const results = [];

  for (const campaign of due) {
    try {
      const result = await runCampaignSend(env, campaign.companyId, campaign.campaignId);
      results.push({ campaignId: campaign.campaignId, status: 'sent', ...result });
    } catch (err) {
      results.push({ campaignId: campaign.campaignId, status: 'error', error: err.message });
    }
  }

  return { processed: due.length, results };
}
