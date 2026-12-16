-- =============================================================================
-- Rename the PARTNER role to CLASS (users.role and status_history.actor_role).
--
-- Enum CHECK constraints follow the rename automatically. Function bodies are
-- text, so the two functions that mention the role are recreated here.
-- The audit hash covers actor_role, so existing chains are re-sealed with the
-- new label. Content is unchanged: only prev_hash/hash are recomputed, inside
-- this migration's transaction.
-- =============================================================================

ALTER TYPE role RENAME VALUE 'PARTNER' TO 'CLASS';
ALTER TYPE audit_actor RENAME VALUE 'PARTNER' TO 'CLASS';

-- Mirrors COUPON_TRANSITIONS in src/lib/coupon-status.ts.
CREATE OR REPLACE FUNCTION cr_transition_rule(
  p_from coupon_status, p_to coupon_status,
  OUT actors audit_actor[], OUT note_rule text
)
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT r.actors::audit_actor[], r.note_rule
  FROM (VALUES
    (NULL::coupon_status,  'COUPON_ISSUED'::coupon_status, '{STUDENT}',             'never'),
    ('COUPON_ISSUED',      'APPLIED',                      '{CLASS,ADMIN}',         'admin'),
    ('COUPON_ISSUED',      'EXPIRED',                      '{SYSTEM}',              'never'),
    ('COUPON_ISSUED',      'CANCELLED',                    '{STUDENT,ADMIN}',       'admin'),
    ('APPLIED',            'ADMITTED',                     '{CLASS,ADMIN}',         'admin'),
    ('APPLIED',            'REJECTED',                     '{CLASS,ADMIN}',         'always'),
    ('APPLIED',            'CANCELLED',                    '{STUDENT,ADMIN}',       'always'),
    ('ADMITTED',           'FEE_PAID',                     '{CLASS,ADMIN}',         'admin'),
    ('ADMITTED',           'CANCELLED',                    '{STUDENT,CLASS,ADMIN}', 'always'),
    ('FEE_PAID',           'CANCELLED',                    '{ADMIN}',               'always')
  ) AS r(from_status, to_status, actors, note_rule)
  WHERE r.from_status IS NOT DISTINCT FROM p_from AND r.to_status = p_to
$$;

-- Same as 20261124120100_integrity_rules except the CLASS check.
CREATE OR REPLACE FUNCTION cr_status_history_apply() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  e enrollments%ROWTYPE;
  cpn coupons%ROWTYPE;
  prev status_history%ROWTYPE;
  rule record;
  acting users%ROWTYPE;
  owner_user_id text;
BEGIN
  SELECT * INTO e FROM enrollments WHERE id = NEW.enrollment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Enrollment % not found', NEW.enrollment_id USING ERRCODE = 'CR014';
  END IF;

  NEW.created_at := cr_event_time(NEW.created_at);
  NEW.note := nullif(btrim(NEW.note), '');
  NEW.receipt_number := nullif(btrim(NEW.receipt_number), '');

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
    IF NEW.actor_role = 'CLASS' AND acting.partner_id IS DISTINCT FROM e.partner_id THEN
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

REVOKE ALL ON FUNCTION cr_transition_rule(coupon_status, coupon_status) FROM PUBLIC;
REVOKE ALL ON FUNCTION cr_status_history_apply() FROM PUBLIC;

-- Re-seal existing audit chains with the renamed label.
ALTER TABLE status_history DISABLE TRIGGER status_history_append_only;

DO $$
DECLARE
  r status_history%ROWTYPE;
  chain_prev text;
  chain_enrollment text := NULL;
BEGIN
  FOR r IN SELECT * FROM status_history ORDER BY enrollment_id, seq LOOP
    IF chain_enrollment IS DISTINCT FROM r.enrollment_id THEN
      chain_enrollment := r.enrollment_id;
      chain_prev := NULL;
    END IF;
    UPDATE status_history
      SET prev_hash = chain_prev,
          hash = cr_status_history_hash(
            chain_prev, r.enrollment_id, r.seq, r.from_status, r.to_status, r.actor_role,
            r.actor_id, r.note, r.amount_collected_paise, r.receipt_number, r.created_at)
      WHERE id = r.id
      RETURNING hash INTO chain_prev;
  END LOOP;
END $$;

ALTER TABLE status_history ENABLE TRIGGER status_history_append_only;
