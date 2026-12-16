-- =============================================================================
-- ClassRefer integrity rules
--
-- Rules Prisma's schema language cannot express. The app enforces the same rules;
-- this is the second line of defence, so a bug or a hand-written query cannot
-- skip a status, alter a coupon's frozen price, rewrite the audit log or
-- overdraw a wallet.
--
-- Errors raised here use SQLSTATE codes CR001-CR015 (listed at the end) so the
-- app can turn them into friendly messages.
--
-- Backdated event times are accepted only when the transaction runs
--   SELECT set_config('classrefer.allow_backdating', 'on', true);
-- which only the seed script does. Otherwise every event time is now().
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 0. Shared helpers
-- -----------------------------------------------------------------------------

-- Generic guard for append-only tables.
CREATE FUNCTION cr_reject_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% rows cannot be changed (% blocked)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'CR007';
END $$;

-- The time an event happened: now(), unless the seed enabled backdating.
-- Truncated to milliseconds to match timestamptz(3) columns exactly.
CREATE FUNCTION cr_event_time(requested timestamptz) RETURNS timestamptz
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF requested IS NOT NULL
     AND coalesce(current_setting('classrefer.allow_backdating', true), '') = 'on' THEN
    IF requested > now() + interval '5 seconds' THEN
      RAISE EXCEPTION 'Event time % is in the future', requested USING ERRCODE = 'CR015';
    END IF;
    RETURN date_trunc('milliseconds', requested);
  END IF;
  RETURN date_trunc('milliseconds', now());
END $$;

-- Pricing rule. Mirrors computeCouponPricing() in src/lib/pricing.ts.
-- Discount: half-up to whole rupees. Commission: half-up to the paisa.
CREATE FUNCTION cr_discount_paise(base_fee_paise integer, discount_bps integer) RETURNS integer
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT (((base_fee_paise::bigint * discount_bps + 500000) / 1000000) * 100)::integer
$$;

CREATE FUNCTION cr_commission_paise(final_fee_paise integer, commission_bps integer) RETURNS integer
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT ((final_fee_paise::bigint * commission_bps + 5000) / 10000)::integer
$$;


-- -----------------------------------------------------------------------------
-- 1. Users and student profiles
-- -----------------------------------------------------------------------------

ALTER TABLE users
  ADD CONSTRAINT users_email_normalized CHECK (email = lower(btrim(email))),
  ADD CONSTRAINT users_email_format CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  ADD CONSTRAINT users_name_present CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  -- Partner accounts belong to exactly one class; nobody else belongs to a class.
  ADD CONSTRAINT users_partner_membership CHECK (
    (role = 'PARTNER') = (partner_id IS NOT NULL)
    AND (partner_id IS NULL) = (partner_role IS NULL)
  );

ALTER TABLE student_profiles
  ADD CONSTRAINT student_profiles_phone_format CHECK (phone IS NULL OR phone ~ '^\+91[6-9][0-9]{9}$'),
  ADD CONSTRAINT student_profiles_referral_code_format
    CHECK (referral_code ~ '^[A-Z]{2,8}[0-9A-HJKMNP-TV-Z]{4}$'),
  ADD CONSTRAINT student_profiles_wallet_non_negative CHECK (wallet_balance_paise >= 0),
  ADD CONSTRAINT student_profiles_dob_plausible
    CHECK (date_of_birth IS NULL OR date_of_birth >= DATE '1940-01-01');

-- Referral codes are permanent (links are already shared). The wallet balance is a
-- cache of the ledger and changes only through wallet_transactions.
CREATE FUNCTION cr_student_profiles_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.wallet_balance_paise <> 0 THEN
      RAISE EXCEPTION 'A new profile starts with a zero wallet balance' USING ERRCODE = 'CR013';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.referral_code IS DISTINCT FROM OLD.referral_code OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'A profile''s user and referral code cannot change' USING ERRCODE = 'CR007';
  END IF;
  IF NEW.wallet_balance_paise IS DISTINCT FROM OLD.wallet_balance_paise AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'The wallet balance changes only by inserting into wallet_transactions'
      USING ERRCODE = 'CR013';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER student_profiles_guard
  BEFORE INSERT OR UPDATE ON student_profiles
  FOR EACH ROW EXECUTE FUNCTION cr_student_profiles_guard();


-- -----------------------------------------------------------------------------
-- 2. Classes and courses
-- -----------------------------------------------------------------------------

ALTER TABLE class_partners
  ADD CONSTRAINT class_partners_discount_range CHECK (discount_bps BETWEEN 1 AND 7500),
  ADD CONSTRAINT class_partners_commission_range CHECK (commission_bps BETWEEN 0 AND 5000),
  ADD CONSTRAINT class_partners_coupon_validity_range CHECK (coupon_validity_days BETWEEN 1 AND 90),
  ADD CONSTRAINT class_partners_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  ADD CONSTRAINT class_partners_pincode_format CHECK (pincode ~ '^[1-9][0-9]{5}$'),
  ADD CONSTRAINT class_partners_email_normalized CHECK (email = lower(btrim(email))),
  -- A class goes live only after admin verification.
  ADD CONSTRAINT class_partners_active_requires_verification
    CHECK (status <> 'ACTIVE' OR verified_at IS NOT NULL);

ALTER TABLE courses
  ADD CONSTRAINT courses_fee_whole_rupees CHECK (base_fee_paise > 0 AND base_fee_paise % 100 = 0),
  ADD CONSTRAINT courses_duration_range CHECK (duration_months BETWEEN 1 AND 60),
  ADD CONSTRAINT courses_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');


-- -----------------------------------------------------------------------------
-- 3. Enrollments (the coupon journey)
-- -----------------------------------------------------------------------------

-- Milestone columns must agree with the status.
ALTER TABLE enrollments
  ADD CONSTRAINT enrollments_milestones_match_status CHECK (
    CASE status
      WHEN 'COUPON_ISSUED' THEN applied_at IS NULL AND admitted_at IS NULL
                                AND fee_paid_at IS NULL AND closed_at IS NULL
      WHEN 'APPLIED'       THEN applied_at IS NOT NULL AND admitted_at IS NULL
                                AND fee_paid_at IS NULL AND closed_at IS NULL
      WHEN 'ADMITTED'      THEN applied_at IS NOT NULL AND admitted_at IS NOT NULL
                                AND fee_paid_at IS NULL AND closed_at IS NULL
      WHEN 'FEE_PAID'      THEN applied_at IS NOT NULL AND admitted_at IS NOT NULL
                                AND fee_paid_at IS NOT NULL AND closed_at IS NULL
      WHEN 'REJECTED'      THEN applied_at IS NOT NULL AND admitted_at IS NULL
                                AND fee_paid_at IS NULL AND closed_at IS NOT NULL
      WHEN 'EXPIRED'       THEN applied_at IS NULL AND closed_at IS NOT NULL
      WHEN 'CANCELLED'     THEN closed_at IS NOT NULL
    END
  ),
  ADD CONSTRAINT enrollments_milestones_in_order CHECK (
    (applied_at IS NULL OR applied_at >= created_at)
    AND (admitted_at IS NULL OR admitted_at >= applied_at)
    AND (fee_paid_at IS NULL OR fee_paid_at >= admitted_at)
    AND (closed_at IS NULL OR closed_at >= created_at)
  ),
  ADD CONSTRAINT enrollments_fee_paid_details CHECK (
    (fee_paid_at IS NULL) = (amount_collected_paise IS NULL)
    AND (fee_paid_at IS NULL) = (fee_receipt_number IS NULL)
    AND (amount_collected_paise IS NULL OR amount_collected_paise > 0)
  );

-- Status and milestones change only through status_history (section 5), which runs
-- this update from inside its own trigger (pg_trigger_depth() >= 2).
CREATE FUNCTION cr_enrollments_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Enrollments cannot be deleted; cancel them instead' USING ERRCODE = 'CR007';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'COUPON_ISSUED'
       OR num_nonnulls(NEW.applied_at, NEW.admitted_at, NEW.fee_paid_at, NEW.closed_at,
                       NEW.amount_collected_paise, NEW.fee_receipt_number) > 0 THEN
      RAISE EXCEPTION 'A new enrollment starts at COUPON_ISSUED with no milestones'
        USING ERRCODE = 'CR001';
    END IF;
    NEW.created_at := cr_event_time(NEW.created_at);
    RETURN NEW;
  END IF;

  IF NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.course_id IS DISTINCT FROM OLD.course_id
     OR NEW.partner_id IS DISTINCT FROM OLD.partner_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'An enrollment''s student, course and class cannot change' USING ERRCODE = 'CR007';
  END IF;

  IF pg_trigger_depth() < 2 AND (
       NEW.status IS DISTINCT FROM OLD.status
    OR NEW.applied_at IS DISTINCT FROM OLD.applied_at
    OR NEW.admitted_at IS DISTINCT FROM OLD.admitted_at
    OR NEW.fee_paid_at IS DISTINCT FROM OLD.fee_paid_at
    OR NEW.closed_at IS DISTINCT FROM OLD.closed_at
    OR NEW.amount_collected_paise IS DISTINCT FROM OLD.amount_collected_paise
    OR NEW.fee_receipt_number IS DISTINCT FROM OLD.fee_receipt_number) THEN
    RAISE EXCEPTION 'Enrollment status changes only by inserting into status_history'
      USING ERRCODE = 'CR001';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER enrollments_guard
  BEFORE INSERT OR UPDATE OR DELETE ON enrollments
  FOR EACH ROW EXECUTE FUNCTION cr_enrollments_guard();

-- At commit, every new enrollment must have its coupon and its issue event.
CREATE FUNCTION cr_enrollments_complete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM coupons WHERE enrollment_id = NEW.id) THEN
    RAISE EXCEPTION 'Enrollment % was created without a coupon', NEW.id USING ERRCODE = 'CR014';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM status_history WHERE enrollment_id = NEW.id AND seq = 1) THEN
    RAISE EXCEPTION 'Enrollment % was created without its issue event', NEW.id
      USING ERRCODE = 'CR014';
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER enrollments_complete
  AFTER INSERT ON enrollments
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION cr_enrollments_complete();


-- -----------------------------------------------------------------------------
-- 4. Coupons: unique, single-use, expiring, price frozen at issue
-- -----------------------------------------------------------------------------
-- Unique: coupons.code and coupons.enrollment_id are unique (init migration).
-- Single use: one coupon per enrollment, and the enrollment can never return to
-- COUPON_ISSUED once applied (section 5).

ALTER TABLE coupons
  ADD CONSTRAINT coupons_code_format
    CHECK (code ~ '^CR-[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$'),
  ADD CONSTRAINT coupons_expiry_after_issue CHECK (expires_at > issued_at),
  ADD CONSTRAINT coupons_terms_in_range
    CHECK (discount_bps BETWEEN 1 AND 7500 AND commission_bps BETWEEN 0 AND 5000),
  ADD CONSTRAINT coupons_discount_follows_rule
    CHECK (discount_paise = cr_discount_paise(base_fee_paise, discount_bps)),
  ADD CONSTRAINT coupons_final_fee_follows_rule
    CHECK (final_fee_paise = base_fee_paise - discount_paise AND final_fee_paise > 0),
  ADD CONSTRAINT coupons_commission_follows_rule
    CHECK (commission_paise = cr_commission_paise(final_fee_paise, commission_bps));

-- Takes the price snapshot from the live course fee and class terms at the moment
-- of issue. Locks both rows (FOR SHARE) so a concurrent price edit waits.
CREATE FUNCTION cr_coupons_snapshot() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  e enrollments%ROWTYPE;
  c courses%ROWTYPE;
  p class_partners%ROWTYPE;
  live_discount integer;
  live_final integer;
BEGIN
  SELECT * INTO e FROM enrollments WHERE id = NEW.enrollment_id;
  IF NOT FOUND OR e.status <> 'COUPON_ISSUED' THEN
    RAISE EXCEPTION 'A coupon can only be attached to a newly issued enrollment'
      USING ERRCODE = 'CR014';
  END IF;
  SELECT * INTO c FROM courses WHERE id = e.course_id FOR SHARE;
  SELECT * INTO p FROM class_partners WHERE id = e.partner_id FOR SHARE;

  IF p.status <> 'ACTIVE' THEN
    RAISE EXCEPTION '% is not accepting coupons (status %)', p.name, p.status USING ERRCODE = 'CR009';
  END IF;
  IF NOT c.is_active THEN
    RAISE EXCEPTION '% is not open for admissions', c.title USING ERRCODE = 'CR009';
  END IF;

  live_discount := cr_discount_paise(c.base_fee_paise, p.discount_bps);
  live_final := c.base_fee_paise - live_discount;

  -- The app may send the price it showed the student. It must still be current.
  IF (NEW.base_fee_paise IS NOT NULL AND NEW.base_fee_paise <> c.base_fee_paise)
     OR (NEW.discount_bps IS NOT NULL AND NEW.discount_bps <> p.discount_bps)
     OR (NEW.final_fee_paise IS NOT NULL AND NEW.final_fee_paise <> live_final)
     OR (NEW.commission_bps IS NOT NULL AND NEW.commission_bps <> p.commission_bps) THEN
    RAISE EXCEPTION 'The price changed after it was shown. Reload and try again.'
      USING ERRCODE = 'CR008';
  END IF;

  NEW.issued_at := cr_event_time(NEW.issued_at);
  NEW.expires_at := NEW.issued_at + make_interval(days => p.coupon_validity_days);
  NEW.base_fee_paise := c.base_fee_paise;
  NEW.discount_bps := p.discount_bps;
  NEW.discount_paise := live_discount;
  NEW.final_fee_paise := live_final;
  NEW.commission_bps := p.commission_bps;
  NEW.commission_paise := cr_commission_paise(live_final, p.commission_bps);
  RETURN NEW;
END $$;

CREATE TRIGGER coupons_snapshot
  BEFORE INSERT ON coupons
  FOR EACH ROW EXECUTE FUNCTION cr_coupons_snapshot();

CREATE TRIGGER coupons_immutable
  BEFORE UPDATE OR DELETE ON coupons
  FOR EACH ROW EXECUTE FUNCTION cr_reject_change();


-- -----------------------------------------------------------------------------
-- 5. Status history: the only way to change a status, append-only, hash-chained
-- -----------------------------------------------------------------------------

ALTER TABLE status_history
  ADD CONSTRAINT status_history_system_has_no_user
    CHECK ((actor_role = 'SYSTEM') = (actor_id IS NULL)),
  ADD CONSTRAINT status_history_note_length CHECK (note IS NULL OR length(note) <= 1000),
  ADD CONSTRAINT status_history_seq_positive CHECK (seq >= 1),
  ADD CONSTRAINT status_history_first_event
    CHECK ((seq = 1) = (from_status IS NULL) AND (seq = 1) = (prev_hash IS NULL)),
  ADD CONSTRAINT status_history_fee_details_only_on_fee_paid CHECK (
    CASE WHEN to_status = 'FEE_PAID'
      THEN amount_collected_paise > 0 AND receipt_number IS NOT NULL
      ELSE amount_collected_paise IS NULL AND receipt_number IS NULL
    END
  );

-- The transition table. Mirrors COUPON_TRANSITIONS in src/lib/coupon-status.ts.
-- note_rule: 'never' | 'admin' (required when an admin overrides) | 'always'.
CREATE FUNCTION cr_transition_rule(
  p_from coupon_status, p_to coupon_status,
  OUT actors audit_actor[], OUT note_rule text
)
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT r.actors::audit_actor[], r.note_rule
  FROM (VALUES
    (NULL::coupon_status,  'COUPON_ISSUED'::coupon_status, '{STUDENT}',               'never'),
    ('COUPON_ISSUED',      'APPLIED',                      '{PARTNER,ADMIN}',         'admin'),
    ('COUPON_ISSUED',      'EXPIRED',                      '{SYSTEM}',                'never'),
    ('COUPON_ISSUED',      'CANCELLED',                    '{STUDENT,ADMIN}',         'admin'),
    ('APPLIED',            'ADMITTED',                     '{PARTNER,ADMIN}',         'admin'),
    ('APPLIED',            'REJECTED',                     '{PARTNER,ADMIN}',         'always'),
    ('APPLIED',            'CANCELLED',                    '{STUDENT,ADMIN}',         'always'),
    ('ADMITTED',           'FEE_PAID',                     '{PARTNER,ADMIN}',         'admin'),
    ('ADMITTED',           'CANCELLED',                    '{STUDENT,PARTNER,ADMIN}', 'always'),
    ('FEE_PAID',           'CANCELLED',                    '{ADMIN}',                 'always')
  ) AS r(from_status, to_status, actors, note_rule)
  WHERE r.from_status IS NOT DISTINCT FROM p_from AND r.to_status = p_to
$$;

-- Canonical content hash of one audit row, chained to the previous row's hash.
CREATE FUNCTION cr_status_history_hash(
  p_prev_hash text, p_enrollment_id text, p_seq integer,
  p_from coupon_status, p_to coupon_status, p_actor_role audit_actor, p_actor_id text,
  p_note text, p_amount_collected_paise integer, p_receipt_number text, p_created_at timestamptz
) RETURNS text
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array(
    p_prev_hash, p_enrollment_id, p_seq, p_from, p_to, p_actor_role, p_actor_id,
    p_note, p_amount_collected_paise, p_receipt_number,
    to_char(p_created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  )::text, 'UTF8')), 'hex')
$$;

-- Validates the change, applies it to the enrollment, then seals the row with its hash.
CREATE FUNCTION cr_status_history_apply() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  e enrollments%ROWTYPE;
  cpn coupons%ROWTYPE;
  prev status_history%ROWTYPE;
  rule record;
  acting users%ROWTYPE;
  owner_user_id text;
BEGIN
  -- Lock the enrollment so concurrent changes are applied one at a time.
  SELECT * INTO e FROM enrollments WHERE id = NEW.enrollment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Enrollment % not found', NEW.enrollment_id USING ERRCODE = 'CR014';
  END IF;

  NEW.created_at := cr_event_time(NEW.created_at);
  NEW.note := nullif(btrim(NEW.note), '');
  NEW.receipt_number := nullif(btrim(NEW.receipt_number), '');

  -- Position in the chain. from_status must be the current status (optimistic check).
  SELECT * INTO prev FROM status_history
    WHERE enrollment_id = NEW.enrollment_id ORDER BY seq DESC LIMIT 1;
  IF FOUND THEN
    IF NEW.from_status IS DISTINCT FROM e.status THEN
      RAISE EXCEPTION 'The enrollment is now %, not %. Reload and try again.',
        e.status, coalesce(NEW.from_status::text, 'new') USING ERRCODE = 'CR003';
    END IF;
    IF NEW.created_at < prev.created_at THEN
      RAISE EXCEPTION 'Event time is earlier than the previous event' USING ERRCODE = 'CR015';
    END IF;
    NEW.seq := prev.seq + 1;
    NEW.prev_hash := prev.hash;
  ELSE
    IF NEW.from_status IS NOT NULL OR NEW.to_status <> 'COUPON_ISSUED' THEN
      RAISE EXCEPTION 'The first event must be the issue event (none -> COUPON_ISSUED)'
        USING ERRCODE = 'CR002';
    END IF;
    NEW.seq := 1;
    NEW.prev_hash := NULL;
  END IF;
  IF NEW.created_at < e.created_at THEN
    RAISE EXCEPTION 'Event time is earlier than the enrollment' USING ERRCODE = 'CR015';
  END IF;

  -- Allowed transition and actor.
  SELECT * INTO rule FROM cr_transition_rule(NEW.from_status, NEW.to_status);
  IF rule.actors IS NULL THEN
    RAISE EXCEPTION '% -> % is not an allowed status change',
      coalesce(NEW.from_status::text, 'none'), NEW.to_status USING ERRCODE = 'CR002';
  END IF;
  IF NOT (NEW.actor_role = ANY (rule.actors)) THEN
    RAISE EXCEPTION '% cannot change a coupon from % to %', NEW.actor_role,
      coalesce(NEW.from_status::text, 'none'), NEW.to_status USING ERRCODE = 'CR004';
  END IF;

  IF NEW.actor_role <> 'SYSTEM' THEN
    SELECT * INTO acting FROM users WHERE id = NEW.actor_id;
    IF NOT FOUND OR acting.role::text <> NEW.actor_role::text THEN
      RAISE EXCEPTION 'actor_role % does not match the acting user''s role', NEW.actor_role
        USING ERRCODE = 'CR004';
    END IF;
    IF NEW.actor_role = 'PARTNER' AND acting.partner_id IS DISTINCT FROM e.partner_id THEN
      RAISE EXCEPTION 'Class staff can only update their own class''s admissions'
        USING ERRCODE = 'CR004';
    END IF;
    IF NEW.actor_role = 'STUDENT' THEN
      SELECT user_id INTO owner_user_id FROM student_profiles WHERE id = e.student_id;
      IF owner_user_id IS DISTINCT FROM NEW.actor_id THEN
        RAISE EXCEPTION 'Students can only act on their own coupons' USING ERRCODE = 'CR004';
      END IF;
    END IF;
  END IF;

  IF NEW.note IS NULL
     AND (rule.note_rule = 'always' OR (rule.note_rule = 'admin' AND NEW.actor_role = 'ADMIN')) THEN
    RAISE EXCEPTION 'A note is required to change a coupon from % to % as %',
      NEW.from_status, NEW.to_status, NEW.actor_role USING ERRCODE = 'CR005';
  END IF;

  -- Coupon time rules and the fee record.
  IF NEW.to_status IN ('APPLIED', 'EXPIRED', 'FEE_PAID') THEN
    SELECT * INTO cpn FROM coupons WHERE enrollment_id = e.id;
    IF NEW.to_status = 'APPLIED' AND NEW.created_at >= cpn.expires_at THEN
      RAISE EXCEPTION 'Coupon % expired at %', cpn.code, cpn.expires_at USING ERRCODE = 'CR006';
    END IF;
    IF NEW.to_status = 'EXPIRED' AND NEW.created_at < cpn.expires_at THEN
      RAISE EXCEPTION 'Coupon % is valid until %', cpn.code, cpn.expires_at USING ERRCODE = 'CR006';
    END IF;
    IF NEW.to_status = 'FEE_PAID' THEN
      IF NEW.amount_collected_paise IS NULL OR NEW.amount_collected_paise <= 0
         OR NEW.receipt_number IS NULL THEN
        RAISE EXCEPTION 'Fee paid needs the amount collected and the receipt number'
          USING ERRCODE = 'CR010';
      END IF;
      IF NEW.amount_collected_paise <> cpn.final_fee_paise AND NEW.note IS NULL THEN
        RAISE EXCEPTION 'Amount collected differs from the coupon fee of % paise; add a note',
          cpn.final_fee_paise USING ERRCODE = 'CR010';
      END IF;
    END IF;
  END IF;

  -- Apply. The issue event (seq 1) records the state the enrollment was created in.
  IF NEW.from_status IS NOT NULL THEN
    UPDATE enrollments SET
      status                 = NEW.to_status,
      applied_at             = CASE WHEN NEW.to_status = 'APPLIED'  THEN NEW.created_at ELSE applied_at END,
      admitted_at            = CASE WHEN NEW.to_status = 'ADMITTED' THEN NEW.created_at ELSE admitted_at END,
      fee_paid_at            = CASE WHEN NEW.to_status = 'FEE_PAID' THEN NEW.created_at ELSE fee_paid_at END,
      amount_collected_paise = CASE WHEN NEW.to_status = 'FEE_PAID' THEN NEW.amount_collected_paise
                                    ELSE amount_collected_paise END,
      fee_receipt_number     = CASE WHEN NEW.to_status = 'FEE_PAID' THEN NEW.receipt_number
                                    ELSE fee_receipt_number END,
      closed_at              = CASE WHEN NEW.to_status IN ('REJECTED', 'EXPIRED', 'CANCELLED')
                                    THEN NEW.created_at ELSE closed_at END,
      updated_at             = greatest(updated_at, NEW.created_at)
    WHERE id = e.id;
  END IF;

  NEW.hash := cr_status_history_hash(
    NEW.prev_hash, NEW.enrollment_id, NEW.seq, NEW.from_status, NEW.to_status,
    NEW.actor_role, NEW.actor_id, NEW.note, NEW.amount_collected_paise, NEW.receipt_number,
    NEW.created_at
  );
  RETURN NEW;
END $$;

CREATE TRIGGER status_history_apply
  BEFORE INSERT ON status_history
  FOR EACH ROW EXECUTE FUNCTION cr_status_history_apply();

CREATE TRIGGER status_history_append_only
  BEFORE UPDATE OR DELETE ON status_history
  FOR EACH ROW EXECUTE FUNCTION cr_reject_change();

-- Audit check: returns the first seq whose hash or link does not verify, or NULL if
-- the enrollment's chain is intact. Detects edits made with triggers disabled.
CREATE FUNCTION cr_verify_status_history(p_enrollment_id text) RETURNS integer
LANGUAGE plpgsql STABLE AS $$
DECLARE
  r status_history%ROWTYPE;
  expected_prev text := NULL;
  expected_seq integer := 1;
BEGIN
  FOR r IN SELECT * FROM status_history WHERE enrollment_id = p_enrollment_id ORDER BY seq LOOP
    IF r.seq <> expected_seq
       OR r.prev_hash IS DISTINCT FROM expected_prev
       OR r.hash <> cr_status_history_hash(
            r.prev_hash, r.enrollment_id, r.seq, r.from_status, r.to_status, r.actor_role,
            r.actor_id, r.note, r.amount_collected_paise, r.receipt_number, r.created_at) THEN
      RETURN r.seq;
    END IF;
    expected_prev := r.hash;
    expected_seq := expected_seq + 1;
  END LOOP;
  RETURN NULL;
END $$;


-- -----------------------------------------------------------------------------
-- 6. Referrals: no self-referral, one referrer per student, at most 10 rewarded
-- -----------------------------------------------------------------------------
-- One referrer per student: referrals.referee_id is unique (init migration).
-- The cap: reward_slot is 1-10 and unique per referrer, held only while QUALIFIED.

ALTER TABLE referrals
  ADD CONSTRAINT referrals_not_self CHECK (referrer_id <> referee_id),
  ADD CONSTRAINT referrals_reward_slot_range CHECK (reward_slot BETWEEN 1 AND 10),
  ADD CONSTRAINT referrals_slot_only_while_qualified CHECK ((status = 'QUALIFIED') = (reward_slot IS NOT NULL)),
  ADD CONSTRAINT referrals_status_details CHECK (
    CASE status
      WHEN 'PENDING'     THEN num_nonnulls(qualifying_enrollment_id, qualified_at, voided_at, void_reason) = 0
      WHEN 'QUALIFIED'   THEN qualifying_enrollment_id IS NOT NULL AND qualified_at IS NOT NULL
                              AND voided_at IS NULL
      WHEN 'CAP_REACHED' THEN qualifying_enrollment_id IS NOT NULL AND qualified_at IS NOT NULL
                              AND voided_at IS NULL
      WHEN 'VOID'        THEN voided_at IS NOT NULL AND void_reason IS NOT NULL
    END
  );

CREATE FUNCTION cr_referrals_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  q enrollments%ROWTYPE;
  free_slot integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Referrals cannot be deleted; void them instead' USING ERRCODE = 'CR007';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'PENDING' OR NEW.reward_slot IS NOT NULL THEN
      RAISE EXCEPTION 'A referral starts as PENDING' USING ERRCODE = 'CR012';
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

CREATE TRIGGER referrals_guard
  BEFORE INSERT OR UPDATE OR DELETE ON referrals
  FOR EACH ROW EXECUTE FUNCTION cr_referrals_guard();


-- -----------------------------------------------------------------------------
-- 7. Wallet ledger: append-only, balance never negative, held rewards not withdrawable
-- -----------------------------------------------------------------------------

ALTER TABLE wallet_transactions
  ADD CONSTRAINT wallet_transactions_shape CHECK (
    CASE type
      WHEN 'REFERRAL_REWARD' THEN amount_paise > 0 AND referral_id IS NOT NULL AND reverses_id IS NULL
      WHEN 'REWARD_REVERSAL' THEN amount_paise < 0 AND referral_id IS NOT NULL AND reverses_id IS NOT NULL
      WHEN 'PAYOUT'          THEN amount_paise < 0 AND referral_id IS NULL AND reverses_id IS NULL
      WHEN 'PAYOUT_REVERSAL' THEN amount_paise > 0 AND referral_id IS NULL AND reverses_id IS NOT NULL
      WHEN 'ADJUSTMENT'      THEN amount_paise <> 0 AND referral_id IS NULL AND reverses_id IS NULL
                                  AND processed_by_id IS NOT NULL AND note IS NOT NULL
    END
  ),
  ADD CONSTRAINT wallet_transactions_payout_fields CHECK (
    (type = 'PAYOUT') = (payout_status IS NOT NULL)
    AND (type = 'PAYOUT') = (payout_upi_id IS NOT NULL)
    AND (payout_reference IS NULL OR payout_status = 'PAID')
    AND (payout_status IS DISTINCT FROM 'PAID'
         OR (payout_reference IS NOT NULL AND processed_by_id IS NOT NULL AND processed_at IS NOT NULL))
    AND (payout_status IS DISTINCT FROM 'REJECTED'
         OR (processed_by_id IS NOT NULL AND processed_at IS NOT NULL AND note IS NOT NULL))
  ),
  ADD CONSTRAINT wallet_transactions_upi_format
    CHECK (payout_upi_id IS NULL OR payout_upi_id ~ '^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9]{1,63}$'),
  ADD CONSTRAINT wallet_transactions_available_after_created CHECK (available_at >= created_at),
  ADD CONSTRAINT wallet_transactions_balance_non_negative CHECK (balance_after_paise >= 0);

-- Insert: validates links, then updates the cached balance under a row lock and
-- records the running balance on the row.
CREATE FUNCTION cr_wallet_transactions_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  original wallet_transactions%ROWTYPE;
  ref referrals%ROWTYPE;
  new_balance integer;
  held integer;
BEGIN
  NEW.created_at := cr_event_time(NEW.created_at);
  -- Only referral rewards are held; everything else is available at once.
  NEW.available_at := CASE WHEN NEW.type = 'REFERRAL_REWARD'
                           THEN date_trunc('milliseconds', coalesce(NEW.available_at, NEW.created_at))
                           ELSE NEW.created_at END;

  IF NEW.type = 'PAYOUT' AND (NEW.payout_status IS DISTINCT FROM 'REQUESTED'
     OR num_nonnulls(NEW.payout_reference, NEW.processed_by_id, NEW.processed_at) > 0) THEN
    RAISE EXCEPTION 'A payout starts as REQUESTED' USING ERRCODE = 'CR013';
  END IF;

  IF NEW.type = 'REFERRAL_REWARD' THEN
    SELECT * INTO ref FROM referrals WHERE id = NEW.referral_id;
    IF NOT FOUND OR ref.status <> 'QUALIFIED' OR ref.referrer_id <> NEW.student_id THEN
      RAISE EXCEPTION 'A reward goes to the referrer of a QUALIFIED referral' USING ERRCODE = 'CR012';
    END IF;
  ELSIF NEW.type IN ('REWARD_REVERSAL', 'PAYOUT_REVERSAL') THEN
    SELECT * INTO original FROM wallet_transactions WHERE id = NEW.reverses_id;
    IF NOT FOUND OR original.student_id <> NEW.student_id
       OR original.amount_paise <> -NEW.amount_paise
       OR (NEW.type = 'REWARD_REVERSAL'
           AND (original.type <> 'REFERRAL_REWARD' OR original.referral_id <> NEW.referral_id))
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

  SELECT wallet_balance_paise + NEW.amount_paise INTO new_balance
    FROM student_profiles WHERE id = NEW.student_id FOR UPDATE;
  IF new_balance IS NULL THEN
    RAISE EXCEPTION 'Student profile % not found', NEW.student_id USING ERRCODE = 'CR013';
  END IF;
  IF new_balance < 0 THEN
    RAISE EXCEPTION 'Wallet balance cannot go below zero' USING ERRCODE = 'CR013';
  END IF;

  -- Rewards still on hold (and not reversed) cannot be paid out.
  IF NEW.type = 'PAYOUT' THEN
    SELECT coalesce(sum(w.amount_paise), 0) INTO held
      FROM wallet_transactions w
      WHERE w.student_id = NEW.student_id
        AND w.type = 'REFERRAL_REWARD'
        AND w.available_at > NEW.created_at
        AND NOT EXISTS (SELECT 1 FROM wallet_transactions rv WHERE rv.reverses_id = w.id);
    IF new_balance < held THEN
      RAISE EXCEPTION 'Only % paise can be withdrawn now; % paise is still on hold',
        new_balance - NEW.amount_paise - held, held USING ERRCODE = 'CR013';
    END IF;
  END IF;

  UPDATE student_profiles
    SET wallet_balance_paise = new_balance, updated_at = now()
    WHERE id = NEW.student_id;
  NEW.balance_after_paise := new_balance;
  RETURN NEW;
END $$;

CREATE TRIGGER wallet_transactions_insert
  BEFORE INSERT ON wallet_transactions
  FOR EACH ROW EXECUTE FUNCTION cr_wallet_transactions_insert();

-- Update: only an admin's review of a REQUESTED payout (PAID with a reference, or
-- REJECTED with a note). Everything else is immutable. Deletes are blocked.
CREATE FUNCTION cr_wallet_transactions_review() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Wallet entries cannot be deleted; add a reversal instead' USING ERRCODE = 'CR007';
  END IF;
  IF (NEW.id, NEW.student_id, NEW.type, NEW.amount_paise, NEW.balance_after_paise,
      NEW.available_at, NEW.referral_id, NEW.reverses_id, NEW.payout_upi_id, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.student_id, OLD.type, OLD.amount_paise, OLD.balance_after_paise,
      OLD.available_at, OLD.referral_id, OLD.reverses_id, OLD.payout_upi_id, OLD.created_at) THEN
    RAISE EXCEPTION 'Wallet entries are immutable; only a payout review can be recorded'
      USING ERRCODE = 'CR007';
  END IF;
  IF OLD.type <> 'PAYOUT' OR OLD.payout_status <> 'REQUESTED'
     OR NEW.payout_status NOT IN ('PAID', 'REJECTED') THEN
    RAISE EXCEPTION 'Only a REQUESTED payout can be marked PAID or REJECTED' USING ERRCODE = 'CR013';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.processed_by_id AND role = 'ADMIN') THEN
    RAISE EXCEPTION 'Payouts are reviewed by an admin' USING ERRCODE = 'CR004';
  END IF;
  NEW.processed_at := cr_event_time(NEW.processed_at);
  NEW.note := nullif(btrim(NEW.note), '');
  RETURN NEW;
END $$;

CREATE TRIGGER wallet_transactions_review
  BEFORE UPDATE OR DELETE ON wallet_transactions
  FOR EACH ROW EXECUTE FUNCTION cr_wallet_transactions_review();


-- -----------------------------------------------------------------------------
-- 8. Notifications
-- -----------------------------------------------------------------------------

ALTER TABLE notifications
  ADD CONSTRAINT notifications_text_present CHECK (length(btrim(title)) > 0 AND length(btrim(body)) > 0),
  ADD CONSTRAINT notifications_href_internal CHECK (href IS NULL OR href ~ '^/[^/]'),
  ADD CONSTRAINT notifications_email_attempts_non_negative CHECK (email_attempts >= 0);


-- -----------------------------------------------------------------------------
-- 9. Supabase: keep the Data API out
-- -----------------------------------------------------------------------------
-- The app reaches Postgres only through Prisma as the database owner. On Supabase,
-- the public schema is also exposed to the browser-facing anon and authenticated
-- roles, so they get no privileges and RLS is on (with no policies). Skipped on
-- plain Postgres, where those roles do not exist.

DO $$
DECLARE
  api_role text;
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['users', 'student_profiles', 'class_partners', 'courses',
                           'enrollments', 'coupons', 'status_history', 'referrals',
                           'wallet_transactions', 'notifications'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    END IF;
  END LOOP;

  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', api_role);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', api_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', api_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', api_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', api_role);
    END IF;
  END LOOP;
END $$;

-- Our functions are internal; nobody but the owner needs to call them directly.
DO $$
DECLARE
  fn regprocedure;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname LIKE 'cr\_%'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
  END LOOP;
END $$;


-- -----------------------------------------------------------------------------
-- Error codes
-- -----------------------------------------------------------------------------
--   CR001  status/milestones changed outside status_history
--   CR002  transition not in the table
--   CR003  stale from_status (someone else changed it first)
--   CR004  actor not allowed (role, class or ownership)
--   CR005  note required
--   CR006  coupon expired / not yet expired
--   CR007  immutable record or column
--   CR008  price changed between preview and issue
--   CR009  class or course not accepting coupons
--   CR010  fee paid details missing or mismatched
--   CR011  referrer already has 10 rewarded referrals
--   CR012  invalid referral change
--   CR013  wallet rule (balance, hold, payout review, reversal)
--   CR014  enrollment incomplete or missing
--   CR015  event time out of order or in the future
