-- The UPI ID check used a repetition count of 256, above Postgres's regex limit of
-- 255, so it failed on first use. NPCI allows at most 255 characters for a whole
-- UPI ID; 200 for the part before "@" keeps the total under that.
ALTER TABLE wallet_transactions DROP CONSTRAINT wallet_transactions_upi_format;

ALTER TABLE wallet_transactions
  ADD CONSTRAINT wallet_transactions_upi_format
    CHECK (payout_upi_id IS NULL OR payout_upi_id ~ '^[A-Za-z0-9._-]{2,200}@[A-Za-z][A-Za-z0-9]{1,63}$');
