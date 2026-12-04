import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Sheet, RefreshCw, Unlink, CheckCircle2 } from 'lucide-react';
import { callWorker } from '../../lib/api';
import { useGoogleSheetsIntegration } from '../../hooks/useGoogleSheetsIntegration';
import { useAuth } from '../../context/AuthContext';
import Topbar from '../layout/Topbar';

const LEAD_FIELDS = [
  { key: 'fullName', label: 'Full Name', required: true },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'source', label: 'Source' }
];

const card = 'border border-border bg-card rounded-xl p-6';
const pickBtn = 'w-full text-left border border-border rounded-lg px-3 py-2 text-sm text-ink hover:bg-raised transition-colors';
const outlineBtn = 'text-sm border border-brand text-brand rounded-lg px-4 py-2 hover:bg-brand-gradient hover:text-white transition-colors disabled:opacity-50';
const primaryBtn = 'bg-brand-gradient text-white text-sm font-medium rounded-lg px-5 py-2.5 hover:opacity-90 transition-opacity disabled:opacity-50';

export default function GoogleSheetsIntegration() {
  const { profile } = useAuth();
  const { config, loading } = useGoogleSheetsIntegration();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdmin = profile?.role === 'admin';

  const [notice, setNotice] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [spreadsheets, setSpreadsheets] = useState(null);
  const [worksheets, setWorksheets] = useState(null);
  const [pickedFile, setPickedFile] = useState(null);
  const [pickedSheet, setPickedSheet] = useState('');
  const [headers, setHeaders] = useState(null);
  const [mapping, setMapping] = useState({});
  const [syncResult, setSyncResult] = useState(null);

  // One-time notice after Google redirects back; then clear the URL.
  useEffect(() => {
    const status = searchParams.get('status');
    if (!status) return;
    setNotice({ status, message: searchParams.get('message') });
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  // Shared busy/error handling for every async step.
  async function run(fn, fallback) {
    setBusy(true);
    setError('');
    try { await fn(); } catch (err) { setError(err.message || fallback); } finally { setBusy(false); }
  }

  const connect = () => run(async () => {
    const { authUrl } = await callWorker('/api/google/oauth-init', {});
    window.location.href = authUrl; // full-page redirect to Google's consent screen
  }, 'Could not start the connection.');

  const loadSpreadsheets = () => run(async () => {
    setSpreadsheets((await callWorker('/api/google/list-spreadsheets', {})).files);
  }, 'Could not load your spreadsheets.');

  const pickSpreadsheet = (file) => run(async () => {
    setPickedFile(file);
    setWorksheets((await callWorker('/api/google/list-worksheets', { spreadsheetId: file.id })).sheets);
  }, "Could not load that spreadsheet's worksheets.");

  const pickWorksheet = (name) => run(async () => {
    setPickedSheet(name);
    setHeaders((await callWorker('/api/google/preview-sheet', { spreadsheetId: pickedFile.id, sheetName: name })).headers);
  }, 'Could not read that worksheet.');

  const saveMapping = () => run(async () => {
    if (mapping.fullName === undefined) throw new Error('Full Name must be mapped — it is the only required field.');
    await callWorker('/api/google/save-integration', {
      spreadsheetId: pickedFile.id,
      spreadsheetName: pickedFile.name,
      sheetName: pickedSheet,
      columnMapping: mapping
    });
  }, 'Could not save this integration.');

  const syncNow = () => run(async () => setSyncResult(await callWorker('/api/google/sync-now', {})), 'Sync failed.');

  const disconnect = () => {
    if (!confirm('Disconnect Google Sheets? Syncing stops until you reconnect.')) return;
    run(async () => {
      await callWorker('/api/google/disconnect', {});
      setSpreadsheets(null); setWorksheets(null); setPickedFile(null);
      setPickedSheet(''); setHeaders(null); setMapping({}); setSyncResult(null);
    }, 'Could not disconnect.');
  };

  if (loading) return <div className="p-8 text-subtle text-sm">Loading…</div>;

  if (!isAdmin) {
    return (
      <div>
        <Topbar title="Google Sheets" />
        <div className="p-4 sm:p-8">
          <div className={`${card} text-center`}>
            <p className="text-ink text-lg font-semibold">Admins only</p>
            <p className="text-subtle text-sm mt-1">Ask an admin on your team to connect this integration.</p>
          </div>
        </div>
      </div>
    );
  }

  const configured = config?.connected && config?.spreadsheetId && config?.sheetName && config?.columnMapping;

  return (
    <div>
      <Topbar title="Google Sheets" subtitle="Automatically import new leads from an existing spreadsheet" />
      <div className="p-4 sm:p-8 max-w-2xl space-y-4">
        {notice && (
          <div className={`rounded-lg p-3 text-sm ${notice.status === 'connected' ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'}`}>
            {notice.status === 'connected' && 'Google account connected — now pick your spreadsheet below.'}
            {notice.status === 'denied' && 'Connection was cancelled.'}
            {notice.status === 'error' && (notice.message || 'Something went wrong connecting to Google.')}
          </div>
        )}
        {error && <p className="text-danger text-sm">{error}</p>}

        {!config?.connected && (
          <div className={`${card} text-center`}>
            <Sheet size={28} className="text-brand-light mx-auto mb-3" />
            <p className="text-ink font-semibold mb-1">Connect Google Sheets</p>
            <p className="text-sm text-subtle mb-4">
              Connect an existing Google Spreadsheet and automatically import new leads into LeadFlow.
              Your website, landing page, or Facebook form doesn't need to change — if it already feeds
              a Google Sheet, LeadFlow just reads from it.
            </p>
            <button onClick={connect} disabled={busy} className={primaryBtn}>
              {busy ? 'Redirecting to Google…' : 'Connect Google Account'}
            </button>
          </div>
        )}

        {config?.connected && !config?.spreadsheetId && !pickedFile && (
          <div className={card}>
            <p className="text-sm text-ink font-medium mb-3">1. Select a Spreadsheet</p>
            {!spreadsheets ? (
              <button onClick={loadSpreadsheets} disabled={busy} className={outlineBtn}>{busy ? 'Loading…' : 'Load my spreadsheets'}</button>
            ) : spreadsheets.length === 0 ? (
              <p className="text-sm text-subtle">No spreadsheets found in that Google account.</p>
            ) : (
              <div className="space-y-2">
                {spreadsheets.map((f) => <button key={f.id} onClick={() => pickSpreadsheet(f)} className={pickBtn}>{f.name}</button>)}
              </div>
            )}
          </div>
        )}

        {pickedFile && !pickedSheet && !configured && (
          <div className={card}>
            <p className="text-sm text-ink font-medium mb-3">2. Select a Worksheet in "{pickedFile.name}"</p>
            {busy && !worksheets ? <p className="text-sm text-subtle">Loading…</p> : (
              <div className="space-y-2">
                {(worksheets || []).map((n) => <button key={n} onClick={() => pickWorksheet(n)} className={pickBtn}>{n}</button>)}
              </div>
            )}
          </div>
        )}

        {pickedSheet && headers && !configured && (
          <div className={card}>
            <p className="text-sm text-ink font-medium mb-1">3. Map Columns</p>
            <p className="text-xs text-subtle mb-4">
              Match each LeadFlow field to a column in "{pickedSheet}". Only Full Name is required.
              Existing rows are imported on the first sync; after that, only new rows.
            </p>
            <div className="space-y-3">
              {LEAD_FIELDS.map((f) => (
                <div key={f.key} className="flex items-center gap-3">
                  <label className="text-sm text-ink w-28 shrink-0">{f.label}{f.required && ' *'}</label>
                  <select
                    value={mapping[f.key] ?? ''}
                    onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value === '' ? undefined : Number(e.target.value) })}
                    className="flex-1 bg-navy border border-border rounded-lg px-3 py-2 text-sm text-ink focus:border-brand outline-none"
                  >
                    <option value="">Not mapped</option>
                    {headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                  </select>
                </div>
              ))}
            </div>
            <button onClick={saveMapping} disabled={busy} className={`mt-4 ${primaryBtn}`}>{busy ? 'Saving…' : 'Save & Start Sync'}</button>
          </div>
        )}

        {configured && (
          <div className={card}>
            <div className="flex items-center gap-2 mb-3">
              <CheckCircle2 size={18} className="text-success" />
              <p className="text-sm text-ink font-medium">Connected & syncing</p>
            </div>
            <p className="text-sm text-subtle mb-1">
              Spreadsheet: <span className="text-ink">{config.spreadsheetName}</span> — Worksheet: <span className="text-ink">{config.sheetName}</span>
            </p>
            <p className="text-xs text-subtle mb-4">
              {config.lastSyncedAt?.toDate ? `Last synced ${config.lastSyncedAt.toDate().toLocaleString()}` : 'Not synced yet — runs hourly, or trigger it below.'}
            </p>
            <div className="flex items-center gap-3 flex-wrap">
              <button onClick={syncNow} disabled={busy} className={`flex items-center gap-1.5 ${outlineBtn}`}>
                <RefreshCw size={14} /> {busy ? 'Working…' : 'Sync now'}
              </button>
              <button onClick={disconnect} disabled={busy} className="flex items-center gap-1.5 text-sm border border-border text-subtle rounded-lg px-4 py-2 hover:bg-raised hover:text-danger transition-colors">
                <Unlink size={14} /> Disconnect
              </button>
              {syncResult && (
                <span className="text-xs text-success">
                  {syncResult.status === 'synced' ? `${syncResult.imported} new lead(s) imported.` : syncResult.reason || syncResult.error || 'Nothing new to import.'}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
