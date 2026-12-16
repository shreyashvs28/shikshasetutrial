-- CreateEnum
CREATE TYPE "notification_channel" AS ENUM ('EMAIL');

-- CreateEnum
CREATE TYPE "notification_category" AS ENUM ('COUPON_UPDATES', 'REMINDERS', 'REWARDS');

-- CreateEnum
CREATE TYPE "delivery_status" AS ENUM ('PENDING', 'SENT', 'SKIPPED', 'FAILED');

-- CreateEnum
CREATE TYPE "delivery_skip_reason" AS ENUM ('UNVERIFIED', 'OPTED_OUT', 'NO_ADDRESS');

-- CreateEnum
CREATE TYPE "activity_actor" AS ENUM ('STUDENT', 'CLASS', 'ADMIN', 'SYSTEM', 'ANONYMOUS');

-- CreateEnum
CREATE TYPE "activity_action" AS ENUM ('SIGNED_UP', 'SIGNED_IN', 'SIGN_IN_FAILED', 'SIGNED_OUT', 'PASSWORD_RESET_REQUESTED', 'PASSWORD_RESET', 'CLASS_INVITE_ACCEPTED', 'EMAIL_VERIFIED', 'TWO_FACTOR_ENABLED', 'TWO_FACTOR_DISABLED', 'BACKUP_CODES_REGENERATED', 'PAYOUT_REQUESTED', 'DISPUTE_OPENED', 'PHONE_ADDED', 'LEADERBOARD_CHANGED', 'EMAIL_SETTINGS_CHANGED', 'UNSUBSCRIBED', 'COUPON_LOOKED_UP', 'RECEIPT_UPLOADED', 'RECEIPT_OPENED', 'DATA_EXPORTED', 'REWARD_CREDITED', 'TIER_BONUS_CREDITED', 'FRAUD_FLAG_RAISED', 'DAILY_JOB_RAN', 'FRAUD_SCAN_RUN', 'AUDIT_LOG_VERIFIED', 'EMAIL_RETRIED');

-- CreateEnum
CREATE TYPE "activity_target" AS ENUM ('USER', 'ENROLLMENT', 'PAYOUT', 'DISPUTE', 'RECEIPT', 'REFERRAL', 'FRAUD_FLAG', 'NOTIFICATION');

-- DropIndex
DROP INDEX "notifications_email_queue_idx";

-- AlterTable
ALTER TABLE "notifications" DROP COLUMN "email_attempts",
DROP COLUMN "email_error",
DROP COLUMN "email_status",
DROP COLUMN "emailed_at",
ADD COLUMN     "data" JSONB;

-- DropEnum
DROP TYPE "email_status";

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "id" TEXT NOT NULL,
    "notification_id" TEXT NOT NULL,
    "channel" "notification_channel" NOT NULL,
    "status" "delivery_status" NOT NULL DEFAULT 'PENDING',
    "skip_reason" "delivery_skip_reason",
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_until" TIMESTAMPTZ(3),
    "recipient" TEXT,
    "provider_message_id" TEXT,
    "last_error" TEXT,
    "sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "user_id" TEXT NOT NULL,
    "channel" "notification_channel" NOT NULL,
    "category" "notification_category" NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("user_id","channel","category")
);

-- CreateTable
CREATE TABLE "activity_log" (
    "id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "actor_role" "activity_actor" NOT NULL,
    "actor_id" TEXT,
    "user_id" TEXT,
    "action" "activity_action" NOT NULL,
    "target_type" "activity_target",
    "target_id" TEXT,
    "partner_id" TEXT,
    "details" JSONB,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "prev_hash" CHAR(64),
    "hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notification_deliveries_due_idx" ON "notification_deliveries"("next_attempt_at") WHERE (status = 'PENDING');

-- CreateIndex
CREATE INDEX "notification_deliveries_status_created_at_idx" ON "notification_deliveries"("status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notification_deliveries_created_at_idx" ON "notification_deliveries"("created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "notification_deliveries_notification_id_channel_key" ON "notification_deliveries"("notification_id", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "activity_log_seq_key" ON "activity_log"("seq");

-- CreateIndex
CREATE INDEX "activity_log_created_at_idx" ON "activity_log"("created_at" DESC);

-- CreateIndex
CREATE INDEX "activity_log_user_id_created_at_idx" ON "activity_log"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "activity_log_action_created_at_idx" ON "activity_log"("action", "created_at" DESC);

-- CreateIndex
CREATE INDEX "activity_log_partner_id_created_at_idx" ON "activity_log"("partner_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_log" ADD CONSTRAINT "activity_log_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_log" ADD CONSTRAINT "activity_log_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_log" ADD CONSTRAINT "activity_log_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "class_partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- Rules the schema can't express. Email delivery state moves from the notifications
-- table to one notification_deliveries row per channel (the outbox), and the activity
-- log records what students, class staff, the system and admins (beyond their changes,
-- which stay in admin_actions) did. New error codes: none (CR004 for a wrong actor).
-- -----------------------------------------------------------------------------

-- 1. The facts behind a notification stay a small JSON object.
ALTER TABLE notifications
  ADD CONSTRAINT notifications_data_object CHECK (
    data IS NULL OR (jsonb_typeof(data) = 'object' AND octet_length(data::text) <= 4000)
  );

-- 2. Deliveries: the state fields agree with the status.
ALTER TABLE notification_deliveries
  ADD CONSTRAINT notification_deliveries_attempts_non_negative CHECK (attempts >= 0),
  ADD CONSTRAINT notification_deliveries_skip_reason
    CHECK ((status = 'SKIPPED') = (skip_reason IS NOT NULL)),
  ADD CONSTRAINT notification_deliveries_sent CHECK ((status = 'SENT') = (sent_at IS NOT NULL)),
  ADD CONSTRAINT notification_deliveries_sent_recipient
    CHECK (status <> 'SENT' OR recipient IS NOT NULL),
  ADD CONSTRAINT notification_deliveries_recipient_length
    CHECK (recipient IS NULL OR length(recipient) <= 320),
  ADD CONSTRAINT notification_deliveries_error_length
    CHECK (last_error IS NULL OR length(last_error) <= 1000);

-- 3. Activity log: append-only, one hash chain for the whole table, and an actor that
--    exists with the role it claims (SYSTEM and ANONYMOUS have none).
ALTER TABLE activity_log
  ADD CONSTRAINT activity_log_seq_positive CHECK (seq >= 1),
  ADD CONSTRAINT activity_log_first_row CHECK ((seq = 1) = (prev_hash IS NULL)),
  ADD CONSTRAINT activity_log_actor
    CHECK ((actor_role IN ('SYSTEM', 'ANONYMOUS')) = (actor_id IS NULL)),
  ADD CONSTRAINT activity_log_target CHECK ((target_type IS NULL) = (target_id IS NULL)),
  ADD CONSTRAINT activity_log_target_length
    CHECK (target_id IS NULL OR length(target_id) BETWEEN 1 AND 100),
  ADD CONSTRAINT activity_log_details_object CHECK (
    details IS NULL OR (jsonb_typeof(details) = 'object' AND octet_length(details::text) <= 4000)
  ),
  ADD CONSTRAINT activity_log_ip_length CHECK (ip_address IS NULL OR length(ip_address) <= 64),
  ADD CONSTRAINT activity_log_user_agent_length
    CHECK (user_agent IS NULL OR length(user_agent) <= 500);

-- Canonical content hash of one activity row, chained to the previous row's hash.
CREATE FUNCTION cr_activity_hash(
  p_prev_hash text, p_seq integer, p_actor_role activity_actor, p_actor_id text, p_user_id text,
  p_action activity_action, p_target_type activity_target, p_target_id text, p_partner_id text,
  p_details jsonb, p_ip_address text, p_user_agent text, p_created_at timestamptz
) RETURNS text
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array(
    p_prev_hash, p_seq, p_actor_role, p_actor_id, p_user_id, p_action, p_target_type,
    p_target_id, p_partner_id, p_details, p_ip_address, p_user_agent,
    to_char(p_created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  )::text, 'UTF8')), 'hex')
$$;

CREATE FUNCTION cr_activity_log_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  prev activity_log%ROWTYPE;
BEGIN
  IF NEW.actor_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM users WHERE id = NEW.actor_id AND role::text = NEW.actor_role::text) THEN
    RAISE EXCEPTION 'The actor must be an existing % account', NEW.actor_role
      USING ERRCODE = 'CR004';
  END IF;

  -- One chain for the whole table, so writers take turns until their transaction ends.
  PERFORM pg_advisory_xact_lock(hashtext('cr_activity_log_chain'));
  NEW.created_at := cr_event_time(NEW.created_at);
  SELECT * INTO prev FROM activity_log ORDER BY seq DESC LIMIT 1;
  IF FOUND THEN
    NEW.seq := prev.seq + 1;
    NEW.prev_hash := prev.hash;
    -- A transaction that started earlier but took its turn later keeps the order.
    NEW.created_at := greatest(NEW.created_at, prev.created_at);
  ELSE
    NEW.seq := 1;
    NEW.prev_hash := NULL;
  END IF;

  NEW.hash := cr_activity_hash(
    NEW.prev_hash, NEW.seq, NEW.actor_role, NEW.actor_id, NEW.user_id, NEW.action,
    NEW.target_type, NEW.target_id, NEW.partner_id, NEW.details, NEW.ip_address,
    NEW.user_agent, NEW.created_at
  );
  RETURN NEW;
END $$;

CREATE TRIGGER activity_log_insert
  BEFORE INSERT ON activity_log
  FOR EACH ROW EXECUTE FUNCTION cr_activity_log_insert();

CREATE TRIGGER activity_log_append_only
  BEFORE UPDATE OR DELETE ON activity_log
  FOR EACH ROW EXECUTE FUNCTION cr_reject_change();

-- Audit check: the first seq whose hash or link doesn't verify, or NULL when the whole
-- chain is intact.
CREATE FUNCTION cr_verify_activity_log() RETURNS integer
LANGUAGE plpgsql STABLE AS $$
DECLARE
  r activity_log%ROWTYPE;
  expected_prev text := NULL;
  expected_seq integer := 1;
BEGIN
  FOR r IN SELECT * FROM activity_log ORDER BY seq LOOP
    IF r.seq <> expected_seq
       OR r.prev_hash IS DISTINCT FROM expected_prev
       OR r.hash <> cr_activity_hash(
            r.prev_hash, r.seq, r.actor_role, r.actor_id, r.user_id, r.action, r.target_type,
            r.target_id, r.partner_id, r.details, r.ip_address, r.user_agent, r.created_at) THEN
      RETURN r.seq;
    END IF;
    expected_prev := r.hash;
    expected_seq := expected_seq + 1;
  END LOOP;
  RETURN NULL;
END $$;

-- 4. Supabase: the browser-facing roles get no access to the new tables or functions.
DO $$
DECLARE
  api_role text;
  t text;
  fn regprocedure;
BEGIN
  FOREACH t IN ARRAY ARRAY['notification_deliveries', 'notification_preferences', 'activity_log'] LOOP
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
