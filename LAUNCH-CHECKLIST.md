# Launch checklist

Work through this after [DEPLOYMENT.md](DEPLOYMENT.md) is done, top to bottom. Tick each
box only when you've seen it work on the production domain. The aim is 3-5 partner
classes, live and trained, before any students are invited.

## 1. Before anything is public

- [ ] `https://<domain>/api/health` returns 200 with `database`, `migrations` and
      `dailyJob` all `ok` (run the daily job once by hand, DEPLOYMENT.md step 9).
- [ ] `npm run env:check` passes with the production values and `NODE_ENV=production`.
- [ ] Every DEPLOYMENT.md step 10 smoke test passes.
- [ ] The admin has two-factor on, and the backup codes are stored offline.
- [ ] A second person can reach the admin account in an emergency: a second address in
      `ADMIN_EMAILS` with its own admin account and 2FA, or the backup codes in a shared
      vault.
- [ ] `SEED_DEMO_PASSWORD`, `SEED_ALLOW_WIPE` and `SHADOW_DATABASE_URL` aren't set in
      Vercel.
- [ ] Preview deployments don't use the production database (DEPLOYMENT.md step 6).
- [ ] Supabase backups are on (Point-in-Time Recovery if your plan has it), and you know
      where the restore button is.
- [ ] Uptime monitors are set up for `/api/health` and `/`, plus the hourly `"late"`
      keyword check (DEPLOYMENT.md step 8).
- [ ] `ERROR_WEBHOOK_URL` is set, and a test alert reached the channel. To send one,
      open the browser console on the live site and run
      `fetch("/api/client-errors", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({kind: "window", name: "LaunchTest", message: "Launch alert test", path: "/"})})`.
- [ ] A log drain is set up, or you accept Vercel's short log retention.
- [ ] Emails from your domain land in the inbox (not spam) at Gmail and Outlook
      addresses: a sign-up verification and a password reset.
- [ ] Google sign-in works with a real Google account, if you turned it on.

### Not in the app yet (decide before launch)

- [ ] **Privacy policy and terms.** The app stores students' names, emails, phone numbers
      and dates of birth, and shares the name and phone with the class they choose.
      India's DPDP Act 2023 expects a notice that says what you collect, why, who sees
      it, and how to ask for deletion. There are no `/privacy` or `/terms` pages yet: add
      them (and link them from the footer and sign-up) before inviting students.
- [ ] **A support contact.** Decide on a support email and phone number for students and
      classes. The app has none built in. Put it in the privacy page and in your messages
      to classes.
- [ ] **`/design`** (the design system page) is public. Remove it or leave it, knowing
      search engines may find it.
- [ ] **The name.** "ClassRefer" is a working name (`src/config/site.ts`).

## 2. Choose and sign up the first classes

Pick 3-5 classes you can visit in person, ideally in different areas and exams (for
example one JEE/MHT-CET, one NEET, one Foundation), so the catalog has something for
most students from day one.

For each class, agree on and write down (a one-page partner agreement is enough):

- [ ] **Student discount** (0.01%-75% of the course fee). Example: 10%.
- [ ] **Your commission** (0%-50% of the _discounted_ fee, charged per fee-paid
      admission). Example: 8%.
- [ ] **Coupon validity** (1-90 days from issue). Example: 30 days. A coupon must be
      applied at the desk before it expires.
- [ ] **How you'll bill commission.** The app gives the class owner a monthly statement
      (`/class/commission`, with CSV) but doesn't invoice or collect payments. Agree on
      a monthly invoice and the payment terms.
- [ ] **Refunds.** If a student gets a refund, the admin cancels the fee-paid admission
      and its commission drops out of every statement. Agree the class tells you within
      a set number of days.
- [ ] **Honouring the price.** The fee on the coupon is fixed when it's issued. A later
      fee increase doesn't apply to coupons already out. Charging more raises an
      "overcharged" flag in the fraud queue.
- [ ] **Student data.** The class sees the student's name, phone and course only for
      coupons issued for that class, and must use them only for that admission.

Collect for each class:

| Field                         | Rules                                                                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Name, tagline (optional)      |                                                                                                                                |
| Web address (slug)            | 3-60 characters, e.g. `vidya-academy`. Can't change after approval                                                             |
| Description (optional)        | What makes them good; results, faculty, batch sizes                                                                            |
| Address, area, city, PIN code | Area is what students filter by, e.g. Kothrud. PIN is 6 digits                                                                 |
| Phone, email                  | Shown on the class page                                                                                                        |
| Website, year started         | Optional                                                                                                                       |
| Courses                       | Title, exam, mode (classroom, hybrid, online), length in months, fee in whole rupees, batch start date (optional), description |
| People who'll use the app     | Name and email for the owner and each front-desk person                                                                        |

Use the class's real, current fees. A course whose fee after discount would be ₹0 is
refused.

## 3. Add each class (admin)

Repeat for every class. About 20 minutes each.

1. [ ] **Create the class:** `/admin/classes/new`. It starts as **Pending review**:
       students can't see it, and nobody can get a coupon for it yet.
2. [ ] **Add the courses:** on the class page, **Add course** for each one. Check the
       fee, discount and final price shown.
3. [ ] **Add the people:** on the class page (or `/admin/class-accounts`), add the owner
       as **Owner** and each front-desk person as **Staff**. Each gets an invite email
       with a link to choose a password. The link lasts 1 hour; **Resend invite** sends a
       new one. Use personal work addresses, not a shared inbox, so the history shows
       who did what. - Owners see the lead inbox, analytics, the commission statement and the CSV
       exports. - Staff see the lead inbox and the coupon check, not the money pages.
4. [ ] **Check the people signed in:** on `/admin/class-accounts` (and the class page),
       nobody still shows the **Invite sent** badge. `/admin` also counts unaccepted
       invites. People at a pending class can sign in and see that it's under review.
5. [ ] **Review the class page** as it will appear. The details are on the admin class
       page; fix anything with **Edit details** (the web address can only change now,
       while pending).
6. [ ] **Approve and go live.** The class appears in the catalog at once, with the
       verified badge, and students can get coupons for its open courses.

If something goes wrong later, **Suspend** (with a reason) hides the class and signs its
staff out without deleting anything. **Reactivate** brings it back.

## 4. Train the front desk (30 minutes at the class)

Do this in person, at the desk, on the phone or computer they'll actually use. It
doubles as the end-to-end test for that class.

1. [ ] Each staff member signs in at `https://<domain>/login` and bookmarks
       `https://<domain>/class/verify`.
2. [ ] On your phone, sign up as a test student (use your own address with a `+tag`,
       e.g. `you+vidya-test@gmail.com`, so emails reach you) and get a coupon for one
       of the class's courses.
3. [ ] The staff member **scans the coupon's QR code** with the desk phone's camera, or
       types the code on `/class/verify`. They see the student's name, phone, course,
       fee to charge and expiry.
4. [ ] They tick "I've checked a photo ID" and press **Mark applied**. Explain: this is
       the moment the coupon is used up; do it only with the student in front of them.
5. [ ] Walk through the rest without doing it, since it's a test student: - **Mark admitted** once the student is confirmed in a batch. - **Record fee paid** with the amount actually paid and the receipt number (and a
       photo of the receipt, if storage is on). If the amount differs from the coupon
       fee, a note is required. This is what earns the commission and the referrer's
       reward, so it has to be accurate. - **Decline application** or **Student withdrew** need a reason the student sees. - There's no undo. Mistakes are corrected by the admin, so they should call you.
6. [ ] End the test: press **Decline application** with the reason "Launch test, not a
       real student". This leaves no commission and closes the lead. (It will show in
       the class's Closed tab and in lead counts; that's expected.)
7. [ ] Show the owner `/class/analytics` and `/class/commission`, and explain the monthly
       statement.
8. [ ] Show them the public check at `/verify-coupon`, for parents who ask whether a
       coupon is real.
9. [ ] Give them your support contact, and agree how fast they mark admissions and fees
       (for example within 2 days of the student paying), because the referrer's reward
       waits for it.

Leave a one-page printout at the desk: the `/class/verify` address, "Scan, check ID,
Mark applied", "Record fee paid with the receipt number", and your phone number.

## 5. Full rehearsal with a real fee (once, with one friendly class)

Do this once before inviting students, with a class willing to play along, to prove the
referral reward path.

- [ ] Student A (a test account) shares their link `/r/CODE` with Student B (a second
      test account, different email and phone, different device).
- [ ] B signs up through the link, gets a coupon, and the class applies, admits and
      records a fee (a small real payment the class then refunds, or a scholarship case
      they agree to record).
- [ ] A sees the ₹1,000 reward, on hold for 15 days, in `/student/wallet`, and gets the
      notification.
- [ ] The admission shows on `/admin/enrollments` and in the class's commission statement.
- [ ] Then, as admin, cancel the fee-paid admission from its admin page with the reason
      "Launch rehearsal". The commission drops out of the statement and A's reward is
      voided. This is also how real refunds work.

If you skip this, the first real referral is the test. That can work, but watch it closely.

## 6. Launch day

- [ ] Every partner class is **Active**, has at least one open course, and appears on
      `/classes` and in `https://<domain>/sitemap.xml`.
- [ ] Each class page looks right on a phone: fees, discount, address, phone.
- [ ] Announce to students: share the site, and give early students their referral link
      (`/student/referrals`).
- [ ] Watch the error channel and `/admin/emails` (failed tab) for the first few hours.

## 7. The first weeks

Daily (5 minutes):

- [ ] `/admin`: anything waiting.
- [ ] `/admin/fraud`: review new flags (shared devices, shared UPI IDs, overcharges,
      admissions with no fee recorded).
- [ ] `/admin/disputes`: reply to open problem reports.
- [ ] `/admin/emails`, failed tab: retry or fix (usually a mistyped address).
- [ ] `/api/health`: `dailyJob.status` is `ok`.

Weekly:

- [ ] `/admin/payouts`: pay waiting withdrawals by UPI, then mark each paid with the bank
      reference (UTR). Rewards become withdrawable after their 15-day hold.
- [ ] Call each class: are students arriving with coupons, any trouble at the desk,
      are fees being recorded?
- [ ] On `/admin/enrollments`, filter by each class: many coupons still issued, or expired
      without being applied, can mean the desk isn't using the app.

Monthly:

- [ ] `/admin/reports`: commission by class for the month. Send each class its invoice,
      matching the owner's `/class/commission` statement.
- [ ] `/admin/audit`: run the audit log check (it verifies the hash chains).
- [ ] Review discount and commission terms with each class; change them with a reason on
      the class page (applies to new coupons only).
- [ ] Add the next classes with sections 2-4.

## If something breaks

| Symptom                                         | Look at                                                                            |
| ----------------------------------------------- | ---------------------------------------------------------------------------------- |
| `/api/health` 503, database `unreachable`       | Supabase status page and project dashboard; the database password; the pooler URL  |
| `/api/health` 503, migrations `pending`         | Run `npm run db:deploy` with the production variables                              |
| `dailyJob` `late`                               | Vercel → Observability → Schedules → Cron Jobs logs; `CRON_SECRET`; run it by hand |
| Emails not arriving                             | `/admin/emails` failed tab (shows Resend's reason); Resend dashboard; domain DNS   |
| Staff "can't sign in"                           | Is the class suspended? Resend the invite; check `/admin/class-accounts`           |
| A desk pressed the wrong button                 | Admin enrollment page → **Change status**, with a note (the history keeps both)    |
| Sign-in refused as too many attempts            | Wait for the limit to reset (see "Rate limits" in the README)                      |
| A user reports an error with a "Reference" code | Search the Vercel logs (or your drain) for that code                               |
| Bad release                                     | Vercel → Deployments → Instant Rollback (DEPLOYMENT.md "Rolling back")             |
