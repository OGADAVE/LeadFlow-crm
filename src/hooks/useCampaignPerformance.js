import { useEffect, useState } from 'react';
import { collectionGroup, onSnapshot, orderBy, query, limit } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';

/**
 * Same collectionGroup/1000-event-window approach as useEmailPerformance,
 * but grouped by meta.campaignId instead of summed overall. Only events
 * sent through Campaign Manager carry a campaignId in their meta — regular
 * sequence emails and manual sends don't, so they're naturally excluded
 * here without any extra filtering.
 */
export function useCampaignPerformance() {
  const { profile } = useAuth();
  const [byCampaign, setByCampaign] = useState({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!profile?.companyId) return;
    const q = query(collectionGroup(db, 'timeline'), orderBy('createdAt', 'desc'), limit(1000));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const next = {};
        snap.docs.forEach((d) => {
          const data = d.data();
          const campaignId = data.meta?.campaignId;
          if (!campaignId) return;
          if (!next[campaignId]) next[campaignId] = { sent: 0, opened: 0, clicked: 0 };
          if (data.type === 'email_sent') next[campaignId].sent += 1;
          if (data.type === 'email_opened') next[campaignId].opened += 1;
          if (data.type === 'email_clicked') next[campaignId].clicked += 1;
        });
        setByCampaign(next);
        setLoading(false);
      },
      () => setLoading(false)
    );
    return unsubscribe;
  }, [profile?.companyId]);

  return { byCampaign, loading };
}
