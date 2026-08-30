// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { SessionIdentity } from "@dossier-calm/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { I18nProvider, ar } from "@/lib/i18n";
import { can, currentSubject } from "@/lib/session";
import { SessionGate } from "@/components/session-gate";
import { SESSION_QUERY_KEY, SessionProvider, useSession } from "@/hooks/use-session";

vi.mock("@/lib/api/session", () => ({
  fetchSession: vi.fn(),
  navigateToLogin: vi.fn(),
  logout: vi.fn(),
}));

import { fetchSession, navigateToLogin, logout } from "@/lib/api/session";

const mockedFetchSession = vi.mocked(fetchSession);
const mockedNavigateToLogin = vi.mocked(navigateToLogin);
const mockedLogout = vi.mocked(logout);

function identity(
  overrides: {
    status?: SessionIdentity["membership"]["status"];
    accessMode?: SessionIdentity["membership"]["accessMode"];
    permissions?: SessionIdentity["membership"]["permissions"];
    displayName?: string;
  } = {},
): SessionIdentity {
  return {
    user: {
      id: "11111111-1111-1111-1111-111111111111",
      displayName: overrides.displayName ?? "سعيد الوردي",
    },
    cabinet: { id: "22222222-2222-2222-2222-222222222222", name: "مكتب الفجر" },
    membership: {
      id: "33333333-3333-3333-3333-333333333333",
      status: overrides.status ?? "ACTIVE",
      rolePreset: "LAWYER",
      accessMode: overrides.accessMode ?? "ALL_NON_RESTRICTED",
      language: "ar",
      permissions: overrides.permissions ?? ["dossier.view"],
    },
  };
}

function LogoutButton() {
  const { logout } = useSession();
  return <button onClick={() => logout()}>logout-trigger</button>;
}

function PermissionProbe() {
  return <span data-testid="dossier-permission">{can("dossier.view") ? "allowed" : "denied"}</span>;
}

function renderApp(queryClient = new QueryClient()) {
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <SessionProvider>
          <SessionGate>
            <div data-testid="app">
              <LogoutButton />
              <PermissionProbe />
            </div>
          </SessionGate>
        </SessionProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
  return queryClient;
}

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
});

describe("session status", () => {
  it("shows a neutral loading state before the session query resolves, never the app shell", async () => {
    mockedFetchSession.mockReturnValue(new Promise(() => {})); // never resolves
    renderApp();

    expect(screen.getByRole("status")).toHaveTextContent(ar["auth.loading.title"]);
    expect(screen.queryByTestId("app")).not.toBeInTheDocument();
  });

  it("shows the Arabic login screen when there is no session", async () => {
    mockedFetchSession.mockResolvedValue(null);
    renderApp();

    expect(
      await screen.findByRole("heading", { name: ar["auth.login.title"] }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("app")).not.toBeInTheDocument();
  });

  it("navigates the full browser (not fetch) to the login endpoint", async () => {
    mockedFetchSession.mockResolvedValue(null);
    renderApp();

    const button = await screen.findByRole("button", { name: ar["auth.login.button"] });
    button.click();

    expect(mockedNavigateToLogin).toHaveBeenCalledTimes(1);
  });

  it("renders the app shell for an authenticated, active membership", async () => {
    mockedFetchSession.mockResolvedValue(identity({ permissions: ["dossier.view", "party.view"] }));
    renderApp();

    expect(await screen.findByTestId("app")).toBeInTheDocument();
    expect(screen.getByTestId("dossier-permission")).toHaveTextContent("allowed");
    expect(can("dossier.view")).toBe(true);
    expect(can("finance.manage")).toBe(false);
  });

  it("builds the permission set from the server response, not a hardcoded subject", async () => {
    mockedFetchSession.mockResolvedValue(identity({ permissions: ["finance.manage"] }));
    renderApp();
    await screen.findByTestId("app");

    expect(can("finance.manage")).toBe(true);
    expect(can("dossier.view")).toBe(false);
    expect(currentSubject.accessMode).toBe("ALL_NON_RESTRICTED");
  });

  it("reflects accessMode NONE from the server without fabricating access", async () => {
    mockedFetchSession.mockResolvedValue(
      identity({ accessMode: "NONE", permissions: ["dossier.view"] }),
    );
    renderApp();
    await screen.findByTestId("app");

    expect(currentSubject.accessMode).toBe("NONE");
    // A functional permission can still be granted independent of dossier access mode.
    expect(can("dossier.view")).toBe(true);
  });

  it("shows a suspended screen for a non-ACTIVE membership and grants no permissions", async () => {
    mockedFetchSession.mockResolvedValue(
      identity({ status: "SUSPENDED", permissions: ["dossier.view"] }),
    );
    renderApp();

    expect(await screen.findByText(ar["auth.suspended.title"])).toBeInTheDocument();
    expect(screen.queryByTestId("app")).not.toBeInTheDocument();
    expect(can("dossier.view")).toBe(false);
  });
});

describe("logout", () => {
  it("clears the query cache and returns to the anonymous state", async () => {
    mockedFetchSession.mockResolvedValue(identity());
    mockedLogout.mockResolvedValue(undefined);
    const queryClient = renderApp();
    await screen.findByTestId("app");

    screen.getByText("logout-trigger").click();

    await waitFor(() => expect(mockedLogout).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(queryClient.getQueryData(SESSION_QUERY_KEY)).toBeNull());
    expect(
      await screen.findByRole("heading", { name: ar["auth.login.title"] }),
    ).toBeInTheDocument();
  });
});

describe("401 session expiration", () => {
  it("clears session state and falls back to anonymous when any API call gets a 401", async () => {
    mockedFetchSession.mockResolvedValue(identity());
    const queryClient = renderApp();
    await screen.findByTestId("app");
    expect(queryClient.getQueryData(SESSION_QUERY_KEY)).not.toBeNull();

    const problem = {
      type: "https://dossier-calm.invalid/problems/authentication-required",
      title: "Authentication required",
      status: 401,
      code: "AUTHENTICATION_REQUIRED",
      detail: "Session expired.",
      requestId: "req-1",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(problem), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    await expect(apiClient.get("/parties")).rejects.toBeInstanceOf(ApiError);

    await waitFor(() => expect(queryClient.getQueryData(SESSION_QUERY_KEY)).toBeNull());
    expect(
      await screen.findByRole("heading", { name: ar["auth.login.title"] }),
    ).toBeInTheDocument();

    vi.unstubAllGlobals();
  });
});

describe("auth_error handling", () => {
  it("maps a known auth_error to its Arabic message and never renders the raw value", async () => {
    window.history.replaceState(null, "", "/?auth_error=EXPIRED");
    mockedFetchSession.mockResolvedValue(null);
    renderApp();

    expect(await screen.findByRole("alert")).toHaveTextContent(ar["auth.error.loginFailed"]);
    expect(document.body.textContent).not.toContain("EXPIRED");
  });

  it("maps an unrecognized auth_error to the generic unknown message, not the raw value", async () => {
    window.history.replaceState(null, "", "/?auth_error=totally-made-up-value");
    mockedFetchSession.mockResolvedValue(null);
    renderApp();

    expect(await screen.findByRole("alert")).toHaveTextContent(ar["auth.error.unknown"]);
    expect(document.body.textContent).not.toContain("totally-made-up-value");
  });

  it("shows no alert when auth_error is absent", async () => {
    mockedFetchSession.mockResolvedValue(null);
    renderApp();

    await screen.findByRole("heading", { name: ar["auth.login.title"] });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("protected route behavior", () => {
  it("never renders protected app content while anonymous", async () => {
    mockedFetchSession.mockResolvedValue(null);
    renderApp();

    await screen.findByRole("heading", { name: ar["auth.login.title"] });
    expect(screen.queryByTestId("app")).not.toBeInTheDocument();
  });
});
