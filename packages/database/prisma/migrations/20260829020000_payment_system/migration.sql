-- CreateEnum PaymentMethod
CREATE TYPE "PaymentMethod" AS ENUM ('BANK_TRANSFER', 'CASH', 'CHECK', 'CREDIT_CARD', 'MOBILE_PAYMENT', 'OTHER');

-- CreateEnum InvoiceStatus
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'PARTIAL', 'PAID', 'OVERDUE', 'CANCELLED');

-- CreateTable invoices
CREATE TABLE "invoices" (
    "id" UUID NOT NULL,
    "cabinet_id" UUID NOT NULL,
    "dossier_id" UUID NOT NULL,
    "invoice_number" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "issued_at" TIMESTAMPTZ(6),
    "due_at" TIMESTAMPTZ(6),
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable payments
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "cabinet_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "paid_at" TIMESTAMPTZ(6) NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex invoices
-- The payment foreign key includes cabinet_id to enforce tenant isolation.
-- PostgreSQL therefore needs this referenced column pair to be unique.
CREATE UNIQUE INDEX "invoices_id_cabinet_id_key" ON "invoices"("id", "cabinet_id");
CREATE UNIQUE INDEX "invoices_cabinet_id_invoice_number_key" ON "invoices"("cabinet_id", "invoice_number");
CREATE INDEX "invoices_cabinet_id_dossier_id_idx" ON "invoices"("cabinet_id", "dossier_id");
CREATE INDEX "invoices_cabinet_id_status_idx" ON "invoices"("cabinet_id", "status");
CREATE INDEX "invoices_cabinet_id_due_at_idx" ON "invoices"("cabinet_id", "due_at");

-- CreateIndex payments
CREATE INDEX "payments_cabinet_id_invoice_id_idx" ON "payments"("cabinet_id", "invoice_id");
CREATE INDEX "payments_cabinet_id_paid_at_idx" ON "payments"("cabinet_id", "paid_at");

-- AddForeignKey invoices
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_dossier_id_cabinet_id_fkey" FOREIGN KEY ("dossier_id", "cabinet_id") REFERENCES "dossiers"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey payments
ALTER TABLE "payments" ADD CONSTRAINT "payments_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_invoice_id_cabinet_id_fkey" FOREIGN KEY ("invoice_id", "cabinet_id") REFERENCES "invoices"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE;
