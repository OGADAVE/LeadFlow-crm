import { useState } from 'react';
import { Compass, Mail, MessageCircle, Phone } from 'lucide-react';
import { callWorker } from '../../lib/api';

const CHANNEL_ICON = { email: Mail, whatsapp: MessageCircle, call: Phone };

export default function RecommendedAction({ leadId, onGenerateEmail, onGenerateWhatsapp }) {
  const [recommendation, setRecommendation] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleRecommend() {
    setLoading(true);
    setError('');
    setRecommendation(null);
    try {
      const result = await callWorker('/api/ai/recommend-action', { leadId });
      if (!result.action && result.raw) {
        setError("The AI's response wasn't in the expected format — try again.");
      } else {
        setRecommendation(result);
      }
    } catch (err) {
      setError(err.message || 'Could not get a recommendation.');
    } finally {
      setLoading(false);
    }
  }

  const ChannelIcon = recommendation?.channel ? CHANNEL_ICON[recommendation.channel] || Compass : Compass;

  return (
    <div className="border border-border bg-card rounded-xl p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm text-ink font-medium">
          <Compass size={16} className="text-brand-light" />
          Recommend Next Action
        </div>
        <button
          onClick={handleRecommend}
          disabled={loading}
          className="text-xs border border-brand text-brand rounded-lg px-3 py-1.5 hover:bg-brand-gradient hover:text-white transition-colors disabled:opacity-50"
        >
          {loading ? 'Thinking…' : recommendation ? 'Refresh' : 'What should I do?'}
        </button>
      </div>

      {error && <p className="text-danger text-xs mt-3">{error}</p>}

      {recommendation && (
        <div className="mt-4 space-y-3">
          <div className="flex items-start gap-3">
            <div className="icon-tile w-8 h-8 shrink-0 bg-brand/15">
              <ChannelIcon size={16} className="text-brand-light" />
            </div>
            <div>
              <p className="text-sm text-ink font-semibold">{recommendation.action}</p>
              {recommendation.channel && (
                <p className="text-xs text-subtle capitalize mt-0.5">via {recommendation.channel}</p>
              )}
            </div>
          </div>

          {recommendation.reason && (
            <div>
              <p className="text-xs text-subtle uppercase tracking-wide mb-1">Why</p>
              <p className="text-sm text-ink">{recommendation.reason}</p>
            </div>
          )}

          {recommendation.approach && (
            <div>
              <p className="text-xs text-subtle uppercase tracking-wide mb-1">Suggested approach</p>
              <p className="text-sm text-ink">{recommendation.approach}</p>
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <button
              onClick={() => onGenerateEmail?.(recommendation)}
              className="text-xs bg-brand-gradient text-white rounded-lg px-3 py-1.5 hover:opacity-90 transition-opacity"
            >
              Generate Email
            </button>
            <button
              onClick={() => onGenerateWhatsapp?.(recommendation)}
              className="text-xs border border-success text-success rounded-lg px-3 py-1.5 hover:bg-success hover:text-white transition-colors"
            >
              Generate WhatsApp
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
