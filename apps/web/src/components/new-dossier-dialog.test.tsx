// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";
import { ar, I18nProvider } from "@/lib/i18n";

vi.mock("@/lib/api/dossiers", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/dossiers")>("@/lib/api/dossiers");
  return { ...actual, createDossier: vi.fn() };
});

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
import { createDossier, type DossierSummary } from "@/lib/api/dossiers";
import { listParties } from "@/lib/api/parties";
import { can } from "@/lib/session";
import { NewDossierDialog } from "./new-dossier-dialog";

const mockedCreateDossier = vi.mocked(createDossier);
const mockedListClients = vi.mocked(listClients);
const mockedListParties = vi.mocked(listParties);
const mockedCan = vi.mocked(can);

const CLIENT_ID = "22222222-2222-4222-8222-222222222222";
const CLIENT_PARTY_ID = "88888888-8888-4888-8888-888888888888";
const OPPONENT_PARTY_ID = "99999999-9999-4999-8999-999999999999";

/**
 * The picker searches after a 250 ms debounce, and a test adds up to two
 * parties through it. The waits are widened so a loaded CI machine does not
 * turn the debounce into a flaky failure; nothing here sleeps on purpose.
 */
const SEARCH_WAIT = { timeout: 4000 };
vi.setConfig({ testTimeout: 20_000 });

const ALL_PERMISSIONS = ["client.view", "client.create", "party.view", "party.manage"];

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

function renderDialog(permissions: string[] = ALL_PERMISSIONS) {
  mockedCan.mockImplementation((permission) => permissions.includes(permission));
  const onCreated = vi.fn();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <NewDossierDialog open onOpenChange={() => {}} onCreated={onCreated} />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return { onCreated };
}

function pickerInput() {
  return screen.getByRole("combobox", { name: ar["dossier.new.picker.label"] });
}

/** Search, choose the matching result, then press the green «+». */
async function addParty(text: string, option: RegExp | string) {
  const input = pickerInput();
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: text } });
  fireEvent.click(await screen.findByRole("option", { name: option }, SEARCH_WAIT));
  fireEvent.click(screen.getByRole("button", { name: ar["dossier.new.picker.add"] }));
}

const createNew = (name: string) => ar["dossier.new.picker.createNew"].replace("{name}", name);

function fillTitle() {
  fireEvent.change(screen.getByLabelText(new RegExp(ar["dossier.field.title"])), {
    target: { value: "نزاع حول عقد تجاري" },
  });
}

function submit() {
  fireEvent.click(screen.getByRole("button", { name: ar["dossier.new.submit"] }));
}

function partyList() {
  return screen.getByRole("list", { name: ar["dossier.new.partiesSection"] });
}

beforeEach(() => {
  mockedCreateDossier.mockReset();
  mockedListClients.mockReset();
  mockedListParties.mockReset();
  mockedCan.mockReset();
  mockedListClients.mockResolvedValue(clientPage);
  mockedListParties.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 8 });
});

afterEach(() => {
  cleanup();
});

describe("layout and terminology", () => {
  it("gathers the client and the other side under one «الأطراف» panel beside «معلومات الملف»", () => {
    renderDialog();

    const parties = screen.getByText(ar["dossier.new.partiesSection"], { selector: "legend" });
    const info = screen.getByText(ar["dossier.new.infoSection"], { selector: "legend" });
    expect(ar["dossier.new.partiesSection"]).toBe("الأطراف");
    // First in the DOM, so the panel renders on the right in RTL.
    expect(parties.compareDocumentPosition(info) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(ar["dossier.new.parties.empty"])).toBeInTheDocument();
  });

  it("marks mandatory fields with a red star and «إلزامي» for screen readers", () => {
    renderDialog();

    const legend = screen.getByText(ar["dossier.new.partiesSection"], { selector: "legend" });
    expect(legend).toHaveTextContent("*");
    expect(legend).toHaveTextContent(ar["common.required"]);

    const title = screen.getByLabelText(new RegExp(ar["dossier.field.title"]));
    expect(title).toHaveAttribute("aria-required", "true");
    expect(screen.getByText(ar["dossier.field.title"], { selector: "label" })).toHaveTextContent(
      "*",
    );
  });

  it("explains that the member cannot open a file without party access", () => {
    renderDialog([]);

    expect(screen.getByText(ar["dossier.new.error.noPartyAccess"])).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: ar["dossier.new.picker.label"] })).toBeNull();
  });
});

describe("building the party list", () => {
  it("marks the first party الموكل and lets the lawyer move the mark", async () => {
    renderDialog();
    await addParty("ش", /شركة الأطلس/);
    await addParty("سعيد", createNew("سعيد"));

    const rows = within(partyList()).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    const clientRadio = screen.getByRole("radio", { name: /شركة الأطلس/ });
    const otherRadio = screen.getByRole("radio", { name: /سعيد/ });
    expect(clientRadio).toBeChecked();
    expect(otherRadio).not.toBeChecked();
    expect(rows[1]).toHaveTextContent(ar["dossier.new.badge.new"]);

    fireEvent.click(otherRadio);
    expect(otherRadio).toBeChecked();
    expect(clientRadio).not.toBeChecked();
  });

  it("never offers a party already added", async () => {
    renderDialog();
    await addParty("ش", /شركة الأطلس/);

    const input = pickerInput();
    fireEvent.change(input, { target: { value: "شر" } });
    await screen.findByRole("option", { name: createNew("شر") }, SEARCH_WAIT);
    expect(screen.queryByRole("option", { name: /شركة الأطلس/ })).toBeNull();
  });

  it("does not let a member without client.create mark a non-client as الموكل", async () => {
    renderDialog(["client.view", "party.view", "party.manage"]);
    await addParty("ش", /شركة الأطلس/);
    await addParty("سعيد", createNew("سعيد"));

    expect(screen.getByRole("radio", { name: /سعيد/ })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /شركة الأطلس/ })).toBeEnabled();
  });

  it("limits a member without party.manage to the client alone", async () => {
    renderDialog(["client.view", "client.create"]);
    await addParty("ش", /شركة الأطلس/);

    expect(pickerInput()).toBeDisabled();
    expect(screen.getByText(ar["dossier.new.picker.othersNotAllowed"])).toBeInTheDocument();
  });
});

describe("validation", () => {
  it("refuses to submit without any party and says so", async () => {
    renderDialog();
    fillTitle();
    submit();

    expect(await screen.findByText(ar["dossier.new.error.partiesRequired"])).toBeInTheDocument();
    expect(mockedCreateDossier).not.toHaveBeenCalled();
  });

  it("asks which party is الموكل once the client row was removed", async () => {
    renderDialog();
    await addParty("ش", /شركة الأطلس/);
    await addParty("سعيد", createNew("سعيد"));
    fireEvent.click(
      screen.getByRole("button", {
        name: ar["dossier.new.party.remove"].replace("{name}", "شركة الأطلس"),
      }),
    );
    fillTitle();
    submit();

    expect(await screen.findByText(ar["dossier.new.error.clientRequired"])).toBeInTheDocument();
    expect(mockedCreateDossier).not.toHaveBeenCalled();
  });
});

describe("submitting", () => {
  const created: DossierSummary = { id: "d1", internalReference: "2026/1" } as DossierSummary;

  it("sends the marked row as client and every other row as parties", async () => {
    mockedCreateDossier.mockResolvedValue(created);
    const { onCreated } = renderDialog();
    await addParty("ش", /شركة الأطلس/);
    await addParty("سعيد البناني", createNew("سعيد البناني"));
    fillTitle();
    submit();

    await waitFor(() => expect(mockedCreateDossier).toHaveBeenCalledTimes(1));
    expect(mockedCreateDossier.mock.calls[0][0]).toMatchObject({
      client: { clientId: CLIENT_ID, role: "PLAINTIFF" },
      parties: [{ party: { type: "PERSON", displayName: "سعيد البناني" }, role: "DEFENDANT" }],
      title: "نزاع حول عقد تجاري",
    });
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(created));
  });

  it("sends the existing client as a party when another row is marked الموكل", async () => {
    mockedCreateDossier.mockResolvedValue(created);
    renderDialog();
    await addParty("ش", /شركة الأطلس/);
    await addParty("سعيد", createNew("سعيد"));
    fireEvent.click(screen.getByRole("radio", { name: /سعيد/ }));
    fillTitle();
    submit();

    await waitFor(() => expect(mockedCreateDossier).toHaveBeenCalledTimes(1));
    expect(mockedCreateDossier.mock.calls[0][0]).toMatchObject({
      client: { party: { displayName: "سعيد" }, role: "DEFENDANT" },
      parties: [{ partyId: CLIENT_PARTY_ID, role: "PLAINTIFF" }],
    });
  });

  it("names the reference field when the cabinet already uses it", async () => {
    mockedCreateDossier.mockRejectedValue(
      new ApiError({ status: 409, code: "CONFLICT", detail: "" }),
    );
    renderDialog();
    await addParty("ش", /شركة الأطلس/);
    fillTitle();
    submit();

    expect(await screen.findByText(ar["dossier.error.referenceTaken"])).toBeInTheDocument();
  });

  it("says a chosen party is no longer reachable on RESOURCE_NOT_FOUND", async () => {
    mockedCreateDossier.mockRejectedValue(
      new ApiError({ status: 404, code: "RESOURCE_NOT_FOUND", detail: "" }),
    );
    renderDialog();
    await addParty("ش", /شركة الأطلس/);
    fillTitle();
    submit();

    expect(await screen.findByText(ar["dossier.new.error.partyNotFound"])).toBeInTheDocument();
  });

  it("puts PARTY_NOT_FOUND on the party row it names", async () => {
    mockedListParties.mockResolvedValue({
      items: [
        {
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
        },
      ],
      total: 1,
      page: 1,
      pageSize: 8,
    });
    mockedCreateDossier.mockRejectedValue(
      new ApiError({
        status: 422,
        code: "VALIDATION_FAILED",
        detail: "",
        fieldErrors: [
          {
            field: "parties.0.partyId",
            code: "PARTY_NOT_FOUND",
            messageKey: "dossier.error.partyNotFound",
          },
        ],
      }),
    );
    renderDialog();
    await addParty("ش", /شركة الأطلس/);
    await addParty("م", /محمد العلوي/);
    fillTitle();
    submit();

    const rows = within(partyList()).getAllByRole("listitem");
    await waitFor(() => expect(rows[1]).toHaveTextContent(ar["dossier.error.partyNotFound"]));
    expect(rows[0]).not.toHaveTextContent(ar["dossier.error.partyNotFound"]);
  });

  it("puts an archived client on the client row, not on the reference", async () => {
    mockedCreateDossier.mockRejectedValue(
      new ApiError({
        status: 409,
        code: "CONFLICT",
        detail: "",
        fieldErrors: [
          {
            field: "client.clientId",
            code: "CLIENT_ARCHIVED",
            messageKey: "dossier.error.clientArchived",
          },
        ],
      }),
    );
    renderDialog();
    await addParty("ش", /شركة الأطلس/);
    fillTitle();
    submit();

    const [row] = within(partyList()).getAllByRole("listitem");
    await waitFor(() => expect(row).toHaveTextContent(ar["dossier.error.clientArchived"]));
    expect(screen.queryByText(ar["dossier.error.referenceTaken"])).toBeNull();
  });
});
