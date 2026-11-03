import { useState, useEffect } from 'react';
import { Sparkles, Send, RefreshCw, MessageCircle } from 'lucide-react';
import { callWorker } from '../../lib/api';

const PURPOSES = [
  { value: 'follow_up', label: 'Follow up' },
  { value: 'introduce_property', label: 'Introduce property' },
  { value: 'after_inspection', label: 'After site inspection' },
  { value: 'price_update', label: 'Price update' },
  { value: 're_engage', label: 'Re-engage inactive lead' },
  { value: 'negotiation_follow_up', label: 'Negotiation follow-up' },
  { value: 'send_brochure', label: 'Send brochure' }
];

const TONES = ['Professional', 'Warm', 'Premium / executive', 'Conversational'];
const CTAS = [
  'Schedule a call',
  'Book an inspection',
  'Confirm inspection date',
  'Reply with questions',
  'Consider the offer'
];
const LENGTHS = ['Short', 'Medium', 'Long'];

export default function AIEmailWriter({ leadId, initialDraft, autoOpen, onSent, initialCta, approachNote, autoGenerate, autoGenerateWhatsapp }) {
  const [open, setOpen] = useState(!!autoOpen);
  const [purpose, setPurpose] = useState('follow_up');
  const [tone, setTone] = useState('Professional');
  const [cta, setCta] = useState(initialCta || 'Schedule a call');
  const [length, setLength] = useState('Short');
  const [includeWhatsappCta, setIncludeWhatsappCta] = useState(true);
  const [mentionPrice, setMentionPrice] = useState(false);
  const [useUrgency, setUseUrgency] = useState(false);

  const [draft, setDraft] = useState(initialDraft || null); // { subject, body }
  const [whatsappDraft, setWhatsappDraft] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sentMessage, setSentMessage] = useState('');

  // Auto-generate once, when opened from a "Recommend Next Action" card —
  // approachNote is passed through as an instruction so the tone/angle it
  // suggested actually shapes the first draft, not just the purpose/CTA.
  useEffect(() => {
    if (autoGenerateWhatsapp) {
      generateWhatsappVersion(approachNote);
    } else if (autoGenerate) {
      generate(approachNote);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function generate(regenerateInstruction) {
    setGenerating(true);
    setError('');
    try {
      const result = await callWorker('/api/ai/generate-email', {
        leadId,
        purpose: PURPOSES.find((p) => p.value === purpose)?.label || purpose,
        tone,
        cta,
        options: { mentionPrice, includeWhatsappCta, useUrgency, length },
        regenerateInstruction,
        previousDraft: draft
      });
      setDraft(result);
      setWhatsappDraft(null);
    } catch (err) {
      setError(err.message || 'Could not generate a draft.');
    } finally {
      setGenerating(false);
    }
  }

  async function generateWhatsappVersion(extraInstruction) {
    setGenerating(true);
    setError('');
    try {
      const result = await callWorker('/api/ai/generate-email', {
        leadId,
        purpose: PURPOSES.find((p) => p.value === purpose)?.label || purpose,
        tone,
        cta,
        options: { mentionPrice, includeWhatsappCta: false, useUrgency, length: 'Short' },
        regenerateInstruction: [
          'Convert this into a short WhatsApp message, under 60 words, casual friendly greeting, no formal subject line, ends with a simple direct question.',
          extraInstruction
        ].filter(Boolean).join(' '),
        previousDraft: draft
      });
      setWhatsappDraft(result.body);
    } catch (err) {
      setError(err.message || 'Could not generate a WhatsApp version.');
    } finally {
      setGenerating(false);
    }
  }

  async function handleSend() {
    if (!draft) return;
    setSending(true);
    setError('');
    setSentMessage('');
    try {
      await callWorker('/api/send-manual-email', { leadId, subject: draft.subject, body: draft.body });
      setSentMessage('Email sent.');
      onSent?.();
    } catch (err) {
      setError(err.message || 'Could not send the email.');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="border border-border bg-card rounded-xl p-4">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 text-sm text-ink font-medium w-full"
      >
        <Sparkles size={16} className="text-brand-light" />
        AI Email Writer
        <span className="ml-auto text-xs text-subtle">{open ? 'Hide' : 'Open'}</span>
      </button>

      {open && (
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Purpose">
              <select value={purpose} onChange={(e) => setPurpose(e.target.value)} className={selectClass}>
                {PURPOSES.map((p) => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </select>
            </Field>
            <Field label="Tone">
              <select value={tone} onChange={(e) => setTone(e.target.value)} className={selectClass}>
                {TONES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </Field>
            <Field label="Call to action">
              <select value={cta} onChange={(e) => setCta(e.target.value)} className={selectClass}>
                {CTAS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="Length">
              <select value={length} onChange={(e) => setLength(e.target.value)} className={selectClass}>
                {LENGTHS.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </Field>
          </div>

          <div className="flex flex-wrap gap-4 text-xs text-ink">
            <Checkbox checked={includeWhatsappCta} onChange={setIncludeWhatsappCta} label="Include WhatsApp CTA" />
            <Checkbox checked={mentionPrice} onChange={setMentionPrice} label="Mention price" />
            <Checkbox checked={useUrgency} onChange={setUseUrgency} label="Use urgency" />
          </div>

          <button
            onClick={() => generate()}
            disabled={generating}
            className="w-full flex items-center justify-center gap-2 bg-brand-gradient text-white text-sm font-medium rounded-lg py-2.5 hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            <Sparkles size={16} />
            {generating ? 'Generating…' : draft ? 'Generate new draft' : 'Generate email'}
          </button>

          {error && <p className="text-danger text-xs">{error}</p>}

          {draft && (
            <div className="border-t border-border pt-4 space-y-3">
              <div>
                <label className="text-xs text-subtle uppercase tracking-wide block mb-1">Subject</label>
                <input
                  value={draft.subject}
                  onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
                  className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none"
                />
              </div>
              <div>
                <label className="text-xs text-subtle uppercase tracking-wide block mb-1">Body</label>
                <textarea
                  rows={8}
                  value={draft.body}
                  onChange={(e) => setDraft({ ...draft, body: e.target.value })}
                  className="w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <QuickAction onClick={() => generate('Make this significantly shorter, 60-80 words.')} disabled={generating}>
                  Shorter
                </QuickAction>
                <QuickAction onClick={() => generate('Increase persuasion without using pressure or fake urgency.')} disabled={generating}>
                  More persuasive
                </QuickAction>
                <QuickAction onClick={() => generate('Make it sound more conversational and warm, still professional.')} disabled={generating}>
                  More casual
                </QuickAction>
                <QuickAction onClick={() => generate('Rewrite in an executive, premium real-estate tone.')} disabled={generating}>
                  More premium
                </QuickAction>
                <QuickAction onClick={generateWhatsappVersion} disabled={generating} icon={MessageCircle}>
                  WhatsApp version
                </QuickAction>
              </div>

              {whatsappDraft && (
                <div className="border border-success/40 bg-success/5 rounded-lg p-3">
                  <p className="text-xs text-subtle uppercase tracking-wide mb-1">WhatsApp version</p>
                  <p className="text-sm text-ink whitespace-pre-wrap">{whatsappDraft}</p>
                </div>
              )}

              <button
                onClick={handleSend}
                disabled={sending}
                className="w-full flex items-center justify-center gap-2 bg-success text-white text-sm font-medium rounded-lg py-2.5 hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                <Send size={16} />
                {sending ? 'Sending…' : 'Send this email'}
              </button>

              {sentMessage && <p className="text-success text-xs">{sentMessage}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const selectClass = 'w-full bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none';

function Field({ label, children }) {
  return (
    <div>
      <label className="text-xs text-subtle uppercase tracking-wide block mb-1">{label}</label>
      {children}
    </div>
  );
}

function Checkbox({ checked, onChange, label }) {
  return (
    <label className="flex items-center gap-1.5">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-brand" />
      {label}
    </label>
  );
}

function QuickAction({ onClick, disabled, children, icon: Icon }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="flex items-center gap-1.5 text-xs border border-border text-subtle rounded-lg px-3 py-1.5 hover:bg-raised hover:text-ink transition-colors disabled:opacity-50"
    >
      {Icon ? <Icon size={12} /> : <RefreshCw size={12} />}
      {children}
    </button>
  );
}
