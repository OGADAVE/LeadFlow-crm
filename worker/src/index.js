import { handleCompanySignup } from './routes/companySignup.js';
import { handleInviteUser } from './routes/inviteUser.js';
import { handleTriggerSequences } from './routes/triggerSequences.js';
import { runSequenceSend } from './routes/sendSequenceEmails.js';
import { handleTrackOpen, handleTrackClick } from './routes/tracking.js';
import { handleTriggerFollowUpScan } from './routes/triggerFollowUpScan.js';
import { runDailyFollowUpScan } from './routes/dailyFollowUpScan.js';
import { handleGenerateEmail } from './routes/aiEmailWriter.js';
import { handleSendManualEmail } from './routes/sendManualEmail.js';
import { handleSendCampaignNow } from './routes/sendCampaignNow.js';
import { handleTriggerDueCampaigns } from './routes/triggerDueCampaigns.js';
import { runDueCampaigns } from './routes/sendCampaign.js';
import { handleRecommendAction } from './routes/recommendAction.js';
import { handleTriggerMetricsRecompute } from './routes/triggerMetricsRecompute.js';
import { recomputeConsultantMetrics } from './routes/recomputeConsultantMetrics.js';
import { handleGoogleOAuthInit } from './routes/googleOAuthInit.js';
import { handleGoogleOAuthCallback } from './routes/googleOAuthCallback.js';
import {
  handleListSpreadsheets, handleListWorksheets, handlePreviewSheet,
  handleSaveIntegration, handleDisconnect
} from './routes/googleSheetsConfig.js';
import { handleGoogleSheetsSyncNow } from './routes/triggerGoogleSheetsSync.js';
import { runGoogleSheetsSync } from './routes/syncGoogleSheets.js';

// Update this before real launch — with '*', any website can call your
// Worker's endpoints from a visitor's browser (the ID-token check still
// blocks unauthenticated calls, but this is still worth tightening).
// Include your local dev URL and your production frontend's exact origin(s).
const ALLOWED_ORIGINS = [
  'http://localhost:5173'
  // 'https://leadflow.ogadaveconcepts.com.ng',
];

function corsHeaders(origin) {
  // Only ever echoes back an Origin that's actually in the allowlist —
  // never a blind echo of whatever the request claims, and never '*'
  // once real origins are listed here.
  const allowOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization'
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const headers = corsHeaders(origin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers });
    }

    const url = new URL(request.url);
    let response;

    try {
      if (url.pathname === '/api/company-signup' && request.method === 'POST') {
        response = await handleCompanySignup(request, env);
      } else if (url.pathname === '/api/invite-user' && request.method === 'POST') {
        response = await handleInviteUser(request, env);
      } else if (url.pathname === '/api/trigger-sequences' && request.method === 'POST') {
        response = await handleTriggerSequences(request, env);
      } else if (url.pathname === '/track/open' && request.method === 'GET') {
        response = await handleTrackOpen(request, env);
      } else if (url.pathname === '/track/click' && request.method === 'GET') {
        response = await handleTrackClick(request, env);
      } else if (url.pathname === '/api/trigger-followup-scan' && request.method === 'POST') {
        response = await handleTriggerFollowUpScan(request, env);
      } else if (url.pathname === '/api/ai/generate-email' && request.method === 'POST') {
        response = await handleGenerateEmail(request, env);
      } else if (url.pathname === '/api/send-manual-email' && request.method === 'POST') {
        response = await handleSendManualEmail(request, env);
      } else if (url.pathname === '/api/send-campaign-now' && request.method === 'POST') {
        response = await handleSendCampaignNow(request, env);
      } else if (url.pathname === '/api/trigger-due-campaigns' && request.method === 'POST') {
        response = await handleTriggerDueCampaigns(request, env);
      } else if (url.pathname === '/api/ai/recommend-action' && request.method === 'POST') {
        response = await handleRecommendAction(request, env);
      } else if (url.pathname === '/api/trigger-metrics-recompute' && request.method === 'POST') {
        response = await handleTriggerMetricsRecompute(request, env);
      } else if (url.pathname === '/api/google/oauth-init' && request.method === 'POST') {
        response = await handleGoogleOAuthInit(request, env);
      } else if (url.pathname === '/api/google/oauth-callback' && request.method === 'GET') {
        response = await handleGoogleOAuthCallback(request, env);
      } else if (url.pathname === '/api/google/list-spreadsheets' && request.method === 'POST') {
        response = await handleListSpreadsheets(request, env);
      } else if (url.pathname === '/api/google/list-worksheets' && request.method === 'POST') {
        response = await handleListWorksheets(request, env);
      } else if (url.pathname === '/api/google/preview-sheet' && request.method === 'POST') {
        response = await handlePreviewSheet(request, env);
      } else if (url.pathname === '/api/google/save-integration' && request.method === 'POST') {
        response = await handleSaveIntegration(request, env);
      } else if (url.pathname === '/api/google/disconnect' && request.method === 'POST') {
        response = await handleDisconnect(request, env);
      } else if (url.pathname === '/api/google/sync-now' && request.method === 'POST') {
        response = await handleGoogleSheetsSyncNow(request, env);
      } else {
        response = new Response(JSON.stringify({ error: 'Not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    } catch (err) {
      response = new Response(JSON.stringify({ error: 'Internal error', detail: err.message }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Attach CORS headers to whatever the route returned
    const newHeaders = new Headers(response.headers);
    Object.entries(headers).forEach(([k, v]) => newHeaders.set(k, v));
    return new Response(response.body, { status: response.status, headers: newHeaders });
  },

  // Cloudflare Cron Trigger — event.cron tells us which of the two schedules
  // in wrangler.toml fired, so one scheduled() handler can run both jobs.
  // ctx.waitUntil keeps the Worker alive until the job finishes, since
  // neither is tied to an HTTP response.
  async scheduled(event, env, ctx) {
    if (event.cron === '0 6 * * *') {
      ctx.waitUntil(runDailyFollowUpScan(env));
    } else {
      ctx.waitUntil(runSequenceSend(env));
      ctx.waitUntil(runDueCampaigns(env));
      ctx.waitUntil(recomputeConsultantMetrics(env));
      ctx.waitUntil(runGoogleSheetsSync(env));
    }
  }
};
