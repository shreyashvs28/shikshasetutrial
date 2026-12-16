-- CreateTable
CREATE TABLE "receipt_files" (
    "id" TEXT NOT NULL,
    "enrollment_id" TEXT NOT NULL,
    "partner_id" TEXT NOT NULL,
    "storage_path" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "uploaded_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receipt_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "receipt_files_storage_path_key" ON "receipt_files"("storage_path");

-- CreateIndex
CREATE INDEX "receipt_files_enrollment_id_created_at_idx" ON "receipt_files"("enrollment_id", "created_at");

-- CreateIndex
CREATE INDEX "receipt_files_partner_id_created_at_idx" ON "receipt_files"("partner_id", "created_at");

-- AddForeignKey
ALTER TABLE "receipt_files" ADD CONSTRAINT "receipt_files_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_files" ADD CONSTRAINT "receipt_files_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "class_partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_files" ADD CONSTRAINT "receipt_files_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- Integrity rules (hand-written)
-- -----------------------------------------------------------------------------
-- A receipt file belongs to one fee-paid admission of one class. It is attached by
-- that class's staff (or an admin), at most 5 per admission, and never changes or
-- disappears afterwards: it is evidence of a payment. New error code: CR017.

ALTER TABLE receipt_files
  ADD CONSTRAINT receipt_files_size CHECK (size_bytes BETWEEN 1 AND 4194304),
  ADD CONSTRAINT receipt_files_content_type
    CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  ADD CONSTRAINT receipt_files_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT receipt_files_file_name_length CHECK (length(btrim(file_name)) BETWEEN 1 AND 200),
  -- The object key is derived from the row, so a row can't point at another class's file.
  ADD CONSTRAINT receipt_files_storage_path CHECK (
    storage_path = partner_id || '/' || enrollment_id || '/' || id || '.' ||
      CASE content_type
        WHEN 'image/jpeg' THEN 'jpg'
        WHEN 'image/png' THEN 'png'
        WHEN 'image/webp' THEN 'webp'
        ELSE 'pdf'
      END
  );

CREATE FUNCTION cr_receipt_files_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  e enrollments%ROWTYPE;
  uploader users%ROWTYPE;
  existing integer;
BEGIN
  -- Lock the admission so two uploads at once can't both pass the per-admission limit.
  SELECT * INTO e FROM enrollments WHERE id = NEW.enrollment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Enrollment % not found', NEW.enrollment_id USING ERRCODE = 'CR014';
  END IF;
  IF e.partner_id <> NEW.partner_id THEN
    RAISE EXCEPTION 'A receipt belongs to the enrollment''s own class' USING ERRCODE = 'CR017';
  END IF;
  IF e.status <> 'FEE_PAID' THEN
    RAISE EXCEPTION 'Receipts can be attached only to a fee-paid admission (this one is %)', e.status
      USING ERRCODE = 'CR017';
  END IF;

  SELECT * INTO uploader FROM users WHERE id = NEW.uploaded_by_id;
  IF NOT FOUND
     OR NOT ((uploader.role = 'CLASS' AND uploader.partner_id = e.partner_id) OR uploader.role = 'ADMIN') THEN
    RAISE EXCEPTION 'Only the class''s own staff or an admin can attach receipts' USING ERRCODE = 'CR004';
  END IF;

  SELECT count(*) INTO existing FROM receipt_files WHERE enrollment_id = e.id;
  IF existing >= 5 THEN
    RAISE EXCEPTION 'An admission can have at most 5 receipt files' USING ERRCODE = 'CR017';
  END IF;

  NEW.file_name := btrim(NEW.file_name);
  NEW.created_at := cr_event_time(NEW.created_at);
  RETURN NEW;
END $$;

CREATE TRIGGER receipt_files_insert
  BEFORE INSERT ON receipt_files
  FOR EACH ROW EXECUTE FUNCTION cr_receipt_files_insert();

CREATE TRIGGER receipt_files_immutable
  BEFORE UPDATE OR DELETE ON receipt_files
  FOR EACH ROW EXECUTE FUNCTION cr_reject_change();

REVOKE ALL ON FUNCTION cr_receipt_files_insert() FROM PUBLIC;

-- Supabase: same lock-down as the other tables (no Data API access, RLS on).
DO $$
DECLARE
  api_role text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    ALTER TABLE receipt_files ENABLE ROW LEVEL SECURITY;
  END IF;
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON receipt_files FROM %I', api_role);
    END IF;
  END LOOP;
END $$;

-- Error codes added
--   CR017  invalid receipt (another class's admission, not fee paid, more than 5)
