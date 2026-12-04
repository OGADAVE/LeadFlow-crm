import { verifyIdToken } from '../lib/verifyIdToken.js';
import { getDoc, setDoc } from '../lib/firestore.js';
import { refreshAccessToken, listUserSpreadsheets, listWorksheets, readSheetValues } from '../lib/googleSheets.js';

class HttpError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

async function requireAdmin(request, env) {
  const { uid } = await verifyIdToken(request, env);
  const profile = await getDoc(env, `userProfiles/${uid}`);
  if (!profile || profile.role !== 'admin') throw new HttpError('Only admins can manage integrations.', 403);
  return profile;
}

async function requireConnection(request, env) {
  const profile = await requireAdmin(request, env);
  const secrets = await getDoc(env, `companies/${profile.companyId}/integrations/googleSheetsSecrets`);
  if (!secrets?.refreshToken) throw new HttpError('Google Sheets is not connected yet.', 400);
  return { profile, accessToken: await refreshAccessToken(env, secrets.refreshToken) };
}

// Wraps a handler so every route gets the same error → JSON shape.
const guarded = (fn) => async (request, env) => {
  try {
    return json(await fn(request, env));
  } catch (err) {
    return json({ error: err.message }, err.status || 500);
  }
};

export const handleListSpreadsheets = guarded(async (request, env) => {
  const { accessToken } = await requireConnection(request, env);
  return { files: await listUserSpreadsheets(accessToken) };
});

export const handleListWorksheets = guarded(async (request, env) => {
  const { accessToken } = await requireConnection(request, env);
  const { spreadsheetId } = await request.json();
  if (!spreadsheetId) throw new HttpError('spreadsheetId is required.', 400);
  return { sheets: await listWorksheets(accessToken, spreadsheetId) };
});

export const handlePreviewSheet = guarded(async (request, env) => {
  const { accessToken } = await requireConnection(request, env);
  const { spreadsheetId, sheetName } = await request.json();
  if (!spreadsheetId || !sheetName) throw new HttpError('spreadsheetId and sheetName are required.', 400);
  const [headers = [], ...previewRows] = await readSheetValues(accessToken, spreadsheetId, sheetName, '1:6');
  return { headers, previewRows };
});

// columnMapping: { fullName: 0, email: 1, ... } — 0-indexed columns in the sheet.
export const handleSaveIntegration = guarded(async (request, env) => {
  const { profile } = await requireConnection(request, env);
  const { spreadsheetId, spreadsheetName, sheetName, columnMapping } = await request.json();
  if (!spreadsheetId || !sheetName || !columnMapping || columnMapping.fullName === undefined) {
    throw new HttpError('spreadsheetId, sheetName, and a columnMapping including fullName are required.', 400);
  }
  await setDoc(env, `companies/${profile.companyId}/integrations/googleSheetsConfig`, {
    connected: true,
    spreadsheetId,
    spreadsheetName: spreadsheetName || spreadsheetId,
    sheetName,
    columnMapping,
    syncEnabled: true,
    lastSyncedRowCount: 1, // row 1 is the header; the first sync imports everything below it
    lastSyncedAt: null
  });
  return { success: true };
});

export const handleDisconnect = guarded(async (request, env) => {
  const profile = await requireAdmin(request, env);
  await setDoc(env, `companies/${profile.companyId}/integrations/googleSheetsConfig`, {
    connected: false, spreadsheetId: null, spreadsheetName: null, sheetName: null,
    columnMapping: null, syncEnabled: false, lastSyncedRowCount: 0, lastSyncedAt: null
  });
  await setDoc(env, `companies/${profile.companyId}/integrations/googleSheetsSecrets`, {
    refreshToken: null, connectedByUserId: null, connectedAt: null
  });
  return { success: true };
});

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}
