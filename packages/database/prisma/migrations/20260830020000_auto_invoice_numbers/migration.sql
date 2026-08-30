ALTER TABLE "cabinets"
  ADD COLUMN "invoice_number_sequence" INTEGER NOT NULL DEFAULT 0;

WITH existing_max AS (
  SELECT cabinet_id,
         COALESCE(MAX(NULLIF(SPLIT_PART(invoice_number, '-', 3), '')::integer), 0) AS number
  FROM "invoices"
  WHERE invoice_number ~ '^INV-[0-9]{4}-[0-9]+$'
  GROUP BY cabinet_id
), numbered AS (
  SELECT i.id,
         COALESCE(existing_max.number, 0) + ROW_NUMBER() OVER (PARTITION BY i.cabinet_id ORDER BY i.created_at, i.id) AS number
  FROM "invoices" AS i
  LEFT JOIN existing_max ON existing_max.cabinet_id = i.cabinet_id
  WHERE i.invoice_number IS NULL
)
UPDATE "invoices" AS i
SET invoice_number = 'INV-' || EXTRACT(YEAR FROM COALESCE(i.issued_at, i.created_at))::integer || '-' || LPAD(numbered.number::text, 4, '0')
FROM numbered
WHERE i.id = numbered.id;

UPDATE "cabinets" AS c
SET invoice_number_sequence = COALESCE((
  SELECT GREATEST(
    (SELECT COUNT(*) FROM "invoices" AS all_invoices WHERE all_invoices.cabinet_id = c.id),
    COALESCE(MAX(NULLIF(SPLIT_PART(i.invoice_number, '-', 3), '')::integer), 0)
  )
  FROM "invoices" AS i
  WHERE i.cabinet_id = c.id
    AND i.invoice_number ~ '^INV-[0-9]{4}-[0-9]+$'
), 0);

ALTER TABLE "invoices" ALTER COLUMN "invoice_number" SET NOT NULL;
