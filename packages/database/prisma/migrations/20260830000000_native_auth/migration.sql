-- Native credentials are optional so existing OIDC users continue to work.
ALTER TABLE "users" ALTER COLUMN "oidc_subject" DROP NOT NULL;
ALTER TABLE "users" ADD COLUMN "password_hash" TEXT;
