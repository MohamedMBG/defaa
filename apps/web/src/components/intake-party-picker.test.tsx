// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ar, I18nProvider } from "@/lib/i18n";

vi.mock("@/lib/api/clients", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/clients")>("@/lib/api/clients");
  return { ...actual, listClients: vi.fn() };
});

vi.mock("@/lib/api/parties", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/parties")>("@/lib/api/parties");
  return { ...actual, listParties: vi.fn() };
});

vi.mock("@/lib/session", async () => {
  const actual = await vi.importActual<typeof import("@/lib/session")>("@/lib/session");
  return { ...actual, can: vi.fn() };
});

import { listClients, type ClientPage } from "@/lib/api/clients";
import { listParties, type PartyPage, type PartySummary } from "@/lib/api/parties";
import { can } from "@/lib/session";
import { IntakePartyPicker } from "./intake-party-picker";

const mockedListClients = vi.mocked(listClients);
const mockedListParties = vi.mocked(listParties);
const mockedCan = vi.mocked(can);

/** Results arrive after a 250 ms debounce; widened so a loaded machine is not flaky. */
const SEARCH_WAIT = { timeout: 4000 };
vi.setConfig({ testTimeout: 20_000 });

const CLIENT_ID = "22222222-2222-4222-8222-222222222222";
const CLIENT_PARTY_ID = "88888888-8888-4888-8888-888888888888";
const OPPONENT_PARTY_ID = "99999999-9999-4999-8999-999999999999";

function party(overrides: Partial<PartySummary>): PartySummary {
  return {
    id: OPPONENT_PARTY_ID,
    type: "PERSON",
    displayName: "محمد العلوي",
    nationalId: null,
    registrationNumber: null,
    iceNumber: null,
    legalRepresentative: null,
    phone: null,
    email: null,
    addressLine: null,
    city: null,
    notes: null,
    ...overrides,
  };
}

const clientPage: ClientPage = {
  items: [
    {
      id: CLIENT_ID,
      partyId: CLIENT_PARTY_ID,
      reference: "M/2026/001",
      status: "ACTIVE",
      clientSince: null,
      notes: null,
      archivedAt: null,
      displayName: "شركة الأطلس",
      partyType: "COMPANY",
    },
  ],
  total: 1,
  page: 1,
  pageSize: 8,
};

// The client also comes back from the party register: it must be offered once.
const partyPage: PartyPage = {
  items: [party({ id: CLIENT_PARTY_ID, type: "COMPANY", displayName: "شركة الأطلس" }), party({})],
  total: 2,
  page: 1,
  pageSize: 8,
};

function renderPicker({
  permissions = ["client.view", "party.view", "party.manage"],
  excluded = [] as string[],
} = {}) {
  mockedCan.mockImplementation((permission) => permissions.includes(permission));
  const onAdd = vi.fn();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <IntakePartyPicker enabled excludedPartyIds={new Set(excluded)} onAdd={onAdd} />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return { onAdd };
}

function search(text: string) {
  const input = screen.getByRole("combobox", { name: ar["dossier.new.picker.label"] });
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: text } });
  return input;
}

beforeEach(() => {
  mockedListClients.mockReset();
  mockedListParties.mockReset();
  mockedCan.mockReset();
  mockedListClients.mockResolvedValue(clientPage);
  mockedListParties.mockResolvedValue(partyPage);
});

afterEach(() => {
  cleanup();
});

describe("searching", () => {
  it("merges clients and parties, offering each person once with a «موكل» badge", async () => {
    renderPicker();
    search("ش");

    const clientOption = await screen.findByRole("option", { name: /شركة الأطلس/ }, SEARCH_WAIT);
    expect(clientOption).toHaveTextContent(ar["dossier.new.badge.client"]);
    expect(
      await screen.findByRole("option", { name: /محمد العلوي/ }, SEARCH_WAIT),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("option", { name: /شركة الأطلس/ })).toHaveLength(1);
  });

  it("does not offer a party already on the list", async () => {
    renderPicker({ excluded: [OPPONENT_PARTY_ID] });
    search("م");

    await screen.findByRole("option", { name: /شركة الأطلس/ }, SEARCH_WAIT);
    expect(screen.queryByRole("option", { name: /محمد العلوي/ })).not.toBeInTheDocument();
  });

  it("offers a new name only to a member with party.manage", async () => {
    renderPicker({ permissions: ["client.view", "party.view"] });
    search("سعيد");

    await screen.findByRole("option", { name: /شركة الأطلس/ }, SEARCH_WAIT);
    expect(screen.queryByRole("option", { name: /سعيد/ })).not.toBeInTheDocument();
  });

  it("queries no register the member may not see", async () => {
    renderPicker({ permissions: ["party.manage"] });
    search("سعيد");

    expect(
      await screen.findByRole("option", {
        name: ar["dossier.new.picker.createNew"].replace("{name}", "سعيد"),
      }),
    ).toBeInTheDocument();
    expect(mockedListClients).not.toHaveBeenCalled();
    expect(mockedListParties).not.toHaveBeenCalled();
  });
});

describe("the green «+»", () => {
  it("appears only once a result is chosen, and adds it on click", async () => {
    const { onAdd } = renderPicker();
    search("ش");

    expect(screen.queryByRole("button", { name: ar["dossier.new.picker.add"] })).toBeNull();
    fireEvent.click(await screen.findByRole("option", { name: /شركة الأطلس/ }, SEARCH_WAIT));

    const add = screen.getByRole("button", { name: ar["dossier.new.picker.add"] });
    expect(screen.getByTestId("intake-pending-choice")).toHaveTextContent("شركة الأطلس");
    expect(onAdd).not.toHaveBeenCalled();

    fireEvent.click(add);

    expect(onAdd).toHaveBeenCalledWith({
      partyId: CLIENT_PARTY_ID,
      clientId: CLIENT_ID,
      displayName: "شركة الأطلس",
      type: "COMPANY",
    });
    // Back to an empty search box, ready for the next name.
    expect(screen.getByRole("combobox", { name: ar["dossier.new.picker.label"] })).toHaveValue("");
    expect(screen.queryByRole("button", { name: ar["dossier.new.picker.add"] })).toBeNull();
  });

  it("adds a typed name as a new person by default", async () => {
    const { onAdd } = renderPicker();
    search("سعيد البناني");

    fireEvent.click(
      await screen.findByRole("option", {
        name: ar["dossier.new.picker.createNew"].replace("{name}", "سعيد البناني"),
      }),
    );
    expect(screen.getByRole("combobox", { name: ar["dossier.new.picker.newType"] })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: ar["dossier.new.picker.add"] }));

    expect(onAdd).toHaveBeenCalledWith({ displayName: "سعيد البناني", type: "PERSON" });
  });

  it("is reachable from the keyboard: arrows and Enter choose, focus lands on «+»", async () => {
    const { onAdd } = renderPicker();
    const input = search("م");
    await screen.findByRole("option", { name: /محمد العلوي/ }, SEARCH_WAIT);

    // The first option is active; one step down reaches the second result.
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).toHaveAttribute(
      "aria-activedescendant",
      screen.getByRole("option", { name: /محمد العلوي/ }).id,
    );
    fireEvent.keyDown(input, { key: "Enter" });

    const add = screen.getByRole("button", { name: ar["dossier.new.picker.add"] });
    expect(add).toHaveFocus();
    fireEvent.click(add);
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({ partyId: OPPONENT_PARTY_ID, displayName: "محمد العلوي" }),
    );
  });

  it("can be cancelled without adding anything", async () => {
    const { onAdd } = renderPicker();
    search("ش");
    fireEvent.click(await screen.findByRole("option", { name: /شركة الأطلس/ }, SEARCH_WAIT));

    fireEvent.click(screen.getByRole("button", { name: ar["dossier.new.picker.cancel"] }));

    expect(screen.queryByRole("button", { name: ar["dossier.new.picker.add"] })).toBeNull();
    expect(onAdd).not.toHaveBeenCalled();
  });
});
