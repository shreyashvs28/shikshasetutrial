-- CreateEnum
CREATE TYPE "dispute_category" AS ENUM ('COUPON_NOT_ACCEPTED', 'WRONG_FEE', 'WRONG_STATUS', 'OTHER');

-- CreateEnum
CREATE TYPE "dispute_status" AS ENUM ('OPEN', 'RESOLVED', 'DISMISSED');

-- AlterEnum
ALTER TYPE "notification_type" ADD VALUE 'DISPUTE_OPENED';
ALTER TYPE "notification_type" ADD VALUE 'DISPUTE_CLOSED';

-- CreateTable
CREATE TABLE "disputes" (
    "id" TEXT NOT NULL,
    "enrollment_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "category" "dispute_category" NOT NULL,
    "message" TEXT NOT NULL,
    "status" "dispute_status" NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT,
    "closed_by_id" TEXT,
    "closed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "disputes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "disputes_enrollment_id_created_at_idx" ON "disputes"("enrollment_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "disputes_student_id_created_at_idx" ON "disputes"("student_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "disputes_status_created_at_idx" ON "disputes"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "disputes_one_open_per_enrollment" ON "disputes"("enrollment_id") WHERE (status = 'OPEN'::dispute_status);

-- AddForeignKey
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- Integrity rules (hand-written)
-- -----------------------------------------------------------------------------
-- A dispute is a student's report about their own enrollment. The report never
-- changes after it is filed. An admin closes it exactly once, as RESOLVED or
-- DISMISSED, with a reply. Rows are never deleted. New error code: CR016.

ALTER TABLE disputes
  ADD CONSTRAINT disputes_message_length CHECK (length(btrim(message)) BETWEEN 20 AND 2000),
  ADD CONSTRAINT disputes_resolution_length
    CHECK (resolution IS NULL OR length(btrim(resolution)) BETWEEN 1 AND 2000),
  ADD CONSTRAINT disputes_closed_details CHECK (
    (status = 'OPEN') = (closed_at IS NULL)
    AND (status = 'OPEN') = (closed_by_id IS NULL)
    AND (status = 'OPEN') = (resolution IS NULL)
  ),
  ADD CONSTRAINT disputes_closed_after_opened CHECK (closed_at IS NULL OR closed_at >= created_at);

CREATE FUNCTION cr_disputes_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  owner_student text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Disputes cannot be deleted; close them instead' USING ERRCODE = 'CR007';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'OPEN' OR num_nonnulls(NEW.resolution, NEW.closed_by_id, NEW.closed_at) > 0 THEN
      RAISE EXCEPTION 'A dispute starts as OPEN' USING ERRCODE = 'CR016';
    END IF;
    SELECT student_id INTO owner_student FROM enrollments WHERE id = NEW.enrollment_id;
    IF owner_student IS DISTINCT FROM NEW.student_id THEN
      RAISE EXCEPTION 'Students can only report problems with their own enrollments'
        USING ERRCODE = 'CR004';
    END IF;
    NEW.message := btrim(NEW.message);
    NEW.created_at := cr_event_time(NEW.created_at);
    NEW.updated_at := NEW.created_at;
    RETURN NEW;
  END IF;

  IF (NEW.id, NEW.enrollment_id, NEW.student_id, NEW.category, NEW.message, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.enrollment_id, OLD.student_id, OLD.category, OLD.message, OLD.created_at) THEN
    RAISE EXCEPTION 'A dispute''s report cannot change' USING ERRCODE = 'CR007';
  END IF;
  IF OLD.status <> 'OPEN' THEN
    RAISE EXCEPTION 'This dispute is already closed' USING ERRCODE = 'CR016';
  END IF;
  IF NEW.status NOT IN ('RESOLVED', 'DISMISSED') THEN
    RAISE EXCEPTION 'An open dispute can only be resolved or dismissed' USING ERRCODE = 'CR016';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.closed_by_id AND role = 'ADMIN') THEN
    RAISE EXCEPTION 'Disputes are closed by an admin' USING ERRCODE = 'CR004';
  END IF;
  NEW.resolution := nullif(btrim(NEW.resolution), '');
  IF NEW.resolution IS NULL THEN
    RAISE EXCEPTION 'Closing a dispute needs a reply to the student' USING ERRCODE = 'CR016';
  END IF;
  NEW.closed_at := cr_event_time(NEW.closed_at);
  NEW.updated_at := NEW.closed_at;
  RETURN NEW;
END $$;

CREATE TRIGGER disputes_guard
  BEFORE INSERT OR UPDATE OR DELETE ON disputes
  FOR EACH ROW EXECUTE FUNCTION cr_disputes_guard();

REVOKE ALL ON FUNCTION cr_disputes_guard() FROM PUBLIC;

-- Supabase: same lock-down as the other tables (no Data API access, RLS on).
DO $$
DECLARE
  api_role text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    ALTER TABLE disputes ENABLE ROW LEVEL SECURITY;
  END IF;
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON disputes FROM %I', api_role);
    END IF;
  END LOOP;
END $$;

-- Error codes added
--   CR016  invalid dispute change (not OPEN on insert, already closed, no reply)
