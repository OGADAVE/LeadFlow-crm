import { useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import Topbar from '../layout/Topbar';
import { useConsultants } from '../../hooks/useConsultants';
import { useLeads } from '../../hooks/useLeads';
import { useAuth } from '../../context/AuthContext';
import { callWorker } from '../../lib/api';

export default function ConsultantList() {
  const { consultants, loading } = useConsultants();
  const { leads } = useLeads();
  const { profile } = useAuth();
  const [recomputing, setRecomputing] = useState(false);
  const [recomputeResult, setRecomputeResult] = useState(null);
  const isAdmin = profile?.role === 'admin';

  const withMetrics = useMemo(() => {
    return consultants.map((c) => {
      const assigned = leads.filter((l) => l.assignedConsultantId === c.id);
      const closed = assigned.filter((l) => l.status === 'closed');
      const conversionRate = assigned.length ? Math.round((closed.length / assigned.length) * 100) : 0;
      return { ...c, assignedCount: assigned.length, conversionRate };
    });
  }, [consultants, leads]);

  async function handleRecompute() {
    setRecomputing(true);
    setRecomputeResult(null);
    try {
      const result = await callWorker('/api/trigger-metrics-recompute', {});
      setRecomputeResult({ ok: true, updated: result.updated });
    } catch (err) {
      setRecomputeResult({ ok: false, message: err.message });
    } finally {
      setRecomputing(false);
    }
  }

  return (
    <div>
      <Topbar title="Consultants" subtitle={`${consultants.length} on the team`} />
      <div className="p-4 sm:p-8">
        {isAdmin && (
          <div className="mb-6 flex items-center gap-3 flex-wrap">
            <button
              onClick={handleRecompute}
              disabled={recomputing}
              className="flex items-center gap-1.5 text-sm border border-border text-subtle rounded-lg px-4 py-2 hover:bg-raised hover:text-ink transition-colors disabled:opacity-50"
            >
              <RefreshCw size={14} />
              {recomputing ? 'Recomputing…' : 'Recompute stored metrics now'}
            </button>
            {recomputeResult && (
              <span className={`text-xs ${recomputeResult.ok ? 'text-success' : 'text-danger'}`}>
                {recomputeResult.ok
                  ? `${recomputeResult.updated} consultant record(s) updated.`
                  : `Failed: ${recomputeResult.message}`}
              </span>
            )}
          </div>
        )}
        <p className="text-xs text-subtle mb-4">
          The numbers below are computed live from your leads on every page load — always
          accurate. The stored values on each consultant's own record refresh hourly (or
          on demand above), for other parts of the system that read them without pulling
          every lead.
        </p>
        {loading ? (
          <p className="text-subtle text-sm">Loading roster…</p>
        ) : withMetrics.length === 0 ? (
          <div className="border border-border bg-card rounded-xl p-8 text-center">
            <p className="text-ink text-lg font-semibold">No consultants yet</p>
            <p className="text-subtle text-sm mt-1">Invite a consultant from the Invite Team screen to see them here.</p>
          </div>
        ) : (
          <div className="border border-border rounded-xl overflow-x-auto bg-card">
            <div className="min-w-[480px]">
              <div className="text-xs text-subtle uppercase tracking-wide grid grid-cols-12 gap-4 px-4 py-3 border-b border-border">
                <span className="col-span-5">Name</span>
                <span className="col-span-3">Assigned Leads</span>
                <span className="col-span-4">Conversion Rate</span>
              </div>
              {withMetrics.map((c) => (
                <div
                  key={c.id}
                  className="grid grid-cols-12 gap-4 px-4 py-3 items-center border-b border-border/60 last:border-b-0"
                >
                  <span className="col-span-5 text-sm text-ink flex items-center gap-3 truncate">
                    <span className="w-7 h-7 rounded-full bg-brand-gradient flex items-center justify-center text-xs font-semibold text-white shrink-0">
                      {c.name?.[0]?.toUpperCase() || '?'}
                    </span>
                    <span className="truncate">{c.name}</span>
                  </span>
                  <span className="col-span-3 text-sm text-ink">{c.assignedCount}</span>
                  <span className="col-span-4 text-sm text-brand-light font-medium">{c.conversionRate}%</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
