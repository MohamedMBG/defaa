// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ar, I18nProvider } from "@/lib/i18n";

vi.mock("@/lib/api/dossiers", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/dossiers")>("@/lib/api/dossiers");
  return {
    ...actual,
    listDossierAssignments: vi.fn(),
    assignDossierMember: vi.fn(),
    unassignDossierMember: vi.fn(),
  };
});

vi.mock("@/lib/api/team", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/team")>("@/lib/api/team");
  return { ...actual, listMemberships: vi.fn() };
});

vi.mock("@/lib/session", async () => {
  const actual = await vi.importActual<typeof import("@/lib/session")>("@/lib/session");
  return { ...actual, can: vi.fn() };
});

import { listDossierAssignments, type DossierAssignment } from "@/lib/api/dossiers";
import { listMemberships, type MembershipSummary } from "@/lib/api/team";
import { can } from "@/lib/session";
import { DossierAssignmentsPanel } from "./dossier-assignments-panel";

const mockedListDossierAssignments = vi.mocked(listDossierAssignments);
const mockedListMemberships = vi.mocked(listMemberships);
const mockedCan = vi.mocked(can);

const DOSSIER_ID = "77777777-7777-7777-8777-777777777777";
const MEMBER_1_ID = "11111111-1111-1111-8111-111111111111";
const MEMBER_2_ID = "22222222-2222-2222-8222-222222222222";

function member(overrides: Partial<MembershipSummary> = {}): MembershipSummary {
  return {
    id: MEMBER_1_ID,
    userId: "33333333-3333-3333-8333-333333333333",
    displayName: "أستاذ محمد أمين",
    status: "ACTIVE",
    rolePreset: "LAWYER",
    accessMode: "ALL_NON_RESTRICTED",
    language: "ar",
    customRoleId: null,
    permissions: [],
    ...overrides,
  };
}

function assignment(overrides: Partial<DossierAssignment> = {}): DossierAssignment {
  return {
    id: "aaaaaaaa-aaaa-aaaa-8aaa-aaaaaaaaaaaa",
    dossierId: DOSSIER_ID,
    membershipId: MEMBER_1_ID,
    createdAt: new Date("2026-08-15T10:00:00Z"),
    ...overrides,
  };
}

function renderPanel(canAssign = false) {
  mockedCan.mockImplementation((perm) => (perm === "dossier.assign" ? canAssign : false));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <DossierAssignmentsPanel dossierId={DOSSIER_ID} />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockedListDossierAssignments.mockReset();
  mockedListMemberships.mockReset();
  mockedCan.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("DossierAssignmentsPanel", () => {
  it("renders empty state when no members are assigned", async () => {
    mockedListDossierAssignments.mockResolvedValue([]);
    mockedListMemberships.mockResolvedValue([member()]);

    renderPanel(false);

    expect(await screen.findByText(ar["dossier.responsible.empty"])).toBeInTheDocument();
  });

  it("renders assigned member name and role preset", async () => {
    mockedListDossierAssignments.mockResolvedValue([assignment()]);
    mockedListMemberships.mockResolvedValue([member()]);

    renderPanel(false);

    expect(await screen.findByText("أستاذ محمد أمين")).toBeInTheDocument();
    expect(screen.getByText(ar["team.role.LAWYER"])).toBeInTheDocument();
  });

  it("shows assign button when caller has dossier.assign and unassigned members exist", async () => {
    mockedListDossierAssignments.mockResolvedValue([]);
    mockedListMemberships.mockResolvedValue([member()]);

    renderPanel(true);

    const assignBtn = await screen.findByRole("button", {
      name: ar["dossier.responsible.assign"],
    });
    expect(assignBtn).toBeInTheDocument();
  });

  it("hides assign button when caller lacks dossier.assign", async () => {
    mockedListDossierAssignments.mockResolvedValue([]);
    mockedListMemberships.mockResolvedValue([member()]);

    renderPanel(false);

    await screen.findByText(ar["dossier.responsible.empty"]);
    expect(
      screen.queryByRole("button", { name: ar["dossier.responsible.assign"] }),
    ).not.toBeInTheDocument();
  });

  it("shows unassign action when caller has dossier.assign", async () => {
    mockedListDossierAssignments.mockResolvedValue([assignment()]);
    mockedListMemberships.mockResolvedValue([member()]);

    renderPanel(true);

    expect(
      await screen.findByRole("button", { name: ar["dossier.responsible.unassign"] }),
    ).toBeInTheDocument();
  });
});
