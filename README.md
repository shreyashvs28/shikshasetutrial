# ClassRefer

Students discover partner coaching classes and enroll at a lower fee using a single-use,
expiring coupon. Classes verify admissions; the org earns a commission per paid admission.
("ClassRefer" is a working name. Change it in `src/config/site.ts`.)

## Stack

Next.js 16 (App Router, Turbopack, Cache Components) · React 19 · TypeScript (strict) ·
Tailwind CSS 4 · shadcn/ui on Base UI · Motion · TanStack Table 9 · Sonner · Zod 4 ·
Prisma ORM 7 + PostgreSQL · Better Auth 1.7 (email + password, Google, TOTP 2FA) · Resend ·
Recharts 3 (the analytics pages only) · Supabase Storage (fee receipt files, optional).

## Running it locally

Requires Node 22.18+ and a PostgreSQL 15+ database: a Supabase project, or Postgres on
your machine (create an empty database first, e.g. `createdb classrefer`).

```bash
npm install                  # also generates the Prisma client
cp .env.example .env.local   # fill in DATABASE_URL and the other values
npm run env:check            # validates .env.local without starting anything
npm run db:deploy            # applies prisma/migrations
npm run db:seed              # loads the Pune sample data
npm run dev                  # http://localhost:3000
```

To put it online, follow [DEPLOYMENT.md](DEPLOYMENT.md) (Vercel + Supabase), then
[LAUNCH-CHECKLIST.md](LAUNCH-CHECKLIST.md) (going live and onboarding the first classes).

Check it worked: `http://localhost:3000/api/health` returns `{"status":"ok", ...}`, and
`npm run db:studio` lets you browse the data. The design system is at `/design`.

Seeded accounts use made-up addresses on reserved domains (`example.com`, `.example`),
so no email can reach a real person. To sign in as them, see [Demo logins](#demo-logins).

## Scripts

| Script                      | What it does                                                                 |
| --------------------------- | ---------------------------------------------------------------------------- |
| `dev`                       | Dev server                                                                   |
| `build` / `start`           | Generates the Prisma client, production build / serve it                     |
| `typecheck`                 | Generates route types, then runs `tsc`                                       |
| `lint` / `lint:fix`         | ESLint (Next core-web-vitals + TypeScript + Prettier)                        |
| `format` / `format:check`   | Prettier with Tailwind class sorting                                         |
| `check`                     | typecheck + lint + format check (run before pushing)                         |
| `env:check`                 | Validates env files against `src/env/schema.ts`                              |
| `jobs:expire-coupons`       | Runs the daily job (coupons, fraud checks, due emails) once                  |
| `admin:create`              | Creates the admin for an `ADMIN_EMAILS` address and emails a password link   |
| `db:deploy`                 | Applies pending migrations (safe on any database)                            |
| `db:seed`                   | Wipes and reloads sample data (development only, see below)                  |
| `db:status`                 | Shows which migrations are applied                                           |
| `db:migrate`                | Creates a new migration from schema changes (needs a shadow DB)              |
| `db:reset`                  | Drops everything and re-applies migrations; run `db:seed` after it           |
| `db:generate` / `db:studio` | Regenerates the client / opens Prisma Studio                                 |
| `test:*`                    | Tests: `unit`, `integration`, `e2e`, `coverage`, `all` (see [Tests](#tests)) |

**Dependency override.** `package.json` pins `effect` to 3.22.6 under `@prisma/config`.
Prisma 7.10.1 pins `effect` 3.20.0, which has a ReDoS advisory (GHSA-7589-6fvf-x4pw).
`effect` is only used by the Prisma CLI to read `prisma.config.ts`, never by the running
app. 3.22.6 is the same major version. Remove the override once Prisma ships a newer
`effect`, and run `npm audit` after any upgrade.

## Database

### Data model

| Model                                                          | What it is                                                                                     |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `User`                                                         | Login identity with a role: STUDENT, CLASS (belongs to one class) or ADMIN                     |
| `StudentProfile`                                               | Phone, date of birth, study level, permanent referral code, wallet balance, leaderboard opt-in |
| `ClassPartner`                                                 | A coaching class: discount % and commission % (editable), coupon validity                      |
| `Course`                                                       | A class's course and its base fee                                                              |
| `Enrollment`                                                   | One student's journey with one course. Holds the coupon status                                 |
| `Coupon`                                                       | The voucher: unique code, expiry, and the price frozen at issue                                |
| `StatusHistory`                                                | Append-only audit log of every status change (who, when, from, to, note)                       |
| `Referral`                                                     | Who referred whom; reward slot 1–10 once the friend pays                                       |
| `WalletTransaction`                                            | Append-only ledger: rewards, tier bonuses, UPI payouts (admin-approved, with UTR), reversals   |
| `Notification`                                                 | In-app notifications, with the facts behind each one in `data` (for its email)                 |
| `NotificationDelivery`                                         | The outbox: one row per notification and channel, with status, attempts and the last error     |
| `NotificationPreference`                                       | A person's on/off choice for one category on one channel (no row means on)                     |
| `ActivityEvent`                                                | Append-only, hash-chained log of what students, class staff and the system did                 |
| `Dispute`                                                      | A student's problem report about an enrollment, and the admin's reply                          |
| `ReceiptFile`                                                  | A fee receipt photo or PDF for a fee-paid admission (the file is in Storage)                   |
| `AdminAction`                                                  | Append-only, hash-chained log of every admin change, with before/after values                  |
| `FraudFlag`                                                    | An item in the fraud queue: a warning sign or an admin's flag, and its review                  |
| `DeviceSighting`                                               | A device a student signed up or in on, stored as keyed hashes only                             |
| `Session`, `Account`, `Verification`, `TwoFactor`, `RateLimit` | Better Auth tables (see [Authentication](#authentication))                                     |

Money is stored as integer paise and percentages as basis points (1500 = 15%). Times
are UTC (`timestamptz`); the UI shows IST.

### Rules the database enforces

The app checks these too (status changes in the state machine, see
[Status changes](#status-changes)). The database is the backstop, so a bug or a manual
query can't break them. They live in
`prisma/migrations/20261124120100_integrity_rules/migration.sql`.

- **Status machine.** A status changes only by inserting a `StatusHistory` row. A trigger
  checks the transition, the actor's role, that class staff act only on their own
  class, and the required note. It then updates the enrollment. The allowed changes
  are listed in `COUPON_TRANSITIONS` (`src/server/coupons/state-machine.ts`), and the
  SQL (`cr_transition_rule`) mirrors them.
- **Audit log.** `StatusHistory` rows cannot be updated or deleted, and each row
  carries a SHA-256 hash of the previous one. `SELECT cr_verify_status_history('<enrollment id>')`
  returns the first tampered row, or NULL if the chain is intact.
- **Coupons.** Codes are unique. A student can hold one active coupon
  (issued, applied or admitted) per course; a new one is allowed after the old one ends.
  The database copies the price from the live course fee and class terms at issue,
  and the coupon row is immutable after that.
- **Referrals.** No self-referral, including from another address of the same mailbox
  (`cr_mailbox()`: lowercase, `+tag` dropped, Gmail dots dropped). One referrer per
  student, and at most 10 rewarded referrals per referrer (reward slots 1–10, unique per
  referrer).
- **Wallet.** The balance can't go negative, and only an admin can mark a payout paid
  (with a bank reference) or rejected (with a note). A payout is whole rupees and at
  least ₹100, a student has at most one waiting, and a bank reference (6–30 letters and
  digits) is used only once. A payout can't include held money
  (`cr_wallet_held_paise()`, the same rule the pages show): a reward or tier bonus in
  its 15-day hold, a reward whose referral (or the admission that earned it) has an open
  fraud flag, and every tier bonus while any of the student's referrals has one.
- **Tier bonuses.** ₹300 at 3, ₹500 at 5 and ₹1,000 at 10 rewarded referrals
  (`cr_tier_bonus_paise()`). A bonus needs that many rewarded referrals now, has exactly
  its tier's amount, and a student holds at most one per tier at a time (one taken back
  can be earned again).
- **Disputes.** A student can report only their own enrollment, with one open report
  per enrollment at a time. The report can't be edited or deleted. Only an admin can
  close it, once, as resolved or dismissed, and only with a reply
  (`prisma/migrations/20261124140000_disputes`).
- **Receipt files.** Only for a fee-paid admission, at most 5 per admission, added by
  that class's staff (or an admin), and never edited or deleted. Size (up to 4 MB),
  type (JPEG, PNG, WebP, PDF) and the storage path
  (`<class id>/<admission id>/<file id>.<ext>`) are checked too
  (`prisma/migrations/20261124150000_receipt_files`).
- **Classes and courses.** Never deleted (suspend or close instead). A class's web
  address can change only while it's pending review, and a reviewed class never goes
  back to pending. A course stays with its class and keeps its web address. Terms and
  fees can change; issued coupons keep their snapshot.
- **Admin log.** `admin_actions` rows can't be updated or deleted, only an admin can be
  the actor, and terms changes, suspensions, coupon overrides, voided referrals,
  rejected payouts and fraud decisions need a reason. The whole table is one hash
  chain: `SELECT cr_verify_admin_actions()` returns the first tampered row, or NULL.
  `SELECT * FROM cr_find_broken_status_chains()` lists every coupon whose status history
  doesn't verify.
- **Fraud flags.** Raised open; an admin's own flag names who raised it, an automatic
  one has a dedupe key. What a flag points at never changes. An admin closes it once,
  as dismissed or confirmed, with a note. Flags are never deleted. These rules are in
  `prisma/migrations/20261124160000_admin_panel`.
- **Device sightings.** Only 64-character hex hashes are stored. The tier bonus, held
  money, mailbox and device rules are in `prisma/migrations/20261124170100_referral_system`
  (its new enum values are in `20261124170000_referral_enums`, because Postgres can't
  use an enum value in the transaction that adds it).
- **Activity log.** `activity_log` rows can't be updated or deleted. The actor must be an
  existing account with the role the row claims (`SYSTEM` and `ANONYMOUS` have no
  account). The whole table is one hash chain, and `SELECT cr_verify_activity_log()`
  returns the first tampered row, or NULL. Details are a JSON object of at most 4,000
  bytes.
- **Deliveries.** One per notification and channel. The status and its fields agree: a
  sent one has a time and an address, a skipped one has a reason. A notification's
  `data` is a JSON object of at most 4,000 bytes. These rules are in
  `prisma/migrations/20261124180000_notifications_activity`, which adds no new error
  codes (a wrong actor raises `CR004`, a change to a log row `CR007`).
- **Supabase.** The browser-facing `anon` and `authenticated` roles get no access, and
  RLS is on. The app connects directly as the database owner.

Rule violations raise SQLSTATE codes `CR001`–`CR019`. `CR001`–`CR015` are listed at the
end of the integrity rules migration, `CR016` (invalid dispute change) is in the
disputes migration, `CR017` (receipt file not allowed) is in the receipt files
migration, and `CR018` (invalid class or course change) and `CR019` (invalid fraud flag
change) are in the admin panel migration.

### Seed data

`npm run db:seed` loads fictional data. It runs in one transaction through the same
rules, and produces the same codes on every run.

- **6 Pune classes:** Vidya Academy (Kothrud), Prayas Science Institute (Aundh), Shikhar
  Foundation Classes (Baner), Saraswati Commerce Academy (Sadashiv Peth), Disha
  Competitive Academy (Shivajinagar), and Lakshya Classes (Wakad, still pending approval).
- **15 courses** across JEE, NEET, MHT-CET, Foundation, Olympiad, boards, CA, CUET, MPSC and UPSC.
- **20 students**, 8 class staff, 1 admin.
- **22 enrollments** covering every status (8 fee paid, 3 admitted, 2 applied, 3 issued,
  1 rejected, 2 expired, 3 cancelled). Cases worth looking at:
  - Rohan's coupon keeps the old fee after Vidya raised it.
  - Kavya's coupon expires about a day after you seed.
  - Kabir paid ₹500 less than his coupon fee; the class recorded why.
  - Aditya's expired coupon was re-issued.
- **Referrals and wallet:**
  - Aarav has 3 rewarded referrals, so the Bronze badge and its ₹300 bonus. His third
    reward and the bonus are still on hold.
  - Aarav and Diya have turned the leaderboard on; nobody else has.
  - Kabir's payout was rejected and the money returned to his wallet.
  - Diya's payout is waiting in the admin queue, and so is Kabir's new one, which uses
    Diya's UPI ID.
  - Pooja signed up on Kabir's phone, so his reward for her is held for review.
- **Devices:** one sighting per student (fixed fake hashes), plus Pooja's on Kabir's
  device.
- **Disputes:** Sahil (extra fee asked) and Nikhil (stuck at applied) have open reports in
  the admin queue. Riya's report was resolved with a reply.
- **Fraud queue:** the shared UPI ID, Sahil admitted 23 days ago with no fee, Kabir and
  Pooja on one device (all automatic), and an admin's flag on Disha about the extra fee.
- **Admin log:** 50 entries for the admin's earlier work (classes, courses, logins,
  approvals, the two price changes with reasons, the cancelled coupon, payouts, the voided
  referral, the closed dispute, the flag), in one intact hash chain.
- **Notifications and emails:** 90 notifications. Each emailed one has a delivery
  recorded as history (the addresses are fictional, so nothing is sent): 71 sent, plus
  two to look at on `/admin/emails`. Sahil's latest email failed after 8 attempts (try
  **Retry**: Resend refuses `example.com`, so it fails again with Resend's reason).
  Kavya turned reminder emails off, so her "expires soon" email wasn't sent.
- **Activity log:** 118 entries in one intact hash chain: sign-ups, address
  confirmations, phones, sign-ins (including two failed ones for Kabir), class invites
  accepted, problem reports, rewards and the tier bonus, payout requests, Kavya's email
  settings change, yesterday's daily job and the fraud checks' flags.

Re-seeding gives every row a new id. If you re-seed after `npm run build`, run the build
again (or use `npm run dev`): prerendered class pages still hold the old course ids, so
"Get my coupon" would say the course isn't accepting coupons until they refresh.

The seed refuses to run with `NODE_ENV=production`. It also refuses to wipe a database
that has users it didn't create (people who signed up, or an admin from an earlier
`ADMIN_EMAILS` value). On a development database you can allow that with
`SEED_ALLOW_WIPE=1`.

### Connecting to Supabase

Use the session pooler URL (port 5432) for development. The transaction pooler (6543)
can't run migrations: when `DATABASE_URL` is the transaction pooler, set
`MIGRATION_DATABASE_URL` to the session pooler and the Prisma CLI uses that instead.
Supabase signs its certificates with its own CA, so
`src/server/db/connection.ts` verifies TLS against the bundled root CA (see
`src/server/db/certs/README.md`). The CLI, the seed and the app all use it.

The session pooler allows **15 clients in total**, shared by everything connected at
once: the dev server, `next start`, build workers, the seed and Prisma Studio. So each
process opens at most 5 connections (`DATABASE_POOL_MAX`, 1 to 50), and `next build`
uses 1 per worker. On Vercel, point the app's `DATABASE_URL` at the transaction pooler
(port 6543) and `MIGRATION_DATABASE_URL` at the session pooler (see
[DEPLOYMENT.md](DEPLOYMENT.md)). The app works through the transaction pooler: Prisma's
`pg` adapter uses unnamed prepared statements, and the advisory locks are
transaction-scoped.

### Changing the schema

1. Edit `prisma/schema.prisma`.
2. Run `npm run db:migrate -- --name what_changed`. This needs `SHADOW_DATABASE_URL`
   pointing at an empty database Prisma may wipe (for example a second local database).
3. For rules Prisma can't express (CHECK constraints, triggers), run
   `npm run db:migrate -- --create-only --name what_changed`, add the SQL, then run
   `npm run db:migrate`.
4. Partial index predicates must be written the way Postgres normalizes them (see the
   `Enrollment` model), or Prisma reports drift.
5. Never edit a migration that has already been applied; add a new one instead.

**Queries inside a transaction:** don't use a `select` (or `include`) with more than
one relation. Prisma loads sibling relations at the same time, and a transaction has a
single connection, so node-postgres has to queue them; it warns that this stops working
in pg 9 ("Calling client.query() when the client is already executing a query").
Read related rows with a join in `$queryRaw`, a relation filter in `where`, or one
query after another (see `voidReferral` in `src/server/referrals/rewards.ts`). Outside
a transaction, each query gets its own connection from the pool and this doesn't apply.

## Authentication

Better Auth, configured in `src/server/auth/index.ts`. Sessions are rows in Postgres
(7 days, extended once a day while in use). A signed copy of the session sits in a
cookie for 5 minutes so `proxy.ts` can route without a database call.

### Roles

| Role    | How the account is created                                                                                                                                                                         | Signs in with                         | Home       |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ---------- |
| STUDENT | Signs up at `/signup` (email + password, or Google)                                                                                                                                                | Email + password, or Google           | `/student` |
| CLASS   | An admin adds them at `/admin/class-accounts`. They get an invite email with a link to choose a password                                                                                           | Email + password                      | `/class`   |
| ADMIN   | The seed (development) or `npm run admin:create` (production) creates it for an `ADMIN_EMAILS` address. Set its password from the emailed link or "Forgot password", then set up the authenticator | Email + password + authenticator code | `/admin`   |

Extra rules, checked on every request:

- An admin's email must be in `ADMIN_EMAILS`. The role alone isn't enough.
- An admin must turn on two-step verification at `/admin/security` before any other admin
  page opens. It can't be turned off.
- Admin sessions end after 8 hours, so the admin signs in again with a fresh code.
- People at a suspended class are signed out.
- Google sign-in is refused for class and admin accounts.

### How access is checked

- **`src/proxy.ts`** redirects optimistically, from cookies only. It also answers 400 to
  a path with broken percent-encoding (like `/r/%E0%A4%A`), which would otherwise be a
  server error when the route reads its parameters. Signed-out visitors go
  to `/login?next=...`, the wrong role goes to its own home, and an admin without 2FA goes
  to `/admin/security`. Signed-in users who open `/login`, `/signup` or `/forgot-password`
  go to `/auth/continue`.
- **`src/server/auth/session.ts`** does the real checks. Every page, route handler and
  server action calls `requireStudent()`, `requireClass()`, `requireAdmin()` or
  `requireUser()`. These read the session from the database, never from the cookie copy,
  so a revoked session or a changed role takes effect on the next request. With Cache
  Components, pages call them inside `<Suspense>`. Every guard sends an admin without
  an authenticator app to `/admin/security` (the one page that opts out with
  `requireAdmin({ allowWithoutTwoFactor: true })`).
- **JSON routes and layout pieces** (the bell, the admin menu counts) use
  `currentViewer()`, which applies the same rules, 2FA included, and returns null instead
  of redirecting.
- **`/auth/continue`** is where every sign-in ends. It re-checks the session, sends the user
  to their home (or to `next`, if `next` is inside their own area) and signs out sessions
  that break a rule. The login page then shows the reason.

A new server action must start with a guard:

```ts
"use server"
export async function approveClass(formData: FormData) {
  const { user } = await requireAdmin() // redirects anyone else; nothing below runs
  // ...
}
```

### Rate limits

Both layers are stored in the `rate_limits` table, so they hold across server instances.

| Endpoint                                     | Per IP (Better Auth) | Per email     |
| -------------------------------------------- | -------------------- | ------------- |
| Sign in                                      | 5 per minute         | 10 per 15 min |
| Sign up                                      | 5 per hour           |               |
| Request a password reset (and class invites) | 5 per hour           | 3 per hour    |
| Reset password                               | 10 per 15 min        |               |
| Resend verification email                    | 3 per hour           | 3 per hour    |
| Two-factor (enable, verify, backup codes)    | 5 per minute         |               |
| Anything else under `/api/auth`              | 100 per minute       |               |

Better Auth also locks two-factor sign-in after repeated wrong codes.

The app's own limits (`consumeFixedWindow` in `src/server/rate-limit.ts`; per-visitor
ones through `consumeClientLimit` in `src/server/client-limit.ts`, keyed by a hash of
the IP address):

| What                                           | Limit                     | Per          |
| ---------------------------------------------- | ------------------------- | ------------ |
| Get a coupon                                   | 10 a day                  | student      |
| Save a first mobile number                     | 10 tries a day            | student      |
| Report a problem                               | 5 a day                   | student      |
| Withdrawal request                             | 5 a day                   | student      |
| Coupon check at the class (and `?code=` links) | 60 a minute               | staff member |
| Receipt file uploads                           | 60 an hour                | staff member |
| Fraud "Check now"                              | 3 a minute                | admin        |
| Public coupon check (`/verify-coupon`)         | 10 a minute and 100 a day | visitor (IP) |
| Share link lookups (`/r/CODE`)                 | 20 a minute and 200 a day | visitor (IP) |

A share link over its limit just opens sign-up without the code.

**Deployment:** the per-IP limits read the client IP from `x-forwarded-for`. Deploy behind
a platform or proxy that sets that header (Vercel, Cloudflare, nginx). If the app is
reachable directly, a client can send its own header, and only the per-email limits
still apply. If your proxy appends to the header instead of replacing it, set
`advanced.ipAddress.trustedProxies` in the auth config.

### Account emails

Reset, invite and verification emails go through Resend (`src/server/email`). They
always send, whatever the email settings say. In development each link is also printed
in the server terminal (`[email:dev] link: ...`), because Resend's `resend.dev` sender
only delivers to the Resend account owner. Reset and invite links work once, for 1
hour, and using one also marks the email as verified. Sign-up sends a verification
email but doesn't require it; `/student` shows a reminder until it's confirmed, which
says that updates come by email only once the address is confirmed. Notification
emails are described in [Notifications and emails](#notifications-and-emails).

### Demo logins

Seed with a shared password for the fictional accounts:

```bash
SEED_DEMO_PASSWORD="ClassRefer-demo-2026" npm run db:seed        # bash
$env:SEED_DEMO_PASSWORD="ClassRefer-demo-2026"; npm run db:seed  # PowerShell
```

| Account                                  | Who                                                                                               |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `aarav.kulkarni@example.com`             | Student with 3 rewarded referrals, the Bronze badge, wallet credit and a leaderboard place        |
| `kabir.shaikh@example.com`               | Student whose reward for Pooja is held for review (same device)                                   |
| `prakash.joshi@vidya-academy.example`    | Owner of Vidya Academy                                                                            |
| `frontdesk@vidya-academy.example`        | Staff at Vidya Academy                                                                            |
| `snehal.kulkarni@prayas-science.example` | Owner of Prayas Science Institute (a second class, to see that classes can't see each other)      |
| `rahul@lakshya-classes.example`          | Owner of Lakshya Classes (still pending approval)                                                 |
| First address in `ADMIN_EMAILS`          | Admin. No demo password: use `/forgot-password`, copy the link from the terminal, then set up 2FA |

### Google sign-in

The Google button stays hidden until `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set.

1. In Google Cloud Console, open APIs & Services → Credentials → Create credentials →
   OAuth client ID, type "Web application".
2. Add the authorized redirect URI `http://localhost:3000/api/auth/callback/google`, and
   the same path on your production domain.
3. Put the client ID and secret in `.env.local`, then restart the dev server.

The code in the referral field on `/signup` survives the Google redirect: the button
writes it to the referral cookie for 10 minutes, or clears the cookie when the field is
empty (see [Referrals](#referrals)).

## Public site

| Page              | What it does                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------- |
| `/`               | Landing page: hero with search, how it works, live savings total, featured classes, referral offer, FAQ |
| `/classes`        | Catalog with search, filters and sorting                                                                |
| `/classes/[slug]` | A class: its courses and fees, a fee calculator, and the "Get my coupon" button                         |
| `/verify-coupon`  | Anyone types a coupon code and sees its status, nothing else (see below)                                |

Only `ACTIVE` classes and active courses are public. A class under review or suspended
answers with the "not listed" page, and commission terms never reach the browser.

### Checking a coupon (public)

`/verify-coupon` lets a parent, a student or anyone at a class confirm a coupon is real
and see where it stands: valid and not used yet, in use, used, or can't be used. It
shows the status only, never the student, class, course or fee
(`src/server/coupons/public-status.ts` selects nothing else).

- The code is sent in a POST (a server action), so it stays out of the URL, browser
  history and server logs. It needs JavaScript (the page says so when it's off): the
  page is prerendered, so a plain form post can't show the answer, and a GET form would
  put the code in the URL.
- Each visitor can check 10 codes a minute and 100 a day (by IP address, stored as a
  hash). A malformed code is answered without a database read and doesn't count.
  Codes have 50 random bits, so guessing one isn't practical.
- Checks aren't written to the activity log: they reveal nothing about a person, and
  logging them would let anyone fill the log.
- It's linked from the footer and listed in the sitemap.

### Catalog filters

Everything lives in the URL, so a filtered view can be shared, bookmarked and crawled.
Picking a filter adds a browser history entry; typing in the search box doesn't.

| Param    | Values                                                                            | Meaning                                                         |
| -------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `q`      | free text                                                                         | Matches class name, area, course title and description, exam    |
| `stream` | `engineering` `medical` `school` `commerce` `government` `college`                | "Course" in the UI: the field of study                          |
| `exam`   | `jee` `mht-cet` `neet` `foundation` `boards` `olympiad` `ca` `cuet` `upsc` `mpsc` | One exam; ignored if it isn't in the chosen stream              |
| `budget` | `25k` `50k` `1l` `2l`                                                             | Upper limit on the fee **after** the discount                   |
| `city`   | e.g. `pune`; `area` e.g. `kothrud`                                                | Location; areas are listed under their city                     |
| `mode`   | `classroom` `hybrid` `online`                                                     |                                                                 |
| `sort`   | `lowest-fee` `biggest-discount` `biggest-saving` (default: recommended)           | Recommended = most ClassRefer admissions, then biggest discount |
| `page`   | 2, 3, …                                                                           | 12 classes per page                                             |

Each card shows one course per class: the cheapest course that matches (or the biggest
saving when sorting by saving), plus how many more courses match. Discounts are computed
in SQL with the same rounding function the coupon uses (`cr_discount_paise`). The
vocabulary is in `src/lib/catalog.ts` and the query in `src/server/queries/catalog.ts`.

### Getting a coupon

The class page's button depends on who is looking:

- **Signed out:** goes to sign-up, then back to the same class and course.
- **Student:** the `getCouponAction` server action (`src/server/coupons`) issues the
  coupon, then opens `/student/coupons/[id]` with the code, fees, expiry and progress.
- **Student without a phone number on file** (their first coupon): the button also asks
  for an Indian mobile number, with a note that the class will see their name and
  number. It's saved in E.164 form (`+919822012345`) and never asked again. A number
  already on another account is refused. It isn't verified by SMS.
- **Student who already has one for that course:** "View my coupon".
- **Class or admin account:** disabled, with the reason.

The database snapshots the price (base fee, discount % and final fee), sets the expiry
from the class's validity days, refuses classes and courses that aren't accepting
coupons, and allows one open coupon per student per course. Double clicks and parallel
tabs end on the same coupon. The action also sends the price the student saw; if the
fee changed in the meantime the coupon is refused with a "reload" message. Each student
can create 10 coupons a day.

The coupon page shows:

- the code with a copy button, and a QR code linking to `/class/verify?code=…`
- a live countdown (days, hours and minutes; minutes and seconds in the last hour).
  At zero the page reloads as expired.
- a "What to do next" guide: visit before the expiry (address, map link, phone), bring
  a photo ID, show the coupon, get admitted, pay the class directly. Steps tick off as
  the class updates the coupon.
- the fee breakdown and the progress stepper with timestamps from the audit log.

### At the class

Front-desk staff scan the QR code with a phone camera, or open **Verify a coupon** and
type the code. Signed out, the link goes through sign-in and back. From there the class
admits the student and records the fee; see [Class dashboard](#class-dashboard).

### Status changes

`src/server/coupons/state-machine.ts` is the only app code that writes `StatusHistory`.
Every change goes through it:

- `openEnrollment` issues a coupon (none to `COUPON_ISSUED`).
- `applyTransition(tx, …)` (inside a transaction) and `transitionEnrollment(…)` (its
  own transaction) make every later change.

Before writing, it locks the enrollment and checks, in order:

1. Visibility: the coupon belongs to the student or the class. Anyone else gets "not
   found".
2. The status is still the one the caller saw. Otherwise the change fails as `STALE`,
   so two desks pressing at once can't both apply.
3. `COUPON_TRANSITIONS` allows the change, for this actor.
4. A note is present where one is required.
5. Expiry, using the database clock. Only unexpired coupons can be applied, and only
   expired ones can be expired.
6. Fee details: present on fee paid, with a note if the amount differs; refused
   elsewhere.

It then writes the history row and the student's notification in the same transaction.
Students aren't notified of changes they made themselves. The database trigger checks
the same rules again.

Some changes have consequences, written in the same transaction
(`src/server/referrals/rewards.ts`):

- **Fee paid** on a referred student's first admission qualifies the referral. The
  referrer gets ₹1,000, held for 15 days (or the referral is marked over the limit after
  10 rewards), plus the tier bonus if this friend makes 3, 5 or 10. Both students are
  told, and the referral fraud checks run in the same transaction. A fee above the
  coupon fee also raises an "overcharged" flag in the fraud queue.
- **An admin cancels a fee-paid admission** (refund or fraud): its commission drops out
  of every statement, and the referral it earned is voided. See
  [Voided referrals](#voided-referrals).

### Scheduled jobs

`GET /api/jobs/expire-coupons` runs daily at 06:00 IST via Vercel Cron (`vercel.json`;
the Hobby plan allows one run a day and may start it any time in that hour). It:

- moves every unused coupon past its expiry to `EXPIRED` through the state machine, as
  `SYSTEM`, which writes the audit row and tells the student
- sends one "expires soon" reminder (in the app, and by email unless the student turned
  reminders off) for unused coupons expiring within 48 hours (skipped if the coupon was
  issued less than a day ago)
- runs the fraud queue's automatic checks (see [Fraud queue](#fraud-queue)); the report
  includes `fraud: { found, raised }`
- sends every email that's due: the new reminders and retries of earlier failures (see
  [Notifications and emails](#notifications-and-emails)); the report includes
  `emails: { sent, skipped, retrying, failed }`
- records the run, with its counts, in the activity log

It requires `Authorization: Bearer $CRON_SECRET`. Vercel sends this automatically once
`CRON_SECRET` is set in the project's environment variables. Without the variable the
route answers 503; a wrong token gets 401. Runs are safe to repeat or overlap: a coupon
another run already expired is skipped, and reminders are deduplicated. A missed day is
caught up by the next run. The response is a JSON report (`expired`, `skipped`,
`failed`, `reminded`, `complete`, `fraud`, `emails`, `totalMs`), with status 500 if a
coupon failed or the fraud or email step broke. Failed coupons are retried by the next
run. Each step runs even if the one before it broke.

Expiry doesn't depend on the job. The database refuses to apply an expired coupon, and
pages show it as expired from the exact moment it lapses. The job keeps the stored
status and the student's notifications in line.

Run it locally, or against any database in your env files, with
`npm run jobs:expire-coupons`. Or call the endpoint:
`curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/jobs/expire-coupons`.

### Health and error reporting

`GET /api/health` checks the database, whether every migration in `prisma/migrations`
is applied, and when the daily job last ran (200, or 503 when the database is down or a
migration is missing). Errors go through `reportError` in `src/server/monitoring.ts`:
one JSON line per error in the server log, and an alert to `ERROR_WEBHOOK_URL` (Slack or
Discord) when it's set. `src/instrumentation.ts` reports uncaught server errors, and
`src/instrumentation-client.ts` plus the error screens send browser errors to
`POST /api/client-errors`. Use `reportError(error, { source, ...ids })` instead of
`console.error` for any failure someone should look at; never pass headers, cookies or
personal data. Details are in [DEPLOYMENT.md](DEPLOYMENT.md#8-monitoring).

### Caching

Catalog reads use `"use cache"` and are tagged `catalog` (and `class:<slug>`). They
refresh hourly; the savings total refreshes every minute. After changing a class or a
course outside the seed, call `updateTag("catalog")` from the server action that made
the change. Every class listed at build time is prerendered. A class approved later is
rendered on its first visit and cached from then on.

The only per-visitor parts of public pages are the header's sign-in links (from the
cookie, no database call) and the coupon button. Both stream into an otherwise static
page.

### SEO

- Titles, descriptions and canonical URLs on every page. Only the plain catalog and
  single-stream, single-exam or single-city views are canonical; sorted, paged and
  multi-filter views point to the nearest of those. Search result pages are `noindex`.
- Structured data: Organization, WebSite (with site search), and FAQPage on the landing
  page; ItemList on the catalog; EducationalOrganization, Course and BreadcrumbList on
  class pages.
- `sitemap.xml` lists the home page, the catalog, each stream and exam that has open
  courses, and every class. `robots.txt` keeps crawlers out of signed-in areas, auth
  pages and APIs.
- Generated social images (`opengraph-image.tsx`): one for the site and one per class,
  rendered with the fonts in `src/server/og/fonts`.

Lighthouse on a production build (`next start`, this machine): desktop scores 98–99 for
performance and 100 for accessibility, best practices and SEO. On the simulated
mid-range phone and slow 4G profile, performance is 60–68, about the same as the
simplest page in the app; most of that is the framework's JavaScript starting up. The
catalog's SEO score is 91 because its description streams into the body, where
Lighthouse doesn't look. Next.js serves it in `<head>` to crawlers that need it there.

## Student area

| Page                              | What it does                                                                                  |
| --------------------------------- | --------------------------------------------------------------------------------------------- |
| `/student`                        | Dashboard: savings, wallet, coupons with timelines, notifications, referrals                  |
| `/student/coupons`                | Every coupon the student has had, newest first, with its timeline (10 per page)               |
| `/student/coupons/[id]`           | One coupon: code, QR, countdown, visit guide, progress, problem reports                       |
| `/student/coupons/[id]/report`    | "Report a problem" form                                                                       |
| `/student/referrals`              | Referral progress, badges, friends, sharing and the leaderboard (see [Referrals](#referrals)) |
| `/student/wallet`                 | Balance, holds, every credit and debit, and **Withdraw to UPI**                               |
| `/student/notifications`          | Every notification, newest first (20 per page), unread in bold, "Mark all as read"            |
| `/student/notifications/settings` | Email settings: one switch per kind of email                                                  |

### Dashboard

- **Headline numbers:**
  - Total saved: the discount on fee-paid admissions, plus a line for what the open
    coupons would save.
  - Wallet balance, and how much of it is on hold.
  - Active coupons: issued and unexpired, applied or admitted.
  - Friends rewarded, out of 10.
- **Active coupons**, and the 3 most recently finished ones. Each card shows the class,
  the course, the code and fee, and a Coupon issued → Applied → Admitted → Fee paid
  timeline with dates from the audit log. Where a journey stopped (rejected, expired,
  cancelled), that status replaces the step it stopped at. Below the timeline are the
  next step, **Open coupon** and **Report a problem**.
- **Notifications:** the latest 5.
- **Wallet:** balance, available now, what's on hold and when it frees up (or that it's
  being checked), and a link to the wallet page and its withdrawal form.
- **Refer friends:** a 10-segment bar of rewarded friends with the 3, 5 and 10 tiers
  marked, how many more for the next badge, the code with WhatsApp and copy buttons, and
  a link to the referral page.

Headings and layout are static. Each section streams in on its own behind a skeleton of
the same shape, so a slow query only holds up its own section. Every section has an
empty state that says what fills it and, where there is one, the next step.

### Notifications

The bell in the header shows the unread count and the latest 8 (see
[The bell](#the-bell)); the dashboard shows the latest 5. Referral notifications link
to `/student/referrals`, and money ones to `/student/wallet`. Which ones also come by
email, and how to turn them off, is in [Notifications and emails](#notifications-and-emails).

### Referrals

Every student has a permanent code (like `AARAV7K2Q`) and a link, `/r/CODE`. The rules
are in `src/lib/referrals.ts` and the rule engine in `src/server/referrals/rewards.ts`.

- **The link** (`src/app/r/[code]/route.ts`) keeps the code in the `cr_ref` cookie for
  30 days and opens `/signup?ref=CODE`. An unknown code opens plain sign-up. The sign-up
  page fills the code in from the URL, or from the cookie.
- **Which code counts:** the referral field on the email form always wins, even when the
  student has emptied it. A Google sign-up uses the field's code through the cookie.
  Attribution happens once, at sign-up, and never changes.
- **Refused at sign-up:** an unknown code, and the student's own code from another
  address of the same mailbox ("You can't use your own referral code"). The database
  refuses self-referrals too.
- **Sharing** (`src/components/student/share-referral.tsx`): WhatsApp with the message
  filled in (nothing is sent until the student presses send), copy code, copy link, and
  the phone's share sheet where the browser has one.
- **Rewards:** ₹1,000 when a friend's first admission reaches fee paid, for up to 10
  friends. Nothing is paid for a sign-up, a coupon, an application or an admission.
  Friends who pay after the 10th reward are counted as over the limit and earn nothing.
- **Tiers:** at 3, 5 and 10 rewarded friends the student earns a badge (Bronze, Silver,
  Gold) and a bonus (₹300, ₹500, ₹1,000). The most a student can earn is ₹11,800.
- **Holds:** rewards and bonuses can be withdrawn 15 days after they're credited. While
  a referral has an open fraud flag, its reward and all of the referrer's tier bonuses
  stay held until an admin closes the flag: dismissing it frees the money, confirming it
  can void the referral. The pages and the payout trigger use the same rule
  (`cr_wallet_credit_holds()` in the database).

`/student/referrals` shows:

- friends who paid, money earned, friends who haven't paid yet, and what's on hold
- the progress bar and a card per badge (earned, next, or locked)
- every friend who joined, 20 per page: short name, Joined → Got a coupon → Paid, and
  what they earned, when it frees up, or that it's being checked
- the code and link with the share buttons, and how the programme works
- the leaderboard

**Leaderboard.** Nobody is on it until they press **Show me on the leaderboard**;
**Hide me** takes them off again. It ranks students by friends who paid, this month (IST)
or all time, and a tie goes to whoever got there first. Other students see a first
name, a last initial and the area. A student who isn't on the board still sees the place
they'd have.

### Voided referrals

An admin voids a referral by cancelling the fee-paid admission that earned it, or by
confirming a fraud flag with "void the referral". In the same transaction:

- The reward is taken back, and so is every tier bonus above the new rewarded count,
  highest first. A student left with 9 loses Gold and keeps Silver and Bronze.
- Money already withdrawn can't be taken back, because the wallet can't go negative. The
  missing amount goes to the fraud queue as "Reward already withdrawn".
- The freed reward slot goes to the next friend who pays, and a bonus taken back is
  earned again when the student gets back to its tier. A referral that was over the
  limit stays over it.

### Referral fraud checks

The sign-up and sign-in pages set two first-party cookies
(`src/components/auth/device-marker.tsx`):

- `cr_did`: a random device ID, kept for two years (and in local storage)
- `cr_dt`: browser traits: screen size and pixel ratio, time zone, languages, CPU cores,
  touch points, colour depth and platform

When a student signs up or in, the server stores HMAC-SHA256 hashes of both, with the
IP address, in `device_sightings` (`src/server/fraud/devices.ts`). The key is derived
from `BETTER_AUTH_SECRET`, and the values themselves are never stored. The sign-up form
tells the student in one line. Rotating `BETTER_AUTH_SECRET` starts new hashes, so
sightings from before the rotation no longer match.

The referral checks run for the student's referrals at each sign-up and sign-in (after
the response is sent), again in the fee-paid transaction, and daily with the other
checks. They raise flags and never block anyone:

| Signal                          | Raised when                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------ |
| Referral from the same device   | The referrer and friend share a device ID, or the same traits on the same IP   |
| Same mailbox as another account | The friend's email delivers to the same mailbox as another account             |
| Friend's phone in a UPI ID      | One of them asked for a payout to a UPI ID containing the other's phone number |
| Referral from the same network  | The referrer and friend signed in from the same IP address (not localhost)     |

Matching traits alone don't raise a flag, because many phones of one model report the
same ones.

### Wallet

`/student/wallet` shows the balance, what's available now, what's on hold (and when the
next part frees up) and what's being checked. Below that is every credit and debit,
newest first (25 per page), with the balance after each one. An entry that was later
undone says so, and the correction is its own entry.

**Withdraw to UPI** asks for an amount (whole rupees, at least ₹100, no more than is
available) and a UPI ID. It needs a confirmed email address. One request waits at a
time, and a student can send 5 a day. The admins are notified, and the money leaves the
wallet at once; a rejected request puts it back.

### Problem reports (disputes)

**Report a problem** is on every enrollment card and on the coupon page. The student
picks what it's about (coupon not accepted, charged a different fee, wrong status,
something else) and describes it in 20–2,000 characters.

- The report goes to the ClassRefer team only. The class never sees it, and it never
  changes the coupon's status.
- One open report per enrollment. While it's open, the card shows "Problem reported ·
  Under review" instead of the button. After it's closed the student can report again.
- Each student can send 5 reports a day.
- Every admin on `ADMIN_EMAILS` gets an in-app notification.

Admins work through **Disputes** (`/admin/disputes`):

- Open reports are listed oldest first, and the tab and the overview show the count.
- Each report shows the student's message, the coupon and its fee snapshot, the full
  status history with who made each change, and how to reach the student and the class.
- The admin closes it as **Resolved** or **Dismissed** with a reply. The student sees the
  reply on the coupon page and gets a notification.
- If two admins close the same report at once, the second is told it's already closed.

The logic is in `src/server/disputes`, and the database enforces the same rules (see
[Rules the database enforces](#rules-the-database-enforces)).

## Class dashboard

| Page                       | Who             | What it does                                                                   |
| -------------------------- | --------------- | ------------------------------------------------------------------------------ |
| `/class`                   | Staff and owner | Lead inbox: coupon check, tabs, course filter, search, each lead's next step   |
| `/class/admissions/[id]`   | Staff and owner | One lead: coupon and fees, phone, progress and history, next step, receipts    |
| `/class/verify`            | Staff and owner | The coupon check on its own page. The coupon's QR code opens it (`?code=…`)    |
| `/class/analytics`         | Owner           | Leads, admissions, conversion, fee collected, monthly trend, funnel, by course |
| `/class/commission`        | Owner           | Commission statement for a month or a year, and the last 12 months             |
| `/class/leads/export`      | Owner           | The inbox as CSV, with the tab, course and search currently shown              |
| `/class/commission/export` | Owner           | The commission statement as CSV (`?month=YYYY-MM` or `?year=YYYY`)             |
| `/class/notifications`     | Staff and owner | Every notification for this person (admissions waiting for a decision)         |

A class account is an owner or staff (`partnerRole`). Staff don't see the owner pages in
the menu. If they open one anyway they get an "owners only" page, and the exports
answer 403.

### One class, its own data

`src/server/class/scope.ts` builds a `ClassScope` from the signed-in session (the user's
class, re-read from the database). Every class page, server action, export and receipt
link starts from it, and every function in `src/server/class` takes a scope instead of a
class id. Nothing reads the class from the URL or a form. A lead, coupon code or receipt
from another class behaves as if it doesn't exist (404, or "not found"). Status changes
also go through the state machine, which checks the class again, and the database
trigger checks it a third time.

### Lead inbox

Each coupon issued for the class is a lead. The tabs are **Needs action** (unused
coupons that haven't expired, applied, admitted), **Fee paid**, **Closed** (declined,
expired, withdrawn) and **All**, each with its count. There's a course filter and one
search box that takes a coupon code, part of a phone number (4+ digits), or part of a
student's name. Filters live in the URL (`/class?tab=&course=&q=&page=`), 25 leads per
page, most recently updated first.

The row's button is the next step. **Mark admitted** works right in the row for an
applied student. **Apply** and **Record fee** open the lead page, because they need an
ID check or the fee details.

### Checking a coupon

The coupon check is at the top of the inbox and on `/class/verify`. It runs as soon as
a full code is typed or pasted (case, dashes and O/0, I/L/1 mix-ups don't matter), and
shows the student's name and phone, the course, the course fee, the discount locked on
the coupon, the fee to charge and the expiry. For an unused coupon, staff tick "I've
checked a photo ID" and press **Mark applied**. Each staff member can run 60 checks a
minute, enough for a front desk but too few to guess codes. Another class's code shows
as not found. Without JavaScript the form submits to `/class/verify`.

### Status changes at the class

One button per change, each with an optional note that's saved in the history:

| From     | Button                  | Needs                                                                              |
| -------- | ----------------------- | ---------------------------------------------------------------------------------- |
| Issued   | **Mark applied**        | The photo ID tick. Only before the coupon expires                                  |
| Applied  | **Mark admitted**       | Nothing                                                                            |
| Applied  | **Decline application** | A reason (the student sees it)                                                     |
| Admitted | **Record fee paid**     | Amount (prefilled) and receipt number. A note if the amount differs. Optional file |
| Admitted | **Student withdrew**    | A reason                                                                           |

There's no undo, because the history is append-only. An admin can correct a mistake
from the enrollment's admin page, including cancelling a fee-paid admission (refund or
fraud).
If two people press at once, the second is told the lead changed and the page shows its
current status.

### Receipt files

Staff can attach a photo or PDF of the fee receipt when they record the fee, or later
on the lead page. Files go to a private Supabase Storage bucket through its REST API.

- **Setup:** set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` (see
  `.env.example`) and restart. The key is the project's secret key (`sb_secret_…`) or
  the legacy `service_role` key, never the publishable key. It stays on the server. The
  app creates a private bucket named `receipts` on first upload (4 MB limit, the four
  file types), and refuses to use it if someone makes it public.
- **Without the keys** the fee and receipt number are recorded as usual, and the lead
  page says uploads switch on once file storage is set up.
- **Limits:** up to 4 MB; JPEG, PNG, WebP or PDF, checked from the file's bytes rather
  than its name; 5 files per fee-paid admission. Photos over 1.5 MB are re-saved in
  the browser as a JPEG at most 2000 px wide or tall, so phone photos fit. Server actions
  accept bodies up to 5 MB (`next.config.ts`).
- **Order of writes:** the file is stored first under
  `<class id>/<admission id>/<file id>.<ext>`. The fee and the file record are then
  saved in one transaction. If that fails, the status stays as it was and the stored file
  is deleted.
- **Opening a file:** `/class/admissions/[id]/receipts/[receiptId]` checks the class,
  then redirects to a signed Storage link that works for 60 seconds. Links are never
  shown on a page.

The code is in `src/server/storage/receipts.ts` (Storage calls) and
`src/server/class/receipts.ts` (checks and records).

### Analytics (owners)

Periods: last 30 days, last 90 days (default) and last 12 months. Months are IST calendar
months.

- **Leads:** coupons issued in the period.
- **Admissions:** coupons that reached Admitted (fee-paid ones included), counted by the
  date they were admitted.
- **Conversion:** of the coupons issued in the period, the share that has reached
  Admitted so far. Recent coupons can still convert, so the latest months rise over time.
- **Fee collected:** fees recorded in the period, leaving out admissions an admin later
  reversed.
- **Monthly trend:** the last 12 months of leads, admissions and fee-paid admissions,
  with a funnel for the period and a table by course.

The chart uses Recharts, loaded only on this page and drawn in the browser. The same
numbers are in a table under "Show the numbers", for screen readers and printing. The
queries are in `src/server/class/analytics.ts`.

### Commission statement (owners)

ClassRefer's commission on each fee-paid admission, by the IST month the fee was paid.
The commission % and amount were fixed on the coupon when it was issued (a share of the
coupon's final fee), so later changes to the class's terms don't affect it. An admission
an admin cancelled after the fee was paid (refund or fraud) is listed as reversed and
owes nothing. The page shows one month or one year, plus a table of the last 12 months.
It's a statement, not an invoice; payments aren't tracked in the app.

### CSV exports (owners)

UTF-8 with a byte-order mark, so Excel shows ₹ and Indian names correctly. Amounts are
in rupees with two decimals, dates are IST (`YYYY-MM-DD HH:mm`). Every cell is quoted,
and text starting with `=`, `+`, `-` or `@` gets a leading apostrophe so a spreadsheet
won't run it as a formula. File names look like `vidya-academy-leads-needs-2026-11-24.csv`
and `vidya-academy-commission-2026-11.csv`.

## Admin panel

Admins sign in with a password and an authenticator code (see [Roles](#roles)). Every
admin page and action starts with `requireAdmin()`, and every change writes an
`AdminAction` row in the same transaction, so a change and its record commit together.
On wide screens the sections are a menu on the left; on phones they scroll sideways
under the header. Classes, the fraud queue, disputes and payouts show their waiting
counts in the menu, and Emails shows how many failed.

| Page                      | What it does                                                                     |
| ------------------------- | -------------------------------------------------------------------------------- |
| `/admin`                  | Overview: headline numbers and links to everything waiting                       |
| `/admin/classes`          | Every class with its terms and counts; tabs by status, search                    |
| `/admin/classes/new`      | Add a class (details and first terms). It starts pending                         |
| `/admin/classes/[id]`     | Terms, courses, people, status, details and recent admin changes                 |
| `/admin/enrollments`      | Every coupon across every class, with filters, search and CSV export             |
| `/admin/enrollments/[id]` | History with the hash check, fees, receipts, reports, status override, flagging  |
| `/admin/fraud`            | The fraud queue: open, confirmed and dismissed flags                             |
| `/admin/disputes`         | Students' problem reports (see [Problem reports](#problem-reports-disputes))     |
| `/admin/payouts`          | UPI withdrawals: waiting, paid and rejected                                      |
| `/admin/reports`          | Commission by class and month; rewards, payouts and what's owed to students      |
| `/admin/analytics`        | Revenue, referral conversion, drop-off funnel and top classes                    |
| `/admin/emails`           | Every notification email: sent, waiting, failed (with **Retry**) or not sent     |
| `/admin/emails/templates` | A preview of every notification email, HTML and plain text, with sample data     |
| `/admin/audit`            | Admin log, coupon status changes and the activity log, with the hash-chain check |
| `/admin/notifications`    | Every notification for the admin (payout requests, problem reports)              |
| `/admin/class-accounts`   | Every class login; add a person and send the invite                              |

### Classes and courses

- **New classes** start as pending review: hidden from students. Add courses and
  logins, then **Approve and go live**. The class page appears in the catalog at once
  (the action refreshes the cached catalog with `updateTag`).
- **Suspend** needs a reason. The class leaves the catalog, its staff are signed out
  and can't sign in, and open coupons stay as they are. **Reactivate** brings it back.
  Nothing is ever deleted.
- **Terms** (student discount 0.01–75%, commission 0–50% of the discounted fee, coupon
  validity 1–90 days) change with a reason. Before saving, the form shows a sample
  course's fee, saving and commission before and after, and how many open coupons keep
  the current terms. The change applies to coupons issued from then on. If another admin
  changed the terms while you were editing, the save is refused.
- **Courses:** add, edit, and open or close for coupons. Fees are whole rupees, and a
  fee change applies to new coupons only. A course keeps its web address when renamed.
- **The web address** of a class can change only while it's pending, because links to
  live classes are shared.
- **People:** add an owner or staff member from the class page (or from
  `/admin/class-accounts`). They get an email with a one-hour link to choose a password,
  and **Resend invite** sends a fresh one.

### Enrollments

One table across all classes, newest first, 50 per page. Filters: status (an unused
coupon past its expiry counts as expired), class, course, and issue date (IST). The
search box takes a coupon code, part of a phone number, or part of a name or email.
Filters live in the URL. **Export CSV** downloads everything that matches, with fees and
commission.

An enrollment's page shows the coupon and its frozen price, the status history with who
made each change and each row's hash, and whether the chain verifies. It also lists
receipt files (opened through a 60-second signed link), problem reports and fraud
flags. **Change status** is an admin override through the same state machine: every
change needs a note, which the student is told about. **Flag for review** puts it in the
fraud queue.

### Fraud queue

Automatic checks run daily with the coupon job, and on **Check now**
(`src/server/fraud/signals.ts`; thresholds in `src/lib/fraud.ts`):

| Signal                          | Raised when                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------ |
| Many students declined          | A class declined or lost 3+ applied students, 40%+ of them, in 30 days         |
| Admitted, no fee recorded       | Admitted more than 21 days ago, still no fee                                   |
| Charged more than the coupon    | A recorded fee above the coupon fee (also raised the moment it's recorded)     |
| Shared UPI ID                   | One UPI ID on payout requests from different students                          |
| Referral from the same network  | A referrer and their friend signed in from the same IP address (not localhost) |
| Referral from the same device   | A referrer and their friend signed in on the same device                       |
| Same mailbox as another account | A referred friend's email delivers to another account's mailbox                |
| Friend's phone in a UPI ID      | A payout UPI ID contains the phone number of the other student in a referral   |
| Burst of paid referrals         | 3+ of one referrer's friends paid within 7 days                                |
| Repeated wrong-fee reports      | 2+ "charged a different fee" reports against one class in 30 days              |
| Reward already withdrawn        | A referral was voided after the referrer had withdrawn its reward or bonus     |

The referral signals are also checked at sign-in and when a fee is recorded (see
[Referral fraud checks](#referral-fraud-checks)). While one is open, the referrer's
reward for that referral, and their tier bonuses, can't be withdrawn.

Each finding is raised once (dismissing it keeps it dismissed). Period-based signals can
be raised again in a later month. Admins can also flag an admission, a payout or a
class by hand.

Review a flag by **dismissing** it or **confirming** it, with a note. Confirming offers
the fixes the database already allows, applied in the same transaction:

- cancel the fee-paid admission (it then owes no commission, and its referral is voided)
- void the referral and take the reward (and any tier bonus it no longer reaches) back,
  if it's still in the wallet
- suspend the class

If two admins review the same flag at once, the second is told it's already reviewed.

### Payouts

Waiting requests are listed oldest first, with the student's email (and whether it's
confirmed), phone, wallet, rewarded referrals and any open fraud flags about them.

- **Mark as paid** after sending the money from the ClassRefer bank account: enter the
  bank reference (UTR; spaces and dashes are ignored) and tick that the money was sent.
  The student is told, with the reference.
- **Reject** with a reason the student sees. The money goes back to their wallet.

Only a waiting payout can be reviewed, once. A reference already recorded on another
payout is refused.

### Reports

- **Commission by class** for a month or a year (by the IST month the fee was paid),
  with totals and CSV export. Admissions an admin cancelled after payment are counted as
  reversed and owe nothing. It's a statement, not an invoice: money collected from
  classes isn't tracked in the app. Below it, the last 12 months across all classes.
- **Referral rewards and payouts:** what ClassRefer owes students right now (wallet
  balances plus payouts waiting to be sent), split into available, on hold (including
  money held for a fraud review) and waiting. Then rewards and tier bonuses credited and
  taken back, and payouts requested, paid and rejected, for each of the last 12 months.
  The payout CSV lists every request.

### Analytics

Periods: last 30 days, last 90 days and last 12 months. Months are IST calendar months.
The queries are in `src/server/admin/analytics.ts`.

- **Revenue:** commission on fees paid in the period, minus commission on fee-paid
  admissions cancelled in the period.
- **Net after rewards:** revenue minus referral rewards and tier bonuses credited (less
  any taken back).
- **Referral conversion:** of the students who joined with a friend's code in the
  period, the share whose admission has reached fee paid so far (void referrals don't
  count), next to the same rate for all sign-ups.
- **Drop-off funnel:** the coupons issued in the period: how many were applied,
  admitted and fee paid, and where the rest ended (still open, expired, declined,
  withdrawn or cancelled).
- **Top classes:** up to 10, by revenue in the period.

The four charts use Recharts, loaded only on this page and drawn in the browser. Every
chart has its numbers in a table underneath ("Show the numbers"), for screen readers and
printing.

### Audit log

Three views:

- **Admin actions**, filtered by action and class. Each one shows who, when, the fields
  before and after, and the reason.
- **Coupon status changes**, filtered by who made them (student, class, admin or system)
  and by class.
- **Activity**: what students, class staff and the system did (see
  [Activity log](#activity-log)), filtered by event and class. Clicking an account
  shows only that account's activity (`?user=`).

**Check the hash chains** re-computes every hash in all three logs and names the first
row that doesn't match. It reads every row, so it runs when you ask rather than on
every page view, and the check itself is recorded in the activity log.

### Emails

`/admin/emails` lists every notification email with tabs for all, failed, waiting, sent
and not sent (with counts). Each row shows the kind, the recipient, and the result: when
it was sent and Resend's message id, the next try, why it wasn't sent, or the last
error. **Retry** on a failed one starts a fresh set of attempts at once and is recorded
in the activity log. `/admin/emails/templates` renders every notification email with
sample data through the same code that sends them, in a sandboxed frame, with its
plain-text version underneath.

## Notifications and emails

Every notification shows up in the app, under the bell. Students also get most of them
by email. Class staff and admins get theirs in the app only.

### What's emailed

| Category (the student's switch) | Emails                                                                                                    |
| ------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Coupon updates                  | Coupon issued; verified, admitted, fee recorded, declined, expired, cancelled; replies to problem reports |
| Rewards and wallet              | Reward earned (₹1,000), tier bonus, reward taken back, payout sent (with the bank reference) or not sent  |
| Reminders                       | A day or two before an unused coupon expires                                                              |

In the app only: a friend joined with your code, the admission-waiting notice for class
staff, and payout requests and problem reports for admins. A reward the 10-friend limit
didn't pay, and the referred friend's thank-you, are in-app only too. The mapping is
`NOTIFICATION_CATEGORY` in `src/lib/notifications.ts`.

Emails go only to **confirmed** addresses, because a mistyped address at sign-up would
otherwise receive someone else's coupon code. Until then the student sees updates in
the app, and the verify banner says so.

Each email has the headline, a short paragraph, a details block (code, fee, class
address and phone, amounts, dates), one button to the page it's about, a plain-text
version, and a footer saying why it was sent, with links to the email settings and to
stop that kind of email. The templates are in `src/server/email/notification-email.ts`.

### How sending works (the outbox)

`notify()` (`src/server/notifications/notify.ts`) writes the notification and one
`NotificationDelivery` row per channel **in the same transaction as the change**. A
change that rolls back sends nothing, and one that commits always has its message
queued. Sending happens in `src/server/notifications/deliver.ts`:

- **Right after the response** (Next.js `after()`), with two quick retries a few seconds
  apart if Resend fails. A request never waits for an email.
- **Backoff:** after a failure, the next try is 2 s, 8 s, 5 minutes, 1 hour, 6 hours,
  then every 24 hours later. After 8 attempts it's marked failed and shows on
  `/admin/emails`. Errors that won't go away (an invalid address, a bad API key) fail at
  once. Rate limits (429), 5xx errors and timeouts (15 s) are retried.
- **Later tries** run from the next request that queues anything and from the daily job.
- **No duplicates:** each run claims rows with a 2-minute lease
  (`FOR UPDATE SKIP LOCKED`), so overlapping runs never send the same row. Every attempt
  at one delivery uses the same Resend idempotency key (`notification-delivery/<id>`),
  so a retry after a timeout can't send it twice (Resend keeps keys for 24 hours).
- **Pacing:** at most one send starts every 200 ms (Resend allows 10 requests a second
  per API key).
- **Checked at send time:** the student's settings and the confirmed address are read
  when sending, not when queueing, so turning a category off also stops emails already
  waiting. Those are marked "not sent" with the reason.
- **Clocks:** due times use the database clock, so a server clock that's a few seconds
  off can't delay a new email.

In development each notification email also prints its link in the terminal
(`[email:dev]`). With the `resend.dev` sender, Resend delivers only to the account
owner and to its test addresses (like `delivered@resend.dev`), and refuses the seed's
`example.com` addresses with `validation_error`. To send to real people, verify a
domain in Resend and set `EMAIL_FROM` to an address on it.

### Email settings and unsubscribing

`/student/notifications/settings` has one switch per category, all on by default. A
student whose address isn't confirmed yet can still choose; the choice applies once
it's confirmed. Password, sign-in and confirmation emails always send. Saving records
the before and after in the activity log.

Every email's footer links to `/unsubscribe?t=<token>`, and its `List-Unsubscribe`
headers give mail apps a one-click button (RFC 8058) that posts to `/api/unsubscribe`.
The token is the account, channel and category signed with HMAC-SHA256 (the key is
derived from `BETTER_AUTH_SECRET`), so it works without signing in and can't be changed
to someone else's account. Opening the page changes nothing, because mail scanners open
links. The page has two buttons: stop this kind of email, or stop all notification
emails. Unsubscribing is recorded in the activity log. Tokens don't expire; changing
`BETTER_AUTH_SECRET` makes every link in sent emails stop working.

### The bell

Every signed-in header (student, class and admin) has a bell with the unread count. It
opens a panel with the latest 8, **Mark all as read**, **See all notifications**, and for
students **Email settings**. Each notification is a small form rather than a link:
opening one marks it read on the server, then goes to what it's about, so prefetching
can't mark anything read and it works without JavaScript. The count comes from the
server on first paint, then refreshes on every page change, when the tab gets focus,
and every 60 seconds while the tab is visible (`GET /api/notifications/unread`; the
panel reads `GET /api/notifications`).

### Adding WhatsApp or SMS

The outbox doesn't know about email. A channel is a `NotificationSender`
(`src/server/notifications/channels/types.ts`) with two methods: `address()` (where this
person gets messages, or why there's nowhere) and `send()` (one message through the
provider, idempotent per delivery id). To add one:

1. Add the value to the `NotificationChannel` enum (a migration), and to `CHANNELS` and
   `CHANNEL_LABEL` in `src/lib/notifications.ts`.
2. Write its sender next to `channels/email.ts`.
3. Register it in `channels/index.ts`.

Each notification with a category then gets a delivery row for the new channel, retried
the same way. The settings store choices per channel and category already.

## Activity log

`activity_log` records what students, class staff and the system did, and what admins
did that changes no data (checks, exports, receipt downloads, email retries). Admin
changes stay in the admin log and coupon status changes in their history. Each row has the
actor and their role, the account it's about, the class, the target, details, the IP
address and the browser. Rows can't be changed or deleted, and the whole table is one
hash chain (see [Rules the database enforces](#rules-the-database-enforces)).

| Group        | Events                                                                                                                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accounts     | Signed up, signed in (password or Google, with the 2FA step), sign-in failed, signed out, password reset asked and done, class invite accepted, email confirmed, 2FA on and off, new backup codes |
| Students     | Payout requested, problem reported, phone added, leaderboard on or off, email settings changed, unsubscribed                                                                                      |
| Class staff  | Coupon looked up, receipt uploaded                                                                                                                                                                |
| Data access  | Receipt opened (class or admin), CSV exported (with the filters and row count)                                                                                                                    |
| System       | Reward credited, tier bonus credited, fraud flag raised, daily job ran (with its counts)                                                                                                          |
| Admin checks | Fraud scan run, hash chains checked, email retried                                                                                                                                                |

How they're written (`src/server/activity`):

- **With the change.** An event about a change is written in the change's transaction,
  so both commit or neither does.
- **Before the data.** Exports, receipt downloads and coupon lookups are recorded
  before anything is returned. If the record can't be written, the data isn't sent.
- **Never blocking sign-in.** Sign-in, sign-out and account events come from Better
  Auth's hooks (`src/server/auth/activity.ts`). If writing one fails it's logged to the
  server console and sign-in goes on.
- **Failed sign-ins** keep a masked email (`ka***@example.com`), the reason, and whether
  the account exists. A failed 2FA code is linked to its account through Better Auth's
  signed two-factor cookie.
- **IP addresses** come from the same headers Better Auth's rate limits trust (see
  [Rate limits](#rate-limits)).

Appending to the chain takes one Postgres advisory lock, held until the writing
transaction ends, so activity writes happen one at a time. That's fine at this app's
traffic; at much higher volume, split the chain (per day or per account).

## Security

What protects what, and what to keep in mind when adding code.

**Authorization.** Every page, route handler and server action starts with a guard (see
[How access is checked](#how-access-is-checked)), before reading anything. Ownership is
part of every query: class data is filtered by the signed-in member's class
(`ClassScope`), student data by their own profile, notifications by user. Another class's
or student's record is simply not found. The state machine and the database triggers
check the actor a second and third time. Owner-only pages and exports refuse staff on
the server (403), not just in the menu.

**Input.** Server actions validate their fields with Zod (schemas in
`src/lib/validation/*` or next to the action); route parameters are checked against
UUID or code patterns before any query. Names (sign-up, class accounts) can't contain
control characters, zero-width spaces or text-direction overrides (ZWJ and ZWNJ, used in
Indic scripts, are allowed). All SQL is parameterized (tagged `$queryRaw`); nothing is
built from strings.

**CSRF.** Next.js refuses server actions whose `Origin` doesn't match the site. Better
Auth refuses cookie-carrying POSTs from other origins, or with no `Origin`, and
cross-site form logins (Fetch Metadata). Session cookies are `SameSite=Lax`. The only
cross-site POST accepted is the one-click unsubscribe, which needs the email's signed
token. GET requests don't change anything a visitor cares about (exports and receipt
downloads only write an audit entry).

**Cookies.** Better Auth's cookies are `HttpOnly`, `SameSite=Lax`, signed, and `Secure`
with a `__Secure-` prefix when `BETTER_AUTH_URL` is https. The app's own cookies (the
referral code and the two device cookies for fraud checks) are readable by scripts on
purpose, hold no secrets, are `Secure` on https, and are validated on every read.

**Auth endpoints.** Better Auth endpoints the app doesn't use are switched off
(`DISABLED_AUTH_PATHS` in `src/server/auth/index.ts`), including `/update-user` (would
skip the name rules), `/change-email`, `/change-password`, `/delete-user`, account
linking, session listing and revoking, and `/two-factor/disable` (an admin could switch
off the 2FA the admin area requires). They answer 404. To use one, remove it from the
list and add its checks. Sign-up can't set a role, class or profile picture. Google
tokens are stored encrypted.

**Headers** (`next.config.ts`, on every response):

- `Content-Security-Policy`: everything from this origin only; no plugins
  (`object-src 'none'`); forms and `<base>` only to this site; no framing by other
  sites (`frame-ancestors 'none'`). Scripts are allowed `'unsafe-inline'`, because
  Next.js puts inline scripts in every page and Partial Prerendering can't carry a
  per-request nonce. All injected HTML is escaped (JSON-LD escapes `<`), so this is a
  second line, not the first.
- `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin` (and `no-referrer` on pages whose
  URL can hold a token: reset password, unsubscribe, `/api/auth`),
  `Permissions-Policy` (no camera, microphone, location, payment, USB),
  `Cross-Origin-Opener-Policy: same-origin`.
- Over https only: `Strict-Transport-Security` (1 year) and `upgrade-insecure-requests`.

**File uploads.** Fee receipts are checked on the server before anything is stored: the
admission must belong to the class, 60 uploads an hour per staff member, at most 4 MB,
and the type comes from the file's first bytes (JPEG, PNG, WebP, PDF), never from the
browser. The storage path is built from ids only; the original name is cleaned (no
paths, control or direction characters) and the extension forced to the real type. The
bucket must be private; the app tightens its size and type limits if they're looser.
Files are never served from the app's origin: downloads are a 60-second signed Storage
link handed out after the access check, logged first.

**Emails.** Every value in a template is HTML-escaped, and links must be http(s).

**Logs and secrets.** Secrets live in server-only env (`src/env/server.ts`); the only
public variable is the app URL. Production logs mask email addresses; links with tokens
are printed in development only. The rate-limit table stores hashes of emails and IP
addresses, not the values.

**Not covered:** there's no virus scan of receipt files (they're only ever downloaded as
attachments from Storage), and the per-IP limits trust `x-forwarded-for` (see
[Rate limits](#rate-limits)).

## Project structure

```
prisma/
  schema.prisma            Data model
  migrations/              Generated SQL + integrity rules (triggers, CHECKs)
  seed.ts, seed-data.ts    Sample data loader and its dataset
prisma.config.ts           Prisma CLI config (loads .env.local like Next.js)
src/
  proxy.ts                 Optimistic auth redirects (cookies only)
  app/
    (public)/              Landing page, /classes, /classes/[slug] (+ its social image),
                           /verify-coupon, /unsubscribe
    (auth)/                /login, /login/two-factor, /signup, /forgot-password, /reset-password
    auth/continue/         Post-sign-in redirect; signs out sessions that break a rule
    student/               Dashboard, coupons (+ [id], [id]/report), referrals, wallet,
                           notifications (+ settings)
    class/                 Lead inbox, admissions/[id] (+ receipt download), verify,
                           analytics, commission, leads/export and commission/export (CSV),
                           notifications
    admin/                 Overview, classes (+ new, [id], edit, courses), enrollments (+ [id],
                           export, receipts), fraud (+ [id]), disputes (+ [id]), payouts,
                           emails (+ templates), reports (+ CSV exports), analytics, audit,
                           notifications, class accounts, security
    design/                Design system showcase (/design, not indexed)
    api/auth/[...all]/     Better Auth endpoints
    api/jobs/expire-coupons/  Daily job (Vercel Cron, CRON_SECRET)
    api/notifications/     The bell's panel and unread count (JSON, signed in)
    api/unsubscribe/       One-click unsubscribe (POST, RFC 8058)
    api/stats/savings/     Live savings total for the landing page counter
    api/health/route.ts    Liveness + database check
    sitemap.ts, robots.ts, opengraph-image.tsx
    layout.tsx             Fonts, theme script, providers, skip link
    error.tsx, global-error.tsx, not-found.tsx
    globals.css            Design tokens (color, type, radius, shadow, motion)
  components/              ui/, brand/, auth/, forms/, catalog/, student/, class/, admin/, dashboard/,
                           notifications/, coupons/, marketing/, seo/, states/, theme/, motion/,
                           layout/
  config/site.ts           Product name and copy
  env/                     Zod-validated env: schema.ts, server.ts (server-only), client.ts
  generated/prisma/        Prisma client (generated, not committed)
  hooks/                   Client hooks
  lib/
    catalog.ts             Streams, exams, budgets, sorts; /classes URL parsing and building
    auth-routes.ts         Role homes, redirect helpers, safe `next` handling
    auth-client.ts         Better Auth browser client + user-facing error messages
    validation/auth.ts     Zod schemas shared by auth forms and the server
    coupon-status.ts       Statuses, labels, the happy path, isLapsed
    pricing.ts             Discount / final fee / commission rule
    codes.ts               Coupon and referral codes: generation, normalising typed codes
    referrals.ts           Reward amount, cap, hold period, tiers
    disputes.ts            Report categories, statuses and limits
    class-leads.ts         Inbox tabs and filters (/class URL), rupee input parsing
    admin-enrollments.ts   Admin enrollments filters (/admin/enrollments URL)
    admin-labels.ts        Labels for class and payout statuses and audit log entries
    fraud.ts               Fraud signals, their thresholds and labels
    notifications.ts       Which notifications are emailed (categories), channels, labels
    activity-labels.ts     Labels for activity log events and their details
    payouts.ts             UPI withdrawal rules (minimum, UPI ID and UTR formats)
    form-state.ts          The FormState type that form server actions return
    validation/admin.ts    Zod schemas for class, terms and course forms
    phone.ts               Indian mobile numbers: normalising, display, search digits
    csv.ts                 CSV building (BOM, quoting, formula escaping)
    ids.ts                 UUIDv7 for rows whose id is needed before the insert
    format.ts              INR (integer paise), basis points, IST dates and months
    motion.ts, utils.ts    Motion presets, cn()
  server/auth/
    index.ts               Better Auth config (providers, hooks, rate limits, 2FA)
    activity.ts            Sign-in and account events for the activity log
    session.ts             Guards: requireUser / requireStudent / requireClass / requireAdmin
    throttle.ts            Per-email rate limits
    student-profile.ts     Student profile + referral attribution at sign-up
    viewer.ts              Who is looking at a class page (for the coupon button)
  server/coupons/
    state-machine.ts       Transition table and the only writer of StatusHistory
    issue.ts, actions.ts   Coupon issuance and the "Get my coupon" server action
    public-status.ts, public-actions.ts   The public coupon check (status only, rate-limited)
  server/class/
    scope.ts               ClassScope: the signed-in member's own class (all class data uses it)
    leads.ts               Inbox, lead page, coupon check, CSV rows
    actions.ts             Status changes, receipt attach, instant coupon check
    analytics.ts           Owner analytics queries
    commission.ts          Commission statement and monthly totals
    receipts.ts            Receipt checks, records and cleanup
  server/storage/receipts.ts  Supabase Storage REST calls (private bucket, signed links)
  server/admin/
    audit.ts               recordAdminAction(): the admin log writer
    classes.ts             Classes, terms, status and courses (changes and reads)
    class-actions.ts       Server actions for classes and courses
    actions.ts             Server actions for enrollments, the fraud queue and payouts
    enrollments.ts, reports.ts, analytics.ts, audit-log.ts   Admin read models
  server/fraud/            Automatic signals, manual flags and reviews with fixes
  server/referrals/        Reward on first fee paid; void and reversal
  server/wallet/           UPI payout requests and reviews; the student's withdraw action
  server/disputes/         Problem reports: open, close, and their server actions
  server/notifications/
    notify.ts              notify(): a notification and its outbox rows, in the caller's transaction
    deliver.ts             The outbox sender: leases, retries with backoff, pacing, admin Retry
    channels/              One sender per channel (email today); types.ts says how to add one
    preferences.ts, unsubscribe.ts, opt-out.ts   Email settings and signed unsubscribe links
    actions.ts, settings-actions.ts              Open / mark all as read; save settings, unsubscribe
  server/activity/         recordActivity(): the activity log writer, with IP and browser
  server/jobs/             The daily job: coupon expiry and reminders, fraud checks, due emails
  server/email/            Resend sender, account and notification email templates, previews
  server/queries/          Read models: catalog (cached), dashboards, notifications, disputes
  server/og/               Social image layout and its fonts
  server/rate-limit.ts     Fixed-window limits in the rate_limits table
  server/client-limit.ts   Per-visitor (hashed IP) limits for public endpoints
  server/db/
    index.ts               Prisma client for the app (server-only)
    connection.ts          Pool and TLS settings shared by app, seed and CLI
    certs/                 Supabase root CA
scripts/check-env.mts      Runs the env schema outside Next.js
scripts/expire-coupons.mts Runs the daily job from the command line
vercel.json                Cron schedule
```

## Design system conventions

- **Color:** use tokens (`bg-card`, `text-muted-foreground`, `bg-brand`), never raw colors.
  Saffron (`brand`) marks the single most important action on a screen. Accent-colored
  text uses `text-brand-ink`, which meets AA contrast.
- **Status:** always render a coupon status with `<StatusPill>` or `<CouponJourney>`.
- **Money and percentages:** store integer paise and basis points. Display them with
  `formatINR` and `formatPercentFromBps`.
- **Dates:** `formatDate` / `formatDateTime` always use IST and `en-IN`, so server and
  client output match.
- **Motion:** use `m.*` components (LazyMotion is strict) and presets from `lib/motion.ts`.
  Animate state changes only. Everything respects `prefers-reduced-motion`.
- **New tokens:** add them to `globals.css` and register them in `src/lib/utils.ts` so
  `cn()` resolves conflicts. An unregistered `text-*` token is read as a colour and
  silently drops the real text colour.
- **Theme:** `useTheme()` from `components/theme/theme-provider`. The inline script in
  `<head>` applies the saved theme before first paint. A future CSP must allow it by hash.

### Spacing and type

- **Page rhythm:** a page's root is `stack-4`, `stack-6` or `stack-8` (a one-column grid
  with that gap). Single-column pages (forms, settings, a coupon) add `page-narrow`
  (48rem, centred). Put `<PageHeader>` first: the title always sits 40px above the first
  section, whatever the gap. `<BackLink>` above it sits at a fixed distance too.
- **Headings:** page titles come from `PageHeader`; a section heading outside a card is
  `<SectionTitle>`; inside a card, `CardTitle`. The small uppercase label is `<Eyebrow>`.
- **Small text:** `text-meta` (13px) for hints, meta lines and captions; `text-xs` (12px)
  for the smallest labels. No arbitrary `text-[…rem]` sizes.

### Motion

- **Page transitions:** React `<ViewTransition>` (no library). `PageTransition`
  (`components/motion/page-transition.tsx`) wraps the page area in each layout. Only links
  that carry a type animate: `transitionTypes={NAV_FORWARD}` (menus, list to detail: the
  page rises in), `NAV_BACK` (`BackLink`: it settles in from above) and `NAV_TAB` (tabs
  in the URL: the list crossfades). Form submits, refreshes and browser back/forward swap
  instantly. The header stays still, and the active menu item or tab glides to the new
  one (`navPillStyle`, a named view transition). CSS is at the end of `globals.css`.
- **Small moments:** the copy button's check, the bell's count pop, progress bars that
  fill (`animate-fill-x`), the hero coupon that tilts toward the mouse (`HeroTilt`).

### States

- **Empty and error states:** `<EmptyState>` picks a spot illustration
  (`components/states/illustrations.tsx`, drawn with theme tokens) from its `icon`, or
  takes `illustration="charts"` etc. Always give a next step when there is one.
- **Loading:** every streamed section has a skeleton of the same shape (`LoadingRegion`
  plus `Skeleton`), so nothing jumps when data arrives.
- **Reward celebration:** a new tier bonus, or a student's first ₹1,000 reward, plays a
  short confetti burst (`components/motion/confetti.ts`, canvas, no library) over the
  referral card, plus a glow and a toast. It plays once: shown moments are kept in
  `localStorage["classrefer-celebrated"]` (`["*"]` turns it off). It reads unread
  `REFERRAL_TIER_UNLOCKED` and `REFERRAL_QUALIFIED` notifications and changes nothing.
  With reduced motion there's no confetti, only the glow and the toast.

### Phones

- **Public header:** below 768px the links, sign-in and theme switch move into a menu
  sheet (Base UI Dialog: focus trapped, Escape closes, focus returns to the button).
- **Tables:** student and class tables use `<Table mobile="stack">` with
  `<TableCell label="…">` and one `primary` cell; under 640px each row becomes a small
  card. Admin tables keep their columns and scroll sideways; when they overflow, the
  scroll area becomes a focusable, labelled region so arrow keys scroll it.
- **Tap targets:** small buttons (`xs`, `sm`, `icon-sm`) get a 40×40px hit area on touch
  screens (`touch-target`), without changing how they look.

### Accessibility

- **Contrast:** text tokens reach 4.5:1 on their surfaces; `--input` (form control
  borders) and `--ring` reach 3:1. `tests/design/a11y.mts` checks every pair.
- **Focus:** controls use `outline-hidden focus-visible:outline-2 focus-visible:outline-ring`.
  Tailwind's `outline-hidden`/`outline-none` also clear `--tw-outline-style`, which
  `outline-2` draws with, so `globals.css` restores it on `:focus-visible`. Without that
  rule the rings don't show. Text and date fields use `focus-within:` so the ring stays
  while moving between a date's parts.
- **Live regions:** one per answer. A `FormAlert` inside a region that already announces
  takes `announce={false}`.
- **Names:** an `aria-label` must start with the text people see (voice control), e.g.
  "ClassRefer Student home", "Aarav Kulkarni, account menu".

## Tests

Everything lives in `tests/`. Apart from the unit tests, suites run on freshly seeded
data, and the HTTP and browser ones against a server on `TEST_BASE` (default
`http://localhost:3000`). **Seeding wipes the database:** use a development database.

```bash
npm run test:unit                       # unit tests: no database, no server, about a second
npm run build && npm run start          # in another terminal, for everything below
npm run test:all                        # every suite, each on a fresh seed, with a summary
npx tsx tests/run.mts db                # only the ones that need no server
npx tsx tests/run.mts integration e2e   # named suites
npm run test:coverage                   # unit + integration with a coverage report (seed first)
```

Run `test:integration`, `test:e2e` or `test:coverage` on their own after `npm run db:seed`
(with `SEED_DEMO_PASSWORD=ClassRefer-demo-2026` and `SEED_ALLOW_WIPE=1`). Class and course
ids are the same on every seed, so cached class pages stay valid after re-seeding.

**Tools.** Unit and integration tests use [Vitest](https://vitest.dev) (`vitest.config.ts`,
projects `unit` and `integration`). They import server modules directly; `server-only` is
replaced by an empty module and `@/` points at `src/`. End-to-end tests use
[Playwright](https://playwright.dev) (`playwright.config.ts`) with the installed Microsoft
Edge, so there's no browser download; it starts `npm run start` itself if nothing is
listening. The older suites are plain scripts run with `tsx`.

| Suite                                                                 | What it checks                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unit` (`tests/unit/`)                                                | The status state machine (every transition, role and refusal), coupon pricing, codes and issue rules, the referral engine (rewards, tiers, cap, voiding) with the database faked; the error reporter (scrubbing, alert throttling, webhook failures)                                                                                                                                                       |
| `integration` (`tests/integration/`)                                  | The coupon journey to fee paid and the referral reward against the real database, TS and SQL pricing agreeing, admin price guards; payouts (the hold, a flagged reward, paying with a UTR, rejecting, double submits); sign-up, sign-in, `/r/{code}`, notification and job APIs over HTTP; the health check's migration and daily-job status; browser error reports (origin, size, validation, rate limit) |
| `e2e` (`tests/e2e/`)                                                  | In a browser: a friend opens a share link, signs up, gets a coupon; the front desk applies, admits and records the fee; the referrer sees ₹1,000 on hold                                                                                                                                                                                                                                                   |
| `security/server`, `security/http`, `security/browser`                | Access rules, headers and CSP, rate limits, the public coupon check                                                                                                                                                                                                                                                                                                                                        |
| `notifications/server`, `notifications/http`, `notifications/browser` | The outbox, retries, settings, unsubscribe, the bell                                                                                                                                                                                                                                                                                                                                                       |
| `db/overlap`, `db/rewrite-behaviour`                                  | No overlapping queries on one connection; the rewritten queries behave the same                                                                                                                                                                                                                                                                                                                            |
| `auth/redirect-loops`, `auth/browser-loops`                           | Every sign-in state settles on one page                                                                                                                                                                                                                                                                                                                                                                    |
| `design/browser`                                                      | Page transitions, tabs, the phone menu, no sideways scrolling, stacked tables, tap targets, the reward celebration                                                                                                                                                                                                                                                                                         |
| `design/a11y`                                                         | Token contrast, axe-core (WCAG 2.2 A/AA) on 22 pages in light and dark on desktop and phone, the skip link and focus rings                                                                                                                                                                                                                                                                                 |

Browser suites use Microsoft Edge (`TEST_BROWSER` to point elsewhere). Logs go to
`tests/.logs/`. Screenshots of the main pages, phone and desktop, light and dark:
`npx tsx --conditions=react-server tests/design/screenshots.mts <label>` writes
`design-review/<label>/` (full size) and `design-review/<label>/preview/` (at most 4000px).
