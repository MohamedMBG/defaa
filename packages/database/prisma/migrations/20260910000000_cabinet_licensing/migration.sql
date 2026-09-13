-- Additive; existing cabinets retain their records and require activation only
-- when the deployment operator explicitly enables licence enforcement.
ALTER TABLE "cabinets"
  ADD COLUMN "license_token" TEXT,
  ADD COLUMN "license_issued_at" TIMESTAMPTZ(6),
  ADD CONSTRAINT "cabinets_license_pair_check" CHECK (
    ("license_token" IS NULL AND "license_issued_at" IS NULL) OR
    ("license_token" IS NOT NULL AND "license_issued_at" IS NOT NULL)
  );
-- Existing forced cabinet RLS covers both columns.
