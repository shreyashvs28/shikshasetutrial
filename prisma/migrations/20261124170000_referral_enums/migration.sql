-- New enum values on their own: Postgres can't use a value added in the same
-- transaction, and the next migration's CHECK constraints use these.

-- AlterEnum
ALTER TYPE "wallet_transaction_type" ADD VALUE 'TIER_BONUS';
ALTER TYPE "wallet_transaction_type" ADD VALUE 'TIER_BONUS_REVERSAL';

-- AlterEnum
ALTER TYPE "fraud_signal" ADD VALUE 'SAME_DEVICE_REFERRAL';
ALTER TYPE "fraud_signal" ADD VALUE 'SAME_MAILBOX';
ALTER TYPE "fraud_signal" ADD VALUE 'PHONE_IN_UPI';