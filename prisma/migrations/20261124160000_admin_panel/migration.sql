-- CreateEnum
CREATE TYPE "admin_action_type" AS ENUM ('CLASS_CREATED', 'CLASS_DETAILS_CHANGED', 'CLASS_TERMS_CHANGED', 'CLASS_APPROVED', 'CLASS_SUSPENDED', 'CLASS_REACTIVATED', 'COURSE_CREATED', 'COURSE_CHANGED', 'COURSE_OPENED', 'COURSE_CLOSED', 'CLASS_ACCOUNT_CREATED', 'CLASS_INVITE_SENT', 'ENROLLMENT_STATUS_CHANGED', 'REFERRAL_VOIDED', 'PAYOUT_PAID', 'PAYOUT_REJECTED', 'DISPUTE_CLOSED', 'FRAUD_FLAG_RAISED', 'FRAUD_FLAG_DISMISSED', 'FRAUD_FLAG_CONFIRMED');

-- CreateEnum
CREATE TYPE "admin_target" AS ENUM ('CLASS', 'COURSE', 'USER', 'ENROLLMENT', 'REFERRAL', 'PAYOUT', 'DISPUTE', 'FRAUD_FLAG');

-- CreateEnum
CREATE TYPE "fraud_signal" AS ENUM ('HIGH_DECLINE_RATE', 'ADMITTED_NO_FEE', 'OVERCHARGED', 'SHARED_UPI', 'SAME_IP_REFERRAL', 'REFERRAL_BURST', 'WRONG_FEE_REPORTS', 'REWARD_NOT_RECOVERED', 'MANUAL');

-- CreateEnum
CREATE TYPE "fraud_flag_status" AS ENUM ('OPEN', 'DISMISSED', 'CONFIRMED');

-- AlterEnum
ALTER TYPE "notification_type" ADD VALUE 'REFERRAL_REVERSED';

-- CreateTable
CREATE TABLE "admin_actions" (
    "id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "actor_id" TEXT NOT NULL,
    "action" "admin_action_type" NOT NULL,
    "target_type" "admin_target" NOT NULL,
    "target_id" TEXT NOT NULL,
    "partner_id" TEXT,
    "reason" TEXT,
    "before_values" JSONB,
    "after_values" JSONB,
    "prev_hash" CHAR(64),
    "hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fraud_flags" (
    "id" TEXT NOT NULL,
    "signal" "fraud_signal" NOT NULL,
    "status" "fraud_flag_status" NOT NULL DEFAULT 'OPEN',
    "dedupe_key" TEXT,
    "summary" TEXT NOT NULL,
    "evidence" JSONB,
    "partner_id" TEXT,
    "enrollment_id" TEXT,
    "student_id" TEXT,
    "referral_id" TEXT,
    "payout_id" TEXT,
    "raised_by_id" TEXT,
    "reviewed_by_id" TEXT,
    "reviewed_at" TIMESTAMPTZ(3),
    "review_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fraud_flags_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_actions_seq_key" ON "admin_actions"("seq");

-- CreateIndex
CREATE INDEX "admin_actions_created_at_idx" ON "admin_actions"("created_at" DESC);

-- CreateIndex
CREATE INDEX "admin_actions_partner_id_created_at_idx" ON "admin_actions"("partner_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "admin_actions_target_type_target_id_idx" ON "admin_actions"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "admin_actions_action_created_at_idx" ON "admin_actions"("action", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "fraud_flags_dedupe_key_key" ON "fraud_flags"("dedupe_key");

-- CreateIndex
CREATE INDEX "fraud_flags_status_created_at_idx" ON "fraud_flags"("status", "created_at");

-- CreateIndex
CREATE INDEX "fraud_flags_partner_id_created_at_idx" ON "fraud_flags"("partner_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "fraud_flags_enrollment_id_idx" ON "fraud_flags"("enrollment_id");

-- CreateIndex
CREATE INDEX "fraud_flags_student_id_idx" ON "fraud_flags"("student_id");

-- CreateIndex
CREATE INDEX "fraud_flags_referral_id_idx" ON "fraud_flags"("referral_id");

-- CreateIndex
CREATE INDEX "fraud_flags_payout_id_idx" ON "fraud_flags"("payout_id");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_transactions_one_open_payout_per_student" ON "wallet_transactions"("student_id") WHERE (payout_status = 'REQUESTED'::payout_status);

-- AddForeignKey
ALTER TABLE "admin_actions" ADD CONSTRAINT "admin_actions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_actions" ADD CONSTRAINT "admin_actions_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "class_partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fraud_flags" ADD CONSTRAINT "fraud_flags_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "class_partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fraud_flags" ADD CONSTRAINT "fraud_flags_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fraud_flags" ADD CONSTRAINT "fraud_flags_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fraud_flags" ADD CONSTRAINT "fraud_flags_referral_id_fkey" FOREIGN KEY ("referral_id") REFERENCES "referrals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fraud_flags" ADD CONSTRAINT "fraud_flags_payout_id_fkey" FOREIGN KEY ("payout_id") REFERENCES "wallet_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fraud_flags" ADD CONSTRAINT "fraud_flags_raised_by_id_fkey" FOREIGN KEY ("raised_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fraud_flags" ADD CONSTRAINT "fraud_flags_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- Integrity rules (hand-written)
-- -----------------------------------------------------------------------------
-- New error codes: CR018 (invalid class or course change), CR019 (invalid fraud
-- flag change). Times use cr_event_time, so the seed can backdate.

-- 1. Classes and courses: never deleted; a class's web address is fixed once it has
--    been reviewed, and a reviewed class never goes back to pending. A course stays
--    with its class and keeps its web address. Terms and fees may change: coupons
--    already issued keep the price they were issued with (cr_coupons_snapshot).

CREATE FUNCTION cr_class_partners_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Classes cannot be deleted; suspend them instead' USING ERRCODE = 'CR007';
  END IF;
  IF NEW.slug IS DISTINCT FROM OLD.slug AND OLD.status <> 'PENDING' THEN
    RAISE EXCEPTION 'A class''s web address can change only while it is pending review'
      USING ERRCODE = 'CR018';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status = 'PENDING' THEN
    RAISE EXCEPTION 'A reviewed class cannot go back to pending' USING ERRCODE = 'CR018';
  END IF;
  IF OLD.verified_at IS NOT NULL AND NEW.verified_at IS DISTINCT FROM OLD.verified_at THEN
    RAISE EXCEPTION 'A class''s verification time is set once' USING ERRCODE = 'CR007';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER class_partners_guard
  BEFORE UPDATE OR DELETE ON class_partners
  FOR EACH ROW EXECUTE FUNCTION cr_class_partners_guard();

CREATE FUNCTION cr_courses_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Courses cannot be deleted; close them instead' USING ERRCODE = 'CR007';
  END IF;
  IF NEW.partner_id IS DISTINCT FROM OLD.partner_id OR NEW.slug IS DISTINCT FROM OLD.slug THEN
    RAISE EXCEPTION 'A course''s class and web address cannot change' USING ERRCODE = 'CR007';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER courses_guard
  BEFORE UPDATE OR DELETE ON courses
  FOR EACH ROW EXECUTE FUNCTION cr_courses_guard();

ALTER TABLE class_partners
  ADD CONSTRAINT class_partners_name_present CHECK (length(btrim(name)) BETWEEN 2 AND 120);

ALTER TABLE courses
  ADD CONSTRAINT courses_title_present CHECK (length(btrim(title)) BETWEEN 2 AND 160);


-- 2. Payouts: whole rupees, at least Rs 100, one request waiting per student
--    (wallet_transactions_one_open_payout_per_student above).

ALTER TABLE wallet_transactions
  ADD CONSTRAINT wallet_transactions_payout_amount
    CHECK (type <> 'PAYOUT' OR (amount_paise <= -10000 AND amount_paise % 100 = 0)),
  ADD CONSTRAINT wallet_transactions_payout_reference_format
    CHECK (payout_reference IS NULL OR payout_reference ~ '^[A-Za-z0-9]{6,30}$');


-- 3. Admin actions: append-only, one hash chain for the whole table.

ALTER TABLE admin_actions
  ADD CONSTRAINT admin_actions_seq_positive CHECK (seq >= 1),
  ADD CONSTRAINT admin_actions_first_row CHECK ((seq = 1) = (prev_hash IS NULL)),
  ADD CONSTRAINT admin_actions_target_present CHECK (length(target_id) BETWEEN 1 AND 100),
  ADD CONSTRAINT admin_actions_reason_length
    CHECK (reason IS NULL OR length(reason) BETWEEN 1 AND 1000);

-- Canonical content hash of one admin action, chained to the previous row's hash.
-- jsonb has a single text form, so the before/after values hash the same every time.
CREATE FUNCTION cr_admin_action_hash(
  p_prev_hash text, p_seq integer, p_actor_id text, p_action admin_action_type,
  p_target_type admin_target, p_target_id text, p_partner_id text, p_reason text,
  p_before jsonb, p_after jsonb, p_created_at timestamptz
) RETURNS text
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array(
    p_prev_hash, p_seq, p_actor_id, p_action, p_target_type, p_target_id, p_partner_id,
    p_reason, p_before, p_after,
    to_char(p_created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  )::text, 'UTF8')), 'hex')
$$;

CREATE FUNCTION cr_admin_actions_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  prev admin_actions%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.actor_id AND role = 'ADMIN') THEN
    RAISE EXCEPTION 'Admin actions are recorded only for admins' USING ERRCODE = 'CR004';
  END IF;
  NEW.reason := nullif(btrim(NEW.reason), '');
  IF NEW.reason IS NULL AND NEW.action IN (
       'CLASS_TERMS_CHANGED', 'CLASS_SUSPENDED', 'ENROLLMENT_STATUS_CHANGED', 'REFERRAL_VOIDED',
       'PAYOUT_REJECTED', 'FRAUD_FLAG_RAISED', 'FRAUD_FLAG_DISMISSED', 'FRAUD_FLAG_CONFIRMED') THEN
    RAISE EXCEPTION '% needs a reason', NEW.action USING ERRCODE = 'CR005';
  END IF;

  -- One chain for the whole table, so writers take turns until their transaction ends.
  PERFORM pg_advisory_xact_lock(hashtext('cr_admin_actions_chain'));
  NEW.created_at := cr_event_time(NEW.created_at);
  SELECT * INTO prev FROM admin_actions ORDER BY seq DESC LIMIT 1;
  IF FOUND THEN
    NEW.seq := prev.seq + 1;
    NEW.prev_hash := prev.hash;
    -- A transaction that started earlier but took its turn later keeps the order.
    NEW.created_at := greatest(NEW.created_at, prev.created_at);
  ELSE
    NEW.seq := 1;
    NEW.prev_hash := NULL;
  END IF;

  NEW.hash := cr_admin_action_hash(
    NEW.prev_hash, NEW.seq, NEW.actor_id, NEW.action, NEW.target_type, NEW.target_id,
    NEW.partner_id, NEW.reason, NEW.before_values, NEW.after_values, NEW.created_at
  );
  RETURN NEW;
END $$;

CREATE TRIGGER admin_actions_insert
  BEFORE INSERT ON admin_actions
  FOR EACH ROW EXECUTE FUNCTION cr_admin_actions_insert();

CREATE TRIGGER admin_actions_append_only
  BEFORE UPDATE OR DELETE ON admin_actions
  FOR EACH ROW EXECUTE FUNCTION cr_reject_change();

-- Audit check: the first seq whose hash or link does not verify, or NULL when the
-- whole chain is intact. Detects rows edited or removed with triggers disabled.
CREATE FUNCTION cr_verify_admin_actions() RETURNS integer
LANGUAGE plpgsql STABLE AS $$
DECLARE
  r admin_actions%ROWTYPE;
  expected_prev text := NULL;
  expected_seq integer := 1;
BEGIN
  FOR r IN SELECT * FROM admin_actions ORDER BY seq LOOP
    IF r.seq <> expected_seq
       OR r.prev_hash IS DISTINCT FROM expected_prev
       OR r.hash <> cr_admin_action_hash(
            r.prev_hash, r.seq, r.actor_id, r.action, r.target_type, r.target_id,
            r.partner_id, r.reason, r.before_values, r.after_values, r.created_at) THEN
      RETURN r.seq;
    END IF;
    expected_prev := r.hash;
    expected_seq := expected_seq + 1;
  END LOOP;
  RETURN NULL;
END $$;

-- Every enrollment whose status history chain doesn't verify, with the first bad row.
CREATE FUNCTION cr_find_broken_status_chains()
RETURNS TABLE (enrollment_id text, first_bad_seq integer)
LANGUAGE sql STABLE AS $$
  SELECT e.id, v.bad
  FROM enrollments e
  CROSS JOIN LATERAL (SELECT cr_verify_status_history(e.id) AS bad) v
  WHERE v.bad IS NOT NULL
$$;


-- 4. Fraud flags: raised OPEN (automatically, or by an admin), closed once by an admin
--    with a note. What a flag points at never changes, and flags are never deleted.

ALTER TABLE fraud_flags
  ADD CONSTRAINT fraud_flags_summary_length CHECK (length(btrim(summary)) BETWEEN 10 AND 500),
  ADD CONSTRAINT fraud_flags_review_note_length
    CHECK (review_note IS NULL OR length(btrim(review_note)) BETWEEN 1 AND 1000),
  ADD CONSTRAINT fraud_flags_review_details CHECK (
    (status = 'OPEN') = (reviewed_at IS NULL)
    AND (status = 'OPEN') = (reviewed_by_id IS NULL)
    AND (status = 'OPEN') = (review_note IS NULL)
  ),
  ADD CONSTRAINT fraud_flags_source CHECK (
    (signal = 'MANUAL') = (raised_by_id IS NOT NULL)
    AND (signal = 'MANUAL') = (dedupe_key IS NULL)
  ),
  ADD CONSTRAINT fraud_flags_has_subject
    CHECK (num_nonnulls(partner_id, enrollment_id, student_id, referral_id, payout_id) >= 1),
  ADD CONSTRAINT fraud_flags_reviewed_after_raised
    CHECK (reviewed_at IS NULL OR reviewed_at >= created_at);

CREATE FUNCTION cr_fraud_flags_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  e enrollments%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Fraud flags cannot be deleted; dismiss them instead' USING ERRCODE = 'CR007';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'OPEN' OR num_nonnulls(NEW.reviewed_at, NEW.reviewed_by_id, NEW.review_note) > 0 THEN
      RAISE EXCEPTION 'A fraud flag starts as OPEN' USING ERRCODE = 'CR019';
    END IF;
    IF NEW.raised_by_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.raised_by_id AND role = 'ADMIN') THEN
      RAISE EXCEPTION 'Only an admin can raise a fraud flag by hand' USING ERRCODE = 'CR004';
    END IF;
    -- An admission's class and student are filled in, and must agree if given.
    IF NEW.enrollment_id IS NOT NULL THEN
      SELECT * INTO e FROM enrollments WHERE id = NEW.enrollment_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Enrollment % not found', NEW.enrollment_id USING ERRCODE = 'CR014';
      END IF;
      IF (NEW.partner_id IS NOT NULL AND NEW.partner_id <> e.partner_id)
         OR (NEW.student_id IS NOT NULL AND NEW.student_id <> e.student_id) THEN
        RAISE EXCEPTION 'A flag''s class and student must match its admission' USING ERRCODE = 'CR019';
      END IF;
      NEW.partner_id := e.partner_id;
      NEW.student_id := e.student_id;
    END IF;
    NEW.summary := btrim(NEW.summary);
    NEW.created_at := cr_event_time(NEW.created_at);
    NEW.updated_at := NEW.created_at;
    RETURN NEW;
  END IF;

  IF (NEW.id, NEW.signal, NEW.dedupe_key, NEW.summary, NEW.evidence, NEW.partner_id,
      NEW.enrollment_id, NEW.student_id, NEW.referral_id, NEW.payout_id, NEW.raised_by_id,
      NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.signal, OLD.dedupe_key, OLD.summary, OLD.evidence, OLD.partner_id,
      OLD.enrollment_id, OLD.student_id, OLD.referral_id, OLD.payout_id, OLD.raised_by_id,
      OLD.created_at) THEN
    RAISE EXCEPTION 'A fraud flag''s evidence cannot change' USING ERRCODE = 'CR007';
  END IF;
  IF OLD.status <> 'OPEN' THEN
    RAISE EXCEPTION 'This flag has already been reviewed' USING ERRCODE = 'CR019';
  END IF;
  IF NEW.status NOT IN ('DISMISSED', 'CONFIRMED') THEN
    RAISE EXCEPTION 'An open flag can only be dismissed or confirmed' USING ERRCODE = 'CR019';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.reviewed_by_id AND role = 'ADMIN') THEN
    RAISE EXCEPTION 'Fraud flags are reviewed by an admin' USING ERRCODE = 'CR004';
  END IF;
  NEW.review_note := nullif(btrim(NEW.review_note), '');
  IF NEW.review_note IS NULL THEN
    RAISE EXCEPTION 'Reviewing a flag needs a note' USING ERRCODE = 'CR019';
  END IF;
  NEW.reviewed_at := cr_event_time(NEW.reviewed_at);
  NEW.updated_at := NEW.reviewed_at;
  RETURN NEW;
END $$;

CREATE TRIGGER fraud_flags_guard
  BEFORE INSERT OR UPDATE OR DELETE ON fraud_flags
  FOR EACH ROW EXECUTE FUNCTION cr_fraud_flags_guard();


-- 5. Supabase: same lock-down as the other tables (no Data API access, RLS on), and
--    our functions are internal.

DO $$
DECLARE
  api_role text;
  t text;
  fn regprocedure;
BEGIN
  FOREACH t IN ARRAY ARRAY['admin_actions', 'fraud_flags'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    END IF;
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
        EXECUTE format('REVOKE ALL ON %I FROM %I', t, api_role);
      END IF;
    END LOOP;
  END LOOP;

  FOR fn IN
    SELECT p.oid::regprocedure FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname LIKE 'cr\_%'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
  END LOOP;
END $$;

-- Error codes added
--   CR018  invalid class or course change (web address after review, back to pending)
--   CR019  invalid fraud flag change (not OPEN on insert, already reviewed, no note)
