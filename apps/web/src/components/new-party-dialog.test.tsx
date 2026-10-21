// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";
import { ar, I18nProvider } from "@/lib/i18n";

// Radix measures the checkbox; jsdom ships no ResizeObserver.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

vi.mock("@/lib/api/parties", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/parties")>("@/lib/api/parties");
  return { ...actual, createParty: vi.fn() };
});

vi.mock("@/lib/api/clients", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/clients")>("@/lib/api/clients");
  return { ...actual, createClient: vi.fn() };
});

vi.mock("@/lib/session", async () => {
  const actual = await vi.importActual<typeof import("@/lib/session")>("@/lib/session");
  return { ...actual, can: vi.fn() };
});

import { createClient, type ClientSummary } from "@/lib/api/clients";
import { createParty, type PartySummary } from "@/lib/api/parties";
import { can } from "@/lib/session";
import { NewPartyDialog } from "./new-party-dialog";

const mockedCreateParty = vi.mocked(createParty);
const mockedCreateClient = vi.mocked(createClient);
const mockedCan = vi.mocked(can);

const PARTY_ID = "44444444-4444-4444-4444-444444444444";
const CLIENT_ID = "66666666-6666-6666-6666-666666666666";

const createdParty: PartySummary = {
  id: PARTY_ID,
  type: "PERSON",
  displayName: "سعيد البقالي",
  nationalId: null,
  registrationNumber: null,
  iceNumber: null,
  legalRepresentative: null,
  phone: null,
  email: null,
  addressLine: null,
  city: null,
  notes: null,
};

const createdClient: ClientSummary = {
  id: CLIENT_ID,
  partyId: PARTY_ID,
  reference: "C-7",
  status: "ACTIVE",
  clientSince: null,
  notes: null,
  archivedAt: null,
  displayName: "سعيد البقالي",
  partyType: "PERSON",
};

function grant(...permissions: string[]) {
  mockedCan.mockImplementation((permission) => permissions.includes(permission));
}

function renderDialog(props: { defaultClient?: boolean } = {}) {
  const onOpenChange = vi.fn();
  const onCreated = vi.fn();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <NewPartyDialog open onOpenChange={onOpenChange} onCreated={onCreated} {...props} />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return { onOpenChange, onCreated };
}

function typeName(value: string) {
  fireEvent.change(screen.getByLabelText(new RegExp(ar["party.field.displayName"]!)), {
    target: { value },
  });
}

function save() {
  fireEvent.click(screen.getByRole("button", { name: ar["common.save"] }));
}

const isClientBox = () => screen.getByRole("checkbox", { name: ar["directory.dialog.isClient"] });

beforeEach(() => {
  mockedCreateParty.mockReset();
  mockedCreateClient.mockReset();
  mockedCan.mockReset();
});

afterEach(() => cleanup());

describe("the «موكل لدى المكتب» checkbox", () => {
  it("is offered only with client.create", () => {
    grant("party.manage");
    renderDialog({ defaultClient: true });
    expect(
      screen.queryByRole("checkbox", { name: ar["directory.dialog.isClient"] }),
    ).not.toBeInTheDocument();
    // Without the permission the relationship panel never shows, whatever the entry point.
    expect(screen.queryByLabelText(ar["client.field.reference"]!)).not.toBeInTheDocument();
  });

  it("starts clear and reveals the relationship fields when ticked", () => {
    grant("party.manage", "client.create");
    renderDialog();

    expect(isClientBox()).not.toBeChecked();
    expect(screen.queryByLabelText(ar["client.field.reference"]!)).not.toBeInTheDocument();

    fireEvent.click(isClientBox());

    expect(isClientBox()).toBeChecked();
    expect(screen.getByLabelText(ar["client.field.reference"]!)).toBeInTheDocument();
    expect(screen.getByLabelText(ar["client.field.since"]!)).toBeInTheDocument();
    expect(screen.getByLabelText(ar["client.field.notes"]!)).toBeInTheDocument();
    expect(screen.getByText(ar["client.new.panel.identity"]!)).toBeInTheDocument();
    expect(screen.getByText(ar["client.new.panel.relationship"]!)).toBeInTheDocument();
  });

  it("starts ticked from a «new client» entry point", () => {
    grant("party.manage", "client.create");
    renderDialog({ defaultClient: true });
    expect(isClientBox()).toBeChecked();
    expect(screen.getByLabelText(ar["client.field.reference"]!)).toBeInTheDocument();
  });

  it("marks the name as required with the red asterisk", () => {
    grant("party.manage", "client.create");
    renderDialog();
    expect(screen.getByLabelText(new RegExp(ar["party.field.displayName"]!))).toHaveAttribute(
      "aria-required",
      "true",
    );
  });
});

describe("saving", () => {
  it("records only the identity when the box is clear", async () => {
    grant("party.manage", "client.create");
    mockedCreateParty.mockResolvedValue(createdParty);
    const { onOpenChange, onCreated } = renderDialog();

    typeName("سعيد البقالي");
    save();

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(mockedCreateParty).toHaveBeenCalledWith(
      expect.objectContaining({ type: "PERSON", displayName: "سعيد البقالي" }),
    );
    expect(mockedCreateClient).not.toHaveBeenCalled();
    expect(onCreated).toHaveBeenCalledWith(createdParty);
  });

  it("records the identity, then the client pointing at it, when ticked", async () => {
    grant("party.manage", "client.create");
    mockedCreateParty.mockResolvedValue(createdParty);
    mockedCreateClient.mockResolvedValue(createdClient);
    const { onOpenChange } = renderDialog({ defaultClient: true });

    typeName("سعيد البقالي");
    fireEvent.change(screen.getByLabelText(ar["client.field.reference"]!), {
      target: { value: "C-7" },
    });
    save();

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(mockedCreateParty).toHaveBeenCalledTimes(1);
    expect(mockedCreateClient).toHaveBeenCalledWith(
      expect.objectContaining({ partyId: PARTY_ID, reference: "C-7", status: "ACTIVE" }),
    );
    expect(mockedCreateParty.mock.invocationCallOrder[0]).toBeLessThan(
      mockedCreateClient.mock.invocationCallOrder[0]!,
    );
  });

  it("writes nothing when the name is blank", async () => {
    grant("party.manage", "client.create");
    renderDialog({ defaultClient: true });

    save();

    expect(await screen.findAllByText(ar["api.error.validation"]!)).not.toHaveLength(0);
    expect(mockedCreateParty).not.toHaveBeenCalled();
    expect(mockedCreateClient).not.toHaveBeenCalled();
  });

  it("says the identity was saved when the client write fails, and retries the client only", async () => {
    grant("party.manage", "client.create");
    mockedCreateParty.mockResolvedValue(createdParty);
    mockedCreateClient.mockRejectedValueOnce(
      new ApiError({
        status: 409,
        code: "CONFLICT",
        detail: "taken",
        fieldErrors: [{ field: "reference", code: "TAKEN" }],
      } as ConstructorParameters<typeof ApiError>[0]),
    );
    const { onOpenChange } = renderDialog({ defaultClient: true });

    typeName("سعيد البقالي");
    fireEvent.change(screen.getByLabelText(ar["client.field.reference"]!), {
      target: { value: "C-1" },
    });
    save();

    expect(await screen.findByText(ar["directory.dialog.clientFailed"]!)).toBeInTheDocument();
    expect(screen.getByText(ar["client.error.referenceTaken"]!)).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    // The recorded identity is locked: the retry cannot fork it.
    expect(screen.getByLabelText(new RegExp(ar["party.field.displayName"]!))).toBeDisabled();

    mockedCreateClient.mockResolvedValueOnce(createdClient);
    fireEvent.change(screen.getByLabelText(ar["client.field.reference"]!), {
      target: { value: "C-7" },
    });
    save();

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(mockedCreateParty).toHaveBeenCalledTimes(1);
    expect(mockedCreateClient).toHaveBeenCalledTimes(2);
    expect(mockedCreateClient).toHaveBeenLastCalledWith(
      expect.objectContaining({ partyId: PARTY_ID, reference: "C-7" }),
    );
  });
});
