-- Reusable cabinet-owned roles. Memberships keep their own permission grants
-- as the request-time authorization source; role updates synchronise those
-- grants transactionally for every member assigned to the role.
CREATE TABLE "custom_roles" (
    "id" UUID NOT NULL,
    "cabinet_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "custom_roles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "custom_role_permissions" (
    "id" UUID NOT NULL,
    "cabinet_id" UUID NOT NULL,
    "custom_role_id" UUID NOT NULL,
    "permission" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "custom_role_permissions_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "memberships" ADD COLUMN "custom_role_id" UUID;

CREATE UNIQUE INDEX "custom_roles_cabinet_id_name_key" ON "custom_roles"("cabinet_id", "name");
CREATE UNIQUE INDEX "custom_roles_id_cabinet_id_key" ON "custom_roles"("id", "cabinet_id");
CREATE INDEX "custom_roles_cabinet_id_created_at_idx" ON "custom_roles"("cabinet_id", "created_at");
CREATE UNIQUE INDEX "custom_role_permissions_custom_role_id_permission_key" ON "custom_role_permissions"("custom_role_id", "permission");
CREATE INDEX "custom_role_permissions_cabinet_id_custom_role_id_idx" ON "custom_role_permissions"("cabinet_id", "custom_role_id");
CREATE INDEX "memberships_cabinet_id_custom_role_id_idx" ON "memberships"("cabinet_id", "custom_role_id");

ALTER TABLE "custom_roles" ADD CONSTRAINT "custom_roles_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "custom_role_permissions" ADD CONSTRAINT "custom_role_permissions_custom_role_id_cabinet_id_fkey" FOREIGN KEY ("custom_role_id", "cabinet_id") REFERENCES "custom_roles"("id", "cabinet_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_custom_role_id_cabinet_id_fkey" FOREIGN KEY ("custom_role_id", "cabinet_id") REFERENCES "custom_roles"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_roles", "custom_role_permissions" TO dossier_app;

ALTER TABLE "custom_roles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "custom_roles" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "custom_roles"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());

ALTER TABLE "custom_role_permissions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "custom_role_permissions" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "custom_role_permissions"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());
