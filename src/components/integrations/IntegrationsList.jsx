import { Link } from 'react-router-dom';
import { Sheet, Facebook, Webhook } from 'lucide-react';
import Topbar from '../layout/Topbar';
import { useGoogleSheetsIntegration } from '../../hooks/useGoogleSheetsIntegration';

const COMING_SOON = [
  { name: 'Facebook Lead Ads', icon: Facebook },
  { name: 'Website Forms / Webhooks', icon: Webhook }
];

export default function IntegrationsList() {
  const { config } = useGoogleSheetsIntegration();
  const connected = config?.connected && config?.spreadsheetId;

  return (
    <div>
      <Topbar title="Integrations" subtitle="Bring leads in from the tools you already use" />
      <div className="p-4 sm:p-8 grid grid-cols-1 md:grid-cols-2 gap-4 max-w-3xl">
        <Link to="/integrations/google-sheets" className="border border-border bg-card rounded-xl p-5 hover:bg-raised/50 transition-colors">
          <div className="flex items-center justify-between mb-3">
            <div className="icon-tile w-10 h-10 bg-success/15"><Sheet size={20} className="text-success" /></div>
            <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${connected ? 'bg-success/15 text-success' : 'bg-raised text-subtle'}`}>
              {connected ? 'Connected' : 'Not connected'}
            </span>
          </div>
          <p className="text-sm text-ink font-semibold">Google Sheets</p>
          <p className="text-xs text-subtle mt-1">Automatically import new leads from an existing spreadsheet.</p>
        </Link>

        {COMING_SOON.map(({ name, icon: Icon }) => (
          <div key={name} className="border border-border bg-card rounded-xl p-5 opacity-50">
            <div className="flex items-center justify-between mb-3">
              <div className="icon-tile w-10 h-10 bg-raised"><Icon size={20} className="text-subtle" /></div>
              <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-raised text-subtle">Coming soon</span>
            </div>
            <p className="text-sm text-ink font-semibold">{name}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
