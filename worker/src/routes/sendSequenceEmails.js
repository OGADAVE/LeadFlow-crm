import { getDoc, patchDoc, addDoc, getDueSequenceEnrollments } from '../lib/firestore.js';
import { sendBrevoEmail } from '../lib/brevo.js';
import { injectTracking } from '../lib/emailTracking.js';

function personalize(text, { fullName, consultantName }) {
  return (text || '')
    .replace(/{{fullName}}/g, fullName || '')
    .replace(/{{consultantName}}/g, consultantName || 'your consultant');
}

/**
 * Scans every company for sequence enrollments due to send right now, sends
 * the current step's email via Brevo, logs it to the lead's timeline and the
 * company's notifications, then either advances to the next step or marks
 * the enrollment completed. Called from the Worker's scheduled() handler
 * (Cloudflare Cron) and also exposed as a manual-trigger HTTP route for
 * testing without waiting for the schedule.
 */
export async function runSequenceSend(env) {
  const now = new Date();
  const dueEnrollments = await getDueSequenceEnrollments(env, now);
  const results = [];

  for (const enrollment of dueEnrollments) {
    const enrollmentPath = `companies/${enrollment.companyId}/sequenceEnrollments/${enrollment.enrollmentId}`;

    try {
      const sequence = await getDoc(env, `companies/${enrollment.companyId}/sequences/${enrollment.sequenceId}`);
      if (!sequence || !sequence.active) {
        await patchDoc(env, enrollmentPath, { status: 'paused' });
        results.push({ enrollmentId: enrollment.enrollmentId, status: 'paused', reason: 'sequence inactive or deleted' });
        continue;
      }

      const currentStepDef = sequence.steps?.find((s) => s.order === enrollment.currentStep);
      if (!currentStepDef) {
        await patchDoc(env, enrollmentPath, { status: 'completed' });
        results.push({ enrollmentId: enrollment.enrollmentId, status: 'completed', reason: 'no matching step' });
        continue;
      }

      const lead = await getDoc(env, `companies/${enrollment.companyId}/leads/${enrollment.leadId}`);
      if (!lead) {
        await patchDoc(env, enrollmentPath, { status: 'completed' });
        results.push({ enrollmentId: enrollment.enrollmentId, status: 'completed', reason: 'lead no longer exists' });
        continue;
      }

      const template = await getDoc(env, `companies/${enrollment.companyId}/emailTemplates/${currentStepDef.templateId}`);
      if (!template) {
        await patchDoc(env, enrollmentPath, { status: 'paused' });
        results.push({ enrollmentId: enrollment.enrollmentId, status: 'paused', reason: 'template missing' });
        continue;
      }

      if (lead.email) {
        let consultantName = null;
        if (lead.assignedConsultantId) {
          const consultant = await getDoc(env, `companies/${enrollment.companyId}/consultants/${lead.assignedConsultantId}`);
          consultantName = consultant?.name;
        }

        await sendBrevoEmail(env, {
          to: lead.email,
          name: lead.fullName,
          subject: personalize(template.subject, { fullName: lead.fullName, consultantName }),
          html: injectTracking(
            personalize(template.htmlBody, { fullName: lead.fullName, consultantName }),
            {
              workerUrl: env.WORKER_URL,
              companyId: enrollment.companyId,
              leadId: enrollment.leadId,
              templateId: currentStepDef.templateId
            }
          )
        });

        await addDoc(env, `companies/${enrollment.companyId}/leads/${enrollment.leadId}/timeline`, {
          type: 'email_sent',
          meta: { templateId: currentStepDef.templateId, sequenceId: enrollment.sequenceId },
          createdAt: now,
          actorUserId: 'system'
        });

        await addDoc(env, `companies/${enrollment.companyId}/notifications`, {
          type: 'email_sent',
          message: `Sequence email sent to ${lead.fullName}`,
          leadId: enrollment.leadId,
          userId: lead.assignedConsultantId || null,
          read: false,
          createdAt: now
        });
      }

      const nextStepDef = sequence.steps.find((s) => s.order === enrollment.currentStep + 1);
      if (nextStepDef) {
        const nextSendAt = new Date(now.getTime() + nextStepDef.delayDays * 24 * 60 * 60 * 1000);
        await patchDoc(env, enrollmentPath, { currentStep: nextStepDef.order, nextSendAt });
        results.push({ enrollmentId: enrollment.enrollmentId, status: 'advanced', nextStep: nextStepDef.order });
      } else {
        await patchDoc(env, enrollmentPath, { status: 'completed' });
        results.push({ enrollmentId: enrollment.enrollmentId, status: 'completed' });
      }
    } catch (err) {
      results.push({ enrollmentId: enrollment.enrollmentId, status: 'error', error: err.message });
    }
  }

  return { processed: dueEnrollments.length, results };
}
