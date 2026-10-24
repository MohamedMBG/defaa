// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";
import { ar, I18nProvider } from "@/lib/i18n";

vi.mock("@/lib/api/team", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/team")>("@/lib/api/team");
  return {
    ...actual,
    listMemberships: vi.fn(),
    updateMembership: vi.fn(),
    listInvitations: vi.fn(),
    createInvitation: vi.fn(),
    revokeInvitation: vi.fn(),
    listCustomRoles: vi.fn(),
  };
});

const SELF_MEMBERSHIP_ID = "11111111-1111-1111-8111-111111111111";

// `AppLayout` and the page both read `useSession()`. The identity matters here:
// the panel hides its controls for the caller's OWN membership, so the stub
// carries a membership id rather than null.
vi.mock("@/hooks/use-session", () => ({
  useSession: () => ({
    status: "authenticated",
    identity: {
      user: { id: "99999999-9999-9999-8999-999999999999", displayName: "أنا" },
      cabinet: { id: "88888888-8888-8888-8888-888888888888", name: "مكتب" },
      membership: {
        id: SELF_MEMBERSHIP_ID,
        status: "ACTIVE",
        rolePreset: "OWNER",
        accessMode: "ALL_NON_RESTRICTED",
        language: "ar",
        permissions: [],
      },
    },
    logout: vi.fn(),
    isLoggingOut: false,
  }),
}));

vi.mock("@/lib/session", async () => {
  const actual = await vi.importActual<typeof import("@/lib/session")>("@/lib/session");
  return { ...actual, can: vi.fn() };
});

import {
  listCustomRoles,
  listMemberships,
  updateMembership,
  listInvitations,
  createInvitation,
  revokeInvitation,
  type MembershipSummary,
  type InvitationSummary,
} from "@/lib/api/team";
import { can } from "@/lib/session";
import { TeamPage } from "./equipe";

const mockedList = vi.mocked(listMemberships);
const mockedUpdate = vi.mocked(updateMembership);
const mockedListInvitations = vi.mocked(listInvitations);
const mockedCreateInvitation = vi.mocked(createInvitation);
const mockedRevokeInvitation = vi.mocked(revokeInvitation);
const mockedCan = vi.mocked(can);
const mockedListCustomRoles = vi.mocked(listCustomRoles);

const OTHER_MEMBERSHIP_ID = "22222222-2222-2222-8222-222222222222";

/** A mandatory field's accessible name ends with the screen-reader «إلزامي». */
const requiredName = (label: string) => `${label} (${ar["common.required"]})`;

function member(overrides: Partial<MembershipSummary> = {}): MembershipSummary {
  return {
    id: OTHER_MEMBERSHIP_ID,
    userId: "33333333-3333-3333-8333-333333333333",
    displayName: "سلمى المرابط",
    status: "ACTIVE",
    rolePreset: "LEGAL_ASSISTANT",
    accessMode: "ASSIGNED_ONLY",
    language: "ar",
    customRoleId: null,
    permissions: ["dossier.view", "client.view"],
    ...overrides,
  };
}

function buildRouter() {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const teamRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/equipe",
    component: TeamPage,
  });
  const routeTree = rootRoute.addChildren([teamRoute]);
  return createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ["/equipe"] }),
  });
}

/** Grants exactly the permissions named, denying every other one. */
function renderPage(permissions: string[] = ["team.view"]) {
  mockedCan.mockImplementation((permission) => permissions.includes(permission));

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <RouterProvider router={buildRouter()} />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return { queryClient };
}

async function openPanelFor(name: string) {
  fireEvent.click(await screen.findByText(name));
}

beforeEach(() => {
  // Radix Select and TanStack Router use these browser APIs; jsdom deliberately
  // leaves them unimplemented.
  Object.defineProperty(window, "scrollTo", { value: vi.fn(), writable: true });
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    value: vi.fn(),
    writable: true,
  });
  mockedList.mockReset();
  mockedUpdate.mockReset();
  mockedListInvitations.mockReset();
  mockedCreateInvitation.mockReset();
  mockedRevokeInvitation.mockReset();
  mockedListCustomRoles.mockReset();
  mockedListCustomRoles.mockResolvedValue([]);
  mockedCan.mockReset();
  // Default to empty invitations list
  mockedListInvitations.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
});

describe("authorization gate", () => {
  it("shows an unauthorized message and never fetches without team.view", async () => {
    renderPage([]);
    expect(await screen.findByText(ar["assistants.unauthorized"])).toBeInTheDocument();
    expect(mockedList).not.toHaveBeenCalled();
  });
});

describe("loading state", () => {
  it("shows skeleton rows before the first response resolves", async () => {
    mockedList.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(await screen.findAllByTestId("member-row-skeleton")).toHaveLength(4);
  });
});

describe("successful response", () => {
  it("renders live membership fields and no fabricated dossier count", async () => {
    mockedList.mockResolvedValue([member()]);
    renderPage();

    expect(await screen.findByText("سلمى المرابط")).toBeInTheDocument();
    expect(screen.getByText(ar["team.role.LEGAL_ASSISTANT"])).toBeInTheDocument();
    expect(screen.getByText(ar["team.status.ACTIVE"])).toBeInTheDocument();
    expect(screen.getByText(ar["team.access.ASSIGNED_ONLY"])).toBeInTheDocument();
    // The permission count comes from the returned grants, and the mock page's
    // invented per-member dossier count is gone — the endpoint returns no such
    // number, so the table carries exactly the five columns it can fill.
    expect(screen.getByText("2 صلاحية")).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual([
      ar["assistants.col.name"],
      ar["assistants.col.role"],
      ar["assistants.col.status"],
      ar["assistants.col.access"],
      ar["assistants.col.permissions"],
    ]);
  });

  it("shows the empty state when the cabinet has no other members", async () => {
    mockedList.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText(ar["assistants.empty"])).toBeInTheDocument();
  });
});

describe("error state", () => {
  it("renders a retry action and refetches", async () => {
    mockedList.mockRejectedValue(new ApiError({ status: 500, code: "INTERNAL", detail: "boom" }));
    renderPage();

    expect(await screen.findByText(ar["assistants.error.load"])).toBeInTheDocument();

    mockedList.mockResolvedValue([member()]);
    fireEvent.click(screen.getByRole("button", { name: ar["assistants.retry"] }));
    expect(await screen.findByText("سلمى المرابط")).toBeInTheDocument();
  });

  it("reports an authorization denial with its own message", async () => {
    mockedList.mockRejectedValue(
      new ApiError({ status: 403, code: "AUTHORIZATION_DENIED", detail: "no" }),
    );
    renderPage();
    expect(await screen.findByText(ar["api.error.authorizationDenied"])).toBeInTheDocument();
  });
});

describe("membership panel", () => {
  it("offers no editing controls without the administering permissions", async () => {
    mockedList.mockResolvedValue([member()]);
    renderPage(["team.view"]);
    await openPanelFor("سلمى المرابط");

    expect(await screen.findByText(ar["assistants.panel.readOnly"])).toBeInTheDocument();
    expect(
      screen.queryByRole("combobox", { name: ar["assistants.panel.role"] }),
    ).not.toBeInTheDocument();
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  it("refuses to offer controls for the caller's own membership", async () => {
    mockedList.mockResolvedValue([member({ id: SELF_MEMBERSHIP_ID, displayName: "أنا نفسي" })]);
    renderPage(["team.view", "team.manage_roles", "team.manage_access"]);
    await openPanelFor("أنا نفسي");

    expect(await screen.findByText(ar["assistants.panel.self"])).toBeInTheDocument();
    expect(
      screen.queryByRole("combobox", { name: ar["assistants.panel.role"] }),
    ).not.toBeInTheDocument();
  });

  it("sends an access-mode change and replaces the row from the response", async () => {
    mockedList.mockResolvedValue([member()]);
    mockedUpdate.mockResolvedValue(member({ accessMode: "ALL_NON_RESTRICTED" }));
    renderPage(["team.view", "team.manage_roles", "team.manage_access"]);
    await openPanelFor("سلمى المرابط");

    fireEvent.click(await screen.findByLabelText(ar["team.access.ALL_NON_RESTRICTED"]));

    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith(OTHER_MEMBERSHIP_ID, {
        accessMode: "ALL_NON_RESTRICTED",
      }),
    );
    expect(await screen.findAllByText(ar["team.access.ALL_NON_RESTRICTED"])).not.toHaveLength(0);
  });

  it("shows the member's real grants rather than a role preset's defaults", async () => {
    mockedList.mockResolvedValue([member({ rolePreset: "OWNER", permissions: ["dossier.view"] })]);
    renderPage();
    await openPanelFor("سلمى المرابط");

    expect(await screen.findByText(ar["permission.dossier.view"])).toBeInTheDocument();
    expect(screen.queryByText(ar["permission.cabinet.manage"])).not.toBeInTheDocument();
  });

  it("saves a reviewed, custom permission set", async () => {
    mockedList.mockResolvedValue([member()]);
    mockedUpdate.mockResolvedValue(member({ permissions: ["dossier.view", "task.view"] }));
    renderPage(["team.view", "team.manage_roles", "dossier.view", "client.view", "task.view"]);
    await openPanelFor("سلمى المرابط");

    fireEvent.click(await screen.findByLabelText(ar["permission.client.view"]));
    fireEvent.click(await screen.findByLabelText(ar["permission.task.view"]));
    fireEvent.click(screen.getByRole("button", { name: ar["assistants.panel.savePermissions"] }));

    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith(OTHER_MEMBERSHIP_ID, {
        permissions: ["dossier.view", "task.view"],
      }),
    );
  });
});

describe("invitations", () => {
  it("hides add button without team.invite permission", async () => {
    mockedList.mockResolvedValue([]);
    renderPage(["team.view"]);

    expect(
      screen.queryByRole("button", { name: ar["assistants.add.button"] }),
    ).not.toBeInTheDocument();
  });

  it("shows add button with team.invite permission", async () => {
    mockedList.mockResolvedValue([]);
    renderPage(["team.view", "team.invite"]);

    expect(
      await screen.findByRole("button", { name: ar["assistants.add.button"] }),
    ).toBeInTheDocument();
  });

  it("renders pending invitations with revoke button", async () => {
    mockedList.mockResolvedValue([]);
    mockedListInvitations.mockResolvedValue([
      {
        id: "44444444-4444-4444-8444-444444444444",
        email: "new@example.com",
        rolePreset: "LAWYER",
        status: "PENDING",
      },
    ]);
    renderPage(["team.view", "team.invite"]);

    expect(await screen.findByText("new@example.com")).toBeInTheDocument();
    expect(screen.getByText(ar["team.role.LAWYER"])).toBeInTheDocument();
    expect(screen.getByText(ar["team.status.INVITED"])).toBeInTheDocument();
  });

  it("allows creating an invitation", async () => {
    mockedList.mockResolvedValue([]);
    mockedCreateInvitation.mockResolvedValue({
      id: "55555555-5555-5555-8555-555555555555",
      email: "lawyer@example.com",
      rolePreset: "LAWYER",
      status: "PENDING",
    });
    renderPage(["team.view", "team.invite"]);

    fireEvent.click(await screen.findByRole("button", { name: ar["assistants.add.button"] }));
    const input = await screen.findByPlaceholderText("user@example.com");
    fireEvent.change(input, { target: { value: "lawyer@example.com" } });

    const roleSelect = screen.getByRole("combobox", {
      name: requiredName(ar["assistants.add.role"]),
    });
    fireEvent.click(roleSelect);
    fireEvent.click((await screen.findAllByText(ar["team.role.LAWYER"])).at(-1)!);

    fireEvent.click(screen.getByRole("button", { name: ar["assistants.add.submit"] }));

    await waitFor(() =>
      expect(mockedCreateInvitation).toHaveBeenCalledWith({
        email: "lawyer@example.com",
        rolePreset: "LAWYER",
        accessMode: "ASSIGNED_ONLY",
        language: "ar",
      }),
    );
  });
});
