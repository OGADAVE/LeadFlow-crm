/**
 * SEPARATE OAuth flow from googleAuth.js. That file authenticates the Worker
 * itself (service account) to Firestore. This one acts on behalf of a LeadFlow
 * company's own Google account so the Worker can read a spreadsheet it owns.
 */
const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets.readonly',
  'https://www.googleapis.com/auth/drive.metadata.readonly'
].join(' ');

export function buildGoogleAuthUrl(env, state) {
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: `${env.WORKER_URL}/api/google/oauth-callback`,
    response_type: 'code',
    scope: SCOPES,
    access_type: 'offline', // ask for a refresh token...
    prompt: 'consent',      // ...and force one even on a reconnect
    state
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

async function tokenRequest(body) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body)
  });
  if (!res.ok) throw new Error(`Google token request failed: ${res.status} ${await res.text()}`);
  return res.json();
}

export function exchangeCodeForTokens(env, code) {
  return tokenRequest({
    code,
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    redirect_uri: `${env.WORKER_URL}/api/google/oauth-callback`,
    grant_type: 'authorization_code'
  });
}

export async function refreshAccessToken(env, refreshToken) {
  const data = await tokenRequest({
    refresh_token: refreshToken,
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    grant_type: 'refresh_token'
  });
  return data.access_token;
}

async function googleGet(url, accessToken, label) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new Error(`${label} failed: ${res.status} ${await res.text()}`);
  return res.json();
}

export async function listUserSpreadsheets(accessToken) {
  const params = new URLSearchParams({
    q: "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false",
    fields: 'files(id,name)',
    pageSize: '50'
  });
  const data = await googleGet(`https://www.googleapis.com/drive/v3/files?${params}`, accessToken, 'Google Drive list');
  return data.files || [];
}

export async function listWorksheets(accessToken, spreadsheetId) {
  const data = await googleGet(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`,
    accessToken, 'Google Sheets metadata'
  );
  return (data.sheets || []).map((s) => s.properties.title);
}

export async function readSheetValues(accessToken, spreadsheetId, sheetName, range = '') {
  const encoded = encodeURIComponent(range ? `${sheetName}!${range}` : sheetName);
  const data = await googleGet(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encoded}`,
    accessToken, 'Google Sheets values'
  );
  return data.values || [];
}
