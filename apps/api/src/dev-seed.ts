import { pathToFileURL } from "node:url";

import { ROLE_PRESET_PERMISSIONS } from "@dossier-calm/contracts";
import { PrismaClient } from "@prisma/client";

/**
 * Development bootstrap — creates the one cabinet, owner membership, and grants
 * a fresh local database needs to be usable by hand.
 *
 * WHY THIS EXISTS
 *
 * Nothing in the application creates a cabinet. There is no registration
 * endpoint and there must not be one: this is internal law-firm software and
 * nobody outside a cabinet ever signs up (AGENTS.md §1.1). A firm is onboarded
 * out of band. That leaves a fresh developer machine with an empty database and
 * no way in, which this script fixes for development only.
 *
 * WHAT IT DOES NOT DO
 *
 * It does not weaken RLS, invent a second authentication path, or grant anything
 * the ordinary permission model cannot express. It writes exactly the rows an
 * administrator would have written, using the same `ROLE_PRESET_PERMISSIONS`
 * table the invitation flow seeds real grants from.
 *
 * LOGGING IN AFTERWARDS
 *
 * A session is still established only through OIDC, and only the identity
 * provider knows a real user's `sub`. The seed therefore offers two paths:
 *
 *   Default — a placeholder owner is written for database work, and a PENDING
 *   OWNER invitation is left for `DEV_SEED_OWNER_EMAIL`. Register that address in
 *   local Keycloak; the first login consumes the invitation through the ordinary
 *   accept-on-login path (`InvitationService.acceptForLogin`) and that account
 *   becomes an owner of the dev cabinet. No invitation is consumed, and no
 *   session exists, until a real OIDC login happens.
 *
 *   DEV_SEED_OIDC_SUBJECT — if you already know your Keycloak user's `sub`, set
 *   it and the seeded owner is written with that subject directly, so the first
 *   login lands on an ACTIVE membership with no invitation involved.
 *
 * Run with: pnpm db:seed   (see docs/runbooks/local-development.md)
 */

// Fixed ids so re-running updates the same rows instead of multiplying cabinets.
export const DEV_CABINET_ID = "0f9f9f00-0000-4000-8000-000000000001";
export const DEV_OWNER_USER_ID = "0f9f9f00-0000-4000-8000-000000000002";

/** Fictional throughout. `.invalid` can never resolve to a real mailbox. */
const DEV_CABINET_NAME = "مكتب الفجر للمحاماة — بيئة التطوير";
const DEV_OWNER_DISPLAY_NAME = "مالك بيئة التطوير";
const PLACEHOLDER_OWNER_EMAIL = "dev-owner@seed.invalid";
export const DEFAULT_INVITE_EMAIL = "dev-lawyer@example.invalid";

export interface DevSeedOptions {
  /** Address to leave a PENDING OWNER invitation for. */
  inviteEmail?: string;
  /** A known IdP subject; when given, the owner is bound to it directly. */
  oidcSubject?: string;
}

export interface DevSeedResult {
  cabinetId: string;
  membershipId: string;
  permissionCount: number;
  /** Grants actually inserted by this run — 0 on a re-run. */
  newGrants: number;
  /** The address a pending invitation waits for, or null in subject mode. */
  invitationEmail: string | null;
}

/**
 * Idempotent by construction: every write is an upsert on a fixed id or on the
 * table's natural unique key, and grants are inserted with `skipDuplicates`.
 * Running it twice produces the same database and revokes nothing.
 */
export async function seedDevelopment(
  prisma: PrismaClient,
  options: DevSeedOptions = {},
): Promise<DevSeedResult> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("dev-seed refuses to run with NODE_ENV=production.");
  }

  const inviteEmail = (options.inviteEmail ?? DEFAULT_INVITE_EMAIL).trim().toLowerCase();
  const oidcSubject = options.oidcSubject?.trim() || undefined;
  // With a known subject the seeded owner IS the person who will log in, so they
  // carry the real address. Otherwise the owner row is a placeholder and the
  // real address belongs to the invitation — User.email is globally unique, and
  // giving both rows the same address would collide on first login.
  const ownerEmail = oidcSubject ? inviteEmail : PLACEHOLDER_OWNER_EMAIL;

  const cabinet = await prisma.cabinet.upsert({
    where: { id: DEV_CABINET_ID },
    create: { id: DEV_CABINET_ID, name: DEV_CABINET_NAME },
    update: { name: DEV_CABINET_NAME },
    select: { id: true },
  });

  const user = await prisma.user.upsert({
    where: { id: DEV_OWNER_USER_ID },
    create: {
      id: DEV_OWNER_USER_ID,
      oidcSubject: oidcSubject ?? `dev-seed:${DEV_OWNER_USER_ID}`,
      email: ownerEmail,
      displayName: DEV_OWNER_DISPLAY_NAME,
    },
    update: {
      ...(oidcSubject ? { oidcSubject } : {}),
      email: ownerEmail,
    },
    select: { id: true },
  });

  const membership = await prisma.membership.upsert({
    where: { cabinetId_userId: { cabinetId: cabinet.id, userId: user.id } },
    create: {
      cabinetId: cabinet.id,
      userId: user.id,
      status: "ACTIVE",
      rolePreset: "OWNER",
      accessMode: "ALL_NON_RESTRICTED",
      activatedAt: new Date(),
    },
    update: { status: "ACTIVE", rolePreset: "OWNER", accessMode: "ALL_NON_RESTRICTED" },
    select: { id: true },
  });

  // Explicit grants, exactly as the invitation flow seeds them. Presence is the
  // grant, so re-running only fills gaps and never revokes.
  const permissions = ROLE_PRESET_PERMISSIONS.OWNER;
  const grants = await prisma.permissionGrant.createMany({
    data: permissions.map((permission) => ({
      cabinetId: cabinet.id,
      membershipId: membership.id,
      permission,
    })),
    skipDuplicates: true,
  });

  let invitationEmail: string | null = null;
  if (!oidcSubject) {
    const pending = await prisma.invitation.upsert({
      where: { cabinetId_email: { cabinetId: cabinet.id, email: inviteEmail } },
      create: {
        cabinetId: cabinet.id,
        email: inviteEmail,
        rolePreset: "OWNER",
        accessMode: "ALL_NON_RESTRICTED",
        permissions: [...permissions],
        invitedByUserId: user.id,
      },
      // Re-running re-opens an invitation a previous login accepted, which is
      // what a developer resetting their IdP user actually wants.
      update: { status: "PENDING", acceptedAt: null, permissions: [...permissions] },
      select: { email: true },
    });
    invitationEmail = pending.email;
  }

  return {
    cabinetId: cabinet.id,
    membershipId: membership.id,
    permissionCount: permissions.length,
    newGrants: grants.count,
    invitationEmail,
  };
}

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    throw new Error("dev-seed requires DATABASE_URL. Copy .env.example to .env first.");
  }

  const prisma = new PrismaClient();
  try {
    const result = await seedDevelopment(prisma, {
      inviteEmail: process.env.DEV_SEED_OWNER_EMAIL,
      oidcSubject: process.env.DEV_SEED_OIDC_SUBJECT,
    });

    // Ids and counts only. No secret, token, or credential is produced by this
    // script, and none is printed.
    console.log("dev-seed complete");
    console.log(`  cabinet    ${result.cabinetId}`);
    console.log(
      `  membership ${result.membershipId} (OWNER, ${result.permissionCount} permissions)`,
    );
    console.log(`  new grants ${result.newGrants}`);
    if (result.invitationEmail) {
      console.log(`  pending OWNER invitation for ${result.invitationEmail}`);
      console.log("  register that address in local Keycloak, then sign in to claim it");
    } else {
      console.log("  owner bound to DEV_SEED_OIDC_SUBJECT; no invitation needed");
    }
  } finally {
    await prisma.$disconnect();
  }
}

// Only when invoked as a script: importing this module (tests) must not seed.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
