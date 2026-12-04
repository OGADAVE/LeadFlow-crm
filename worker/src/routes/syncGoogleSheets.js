import { getDoc, patchDoc, addDoc, queryDocs, getConnectedGoogleSheetsConfigs } from '../lib/firestore.js';
import { refreshAccessToken, readSheetValues } from '../lib/googleSheets.js';

const VALID_SOURCES = ['facebook', 'instagram', 'website', 'referral', 'walkin', 'whatsapp'];

// Worker-side twin of src/lib/enrollment.js (which uses the browser SDK).
async function enrollLead(env, companyId, leadId) {
  const sequences = await queryDocs(env, `companies/${companyId}`, 'sequences', {
    filters: [{ field: 'trigger', value: 'lead_created' }, { field: 'active', value: true }]
  });
  for (const seq of sequences) {
    const first = seq.steps?.[0];
    if (!first) continue;
    await addDoc(env, `companies/${companyId}/sequenceEnrollments`, {
      leadId,
      sequenceId: seq.id,
      currentStep: first.order,
      nextSendAt: new Date(Date.now() + (first.delayDays || 0) * 86400000),
      status: 'active',
      createdAt: new Date()
    });
  }
}

// Maps one sheet row to a lead via the saved columnMapping. No name → skipped.
function mapRow(row, mapping) {
  const get = (f) => (mapping[f] == null ? '' : String(row[mapping[f]] ?? '').trim());
  const fullName = get('fullName');
  if (!fullName) return null;
  const src = get('source').toLowerCase();
  return {
    fullName,
    email: get('email'),
    phone: get('phone'),
    whatsapp: get('whatsapp'),
    source: VALID_SOURCES.includes(src) ? src : 'website',
    budget: null
  };
}

/**
 * Syncs every company that has Google Sheets connected. Re-reads the whole
 * sheet each run (simple, no range off-by-ones) and imports rows past the
 * last-synced count. Fine for lead-capture sheets; revisit with a ranged read
 * if one ever reaches tens of thousands of rows.
 */
export async function runGoogleSheetsSync(env) {
  const configs = await getConnectedGoogleSheetsConfigs(env);
  const results = [];

  for (const cfg of configs) {
    try {
      const secrets = await getDoc(env, `companies/${cfg.companyId}/integrations/googleSheetsSecrets`);
      if (!secrets?.refreshToken) {
        results.push({ companyId: cfg.companyId, status: 'skipped', reason: 'no refresh token stored' });
        continue;
      }
      const token = await refreshAccessToken(env, secrets.refreshToken);
      const rows = await readSheetValues(token, cfg.spreadsheetId, cfg.sheetName);
      const now = new Date();
      let imported = 0;

      for (const row of rows.slice(cfg.lastSyncedRowCount || 1)) {
        const lead = mapRow(row, cfg.columnMapping);
        if (!lead) continue;
        const created = await addDoc(env, `companies/${cfg.companyId}/leads`, {
          ...lead,
          assignedConsultantId: null, interestedPropertyId: null, status: 'new',
          lastContactDate: null, nextFollowUpDate: null, createdAt: now, updatedAt: now, tags: []
        });
        const leadId = created.name.split('/').pop();
        await addDoc(env, `companies/${cfg.companyId}/leads/${leadId}/timeline`, {
          type: 'lead_created',
          meta: { source: lead.source, importedVia: 'google_sheets' },
          createdAt: now,
          actorUserId: 'system'
        });
        await enrollLead(env, cfg.companyId, leadId);
        imported += 1;
      }

      await patchDoc(env, `companies/${cfg.companyId}/integrations/googleSheetsConfig`, {
        lastSyncedRowCount: rows.length,
        lastSyncedAt: now
      });
      if (imported > 0) {
        await addDoc(env, `companies/${cfg.companyId}/notifications`, {
          type: 'google_sheets_sync',
          message: `${imported} new lead${imported === 1 ? '' : 's'} imported from Google Sheets`,
          leadId: null, userId: null, read: false, createdAt: now
        });
      }
      results.push({ companyId: cfg.companyId, status: 'synced', imported });
    } catch (err) {
      results.push({ companyId: cfg.companyId, status: 'error', error: err.message });
    }
  }
  return { companiesChecked: configs.length, results };
}
