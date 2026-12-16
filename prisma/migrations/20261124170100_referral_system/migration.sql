-- AlterTable
ALTER TABLE "student_profiles" ADD COLUMN     "leaderboard_opt_in" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "wallet_transactions" ADD COLUMN     "bonus_tier" INTEGER;

-- CreateTable
CREATE TABLE "device_sightings" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "device_hash" CHAR(64) NOT NULL,
    "traits_hash" CHAR(64),
    "ip_address" TEXT,
    "sign_ins" INTEGER NOT NULL DEFAULT 1,
    "first_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_sightings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "device_sightings_device_hash_idx" ON "device_sightings"("device_hash");

-- CreateIndex
CREATE INDEX "device_sightings_traits_hash_idx" ON "device_sightings"("traits_hash");

-- CreateIndex
CREATE UNIQUE INDEX "device_sightings_user_id_device_hash_key" ON "device_sightings"("user_id", "device_hash");

-- AddForeignKey
ALTER TABLE "device_sightings" ADD CONSTRAINT "device_sightings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- Integrity rules (hand-written)
-- -----------------------------------------------------------------------------
-- Tier bonuses in the wallet ledger, money held while a referral is under fraud review,
-- one mailbox can't refer itself, and device sightings. No new error codes.

-- 1. Tier bonuses. Mirrors REFERRAL_TIER_BONUS_PAISE in src/lib/referrals.ts.
CREATE FUNCTION cr_tier_bonus_paise(p_tier integer) RETURNS integer
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT CASE p_tier WHEN 3 THEN 30000 WHEN 5 THEN 50000 WHEN 10 THEN 100000 END
$$;

ALTER TABLE wallet_transactions DROP CONSTRAINT wallet_transactions_shape;
ALTER TABLE wallet_transactions
  ADD CONSTRAINT wallet_transactions_shape CHECK (
    CASE type
      WHEN 'REFERRAL_REWARD'     THEN amount_paise > 0 AND referral_id IS NOT NULL AND reverses_id IS NULL
      WHEN 'REWARD_REVERSAL'     THEN amount_paise < 0 AND referral_id IS NOT NULL AND reverses_id IS NOT NULL
      WHEN 'TIER_BONUS'          THEN amount_paise > 0 AND referral_id IS NOT NULL AND reverses_id IS NULL
      WHEN 'TIER_BONUS_REVERSAL' THEN amount_paise < 0 AND referral_id IS NOT NULL AND reverses_id IS NOT NULL
      WHEN 'PAYOUT'              THEN amount_paise < 0 AND referral_id IS NULL AND reverses_id IS NULL
      WHEN 'PAYOUT_REVERSAL'     THEN amount_paise > 0 AND referral_id IS NULL AND reverses_id IS NOT NULL
      WHEN 'ADJUSTMENT'          THEN amount_paise <> 0 AND referral_id IS NULL AND reverses_id IS NULL
                                      AND processed_by_id IS NOT NULL AND note IS NOT NULL
    END
  ),
  ADD CONSTRAINT wallet_transactions_bonus_tier CHECK (
    (type = 'TIER_BONUS') = (bonus_tier IS NOT NULL)
    AND (bonus_tier IS NULL OR (bonus_tier IN (3, 5, 10) AND amount_paise = cr_tier_bonus_paise(bonus_tier)))
  );

-- 2. Held money. A reward or tier bonus can't be withdrawn while it's inside its hold
--    (available_at), or while it's under fraud review: an open flag on the referral, or
--    on the admission that earned it. A tier bonus depends on every rewarded referral,
--    so it is held while any of the student's referrals is under review.
CREATE FUNCTION cr_wallet_credit_holds(p_student_id text, p_at timestamptz)
RETURNS TABLE (transaction_id text, amount_paise integer, available_at timestamptz,
               time_held boolean, under_review boolean)
LANGUAGE sql STABLE AS $$
  WITH review AS (
    SELECT r.id
    FROM referrals r
    WHERE r.referrer_id = p_student_id AND r.status <> 'VOID'
      AND EXISTS (
        SELECT 1 FROM fraud_flags f
        WHERE f.status = 'OPEN'
          AND (f.referral_id = r.id
               OR (r.qualifying_enrollment_id IS NOT NULL
                   AND f.enrollment_id = r.qualifying_enrollment_id))
      )
  )
  SELECT w.id, w.amount_paise, w.available_at,
         w.available_at > p_at,
         CASE w.type
           WHEN 'REFERRAL_REWARD' THEN coalesce(w.referral_id IN (SELECT id FROM review), false)
           ELSE EXISTS (SELECT 1 FROM review)
         END
  FROM wallet_transactions w
  WHERE w.student_id = p_student_id
    AND w.type IN ('REFERRAL_REWARD', 'TIER_BONUS')
    AND NOT EXISTS (SELECT 1 FROM wallet_transactions rv WHERE rv.reverses_id = w.id)
$$;

CREATE FUNCTION cr_wallet_held_paise(p_student_id text, p_at timestamptz) RETURNS integer
LANGUAGE sql STABLE AS $$
  SELECT coalesce(sum(amount_paise), 0)::integer
  FROM cr_wallet_credit_holds(p_student_id, p_at)
  WHERE time_held OR under_review
$$;

-- Same as 20261124120100_integrity_rules, plus tier bonuses (checked against the
-- referrer's rewarded count, one per tier at a time) and the review hold on payouts.
CREATE OR REPLACE FUNCTION cr_wallet_transactions_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  original wallet_transactions%ROWTYPE;
  ref referrals%ROWTYPE;
  current_balance integer;
  new_balance integer;
  held integer;
  rewarded integer;
BEGIN
  -- Changes to one wallet are applied one at a time (the lock lasts until commit).
  SELECT wallet_balance_paise INTO current_balance
    FROM student_profiles WHERE id = NEW.student_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student profile % not found', NEW.student_id USING ERRCODE = 'CR013';
  END IF;

  NEW.created_at := cr_event_time(NEW.created_at);
  -- Referral rewards and tier bonuses are held; everything else is available at once.
  NEW.available_at := CASE WHEN NEW.type IN ('REFERRAL_REWARD', 'TIER_BONUS')
                           THEN date_trunc('milliseconds', coalesce(NEW.available_at, NEW.created_at))
                           ELSE NEW.created_at END;

  IF NEW.type = 'PAYOUT' AND (NEW.payout_status IS DISTINCT FROM 'REQUESTED'
     OR num_nonnulls(NEW.payout_reference, NEW.processed_by_id, NEW.processed_at) > 0) THEN
    RAISE EXCEPTION 'A payout starts as REQUESTED' USING ERRCODE = 'CR013';
  END IF;

  IF NEW.type IN ('REFERRAL_REWARD', 'TIER_BONUS') THEN
    SELECT * INTO ref FROM referrals WHERE id = NEW.referral_id;
    IF NOT FOUND OR ref.status <> 'QUALIFIED' OR ref.referrer_id <> NEW.student_id THEN
      RAISE EXCEPTION 'A reward goes to the referrer of a QUALIFIED referral' USING ERRCODE = 'CR012';
    END IF;
    IF NEW.type = 'TIER_BONUS' THEN
      SELECT count(*) INTO rewarded FROM referrals
        WHERE referrer_id = NEW.student_id AND status = 'QUALIFIED';
      IF rewarded < NEW.bonus_tier THEN
        RAISE EXCEPTION 'The % tier needs % rewarded referrals; this student has %',
          NEW.bonus_tier, NEW.bonus_tier, rewarded USING ERRCODE = 'CR012';
      END IF;
      IF EXISTS (
        SELECT 1 FROM wallet_transactions b
        WHERE b.student_id = NEW.student_id AND b.type = 'TIER_BONUS'
          AND b.bonus_tier = NEW.bonus_tier
          AND NOT EXISTS (SELECT 1 FROM wallet_transactions rv WHERE rv.reverses_id = b.id)
      ) THEN
        RAISE EXCEPTION 'This student already has the % tier bonus', NEW.bonus_tier
          USING ERRCODE = 'CR012';
      END IF;
    END IF;
  ELSIF NEW.type IN ('REWARD_REVERSAL', 'TIER_BONUS_REVERSAL', 'PAYOUT_REVERSAL') THEN
    SELECT * INTO original FROM wallet_transactions WHERE id = NEW.reverses_id;
    IF NOT FOUND OR original.student_id <> NEW.student_id
       OR original.amount_paise <> -NEW.amount_paise
       OR (NEW.type = 'REWARD_REVERSAL'
           AND (original.type <> 'REFERRAL_REWARD' OR original.referral_id <> NEW.referral_id))
       OR (NEW.type = 'TIER_BONUS_REVERSAL'
           AND (original.type <> 'TIER_BONUS' OR original.referral_id <> NEW.referral_id))
       OR (NEW.type = 'PAYOUT_REVERSAL'
           AND (original.type <> 'PAYOUT' OR original.payout_status <> 'REJECTED')) THEN
      RAISE EXCEPTION 'A reversal must exactly undo one earlier entry of the same student'
        USING ERRCODE = 'CR013';
    END IF;
  ELSIF NEW.type = 'ADJUSTMENT' THEN
    IF NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.processed_by_id AND role = 'ADMIN') THEN
      RAISE EXCEPTION 'Only an admin can adjust a wallet' USING ERRCODE = 'CR004';
    END IF;
    NEW.processed_at := NEW.created_at;
  END IF;

  new_balance := current_balance + NEW.amount_paise;
  IF new_balance < 0 THEN
    RAISE EXCEPTION 'Wallet balance cannot go below zero' USING ERRCODE = 'CR013';
  END IF;

  -- Money on hold or under review can't be paid out.
  IF NEW.type = 'PAYOUT' THEN
    held := cr_wallet_held_paise(NEW.student_id, NEW.created_at);
    IF new_balance < held THEN
      RAISE EXCEPTION 'Only % paise can be withdrawn now; % paise is on hold or under review',
        greatest(current_balance - held, 0), held USING ERRCODE = 'CR013';
    END IF;
  END IF;

  UPDATE student_profiles
    SET wallet_balance_paise = new_balance, updated_at = now()
    WHERE id = NEW.student_id;
  NEW.balance_after_paise := new_balance;
  RETURN NEW;
END $$;


-- 3. One mailbox can't refer itself. The mailbox an address delivers to: lowercase,
--    "+tag" dropped, and for Gmail the dots too (googlemail.com is gmail.com).
--    Mirrors mailbox() in src/lib/mailbox.ts.
CREATE FUNCTION cr_mailbox(p_email text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT CASE
           WHEN domain IN ('gmail.com', 'googlemail.com')
             THEN replace(split_part(local_part, '+', 1), '.', '') || '@gmail.com'
           ELSE split_part(local_part, '+', 1) || '@' || domain
         END
  FROM (
    SELECT split_part(lower(btrim(p_email)), '@', 1) AS local_part,
           split_part(lower(btrim(p_email)), '@', 2) AS domain
  ) parts
$$;

-- Same as 20261124120100_integrity_rules, plus the mailbox check on insert.
CREATE OR REPLACE FUNCTION cr_referrals_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  q enrollments%ROWTYPE;
  free_slot integer;
  referrer_mailbox text;
  referee_mailbox text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Referrals cannot be deleted; void them instead' USING ERRCODE = 'CR007';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'PENDING' OR NEW.reward_slot IS NOT NULL THEN
      RAISE EXCEPTION 'A referral starts as PENDING' USING ERRCODE = 'CR012';
    END IF;
    SELECT cr_mailbox(u.email) INTO referrer_mailbox
      FROM student_profiles sp JOIN users u ON u.id = sp.user_id WHERE sp.id = NEW.referrer_id;
    SELECT cr_mailbox(u.email) INTO referee_mailbox
      FROM student_profiles sp JOIN users u ON u.id = sp.user_id WHERE sp.id = NEW.referee_id;
    IF referrer_mailbox = referee_mailbox THEN
      RAISE EXCEPTION 'A student can''t refer another address of their own mailbox'
        USING ERRCODE = 'CR012';
    END IF;
    NEW.created_at := cr_event_time(NEW.created_at);
    RETURN NEW;
  END IF;

  IF NEW.referrer_id <> OLD.referrer_id OR NEW.referee_id <> OLD.referee_id
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'A referral''s referrer and referee cannot change' USING ERRCODE = 'CR007';
  END IF;

  IF NEW.status = OLD.status THEN
    IF NEW.qualifying_enrollment_id IS DISTINCT FROM OLD.qualifying_enrollment_id
       OR NEW.qualified_at IS DISTINCT FROM OLD.qualified_at
       OR NEW.reward_slot IS DISTINCT FROM OLD.reward_slot THEN
      RAISE EXCEPTION 'Qualification details are set only when the status changes'
        USING ERRCODE = 'CR012';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT ((OLD.status = 'PENDING' AND NEW.status IN ('QUALIFIED', 'CAP_REACHED', 'VOID'))
          OR (OLD.status IN ('QUALIFIED', 'CAP_REACHED') AND NEW.status = 'VOID')) THEN
    RAISE EXCEPTION 'A referral cannot go from % to %', OLD.status, NEW.status
      USING ERRCODE = 'CR012';
  END IF;

  IF NEW.status IN ('QUALIFIED', 'CAP_REACHED') THEN
    SELECT * INTO q FROM enrollments WHERE id = NEW.qualifying_enrollment_id;
    IF NOT FOUND OR q.student_id <> NEW.referee_id OR q.status <> 'FEE_PAID' THEN
      RAISE EXCEPTION 'A referral qualifies only on the referee''s own FEE_PAID enrollment'
        USING ERRCODE = 'CR012';
    END IF;
    NEW.qualified_at := cr_event_time(NEW.qualified_at);

    -- Serialize slot assignment per referrer, then take the lowest free slot.
    PERFORM 1 FROM student_profiles WHERE id = NEW.referrer_id FOR UPDATE;
    SELECT min(s) INTO free_slot FROM generate_series(1, 10) AS s
      WHERE NOT EXISTS (
        SELECT 1 FROM referrals r WHERE r.referrer_id = NEW.referrer_id AND r.reward_slot = s);

    IF NEW.status = 'QUALIFIED' THEN
      IF free_slot IS NULL THEN
        RAISE EXCEPTION 'This student already has 10 rewarded referrals' USING ERRCODE = 'CR011';
      END IF;
      NEW.reward_slot := free_slot;
    ELSIF free_slot IS NOT NULL THEN
      RAISE EXCEPTION 'CAP_REACHED is only for referrers with all 10 reward slots used'
        USING ERRCODE = 'CR012';
    END IF;
  ELSE
    -- VOID frees the reward slot.
    NEW.reward_slot := NULL;
    NEW.voided_at := cr_event_time(NEW.voided_at);
    NEW.void_reason := nullif(btrim(NEW.void_reason), '');
  END IF;
  RETURN NEW;
END $$;


-- 4. Device sightings: keyed hashes only.
ALTER TABLE device_sightings
  ADD CONSTRAINT device_sightings_device_hash_format CHECK (device_hash ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT device_sightings_traits_hash_format
    CHECK (traits_hash IS NULL OR traits_hash ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT device_sightings_sign_ins_positive CHECK (sign_ins >= 1),
  ADD CONSTRAINT device_sightings_seen_in_order CHECK (last_seen_at >= first_seen_at);


-- 5. Supabase: same lock-down as the other tables, and our functions are internal.
DO $$
DECLARE
  api_role text;
  fn regprocedure;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    ALTER TABLE device_sightings ENABLE ROW LEVEL SECURITY;
  END IF;
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON device_sightings FROM %I', api_role);
    END IF;
  END LOOP;

  FOR fn IN
    SELECT p.oid::regprocedure FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname LIKE 'cr\_%'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
  END LOOP;
END $$;
