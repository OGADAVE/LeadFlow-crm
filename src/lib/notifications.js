import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';

/**
 * Writes a notification for the company. Currently written directly by the
 * client (no Cloud Functions) — same tradeoff as the lead timeline.
 *
 * userId targets a specific person (typically the lead's assigned
 * consultant) — admins always see every notification regardless of this
 * field (filtered client-side in TopNav.jsx), so this only narrows things
 * for non-admins. Pass null (the default) for company-wide events that
 * matter to everyone — new leads, campaigns, imports, the daily scan.
 */
export async function createNotification(companyId, { type, message, leadId, userId }) {
  await addDoc(collection(db, 'companies', companyId, 'notifications'), {
    type,
    message,
    leadId: leadId || null,
    userId: userId || null,
    read: false,
    createdAt: serverTimestamp()
  });
}

