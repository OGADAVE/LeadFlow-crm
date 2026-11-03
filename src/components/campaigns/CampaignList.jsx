import { useState } from 'react';
import { deleteDoc, doc } from 'firebase/firestore';
import { Trash2, Send, Clock } from 'lucide-react';
import Topbar from '../layout/Topbar';
import CampaignForm from './CampaignForm';
import { useCampaigns } from '../../hooks/useCampaigns';
import { useEmailTemplates } from '../../hooks/useEmailTemplates';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../lib/firebase';
import { callWorker } from '../../lib/api';

const STATUS_STYLES = {
  draft: 'bg-raised text-subtle',
  scheduled: 'bg-warning/15 text-warning',
  sent: 'bg-success/15 text-success',
  failed: 'bg-danger/15 text-danger'
};

export default function CampaignList() {
  const { campaigns, loading } = useCampaigns();
  const { templates } = useEmailTemplates();
  const { profile } = useAuth();
  const [showForm, setShowForm] = useState(false);
  const [sendingId, setSendingId] = useState(null);
  const [checkingScheduled, setCheckingScheduled] = useState(false);
  const [checkResult, setCheckResult] = useState(null);
  const isAdmin = profile?.role === 'admin';

  function templateName(templateId) {
    return templates.find((t) => t.id === templateId)?.name || 'Unknown template';
  }

  async function handleSendNow(campaignId) {
    if (!confirm('Send this campaign now? This will email every matching lead immediately.')) return;
    setSendingId(campaignId);
    try {
      await callWorker('/api/send-campaign-now', { campaignId });
    } catch (err) {
      alert(err.message || 'Send failed.');
    } finally {
      setSendingId(null);
    }
  }

  async function handleDelete(campaignId) {
    if (!confirm('Delete this campaign?')) return;
    await deleteDoc(doc(db, 'companies', profile.companyId, 'campaigns', campaignId));
  }

  async function handleCheckScheduled() {
    setCheckingScheduled(true);
    setCheckResult(null);
    try {
      const result = await callWorker('/api/trigger-due-campaigns', {});
      setCheckResult({ ok: true, processed: result.processed });
    } catch (err) {
      setCheckResult({ ok: false, message: err.message });
    } finally {
      setCheckingScheduled(false);
    }
  }

  return (
    <div>
      <Topbar title="Campaigns" subtitle={`${campaigns.length} campaigns`} />
      <div className="p-4 sm:p-8">
        {isAdmin && (
          <div className="mb-6 flex items-center gap-3 flex-wrap">
            <button
              onClick={() => setShowForm((s) => !s)}
              className="text-sm border border-brand text-brand rounded-lg px-4 py-2 hover:bg-brand-gradient hover:text-white transition-colors"
            >
              {showForm ? 'Cancel' : '+ New campaign'}
            </button>
            <button
              onClick={handleCheckScheduled}
              disabled={checkingScheduled}
              className="flex items-center gap-1.5 text-sm border border-border text-subtle rounded-lg px-4 py-2 hover:bg-raised hover:text-ink transition-colors disabled:opacity-50"
            >
              <Clock size={14} />
              {checkingScheduled ? 'Checking…' : 'Check scheduled campaigns now'}
            </button>
            {checkResult && (
              <span className={`text-xs ${checkResult.ok ? 'text-success' : 'text-danger'}`}>
                {checkResult.ok ? `Processed ${checkResult.processed} due campaign(s).` : `Failed: ${checkResult.message}`}
              </span>
            )}
          </div>
        )}

        {showForm && (
          <div className="mb-6 max-w-2xl">
            <CampaignForm onDone={() => setShowForm(false)} />
          </div>
        )}

        {loading ? (
          <p className="text-subtle text-sm">Loading campaigns…</p>
        ) : campaigns.length === 0 ? (
          <div className="border border-border bg-card rounded-xl p-8 text-center">
            <p className="text-ink text-lg font-semibold">No campaigns yet</p>
            <p className="text-subtle text-sm mt-1">
              {isAdmin ? 'Create one to send a templated email to a segment of your leads.' : 'Check back once your admin sets one up.'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {campaigns.map((c) => (
              <div key={c.id} className="border border-border bg-card rounded-xl p-5">
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-sm text-ink font-semibold">{c.name}</p>
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium capitalize ${STATUS_STYLES[c.status] || 'bg-raised text-subtle'}`}>
                        {c.status}
                      </span>
                    </div>
                    <p className="text-xs text-subtle mt-1">
                      Template: {templateName(c.templateId)}
                      {c.status === 'scheduled' && c.scheduledAt?.toDate && ` · Scheduled for ${c.scheduledAt.toDate().toLocaleString()}`}
                      {c.status === 'sent' && ` · Sent to ${c.sentCount ?? '?'} of ${c.recipientCount ?? '?'} leads`}
                    </p>
                  </div>
                  {isAdmin && c.status !== 'sent' && (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleSendNow(c.id)}
                        disabled={sendingId === c.id}
                        className="flex items-center gap-1.5 text-xs border border-brand text-brand rounded-lg px-3 py-1.5 hover:bg-brand-gradient hover:text-white transition-colors disabled:opacity-50"
                      >
                        <Send size={12} />
                        {sendingId === c.id ? 'Sending…' : 'Send now'}
                      </button>
                      <button
                        onClick={() => handleDelete(c.id)}
                        className="p-1.5 rounded-lg hover:bg-raised text-subtle hover:text-danger transition-colors"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
