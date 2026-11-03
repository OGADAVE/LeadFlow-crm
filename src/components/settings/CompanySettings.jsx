import { useState, useEffect } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { useCompany } from '../../hooks/useCompany';
import Topbar from '../layout/Topbar';

const TONES = ['Professional', 'Warm', 'Premium / executive', 'Conversational'];

export default function CompanySettings() {
  const { profile } = useAuth();
  const { company, loading } = useCompany();
  const isAdmin = profile?.role === 'admin';

  const [form, setForm] = useState({
    tone: 'Professional',
    targetAudience: '',
    preferredGreeting: '',
    avoidPhrases: '',
    preferredCta: '',
    brandName: '',
    signature: ''
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (company?.aiBrandVoice) {
      setForm((prev) => ({ ...prev, ...company.aiBrandVoice }));
    }
  }, [company]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!profile?.companyId) return;
    setSaving(true);
    setSaved(false);
    await updateDoc(doc(db, 'companies', profile.companyId), { aiBrandVoice: form });
    setSaving(false);
    setSaved(true);
  }

  if (loading) return <div className="p-8 text-subtle text-sm">Loading…</div>;

  if (!isAdmin) {
    return (
      <div>
        <Topbar title="Company Settings" />
        <div className="p-4 sm:p-8">
          <div className="border border-border bg-card rounded-xl p-8 text-center">
            <p className="text-ink text-lg font-semibold">Admins only</p>
            <p className="text-subtle text-sm mt-1">Ask an admin on your team to adjust these settings.</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <Topbar title="Company Settings" subtitle="AI Brand Voice — shapes every AI-generated email and recommendation" />
      <div className="p-4 sm:p-8 max-w-2xl">
        <form onSubmit={handleSubmit} className="border border-border bg-card rounded-xl p-6 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs text-subtle uppercase tracking-wide block mb-2">Company Tone</label>
              <select
                value={form.tone}
                onChange={(e) => setForm({ ...form, tone: e.target.value })}
                className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none"
              >
                {TONES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-subtle uppercase tracking-wide block mb-2">Brand Name</label>
              <input
                value={form.brandName}
                onChange={(e) => setForm({ ...form, brandName: e.target.value })}
                className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none"
                placeholder="PeakNova Limited"
              />
            </div>
          </div>

          <div>
            <label className="text-xs text-subtle uppercase tracking-wide block mb-2">Target Audience</label>
            <input
              value={form.targetAudience}
              onChange={(e) => setForm({ ...form, targetAudience: e.target.value })}
              className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none"
              placeholder="Property investors and home buyers"
            />
          </div>

          <div>
            <label className="text-xs text-subtle uppercase tracking-wide block mb-2">Preferred Greeting</label>
            <input
              value={form.preferredGreeting}
              onChange={(e) => setForm({ ...form, preferredGreeting: e.target.value })}
              className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none"
              placeholder="Good morning {{fullName}}"
            />
          </div>

          <div>
            <label className="text-xs text-subtle uppercase tracking-wide block mb-2">Avoid</label>
            <input
              value={form.avoidPhrases}
              onChange={(e) => setForm({ ...form, avoidPhrases: e.target.value })}
              className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none"
              placeholder="Dear Sir/Madam, generic corporate language"
            />
          </div>

          <div>
            <label className="text-xs text-subtle uppercase tracking-wide block mb-2">Preferred Call to Action</label>
            <input
              value={form.preferredCta}
              onChange={(e) => setForm({ ...form, preferredCta: e.target.value })}
              className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none"
              placeholder="Would you like us to schedule an inspection?"
            />
          </div>

          <div>
            <label className="text-xs text-subtle uppercase tracking-wide block mb-2">Signature</label>
            <textarea
              rows={3}
              value={form.signature}
              onChange={(e) => setForm({ ...form, signature: e.target.value })}
              className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none"
              placeholder="{{consultantName}}&#10;PeakNova Limited"
            />
          </div>

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={saving}
              className="bg-brand-gradient text-white text-sm font-medium rounded-lg px-5 py-2.5 hover:opacity-90 transition-opacity disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save Brand Voice'}
            </button>
            {saved && <span className="text-success text-xs">Saved.</span>}
          </div>

          <p className="text-xs text-subtle pt-2 border-t border-border">
            These settings shape the AI Email Writer and Recommend Next Action across
            every lead — any field left blank is simply omitted, never guessed at.
          </p>
        </form>
      </div>
    </div>
  );
}
