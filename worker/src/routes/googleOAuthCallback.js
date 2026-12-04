import { getDoc, setDoc } from '../lib/firestore.js';
import { exchangeCodeForTokens } from '../lib/googleSheets.js';

/**
 * GET /api/google/oauth-callback — Google redirects the browser here. Recovers
 * the company from the one-time state token, exchanges the code for tokens,
 * stores the refresh token (Worker-only doc, never client-readable), then
 * sends the browser back to the frontend.
 */
export async function handleGoogleOAuthCallback(request, env) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');

  const frontend = env.FRONTEND_URL || 'http://localhost:5173';
  const back = (status, message) =>
    Response.redirect(`${frontend}/integrations/google-sheets?status=${status}${message ? `&message=${encodeURIComponent(message)}` : ''}`, 302);

  if (error) return back('denied', error);
  if (!code || !state) return back('error', 'Missing code or state from Google.');

  const stateDoc = await getDoc(env, `oauthStates/${state}`);
  if (!stateDoc) return back('error', 'This connection link expired — try connecting again.');

  try {
    const tokens = await exchangeCodeForTokens(env, code);
    if (!tokens.refresh_token) {
      return back('error', 'Google did not return a refresh token — remove LeadFlow from your Google Account\'s third-party access, then reconnect.');
    }
    await setDoc(env, `companies/${stateDoc.companyId}/integrations/googleSheetsSecrets`, {
      refreshToken: tokens.refresh_token,
      connectedByUserId: stateDoc.uid,
      connectedAt: new Date()
    });
    await setDoc(env, `companies/${stateDoc.companyId}/integrations/googleSheetsConfig`, {
      connected: true, spreadsheetId: null, spreadsheetName: null, sheetName: null,
      columnMapping: null, syncEnabled: false, lastSyncedRowCount: 0, lastSyncedAt: null
    });
    return back('connected');
  } catch (err) {
    return back('error', err.message);
  }
}
