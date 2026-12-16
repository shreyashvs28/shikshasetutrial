-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "role" AS ENUM ('STUDENT', 'PARTNER', 'ADMIN');

-- CreateEnum
CREATE TYPE "partner_role" AS ENUM ('OWNER', 'STAFF');

-- CreateEnum
CREATE TYPE "audit_actor" AS ENUM ('STUDENT', 'PARTNER', 'ADMIN', 'SYSTEM');

-- CreateEnum
CREATE TYPE "class_partner_status" AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "exam_track" AS ENUM ('JEE', 'NEET', 'MHT_CET', 'FOUNDATION', 'OLYMPIAD', 'BOARDS', 'CA', 'CUET', 'UPSC', 'MPSC');

-- CreateEnum
CREATE TYPE "course_mode" AS ENUM ('CLASSROOM', 'ONLINE', 'HYBRID');

-- CreateEnum
CREATE TYPE "coupon_status" AS ENUM ('COUPON_ISSUED', 'APPLIED', 'ADMITTED', 'FEE_PAID', 'REJECTED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "referral_status" AS ENUM ('PENDING', 'QUALIFIED', 'CAP_REACHED', 'VOID');

-- CreateEnum
CREATE TYPE "wallet_transaction_type" AS ENUM ('REFERRAL_REWARD', 'REWARD_REVERSAL', 'PAYOUT', 'PAYOUT_REVERSAL', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "payout_status" AS ENUM ('REQUESTED', 'PAID', 'REJECTED');

-- CreateEnum
CREATE TYPE "notification_type" AS ENUM ('COUPON_ISSUED', 'COUPON_STATUS_CHANGED', 'COUPON_EXPIRING', 'ADMISSION_ACTION_NEEDED', 'REFERRAL_JOINED', 'REFERRAL_QUALIFIED', 'REFERRAL_TIER_UNLOCKED', 'PAYOUT_REQUESTED', 'PAYOUT_PAID', 'PAYOUT_REJECTED');

-- CreateEnum
CREATE TYPE "email_status" AS ENUM ('SKIPPED', 'PENDING', 'SENT', 'FAILED');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "email_verified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "role" "role" NOT NULL DEFAULT 'STUDENT',
    "partner_id" TEXT,
    "partner_role" "partner_role",
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_profiles" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "phone" TEXT,
    "date_of_birth" DATE,
    "city" TEXT NOT NULL DEFAULT 'Pune',
    "locality" TEXT,
    "current_study" TEXT,
    "target_exam" "exam_track",
    "referral_code" TEXT NOT NULL,
    "wallet_balance_paise" INTEGER NOT NULL DEFAULT 0,
    "onboarded_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "student_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "class_partners" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tagline" TEXT,
    "description" TEXT,
    "status" "class_partner_status" NOT NULL DEFAULT 'PENDING',
    "discount_bps" INTEGER NOT NULL,
    "commission_bps" INTEGER NOT NULL,
    "coupon_validity_days" INTEGER NOT NULL DEFAULT 14,
    "address_line" TEXT NOT NULL,
    "locality" TEXT NOT NULL,
    "city" TEXT NOT NULL DEFAULT 'Pune',
    "pincode" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "website" TEXT,
    "established_year" INTEGER,
    "verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "class_partners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courses" (
    "id" TEXT NOT NULL,
    "partner_id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "exam_track" "exam_track" NOT NULL,
    "mode" "course_mode" NOT NULL DEFAULT 'CLASSROOM',
    "duration_months" INTEGER NOT NULL,
    "base_fee_paise" INTEGER NOT NULL,
    "batch_starts_on" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrollments" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "partner_id" TEXT NOT NULL,
    "status" "coupon_status" NOT NULL DEFAULT 'COUPON_ISSUED',
    "applied_at" TIMESTAMPTZ(3),
    "admitted_at" TIMESTAMPTZ(3),
    "fee_paid_at" TIMESTAMPTZ(3),
    "closed_at" TIMESTAMPTZ(3),
    "amount_collected_paise" INTEGER,
    "fee_receipt_number" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupons" (
    "id" TEXT NOT NULL,
    "enrollment_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "base_fee_paise" INTEGER NOT NULL,
    "discount_bps" INTEGER NOT NULL,
    "discount_paise" INTEGER NOT NULL,
    "final_fee_paise" INTEGER NOT NULL,
    "commission_bps" INTEGER NOT NULL,
    "commission_paise" INTEGER NOT NULL,

    CONSTRAINT "coupons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "status_history" (
    "id" TEXT NOT NULL,
    "enrollment_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "from_status" "coupon_status",
    "to_status" "coupon_status" NOT NULL,
    "actor_role" "audit_actor" NOT NULL,
    "actor_id" TEXT,
    "note" TEXT,
    "amount_collected_paise" INTEGER,
    "receipt_number" TEXT,
    "prev_hash" CHAR(64),
    "hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "referrals" (
    "id" TEXT NOT NULL,
    "referrer_id" TEXT NOT NULL,
    "referee_id" TEXT NOT NULL,
    "status" "referral_status" NOT NULL DEFAULT 'PENDING',
    "reward_slot" INTEGER,
    "qualifying_enrollment_id" TEXT,
    "qualified_at" TIMESTAMPTZ(3),
    "voided_at" TIMESTAMPTZ(3),
    "void_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "referrals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_transactions" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "type" "wallet_transaction_type" NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "balance_after_paise" INTEGER NOT NULL,
    "available_at" TIMESTAMPTZ(3) NOT NULL,
    "referral_id" TEXT,
    "reverses_id" TEXT,
    "payout_status" "payout_status",
    "payout_upi_id" TEXT,
    "payout_reference" TEXT,
    "processed_by_id" TEXT,
    "processed_at" TIMESTAMPTZ(3),
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "type" "notification_type" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "href" TEXT,
    "dedupe_key" TEXT,
    "read_at" TIMESTAMPTZ(3),
    "email_status" "email_status" NOT NULL DEFAULT 'SKIPPED',
    "email_attempts" INTEGER NOT NULL DEFAULT 0,
    "emailed_at" TIMESTAMPTZ(3),
    "email_error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_partner_id_idx" ON "users"("partner_id");

-- CreateIndex
CREATE UNIQUE INDEX "student_profiles_user_id_key" ON "student_profiles"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "student_profiles_phone_key" ON "student_profiles"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "student_profiles_referral_code_key" ON "student_profiles"("referral_code");

-- CreateIndex
CREATE UNIQUE INDEX "class_partners_slug_key" ON "class_partners"("slug");

-- CreateIndex
CREATE INDEX "class_partners_status_locality_idx" ON "class_partners"("status", "locality");

-- CreateIndex
CREATE INDEX "courses_exam_track_is_active_idx" ON "courses"("exam_track", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "courses_partner_id_slug_key" ON "courses"("partner_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "courses_id_partner_id_key" ON "courses"("id", "partner_id");

-- CreateIndex
CREATE INDEX "enrollments_student_id_created_at_idx" ON "enrollments"("student_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "enrollments_partner_id_status_updated_at_idx" ON "enrollments"("partner_id", "status", "updated_at" DESC);

-- CreateIndex
CREATE INDEX "enrollments_course_id_idx" ON "enrollments"("course_id");

-- CreateIndex
CREATE INDEX "enrollments_status_created_at_idx" ON "enrollments"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "enrollments_one_active_coupon_per_student_course" ON "enrollments"("student_id", "course_id") WHERE (status IN ('COUPON_ISSUED', 'APPLIED', 'ADMITTED'));

-- CreateIndex
CREATE UNIQUE INDEX "coupons_enrollment_id_key" ON "coupons"("enrollment_id");

-- CreateIndex
CREATE UNIQUE INDEX "coupons_code_key" ON "coupons"("code");

-- CreateIndex
CREATE INDEX "coupons_expires_at_idx" ON "coupons"("expires_at");

-- CreateIndex
CREATE INDEX "status_history_actor_id_created_at_idx" ON "status_history"("actor_id", "created_at");

-- CreateIndex
CREATE INDEX "status_history_created_at_idx" ON "status_history"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "status_history_enrollment_id_seq_key" ON "status_history"("enrollment_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "referrals_referee_id_key" ON "referrals"("referee_id");

-- CreateIndex
CREATE UNIQUE INDEX "referrals_qualifying_enrollment_id_key" ON "referrals"("qualifying_enrollment_id");

-- CreateIndex
CREATE INDEX "referrals_referrer_id_status_idx" ON "referrals"("referrer_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "referrals_reward_slot_per_referrer_key" ON "referrals"("referrer_id", "reward_slot");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_transactions_reverses_id_key" ON "wallet_transactions"("reverses_id");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_transactions_payout_reference_key" ON "wallet_transactions"("payout_reference");

-- CreateIndex
CREATE INDEX "wallet_transactions_student_id_created_at_idx" ON "wallet_transactions"("student_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "wallet_transactions_payout_queue_idx" ON "wallet_transactions"("created_at") WHERE (payout_status = 'REQUESTED');

-- CreateIndex
CREATE UNIQUE INDEX "wallet_transactions_referral_id_type_key" ON "wallet_transactions"("referral_id", "type");

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_idx" ON "notifications"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notifications_unread_idx" ON "notifications"("user_id", "created_at" DESC) WHERE (read_at IS NULL);

-- CreateIndex
CREATE INDEX "notifications_email_queue_idx" ON "notifications"("created_at") WHERE (email_status = 'PENDING');

-- CreateIndex
CREATE UNIQUE INDEX "notifications_user_id_dedupe_key_key" ON "notifications"("user_id", "dedupe_key");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "class_partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_profiles" ADD CONSTRAINT "student_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "class_partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_course_id_partner_id_fkey" FOREIGN KEY ("course_id", "partner_id") REFERENCES "courses"("id", "partner_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "class_partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "status_history" ADD CONSTRAINT "status_history_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "status_history" ADD CONSTRAINT "status_history_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referrer_id_fkey" FOREIGN KEY ("referrer_id") REFERENCES "student_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referee_id_fkey" FOREIGN KEY ("referee_id") REFERENCES "student_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_qualifying_enrollment_id_fkey" FOREIGN KEY ("qualifying_enrollment_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_referral_id_fkey" FOREIGN KEY ("referral_id") REFERENCES "referrals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_reverses_id_fkey" FOREIGN KEY ("reverses_id") REFERENCES "wallet_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_processed_by_id_fkey" FOREIGN KEY ("processed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
