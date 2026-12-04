# LeadFlow CRM — Launch Checklist

This covers everything beyond the code itself: hosting, domains, security review, and a
final smoke test. Work through it top to bottom — the first section is the one thing
that will actually break the app in production if skipped.

---

## 0. ⚠️ Do this first — it will break production if skipped

The Worker's CORS policy was just tightened (see `worker/src/index.js`) so it no longer
accepts requests from any website — only from origins explicitly listed in
`ALLOWED_ORIGINS`. **Right now that list only contains `http://localhost:5173`.**

Once you deploy the frontend somewhere public (Section 2), you must:
1. Open `worker/src/index.js`
2. Uncomment/add your real production URL to `ALLOWED_ORIGINS`, e.g.:
   ```js
   const ALLOWED_ORIGINS = [
     'http://localhost:5173',
     'https://leadflow.ogadaveconcepts.com.ng'
   ];
   ```
3. Redeploy: `cd worker && npx wrangler deploy`

Until you do this, **every Worker API call from your live site will fail** — signup,
invite, AI Email Writer, Recommend Next Action, campaigns, everything that isn't a
direct Firestore read/write from the browser.

---

## 1. Firebase production readiness
- [ ] Firestore is in production mode (should already be — confirmed earlier in this build)
- [ ] Firebase console → Authentication → Settings → **Authorized domains** — add your
      real production domain (e.g. `leadflow.ogadaveconcepts.com.ng`). Auth will silently
      reject sign-in attempts from an unlisted domain.
- [ ] Confirm you're comfortable staying on the Spark (free) plan — this architecture
      deliberately avoids anything that requires Blaze (no Cloud Functions), so there's
      no billing requirement from Firebase itself. Firestore's free-tier quotas
      (50K reads/20K writes/20K deletes per day) are worth knowing as your usage grows.

## 2. Frontend hosting
The frontend has only ever been run via `npm run dev` — it isn't publicly hosted
anywhere yet. Since the Worker is already on Cloudflare, **Cloudflare Pages** is the
natural fit (same ecosystem, free tier, straightforward deploy):

```bash
npm install -g wrangler   # if not already installed
npm run build             # produces the dist/ folder
npx wrangler pages deploy dist --project-name=leadflow-crm
```

Or connect your GitHub repo in the Cloudflare dashboard (Workers & Pages → Create →
Pages → Connect to Git) for automatic deploys on every push — build command
`npm run build`, output directory `dist`.

**Either way, set these environment variables in the Pages project settings**
(Settings → Environment variables) — they won't be picked up from your local `.env`
automatically:
- `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`,
  `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`,
  `VITE_FIREBASE_APP_ID`
- `VITE_WORKER_URL` (your deployed Worker's URL)
- `VITE_CLOUDINARY_CLOUD_NAME`, `VITE_CLOUDINARY_UPLOAD_PRESET`

Then come back and do **Section 0** — add the resulting `*.pages.dev` URL (or your
custom domain once set up) to the Worker's `ALLOWED_ORIGINS`.

### Custom domain (optional but recommended for a real launch)
Cloudflare Pages → your project → Custom domains → add e.g.
`leadflow.ogadaveconcepts.com.ng` (works cleanly since you already manage that domain's
DNS through the same Cloudflare account as the Worker). Update Firebase's Authorized
domains and the Worker's `ALLOWED_ORIGINS` to match once this is live.

## 3. Security review
- [x] Worker CORS tightened to a real allowlist (done above — just needs your domain added)
- [ ] **Email deliverability**: Brevo's sender is currently a personal Gmail address
      (`virtuousdave32@gmail.com`, hardcoded in `worker/src/lib/brevo.js`). For a real
      launch, verify a domain-based sender in Brevo (e.g. `team@ogadaveconcepts.com.ng`)
      — better deliverability, and looks far more credible to recipients than a Gmail
      "from" address on a business tool. Update `SENDER_EMAIL`/`SENDER_NAME` in that
      file once you have one.
- [ ] **No rate limiting on public-facing endpoints** — `/api/company-signup` and
      `/api/invite-user` have no throttling. Low risk while this is just your own team,
      but worth knowing before pointing this at the public internet at any scale.
      Cloudflare has built-in rate-limiting rules you can add later without touching code.
- [ ] Confirm all Worker secrets are set (`FIREBASE_SERVICE_ACCOUNT_JSON`,
      `BREVO_API_KEY`, `GEMINI_API_KEY`) — check with `npx wrangler secret list` (shows
      names, never values).
- [ ] Double check `.env` is not committed anywhere (it's in `.gitignore` — confirm if
      you've pushed this to GitHub, that `.env` never made it into a commit).

## 4. Data & compliance (worth knowing, not something I can build for you)
- [ ] **No Terms of Service or Privacy Policy page exists.** You'll be storing real
      people's names, phone numbers, and emails (your leads) — worth having basic legal
      pages before this handles real customer data at any scale, and worth understanding
      Nigeria's NDPR (Data Protection Regulation) obligations for a tool handling
      personal data of Nigerian consumers.
- [ ] **No backup strategy configured.** Firestore doesn't back itself up automatically.
      Consider Firestore's scheduled export feature (Google Cloud Console → Firestore →
      Backups) once there's real data worth protecting.
- [ ] **No error monitoring/alerting.** If a Cron job (sequence sends, follow-up scan,
      metrics recompute) silently starts failing, nobody gets notified — you'd only find
      out by checking `npx wrangler tail` or the Cloudflare dashboard's Worker logs
      manually. Fine for now; worth revisiting (e.g. a simple alert-on-error webhook) if
      this becomes business-critical.

## 5. Final smoke test
Walk through this once, end to end, on the real production URL (not localhost) before
calling it launched:
- [ ] Sign up a fresh workspace, confirm you land on the Dashboard as admin
- [ ] Invite a second account as a consultant, confirm the invite email arrives
      (or the manual-share fallback link works if Brevo fails)
- [ ] Add a lead manually, confirm it appears on the Dashboard and Pipeline
- [ ] Drag the lead through a pipeline stage, confirm the Timeline and notification bell
      both reflect it
- [ ] Create an email template, build a sequence, confirm a new lead auto-enrolls
- [ ] Use "Send due emails now" on Automation, confirm the email actually arrives and
      the Timeline shows `email_sent`
- [ ] Open the email, click a link in it, confirm `email_opened`/`email_clicked` show
      up on the lead's Timeline
- [ ] Try the AI Email Writer on a lead — confirm Gemini responds (this is the one
      external dependency most likely to need a fresh look if Google renames the
      free-tier model again — see the AI Email Writer section in README.md)
- [ ] Try Recommend Next Action on the same lead
- [ ] Set AI Brand Voice in Company Settings, regenerate a draft, confirm the tone/
      signature actually changed
- [ ] Create a campaign, send it, confirm it shows up correctly on the Analytics page's
      Campaign Performance table
- [ ] Export Analytics as CSV, PDF, and Excel — confirm all three actually open correctly
- [ ] Upload a property photo, confirm it appears on the property card
- [ ] Check the notification bell as both an admin and a consultant account — confirm
      the consultant sees less than the admin (per-user targeting working)
- [ ] Shrink the browser window / test on an actual phone — confirm the sidebar
      collapses and nothing overlaps illegibly

## 6. Google Sheets integration (added after the first checklist pass)
- [ ] Complete the Google Cloud setup in README.md → "Google Sheets integration"
      (APIs enabled, consent screen, OAuth client, redirect URI, secret set).
- [ ] Set `FRONTEND_URL` in `worker/wrangler.toml` to your real hosted URL and redeploy,
      or the OAuth callback will send people back to localhost.
- [ ] Add every connecting Google account as a **test user** until the app is verified.
- [ ] Smoke test: connect a sheet, map columns, "Sync now", confirm leads appear with a
      `lead_created` timeline entry and the notification fires.
