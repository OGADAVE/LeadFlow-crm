import { useState, useMemo } from 'react';
import { addDoc, collection, serverTimestamp, Timestamp } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { useLeads } from '../../hooks/useLeads';
import { useEmailTemplates } from '../../hooks/useEmailTemplates';
import { useProperties } from '../../hooks/useProperties';

const SOURCES = ['facebook', 'instagram', 'website', 'referral', 'walkin', 'whatsapp'];
const STATUSES = ['new', 'contacted', 'interested', 'inspection_scheduled', 'negotiation', 'closed', 'lost'];

export default function CampaignForm({ onDone }) {
  const { profile } = useAuth();
  const { leads } = useLeads();
  const { templates } = useEmailTemplates();
  const { properties } = useProperties();

  const [name, setName] = useState('');
  const [audienceSource, setAudienceSource] = useState('all');
  const [audienceStatus, setAudienceStatus] = useState('all');
  const [propertyId, setPropertyId] = useState('');
  const [filterByProperty, setFilterByProperty] = useState(false);
  const [templateId, setTemplateId] = useState('');
  const [sendTiming, setSendTiming] = useState('now'); // 'now' | 'schedule'
  const [scheduledAt, setScheduledAt] = useState('');
  const [saving, setSaving] = useState(false);

  const matchingLeads = useMemo(() => {
    return leads.filter((lead) => {
      if (audienceSource !== 'all' && lead.source !== audienceSource) return false;
      if (audienceStatus !== 'all' && lead.status !== audienceStatus) return false;
      if (filterByProperty && propertyId && lead.interestedPropertyId !== propertyId) return false;
      return true;
    });
  }, [leads, audienceSource, audienceStatus, filterByProperty, propertyId]);

  const withEmail = matchingLeads.filter((l) => l.email).length;

  async function handleSubmit(e) {
    e.preventDefault();
    if (!profile?.companyId || !templateId) return;
    setSaving(true);

    const isScheduled = sendTiming === 'schedule' && scheduledAt;

    await addDoc(collection(db, 'companies', profile.companyId, 'campaigns'), {
      name,
      audienceSource,
      audienceStatus,
      audiencePropertyId: filterByProperty && propertyId ? propertyId : null,
      propertyId: propertyId || null,
      templateId,
      status: isScheduled ? 'scheduled' : 'draft',
      scheduledAt: isScheduled ? Timestamp.fromDate(new Date(scheduledAt)) : null,
      sentAt: null,
      recipientCount: null,
      sentCount: null,
      createdAt: serverTimestamp(),
      createdBy: profile.userId
    });

    setSaving(false);
    onDone?.();
  }

  return (
    <form onSubmit={handleSubmit} className="border border-border bg-card rounded-xl p-6 space-y-4">
      <div>
        <label className="text-xs text-subtle uppercase tracking-wide block mb-2">Campaign Name</label>
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none"
          placeholder="Everstead Phase 1 Launch"
        />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="text-xs text-subtle uppercase tracking-wide block mb-2">Audience: Source</label>
          <select
            value={audienceSource}
            onChange={(e) => setAudienceSource(e.target.value)}
            className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none capitalize"
          >
            <option value="all">All sources</option>
            {SOURCES.map((s) => (
              <option key={s} value={s} className="capitalize">{s}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-xs text-subtle uppercase tracking-wide block mb-2">Audience: Status</label>
          <select
            value={audienceStatus}
            onChange={(e) => setAudienceStatus(e.target.value)}
            className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none capitalize"
          >
            <option value="all">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s} className="capitalize">{s.replace('_', ' ')}</option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="text-xs text-subtle uppercase tracking-wide block mb-2">Property</label>
        <select
          value={propertyId}
          onChange={(e) => setPropertyId(e.target.value)}
          className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none"
        >
          <option value="">None — not property-specific</option>
          {properties.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        {propertyId && (
          <label className="flex items-center gap-1.5 text-xs text-ink mt-2">
            <input
              type="checkbox"
              checked={filterByProperty}
              onChange={(e) => setFilterByProperty(e.target.checked)}
              className="accent-brand"
            />
            Only send to leads interested in this property
          </label>
        )}
      </div>

      <div>
        <label className="text-xs text-subtle uppercase tracking-wide block mb-2">Email Template</label>
        <select
          required
          value={templateId}
          onChange={(e) => setTemplateId(e.target.value)}
          className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none"
        >
          <option value="">Select a template…</option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </select>
        {templates.length === 0 && (
          <p className="text-xs text-warning bg-warning/10 rounded-lg px-3 py-2 mt-2">
            No email templates yet — create one on the Email Templates page first.
          </p>
        )}
      </div>

      <div className="border border-border rounded-lg p-3 bg-navy/50">
        <p className="text-sm text-ink">
          <span className="font-semibold">{matchingLeads.length}</span> lead{matchingLeads.length === 1 ? '' : 's'} match this audience
        </p>
        {matchingLeads.length > 0 && withEmail < matchingLeads.length && (
          <p className="text-xs text-subtle mt-1">
            {matchingLeads.length - withEmail} of them have no email on file and won't receive it — only {withEmail} will actually be sent to.
          </p>
        )}
      </div>

      <div>
        <label className="text-xs text-subtle uppercase tracking-wide block mb-2">Send</label>
        <div className="flex gap-4 mb-2">
          <label className="flex items-center gap-1.5 text-sm text-ink">
            <input type="radio" checked={sendTiming === 'now'} onChange={() => setSendTiming('now')} className="accent-brand" />
            Immediately
          </label>
          <label className="flex items-center gap-1.5 text-sm text-ink">
            <input type="radio" checked={sendTiming === 'schedule'} onChange={() => setSendTiming('schedule')} className="accent-brand" />
            Schedule for later
          </label>
        </div>
        {sendTiming === 'schedule' && (
          <input
            type="datetime-local"
            required
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
            className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none"
          />
        )}
      </div>

      <div className="flex gap-3">
        <button
          type="submit"
          disabled={saving || !templateId}
          className="bg-brand-gradient text-white text-sm font-medium rounded-lg px-5 py-2.5 hover:opacity-90 transition-opacity disabled:opacity-50"
        >
          {saving ? 'Saving…' : sendTiming === 'now' ? 'Create (send manually after)' : 'Schedule campaign'}
        </button>
        <button type="button" onClick={onDone} className="text-sm text-subtle hover:text-ink px-5 py-2.5">
          Cancel
        </button>
      </div>
      {sendTiming === 'now' && (
        <p className="text-xs text-subtle">
          This creates the campaign as a draft — use the "Send now" button on the campaign list to actually send it (a final safety check before it goes out).
        </p>
      )}
    </form>
  );
}
