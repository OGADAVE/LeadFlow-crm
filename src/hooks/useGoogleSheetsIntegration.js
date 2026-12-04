import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';

export function useGoogleSheetsIntegration() {
  const { profile } = useAuth();
  const [config, setConfig] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!profile?.companyId) return;
    return onSnapshot(
      doc(db, 'companies', profile.companyId, 'integrations', 'googleSheetsConfig'),
      (snap) => { setConfig(snap.exists() ? snap.data() : null); setLoading(false); },
      () => setLoading(false)
    );
  }, [profile?.companyId]);

  return { config, loading };
}
