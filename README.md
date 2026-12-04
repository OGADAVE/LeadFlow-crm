# LeadFlow CRM

**Getting ready to launch?** See `LAUNCH_CHECKLIST.md` — hosting the frontend (not
publicly deployed yet), custom domain, security review, and a full smoke test.

## Architecture
```
Frontend (React + Vite)  →  Cloudflare Worker (leadflow-api)  →  Firestore + Firebase Auth
```
No Firebase Cloud Functions, no Blaze plan required. Firestore stays on the free Spark
plan — the Worker talks to it over the same REST API Cloud Functions would have used,
authenticated with a Firebase service account instead of the Admin SDK. Security-rule-wise
this is identical to how Cloud Functions worked: the Worker's service account bypasses
Firestore security rules entirely (same as Admin SDK did), so sensitive writes
(`userProfiles`, `users`, timeline integrity, etc.) are still only trustworthy when they
go through the Worker — never trust a client to have done them "for real."

## Design identity: "LeadFlow"
Navy/blue theme matching the provided brand mockup — dark navy backgrounds, blue-to-cyan
brand gradient, DM Sans display font, lucide-react icons throughout. Replaced the earlier
dark/gold "Estate Ledger" look entirely.

## Repo structure
```
leadflow-crm/
  src/                    → React frontend
  functions/              → (removed — no longer used)
  worker/                 → Cloudflare Worker backend
    wrangler.toml
    src/
      index.js            → router + CORS
      lib/
        googleAuth.js     → signs a JWT with your service account, exchanges it
                             for a Google OAuth token (cached in-memory per isolate)
        firestore.js      → minimal Firestore REST client (setDoc/getDoc/addDoc)
        identityToolkit.js→ create Firebase Auth users + generate password-reset
                             links, via REST (no Admin SDK)
        verifyIdToken.js  → verifies a Firebase ID token against Google's public
                             JWKS, so the Worker knows who's really calling
      routes/
        companySignup.js  → POST /api/company-signup
        inviteUser.js     → POST /api/invite-user
  firestore.rules
  firestore.indexes.json
  firebase.json           → rules + indexes only now (no functions section)
```

## Setup — frontend
```bash
npm install
cp .env.example .env   # fill in Firebase config + VITE_WORKER_URL (see below)
npm run dev
```
Also needs `VITE_CLOUDINARY_CLOUD_NAME` and `VITE_CLOUDINARY_UPLOAD_PRESET` for property
photo uploads — these are not secrets (an unsigned upload preset is designed to be
called directly from the browser), so they're safe to commit to `.env.example` as
placeholders, unlike everything in the Worker's secrets list below. Cloudinary console →
Settings → Upload → Upload presets → create one with **Signing Mode: Unsigned**.

## Setup — Worker
```bash
cd worker
npm install
npx wrangler login
```

**Get a Firebase service account key** (this replaces the Admin SDK credentials Cloud
Functions used automatically):
1. Firebase console → your project → gear icon → Project Settings → **Service Accounts**
2. **Generate new private key** → downloads a JSON file
3. Set it as a Worker secret (paste the *entire* file contents when prompted):
   ```bash
   npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON
   ```
4. Also set your Resend key:
   ```bash
   npx wrangler secret put RESEND_API_KEY
   ```

**Deploy the Worker:**
```bash
npx wrangler deploy
```
This prints your Worker's URL, something like `https://leadflow-api.<your-subdomain>.workers.dev`.
Put that in the frontend's `.env` as `VITE_WORKER_URL` (no trailing slash).

**Local dev** (optional, runs the Worker on your machine instead of deployed):
```bash
npx wrangler dev
```
Requires a `.dev.vars` file in `worker/` with the same two secrets in `KEY=value` form —
never commit this file (already in `.gitignore`).

## Deploy Firestore rules + indexes (unchanged from before, still via Firebase CLI)
```bash
firebase deploy --only firestore:rules,firestore:indexes
```

## Auth flow, end to end
1. **`/signup`** — the frontend creates the user's own Firebase Auth account
   directly (`createUserWithEmailAndPassword`, ordinary self-service, no privileged
   operation). It then calls `POST /api/company-signup` on the Worker with that user's
   ID token. The Worker verifies the token, confirms this uid doesn't already have a
   `userProfiles` doc (can't be replayed), and creates the `companies/{companyId}` doc +
   makes them its first admin.
2. **`/invite`** (admin only) — calls `POST /api/invite-user`. The Worker verifies the
   **caller's** own admin role server-side (never trusts what the client claims about
   itself), creates the invitee's Firebase Auth account via the Identity Toolkit REST
   API (no Admin SDK needed), writes their `userProfiles` + `users` (+ `consultants` if
   applicable) docs, generates a password-reset link, and emails it via Brevo.
   - If the Brevo send fails, the account and Firestore docs are still created
     successfully — the response includes the raw reset link so you can share it
     manually instead of losing the invite entirely.
3. Invitee clicks the link, sets their password, signs in at `/login` — their profile
   doc is already in place, so they land straight in the workspace.

## Email Automation flow, end to end
1. **`/email-templates`** — create HTML templates with `{{fullName}}` / `{{consultantName}}`
   placeholders. Stored in `companies/{id}/emailTemplates`.
2. **`/automation`** — build a sequence: pick a trigger (currently just "when a new lead
   is created"), add ordered steps referencing a template + a delay in days.
3. **Enrollment** happens client-side the moment a lead is created (`LeadForm.jsx` and
   `CSVImport.jsx` both call `src/lib/enrollment.js`), which queries active sequences
   matching the trigger and writes a `sequenceEnrollments` doc per match, starting at
   step 1 with `nextSendAt` set from that step's delay.
4. **Sending** is Worker-only — `worker/src/routes/sendSequenceEmails.js` runs on a
   Cloudflare Cron Trigger every hour (`wrangler.toml`), scans every company's due
   enrollments in one `collectionGroup` query, sends the current step's email via Brevo,
   personalizes the placeholders, logs an `email_sent` timeline event + notification,
   and advances to the next step (or marks the enrollment `completed`).
   - Enrollment writes are the one place the client is trusted (matching the
     timeline/notifications tradeoff below) — but advancing a step, marking one
     complete, or sending the actual email is only ever done by the Worker's service
     account, which bypasses Firestore rules entirely.
5. **Testing without waiting an hour**: the Automation page has a "Send due emails now"
   button (admin only) that calls `POST /api/trigger-sequences` — same logic the cron
   runs, just on demand.
6. **Open/click tracking** — before sending, `injectTracking()` in `sendSequenceEmails.js`
   rewrites every `<a href="...">` in the email to route through
   `GET /track/click?url=...&companyId=...&leadId=...` first (logs `email_clicked`, then
   302-redirects to the real destination), and appends an invisible 1×1 pixel pointing at
   `GET /track/open?...` (logs `email_opened`). Both are plain Worker HTTP routes — no
   auth on them, since email clients loading an image or following a link can't send a
   Firebase ID token. `WORKER_URL` in `wrangler.toml` must be set to your actual deployed
   Worker URL for these links to resolve correctly.

## Daily follow-up scan
`worker/src/routes/dailyFollowUpScan.js` runs once a day (06:00 UTC, `wrangler.toml`),
finds every lead across every company with `nextFollowUpDate <= now`, groups them by
company, and writes ONE summary notification per company (not one per lead — avoids
spamming the bell). Admins can also run it on demand from the Automation page's "Run
follow-up scan now" button.

**A real correctness fix made while building this**: Firestore only allows one field per
query to have an inequality filter (`<`, `<=`, `>`, `>=`, `!=`, `not-in` all count). The
original design doc's pseudocode combined `status not-in [...]` with `lastContactDate <=`
— two different fields, both inequalities — which Firestore would reject at query time.
The actual query here filters only on `nextFollowUpDate <= now` (one inequality field),
then excludes `closed`/`lost` leads in application code after fetching, not in the query
itself. Worth knowing if you ever add more filters to this kind of cross-company scan.

AI-assisted follow-up draft generation (`generateFollowUpDrafts` from the original PRD)
is now wired in: for each due lead, the scan generates a grounded AI draft (same
`buildEmailContext`/`generateAIText` the on-demand AI Email Writer uses) and saves it
directly on the lead doc as `pendingFollowUpDraft`. The lead's profile page shows a
banner when this field is present — "Review draft" loads it straight into the AI Email
Writer panel (pre-filled, ready to edit and send); "Dismiss" clears it without acting on
it. One AI failure for a single lead never blocks the notification for the rest — the
consultant still finds out the follow-up is due even if that particular draft failed to
generate. There's deliberately no concurrency limit or batching on the AI calls here —
fine at the lead volumes this app is built for, worth revisiting if that changes.

## AI Email Writer
On any lead's profile, an admin or consultant can generate a grounded, editable email
draft rather than a generic "write an email" prompt.

**The abstraction**: `worker/src/lib/aiProvider.js` exports one function,
`generateAIText(env, { systemPrompt, userPrompt })`, that dispatches to whichever
provider `AI_PROVIDER` is set to in `wrangler.toml`. **Gemini is the default** — its
free tier (up to 1,500 requests/day) is far more generous than OpenAI's for this stage.
OpenAI is also fully implemented and available by switching that one config value back;
`anthropic` and `deepseek` are stubbed (they throw a clear "not yet implemented" error)
so the interface is real without pretending four integrations exist before the feature
itself is proven. Swapping providers means adding one function to this file, not
touching anything that calls it.

**Grounding (the production-level requirement from the spec)**: `worker/src/lib/aiContext.js`
builds the prompt from only the facts that actually exist in Firestore — lead name,
pipeline stage, budget, property name/location, price (only if the "mention price"
checkbox is on AND the property has one), consultant name, and the 5 most recent
timeline events. The system prompt explicitly instructs the model to never invent a
price, date, location, or any other specific detail, and to flag missing information
with a bracketed note instead of guessing. Nothing about this is enforced by the model
itself — it's a prompting discipline, not a hard guarantee — but it's the same
discipline the spec called for.

**The flow**:
1. `POST /api/ai/generate-email` (`worker/src/routes/aiEmailWriter.js`) — verifies the
   caller, fetches the lead (scoped to the caller's own company — there's no way to
   target another company's lead through this route), its property, its assigned
   consultant, and its recent timeline, builds the grounded prompt, and returns
   `{ subject, body }`.
2. The panel on the lead profile (`src/components/leads/AIEmailWriter.jsx`) lets you set
   purpose / tone / CTA / length / mention-price / urgency / WhatsApp-CTA, generates a
   draft, and shows it in editable fields.
3. **Regenerate variants** ("Shorter", "More persuasive", "More casual", "More premium",
   "WhatsApp version") all call the same route again with a `regenerateInstruction` and
   the current draft attached as `previousDraft` — the model revises what's there rather
   than starting over, matching the spec's "Regenerate should actually mean something."
4. **Send** calls `POST /api/send-manual-email` (`worker/src/routes/sendManualEmail.js`)
   — a new one-off send path, separate from the sequence engine, using the same Brevo +
   tracking-injection code (now shared via `worker/src/lib/brevo.js` and
   `worker/src/lib/emailTracking.js`, extracted out of `sendSequenceEmails.js` so both
   paths use identical logic). Logs the same `email_sent` timeline event and notification
   a sequence email would, so it's indistinguishable in the lead's history or Analytics.

**Setup**: get a free API key at aistudio.google.com → Get API Key, then:
```bash
cd worker
npx wrangler secret put GEMINI_API_KEY
npx wrangler deploy
```
If `GEMINI_MODEL` in `wrangler.toml` (`gemini-2.0-flash`) ever starts 404ing, Google has
likely renamed the current free-tier model — check ai.google.dev for the current name
and update that one value, no code changes needed.

**Deliberately not built in this pass**: company-level "AI Brand Voice" settings and
the multi-provider benchmark comparison. Both are meaningful follow-on work, but
building them before the core writer/send flow was proven would have repeated the
"too much at once, nothing tested" mistake from earlier in this build. (The third
originally-deferred item, the "Recommend Next Action" assistant, is now built — see
below.)

## Recommend Next Action
The proactive half of the AI Sales Assistant vision — not "write me an email" but "what
should I do about this lead, and why." Lives as a card on the lead profile, next to the
AI Email Writer.

- **`worker/src/routes/recommendAction.js`** — same grounding and company-scoping as the
  email writer (lead fetched at the caller's own company, property/consultant/timeline
  gathered the same way), but asks the model to return strict JSON —
  `{ action, reason, channel, approach }` — instead of email prose, so the frontend can
  render it as a structured card. `worker/src/lib/aiContext.js` gained
  `buildRecommendationContext()` and `parseRecommendationOutput()` for this; the fact-
  gathering logic (`buildLeadFacts`) is now shared between the email writer and the
  recommender rather than duplicated.
- If the model doesn't return valid JSON, `parseRecommendationOutput` falls back to a
  `{ raw: text }` shape instead of throwing — the card shows a plain error rather than
  crashing.
- **"Generate Email" / "Generate WhatsApp"** on the recommendation card don't just copy
  text in — they remount the AI Email Writer with `autoGenerate`/`autoGenerateWhatsapp`
  set, so it actually calls the AI again using the recommendation's suggested approach
  as an instruction, producing a draft grounded in both the lead's facts and the
  recommendation's reasoning. `AIEmailWriter.jsx` gained `initialCta`, `approachNote`,
  `autoGenerate`, and `autoGenerateWhatsapp` props for this — the same remount-with-key
  pattern already used for loading a pending follow-up draft.

## Campaign Manager
Distinct from Automation's per-lead, trigger-based sequences — a campaign is a one-time
blast to a segment of leads: pick an audience (source / status / "interested in this
property"), a template, optionally a property to reference, and send now or schedule.

- **`src/components/campaigns/CampaignForm.jsx`** — the audience filters compute a live
  match count client-side against already-loaded leads as you adjust them, so you see
  the size of the send before creating it. It also flags how many matching leads have no
  email on file (those are silently skipped at send time, not an error).
- **Sending logic lives entirely in the Worker** (`worker/src/routes/sendCampaign.js`,
  `runCampaignSend`), shared by two paths: `POST /api/send-campaign-now` (the "Send now"
  button) and the scheduled Cron scan (`runDueCampaigns`, checked every hour alongside
  the sequence sender). Both resolve the audience via a new `queryDocs()` helper in
  `firestore.js` (equality-filtered subcollection query — audience matching only ever
  needs equality, so it never runs into Firestore's one-inequality-field limit), send via
  the same shared Brevo + tracking code the sequence engine and AI Email Writer use, and
  update the campaign's `status`/`sentAt`/counts afterward.
- **One lead failing to send doesn't abort the whole campaign** — `sendCampaign.js`
  catches per-lead errors and keeps going; the final `sentCount` vs `recipientCount`
  reflects any shortfall rather than the whole thing failing on one bad address.
- **"Check scheduled campaigns now"** button on the Campaigns page (admin only) runs the
  same scan the hourly Cron does, for testing a scheduled campaign without waiting.
- Templates used in a campaign also support a `{{propertyName}}` placeholder (in addition
  to `{{fullName}}`/`{{consultantName}}`) when the campaign has a property attached.

## AI Brand Voice
Company-level settings (admin only, `/settings`) that shape every AI-generated email and
recommendation: tone, brand name, target audience, preferred greeting, phrases to avoid,
preferred CTA, and a signature. Stored as `aiBrandVoice` directly on the `companies/{id}`
doc — no new collection or Firestore rule needed, since admin write access to the company
doc already existed.

- **`buildBrandVoiceSection()`** in `worker/src/lib/aiContext.js` turns whatever's filled
  in into a prompt section — same discipline as everything else here: a field left blank
  produces no mention of it at all, never a placeholder or a guess.
- Wired into all three AI call sites: the on-demand **AI Email Writer**, **Recommend
  Next Action**, and the **daily follow-up scan's** draft generation (fetched once per
  company per scan run, not once per lead, to avoid redundant reads).
- The brand voice's `tone` field overrides whatever tone was picked in the AI Email
  Writer's UI, since it reflects a company-wide decision rather than a per-email choice.

## Per-user notification targeting
Notifications now carry an optional `userId` — set to the lead's assigned consultant for
status changes, WhatsApp clicks, sequence/manual/campaign-adjacent sends tied to a
specific lead, and email clicks. Left `null` (visible to everyone) for company-wide
events: new leads, CSV imports, the daily follow-up scan's summary, campaign-sent
notifications.

- **Admins still see everything**, regardless of `userId` — the filtering only narrows
  things down for non-admins.
- **Filtering happens client-side in `TopNav.jsx`**, not via a Firestore query — fetches
  a pool of 40 recent notifications, filters to `userId == null || userId == me` (or
  everything, for admins), then shows the top 10. Simpler than trying to express an
  "OR null" condition in a Firestore query, and the pool is generous enough that a
  consultant doesn't end up with a near-empty list after filtering.
- No new Firestore rule needed — read/write access didn't change, just an added field.

## Campaign-level analytics
A real gap was caught and fixed while building this: campaign emails' tracking
pixel/click URLs didn't carry a `campaignId`, so there was no way to attribute an open or
click back to a specific campaign versus a regular sequence email. Fixed by threading
`campaignId` through `injectTracking()` (`worker/src/lib/emailTracking.js`) into both the
pixel and click-redirect URLs, and logging it in the `email_opened`/`email_clicked`
timeline event's `meta` (`worker/src/routes/tracking.js`) — matching what `email_sent`
already carried.

- **`src/hooks/useCampaignPerformance.js`** — same collectionGroup/1000-event-window
  approach as `useEmailPerformance`, grouped by `meta.campaignId` instead of summed
  overall. Events without a `campaignId` (regular sequence/manual sends) are naturally
  excluded, no extra filtering needed.
- New "Campaign Performance" table on the Analytics page: sent/opened/clicked/open
  rate/click rate per sent campaign.

## PDF / Excel export
Analytics now has three export buttons: CSV (existing), PDF (`jspdf` + `jspdf-autotable`),
and Excel (`exceljs`) — all three cover the same four sections (Email Performance, Lead
Sources, Consultants, Campaigns).

**A dependency decision worth knowing about**: the obvious choice for "Excel export" is
the `xlsx` (SheetJS) npm package, but it has two long-standing high-severity
vulnerabilities (prototype pollution, ReDoS) with **no fix published to npm** — SheetJS
only ships patches to their own CDN, not the npm registry. Rather than ship a known,
unpatched vulnerability, this uses `exceljs` instead, which doesn't carry that issue.
`jspdf`/`jspdf-autotable` were pinned to their newer major versions (`^4.2.1`/`^5.0.8`)
specifically because their default installed versions had a critical vulnerability via a
bundled `dompurify` dependency, fixed in the versions actually specified here.

**Update — both since resolved** (see "Launch readiness" below for the details): the
`undici`/`vite` findings mentioned here were fixed via a deliberate Firebase 10→11 and
Vite 5→6 upgrade later in this same build, and the bundle-size note below was addressed
by code-splitting these export libraries so they only load when actually used.

**Bundle size**: `jspdf` pulls in `html2canvas` and `dompurify` as dependencies even
though this app only uses its text/table drawing API, not its HTML-to-PDF rendering
feature. Rather than let that inflate the initial load for everyone, `jspdf`,
`jspdf-autotable`, and `exceljs` are now dynamically imported only when their respective
export button is clicked — confirmed in the build output as separate chunk files, not
part of the main bundle.

## What's built (MVP scope)
- **Dashboard** — re-themed to the navy/blue "LeadFlow" visual identity (see mockup),
  with real KPI cards, a Lead Conversion Funnel, a Lead Sources donut chart (recharts),
  a Recent Activity feed (via a `collectionGroup` query across lead timelines), and
  Quick Actions
- **Leads** — list + "+ Add lead" form + **CSV Import** (bulk load via `papaparse`,
  batched Firestore writes, template download, consultant-name matching) + individual
  profile with live timeline + WhatsApp click-to-chat (logs the click + a timeline event)
- **Pipeline** — drag-and-drop Kanban across all 7 stages (`@dnd-kit`)
- **Properties** — card grid + admin "+ Add property" form with real photo upload
  (Cloudinary, unsigned preset, client-side direct upload — no Worker involved)
- **Consultants** — admin roster (live-computed lead count + conversion rate) and each
  consultant's personal `/my-dashboard`
- **Email Templates** — create/edit HTML templates with a live preview and placeholder support
- **Email Automation** — build multi-step sequences, auto-enrollment on lead creation,
  hourly Worker-driven sending via Brevo, manual "send now" trigger for testing, and
  open/click tracking (rewritten links + invisible pixel, both logged to the lead's
  timeline and the notification bell)
- **Daily follow-up scan** — a Worker Cron job finds every lead with a due follow-up
  across every company, generates an AI draft for each one, and writes one summary
  notification per company; admin can also run it on demand. A banner on the lead's
  profile loads the draft straight into the AI Email Writer for review
- **Analytics** — Email Performance, Lead Source Performance, Consultant Performance,
  and Campaign Performance, all computed from real data. Export to CSV, PDF, or Excel
- **AI Email Writer** — grounded, editable email drafts per lead (Gemini wired as the
  default provider, OpenAI also fully implemented, both swappable via one config value),
  shaped by company-level AI Brand Voice settings, regenerate-with-instruction variants,
  WhatsApp version, one-off send via a new manual-send Worker route
- **Recommend Next Action** — proactive AI assistant on the lead profile: analyzes the
  lead's facts and recent activity, returns a structured recommendation (action/reason/
  channel/approach), with one-click "Generate Email"/"Generate WhatsApp" that feeds the
  recommendation straight into the AI Email Writer
- **AI Brand Voice** — company-level settings (`/settings`, admin only) shaping tone,
  greeting, phrases to avoid, preferred CTA, and signature across every AI-generated
  email and recommendation
- **Campaign Manager** — one-time templated blasts to a lead segment (source/status/
  property filters), send now or schedule, Worker-driven sending shared with the
  sequence engine's Brevo/tracking code, with per-campaign open/click attribution
- **Notifications** — the bell in the top nav is live: new leads, status changes,
  WhatsApp clicks, CSV imports, sequence emails, and campaigns all write a notification.
  Clicking one marks it read and jumps to the relevant lead. Per-user targeting: admins
  see everything, non-admins see company-wide events plus anything targeted at them
  specifically (their assigned leads' activity)
- **Auth** — signup, login, invite (Cloudflare Worker + Brevo), all described above
- **Responsive layout** — sidebar collapses to an off-canvas drawer below `md` breakpoint,
  tables scroll horizontally instead of squeezing illegibly


## Known tradeoffs — client-side writes
Three things are currently written directly by the client rather than a trusted server,
because we're not running Cloud Functions:
- **Lead timeline** (`LeadForm.jsx` on create, `PipelineBoard.jsx` on status change,
  `LeadProfile.jsx` on WhatsApp click)
- **Notifications** (same three places, via `src/lib/notifications.js`)
- **Sequence enrollment** (`src/lib/enrollment.js`, called from `LeadForm.jsx` and
  `CSVImport.jsx`) — creating the *enrollment record* is client-side, but everything
  that happens after — advancing a step, sending the actual email, marking one
  complete — is Worker-only

Firestore rules still restrict all three to signed-in members of the same company, and
none can be edited or deleted once created by the client — but a determined user could
technically fabricate an entry via the browser console. Moving these to server-side
writes (new Worker routes the client calls instead of writing directly) is a reasonable
hardening step once the core flows are validated end-to-end — not urgent for an
internal team tool.

## Not yet built (paused — see below)
- Anthropic/DeepSeek AI providers (stubbed in `aiProvider.js` — same interface, just not
  implemented), plus the multi-provider benchmark comparison. Deliberately paused for now.

## Launch readiness
See **`LAUNCH_CHECKLIST.md`** for everything beyond the code: hosting the frontend
(it's only ever run via `npm run dev` so far — not publicly hosted anywhere yet),
custom domain setup, a security review, and a full smoke-test walkthrough.

**One load-bearing fix made during this pass**: the Worker's CORS was wide open
(`ALLOWED_ORIGINS = ['*']`) and, on top of that, had a real bug — once a real allowlist
was set, the code would have echoed back whatever `Origin` header the request claimed
rather than actually checking it against the list. Both are fixed now: CORS validates
against a real allowlist (currently just `localhost:5173`), which means **the live
production frontend won't be able to call the Worker at all until its real URL is added
to that list** — see Section 0 of the launch checklist, it's the one step guaranteed to
break things if skipped.

### This pass also closed out the rest of the backlog
- **Denormalized consultant metrics** — `worker/src/routes/recomputeConsultantMetrics.js`
  recomputes every consultant's `assignedLeadCount`/`conversionRate` from real lead data,
  runs on the same hourly Cron tick as everything else, skips the write entirely when
  nothing changed (avoids needless writes every tick), and has a manual "Recompute now"
  button on the Consultants page. The live client-side computation on that page is
  unchanged and still primary — it's more real-time than an hourly batch job; the stored
  field exists for other parts of the system that need consultant performance without
  pulling every lead.
- **Code-splitting PDF/Excel export** — `jspdf`, `jspdf-autotable`, and `exceljs` are now
  dynamically imported only when their respective export button is clicked, confirmed by
  checking the build output: they appear as separate chunk files, not bundled into the
  main app.
- **Firebase 10→11, Vite 5→6 upgrade** — done deliberately and incrementally rather than
  jumping straight to the latest majors (Firebase 12, Vite 8): `@vitejs/plugin-react`'s
  latest version requires Vite 8 plus a whole new Rolldown-based toolchain, which was too
  large a shift to take on blind; Vite 6 with `@vitejs/plugin-react@5` was the safer
  supported combination and cleared the flagged vulnerability without it. This cleared
  every high/critical `npm audit` finding (down to 4 moderate, none blocking). **Caveat**:
  this was verified by a successful build using the exact Firebase APIs this app already
  calls (stable across v9–v12) — not by live-testing against a real Firebase project,
  since that requires a live browser session this environment doesn't have. Test the
  actual auth/Firestore flow after upgrading, same as the smoke test in the launch
  checklist already asks for.
- **Removed dead code**: `firebase/functions` (`getFunctions`) was still imported in
  `src/lib/firebase.js` from before the Cloudflare Worker pivot, never actually used
  since — removed, with a comment explaining why, so nobody reaches for `httpsCallable()`
  by accident later.

Note on Analytics: Email Performance is computed from the last 1,000 timeline events
across the whole company (a fixed window, not a true all-time total) — fine at current
volume, but worth revisiting with a proper aggregation approach if the company ever
generates enough email activity to blow past that window.

## Google Sheets integration
**Settings → Integrations → Google Sheets** (admin only). Connect an existing Google
Spreadsheet and LeadFlow imports its rows as leads — the website, landing page, or form
feeding that sheet needs no changes.

**Flow:** Connect Google Account → pick Spreadsheet → pick Worksheet → map columns →
Save & Start Sync. Rows already in the sheet are imported on the first sync; after that,
only rows added since. Imported leads get a `lead_created` timeline event, auto-enroll
in matching active sequences, and one summary notification fires per sync.

**How it works**
- OAuth runs entirely in the Worker (`worker/src/lib/googleSheets.js`,
  `routes/googleOAuth*.js`); the client secret never reaches the browser. The frontend asks
  `/api/google/oauth-init` for a consent URL (a one-time `state` token is stored in
  `oauthStates`), redirects to Google, and Google returns to `/api/google/oauth-callback`.
- The **refresh token** is stored in `companies/{id}/integrations/googleSheetsSecrets`.
  Firestore rules deny all client reads of that doc (and all client writes to the whole
  `integrations` path). The non-secret config (`googleSheetsConfig`) is company-readable so
  the UI can render it; every change to it goes through the Worker.
- **Sync** (`routes/syncGoogleSheets.js`) runs on the hourly Cron tick, plus a manual
  "Sync now". It re-reads the whole sheet and imports rows past the last-synced count.
  It is polling-based — Google Sheets can't push to a simple OAuth app — so new leads appear
  within the hour, not instantly.
- Rows without a mapped name are skipped. An unrecognized/empty `source` defaults to
  `website`. Budget isn't mapped yet.

**Setup (one-time, you)**
1. Google Cloud Console → create/select a project → **APIs & Services → Library** → enable
   **Google Sheets API** and **Google Drive API**.
2. **OAuth consent screen** → External → fill in app name/support email → add scopes
   `.../auth/spreadsheets.readonly` and `.../auth/drive.metadata.readonly` → while in
   **Testing**, add every Google account that will connect as a **test user** (limit 100).
3. **Credentials → Create credentials → OAuth client ID → Web application.** Under
   *Authorized redirect URIs* add exactly:
   `https://leadflow-api.leadflow-crm.workers.dev/api/google/oauth-callback`
4. Put the **Client ID** in `worker/wrangler.toml` (`GOOGLE_CLIENT_ID`) and the **Client
   secret** in a Worker secret: `cd worker && npx wrangler secret put GOOGLE_CLIENT_SECRET`
5. Set `FRONTEND_URL` in `wrangler.toml` to where the app is hosted (default is
   `http://localhost:5173`), then `npx wrangler deploy`.
6. `firebase deploy --only firestore:rules,firestore:indexes` (new `integrations` rules and
   index).

**Known limits:** in Testing mode only listed test users can connect; letting arbitrary
companies connect their own Google accounts requires Google's OAuth verification (privacy
policy URL, homepage, and review, since these scopes are classed sensitive). Drive access
is metadata-only, but a narrower Google Picker + `drive.file` flow would be more
privacy-friendly. Whole-sheet re-reads are fine for lead sheets but not for huge ones.
This was verified by build and syntax checks only — it needs a live end-to-end test against
real Google credentials, which I can't do from here.
