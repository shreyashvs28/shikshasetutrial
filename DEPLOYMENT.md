# Deploying ClassRefer to Vercel + Supabase

Step by step, from empty accounts to a live site. Plan on about two hours the first
time, most of it waiting for DNS and the email domain to verify. When the site is up,
work through [LAUNCH-CHECKLIST.md](LAUNCH-CHECKLIST.md) before you tell anyone about it.

You need accounts on:

- Vercel. Use the **Pro** plan for a business: Hobby is for personal, non-commercial use,
  and it can start the daily cron job any time within the scheduled hour.
- Supabase.
- Resend.
- A domain registrar. The guide uses `classrefer.in` as the domain; use your own.
- Google Cloud (optional, only for Google sign-in).

Run the commands on your own machine, from the project folder, with Node 22.18 or newer.

## How the pieces fit

| Piece                    | Where                                       | Notes                                                                              |
| ------------------------ | ------------------------------------------- | ---------------------------------------------------------------------------------- |
| App (pages, API, jobs)   | Vercel, functions in Mumbai (`bom1`)        | `vercel.json` sets the region and the daily cron                                   |
| Database                 | Supabase Postgres, Mumbai (`ap-south-1`)    | App connects through the transaction pooler; migrations through the session pooler |
| Receipt files (optional) | Supabase Storage, private `receipts` bucket | The app creates the bucket on the first upload                                     |
| Email                    | Resend, from your own domain                | Account emails, notifications, invites                                             |
| Daily job                | Vercel Cron, 00:30 UTC (06:00 IST)          | `GET /api/jobs/expire-coupons` with `CRON_SECRET`                                  |
| Health check             | `GET /api/health`                           | For uptime monitors; see [Monitoring](#8-monitoring)                               |
| Errors                   | Vercel runtime logs (+ optional webhook)    | `ERROR_WEBHOOK_URL` posts new errors to Slack or Discord                           |

Keep production and everything else apart. Previews and local development must **never**
use the production database: the seed wipes data, and tests create users.

## 1. Create the Supabase project

1. **New project.** Region: **South Asia (Mumbai)**. Choose a strong database
   password and keep it in your password manager.
2. **Connection strings.** Open **Connect**. You need two URLs, both on
   `aws-0-ap-south-1.pooler.supabase.com`:
   - **Transaction pooler** (port **6543**): the app's `DATABASE_URL` on Vercel.
     Serverless functions share it without running out of connections.
   - **Session pooler** (port **5432**): `MIGRATION_DATABASE_URL`. Prisma's migrations
     need a session connection, and the transaction pooler can't run them.

   Both look like
   `postgresql://postgres.<project-ref>:<password>@aws-0-ap-south-1.pooler.supabase.com:<port>/postgres`.
   If the password has symbols, URL-encode them (`@` becomes `%40`).
   Don't use the "direct connection" host: it's IPv6 only.

3. **TLS** needs nothing from you. The app and the Prisma CLI verify Supabase's
   certificate against the CA bundled in `src/server/db/certs`.
4. **Backups.** Daily backups are included on paid plans. Turn on Point-in-Time Recovery
   if you can: it lets you undo a bad migration to the minute.
5. **Storage keys (optional, for receipt files).** Project Settings → API Keys: copy the
   project URL and a **secret** key (`sb_secret_...`). Never use the publishable key.

The migrations lock the database down for Supabase's browser roles (`anon` and
`authenticated` get no access, RLS on). The app connects as the database owner.

## 2. Set up Resend

1. Add your domain in Resend (for example `mail.classrefer.in`) and add the DNS records
   it shows (SPF, DKIM, and the return-path MX). Wait until it says **Verified**.
2. Add a DMARC record at your DNS provider if you don't have one, for example
   `_dmarc.classrefer.in TXT "v=DMARC1; p=none; rua=mailto:you@classrefer.in"`. Gmail and
   Yahoo deliver bulk mail more reliably with one.
3. Create an API key with **Sending access** for that domain only.
4. `EMAIL_FROM` becomes something like `ClassRefer <no-reply@mail.classrefer.in>`.

Until the domain is verified, Resend delivers only to the Resend account's own address,
so invites and password links won't reach anyone else.

## 3. Generate the secrets

Run this twice, once for `BETTER_AUTH_SECRET` and once for `CRON_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Use different values for production and previews. Store them in your password manager.
Treat `BETTER_AUTH_SECRET` as permanent: changing it signs everyone out and makes the
stored two-factor secrets and Google tokens unreadable (see [Rolling back](#rolling-back)).

## 4. Fill in the production environment

Make a local file **outside the repository**, for example `~/classrefer-production.env`,
with the production values. You will use it to run migrations and create the admin
from your machine, and to paste the values into Vercel.

| Variable                    | Production value                                                   | Required          |
| --------------------------- | ------------------------------------------------------------------ | ----------------- |
| `DATABASE_URL`              | Transaction pooler URL (port 6543)                                 | Yes               |
| `MIGRATION_DATABASE_URL`    | Session pooler URL (port 5432)                                     | Yes, with 6543    |
| `DATABASE_POOL_MAX`         | Leave unset (5 per function instance)                              | No                |
| `RESEND_API_KEY`            | `re_...` from step 2                                               | Yes               |
| `EMAIL_FROM`                | `ClassRefer <no-reply@mail.classrefer.in>`                         | Yes               |
| `BETTER_AUTH_SECRET`        | From step 3                                                        | Yes               |
| `BETTER_AUTH_URL`           | `https://classrefer.in` (your real domain, https, no trailing `/`) | Yes               |
| `NEXT_PUBLIC_APP_URL`       | Same as `BETTER_AUTH_URL`                                          | Yes in production |
| `ADMIN_EMAILS`              | The admin's address(es), comma-separated                           | Yes               |
| `CRON_SECRET`               | From step 3                                                        | Yes in production |
| `ERROR_WEBHOOK_URL`         | Slack or Discord incoming-webhook URL                              | Recommended       |
| `SUPABASE_URL`              | `https://<project-ref>.supabase.co`                                | Optional (pair)   |
| `SUPABASE_SERVICE_ROLE_KEY` | `sb_secret_...`                                                    | Optional (pair)   |
| `GOOGLE_CLIENT_ID`          | From Google Cloud                                                  | Optional (pair)   |
| `GOOGLE_CLIENT_SECRET`      | From Google Cloud                                                  | Optional (pair)   |

Never set `SEED_DEMO_PASSWORD`, `SEED_ALLOW_WIPE` or `SHADOW_DATABASE_URL` in production.

Load it into a terminal and check it. First move `.env.local` aside, and put it back when
you've finished steps 5 and 7: variables set in the terminal win over env files, but
anything the production file leaves out would otherwise be filled in from your
development `.env.local`.

PowerShell:

```powershell
Rename-Item .env.local .env.local.off
Get-Content ~/classrefer-production.env | ForEach-Object {
  if ($_ -match '^\s*([A-Z_]+)\s*=\s*"?(.*?)"?\s*$') { Set-Item "Env:$($Matches[1])" $Matches[2] }
}
$env:NODE_ENV = "production"; npm run env:check
```

bash:

```bash
mv .env.local .env.local.off
set -a; . ~/classrefer-production.env; set +a
NODE_ENV=production npm run env:check
```

It must print `[ok]` twice and no `[fail]`. It also fails if `NEXT_PUBLIC_APP_URL` and
`BETTER_AUTH_URL` differ or `CRON_SECRET` is missing. Keep this terminal open for steps 5
and 7: the variables live only in this session. When you're done, close it and rename
`.env.local.off` back to `.env.local`.

Google sign-in (optional): in Google Cloud Console → APIs & Services → Credentials,
create an OAuth client ID (type "Web application"). Add the authorized redirect URI
`https://classrefer.in/api/auth/callback/google`, and publish the consent screen.

## 5. Apply the migrations

In the terminal from step 4 (production variables loaded):

```bash
npm run db:status   # lists the migrations; a new database has none applied
npm run db:deploy   # applies every migration in prisma/migrations
npm run db:status   # "Database schema is up to date!"
```

The Prisma CLI uses `MIGRATION_DATABASE_URL` when it's set, otherwise `DATABASE_URL`.

Do **not** run `db:seed`, `db:reset` or `db:migrate` against production. The seed
refuses `NODE_ENV=production`, but `db:reset` would drop everything.

### Later migrations

Every release that adds a folder under `prisma/migrations`:

1. Take a backup, or note the time for Point-in-Time Recovery (Supabase → Database →
   Backups).
2. Run `npm run db:deploy` with the production variables, **before** the new code goes
   live. This only works if the old code still runs against the new schema, so write
   migrations that add (new tables, nullable columns or columns with defaults, new enum
   values). Split a rename or a removal across two releases: add and backfill in the
   first, drop in the second, once no live code uses the old name.
3. Push or promote the release.
4. Check `/api/health`: `"migrations":{"status":"ok"}`. If it says `pending`, the code
   is live without its migration (step 2 was skipped): run `npm run db:deploy` now.
   `failed` means a migration stopped halfway; `npm run db:status` shows which one. Fix
   it with `npx prisma migrate resolve` (see the Prisma docs) before deploying again.

Vercel's build doesn't run migrations, on purpose: a preview build would migrate
production, and a failed migration would leave a half-deployed release.

## 6. Create the Vercel project

1. **Import** the Git repository in Vercel. Framework preset: Next.js. Leave the build
   command (`npm run build`), output and install command as detected.
2. **Settings → Build and Deployment → Node.js Version:** 22.x (or 24.x). `package.json`
   asks for 22.18 or newer.
3. **Settings → Functions:** the region comes from `vercel.json` (`bom1`, Mumbai, next to
   the database). Fluid compute on (the default).
4. **Settings → Environment Variables.** Add every variable from step 4 except
   `MIGRATION_DATABASE_URL` (only your machine needs it), with the **Production**
   environment ticked only. Mark the secrets as sensitive.
   `NEXT_PUBLIC_APP_URL` is baked into the browser code at build time, so redeploy after
   changing it.
5. **Preview environment.** Either:
   - give previews their own Supabase project (a staging database) and their own values
     for every variable, with `BETTER_AUTH_URL` and `NEXT_PUBLIC_APP_URL` set to a fixed
     preview domain (Settings → Domains → add `staging.classrefer.in` and assign it to a
     `staging` branch); or
   - don't set any variables for Preview. Preview builds then fail, which is safer than
     a preview pointed at production.

   Sign-in only works on the address in `BETTER_AUTH_URL`, so random
   `*-git-*.vercel.app` preview URLs can show pages but can't sign anyone in.

6. **Deploy** (push to the production branch, or "Redeploy"). The build connects to the
   database, because the sitemap lists live classes, so the migrations from step 5 must
   already be applied.

### Domain and HTTPS

1. Settings → Domains → add `classrefer.in` and `www.classrefer.in`. Set the apex as the
   primary domain and let `www` redirect to it (or the other way round, but then
   `BETTER_AUTH_URL` must be the `www` address).
2. Add the DNS records Vercel shows. Vercel issues the certificate automatically.
3. Use only that domain. The `<project>.vercel.app` address serves the same site, but
   sign-in there fails by design, because it isn't `BETTER_AUTH_URL`.

The app sends HSTS (one year) when `BETTER_AUTH_URL` is https. Make sure the domain is
the one you'll keep.

## 7. Create the first admin

Back in the terminal with the production variables:

```bash
npm run admin:create -- admin@classrefer.in "Your Name"
```

The address must be in `ADMIN_EMAILS`. The script creates the admin account and emails
a one-hour link to choose a password. If there's no email, check the Resend dashboard,
or use **Forgot password** on `/login`.

Then:

1. Open the link and choose a password (10+ characters).
2. Sign in. The app sends you to `/admin/security`: scan the QR code with an
   authenticator app (Google Authenticator, 1Password, Authy), enter the code, and
   **save the backup codes somewhere safe**. Two-factor can't be turned off, and admin
   sessions last 8 hours.

For a second admin, add the address to `ADMIN_EMAILS` in Vercel and in your local
production file, redeploy, and run the script again with that address. Removing an address from `ADMIN_EMAILS` (and
redeploying) takes admin access away at once.

## 8. Monitoring

### Health check

`GET https://classrefer.in/api/health` is public and never shows connection details:

```json
{
  "status": "ok",
  "database": { "status": "ok", "latencyMs": 12 },
  "migrations": { "status": "ok" },
  "dailyJob": { "status": "ok", "lastRunAt": "2026-11-25T00:31:04.120Z" },
  "release": { "commit": "3f2a9c1", "region": "bom1" }
}
```

- **200** when the database answers and has every migration this release expects.
  **503** (`"status":"degraded"`) when the database is unreachable or migrations are
  `pending` or `failed`.
- `dailyJob.status` is `ok`, `late` (no run in 26 hours), or `never`. It doesn't change
  the status code, so a fresh deploy isn't "down" before its first cron run.
- Results are cached for 5 seconds per instance, so frequent checks are cheap.

Set up an uptime monitor (Better Stack, UptimeRobot, or similar):

1. `https://classrefer.in/api/health` every 1-5 minutes, alert on non-200.
2. The same URL once an hour with a keyword alert when the body contains `"late"` or
   `"never"`, so a stopped cron gets noticed.
3. `https://classrefer.in/` every 5 minutes.

### Errors

Every error is written to the Vercel runtime logs as one JSON line with
`"level":"error"`, a `source` (`request`, `client`, `job`, `coupons`, `payouts`,
`receipts`, `admin`, `auth`, `notifications`, `disputes`, `health`), the route or
action, IDs where useful, a short stack, and the commit. Search for `"level":"error"`
in Vercel → Logs. The reporter (`src/server/monitoring.ts`) covers:

- uncaught errors in pages, route handlers, server actions and the proxy
  (`src/instrumentation.ts`)
- errors the app catches and turns into "try again" messages: coupon issue and status
  changes, payouts, disputes, receipt uploads, admin saves, invites
- the daily job and its steps, and background email delivery
- browser errors: error screens, uncaught exceptions and promise rejections from the
  site's own scripts, sent to `POST /api/client-errors` (same-origin only, 10 a minute
  and 200 a day per visitor). Errors that came from the server aren't sent twice.

Headers, cookies, query strings and request bodies are never logged. Email addresses
and long tokens are replaced in messages, and email addresses in stack traces.

**Alerts.** Set `ERROR_WEBHOOK_URL` to a Slack incoming webhook (Slack → Apps →
Incoming Webhooks) or a Discord channel webhook (Channel → Integrations → Webhooks),
then redeploy. Each distinct error alerts once per server instance per 10 minutes, so
an outage doesn't flood the channel. The alert gives the error, where it happened, and
the error page's "Reference" code (`digest`) when there is one. Search the logs for that
code for the full entry.

**Log retention.** Vercel keeps runtime logs for 1 hour on Hobby and 1 day on Pro
(30 days with Observability Plus). That's too short to investigate a report from last
week, so add a log drain (Vercel → Settings → Drains) to Better Stack, Axiom, Datadog
or similar, or rely on the webhook alerts.

**Sentry (optional).** To get grouping, release tracking and source maps, install
`@sentry/nextjs`, follow its Next.js guide, and call `Sentry.captureException` from
`createErrorReporter` in `src/server/monitoring.ts` so the existing call sites feed it.
Its browser SDK needs the Sentry ingest host added to `connect-src` in
`next.config.ts`.

## 9. Check the daily job

`vercel.json` schedules `GET /api/jobs/expire-coupons` at `30 0 * * *` (00:30 UTC,
06:00 IST). Vercel runs crons only on the production deployment, sends
`Authorization: Bearer <CRON_SECRET>` itself, and doesn't retry a failed run. The job is
safe to repeat, and the next run catches up a missed day.

After the first deploy, run it once by hand:

```bash
curl -i -H "Authorization: Bearer $CRON_SECRET" https://classrefer.in/api/jobs/expire-coupons
```

- **200** with a JSON report (`expired`, `reminded`, `fraud`, `emails`, ...): working.
  `/api/health` now shows `dailyJob.status` `ok`.
- **401**: the secret doesn't match. A deployment keeps the `CRON_SECRET` it was built
  with, so redeploy after changing it.
- **503** `Not configured`: `CRON_SECRET` isn't set for Production.
- **500**: a step failed. The report says which, and the error is in the logs (and the
  webhook).

Vercel → Project → Observability → Schedules → **Cron Jobs** lists the job, with
**View Logs** for its runs. The function may run for up to 60 seconds (`maxDuration`).
The job gives coupons 30 seconds and emails 15, then stops starting new work; the next
run picks up whatever is left. Vercel calls Cron Jobs a legacy feature that will move to
"Schedules"; the `crons` entry in `vercel.json` keeps working until then.

## 10. Smoke test

With the admin from step 7, on the production domain:

1. `/api/health` is 200 with every check `ok` (the daily job after step 9).
2. Sign up as a student with an address you can read. The verification email arrives
   from your domain, not in spam.
3. `/forgot-password` for that student: the link arrives and works.
4. As admin, open `/admin`, `/admin/classes` and `/admin/emails`; nothing errors.
5. If receipt storage is set up: on a test admission (during the launch checklist), attach
   a receipt and open it.
6. Open a page that doesn't exist (`/nope`): the not-found page shows.

Then follow [LAUNCH-CHECKLIST.md](LAUNCH-CHECKLIST.md) to add the first classes.

## Rolling back

- **Code:** Vercel → Deployments → pick the last good production deployment →
  **Instant Rollback**. It also restores that deployment's cron definition and
  `CRON_SECRET`. The database isn't rolled back: with add-only migrations (see
  [Later migrations](#later-migrations)) the older code runs against the newer schema,
  and `/api/health` reports `ok` because the older release expects fewer migrations.
- **Database:** restore from a Supabase backup or Point-in-Time Recovery. This also
  undoes every coupon, payment and sign-up since that point, so it's the last resort.
  Prefer a new migration that fixes the problem.
- **Secrets:** to rotate one, change it in Vercel and redeploy.
  - `CRON_SECRET`: nothing else to do.
  - Resend key: create the new key, set it in Vercel, redeploy, then delete the old key
    in Resend.
  - `BETTER_AUTH_SECRET`: only if it leaked. Everyone is signed out, and the two-factor
    secrets and Google tokens encrypted with it can't be read any more. Admins then
    can't pass two-factor until it's cleared, in the Supabase SQL editor:
    `DELETE FROM two_factors WHERE user_id IN (SELECT id FROM users WHERE role = 'ADMIN'); UPDATE users SET two_factor_enabled = false WHERE role = 'ADMIN';`
    They set it up again at `/admin/security` on their next sign-in.

## Things to know

- **Client IP.** Vercel replaces `x-forwarded-for` with the visitor's IP, so the per-IP
  rate limits work as they are. Putting another proxy (such as Cloudflare) in front of
  Vercel changes that: see "Rate limits" in the README.
- **Connections.** Each function instance opens up to 5 database connections
  (`DATABASE_POOL_MAX`). The transaction pooler shares them, so traffic spikes don't
  exhaust the database. Don't point `DATABASE_URL` at the session pooler on Vercel: it
  allows about 15 clients in total, and a few busy instances use them all.
- **Emails after the response.** Emails are sent just after each response
  (`after()`), with quick retries for up to 25 seconds, and the daily job retries what's
  left. A Resend outage delays emails, it doesn't lose them. `/admin/emails` shows
  every failure and has **Retry**.
- **Body size.** Receipt files are limited to 4 MB, which keeps the fee-paid form under
  Vercel's 4.5 MB request limit for functions. Don't raise the receipt limit without
  moving uploads to direct-to-Storage signed uploads.
- **Prerendered pages.** Class pages are cached and refreshed when an admin changes a
  class. After restoring a backup, redeploy so cached pages match the data.
