import { dossierCreateSchema } from "@defaa/contracts";
import { describe, expect, it } from "vitest";

import {
  addIntakeParty,
  emptyDossierIntakeValues,
  intakeFieldFor,
  removeIntakeParty,
  toDossierCreateInput,
  updateIntakeParty,
  type DossierIntakeValues,
  type IntakePartyCandidate,
} from "./dossier-intake-values";

const CLIENT_ID = "22222222-2222-4222-8222-222222222222";
const CLIENT_PARTY_ID = "88888888-8888-4888-8888-888888888888";
const OPPONENT_PARTY_ID = "99999999-9999-4999-8999-999999999999";

const existingClient: IntakePartyCandidate = {
  partyId: CLIENT_PARTY_ID,
  clientId: CLIENT_ID,
  displayName: "شركة الأطلس",
  type: "COMPANY",
};
const existingParty: IntakePartyCandidate = {
  partyId: OPPONENT_PARTY_ID,
  displayName: "محمد العلوي",
  type: "PERSON",
};
const newName: IntakePartyCandidate = { displayName: "  شركة الريف  ", type: "COMPANY" };

const base: DossierIntakeValues = { ...emptyDossierIntakeValues, title: "نزاع حول عقد تجاري" };

function withParties(...candidates: IntakePartyCandidate[]): DossierIntakeValues {
  return candidates.reduce((values, candidate) => addIntakeParty(values, candidate), base);
}

describe("adding parties", () => {
  it("marks the first party as الموكل and defaults it to مدعٍ", () => {
    const values = withParties(existingClient);

    expect(values.parties).toHaveLength(1);
    expect(values.clientKey).toBe(values.parties[0].key);
    expect(values.parties[0].role).toBe("PLAINTIFF");
  });

  it("defaults every later party to مدعى عليه without moving the client mark", () => {
    const values = withParties(existingClient, existingParty, newName);

    expect(values.parties.map((party) => party.role)).toEqual([
      "PLAINTIFF",
      "DEFENDANT",
      "DEFENDANT",
    ]);
    expect(values.clientKey).toBe(values.parties[0].key);
  });

  it("never adds the same existing identity twice", () => {
    const values = withParties(existingParty, existingParty);
    expect(values.parties).toHaveLength(1);
  });

  it("trims a typed name and ignores a blank one", () => {
    expect(withParties(newName).parties[0].displayName).toBe("شركة الريف");
    expect(withParties({ displayName: "   ", type: "PERSON" }).parties).toHaveLength(0);
  });

  it("does not auto-mark a non-client when the member cannot record a client", () => {
    const blocked = addIntakeParty(base, existingParty, { canMarkClient: false });
    expect(blocked.clientKey).toBe("");

    const alreadyClient = addIntakeParty(base, existingClient, { canMarkClient: false });
    expect(alreadyClient.clientKey).toBe(alreadyClient.parties[0].key);
  });

  it("clears the client mark when الموكل is removed instead of passing it on", () => {
    const values = withParties(existingClient, existingParty);
    const removed = removeIntakeParty(values, values.parties[0].key);

    expect(removed.parties).toHaveLength(1);
    expect(removed.clientKey).toBe("");
  });
});

describe("the created payload", () => {
  it("sends an existing client by clientId and the others as parties", () => {
    const payload = toDossierCreateInput(withParties(existingClient, existingParty, newName));

    expect(payload).toMatchObject({
      client: { clientId: CLIENT_ID, role: "PLAINTIFF" },
      parties: [
        { partyId: OPPONENT_PARTY_ID, role: "DEFENDANT" },
        { party: { type: "COMPANY", displayName: "شركة الريف" }, role: "DEFENDANT" },
      ],
      title: "نزاع حول عقد تجاري",
    });
    expect((payload as { client: object }).client).not.toHaveProperty("partyId");
    expect(dossierCreateSchema.safeParse(payload).success).toBe(true);
  });

  it("sends an existing party marked الموكل by partyId", () => {
    const values = withParties(existingClient, existingParty);
    const payload = toDossierCreateInput({ ...values, clientKey: values.parties[1].key });

    expect(payload).toMatchObject({
      client: { partyId: OPPONENT_PARTY_ID, role: "DEFENDANT" },
      parties: [{ partyId: CLIENT_PARTY_ID, role: "PLAINTIFF" }],
    });
    expect(dossierCreateSchema.safeParse(payload).success).toBe(true);
  });

  it("sends a new name marked الموكل as a new party identity", () => {
    const payload = toDossierCreateInput(withParties(newName));

    expect(payload).toMatchObject({
      client: { party: { type: "COMPANY", displayName: "شركة الريف" }, role: "PLAINTIFF" },
      parties: [],
    });
    expect(dossierCreateSchema.safeParse(payload).success).toBe(true);
  });

  it("is refused by the schema when no row is marked الموكل", () => {
    const values = withParties(existingParty);
    expect(
      dossierCreateSchema.safeParse(toDossierCreateInput({ ...values, clientKey: "" })).success,
    ).toBe(false);
  });

  it("sends a free-text role label only with role OTHER", () => {
    const values = withParties(existingClient, existingParty);
    const key = values.parties[1].key;

    const named = updateIntakeParty(values, key, { roleLabel: "صفة خاصة" });
    expect(toDossierCreateInput(named)).toMatchObject({ parties: [{ roleLabel: undefined }] });

    const other = updateIntakeParty(named, key, { role: "OTHER" });
    expect(toDossierCreateInput(other)).toMatchObject({
      parties: [{ role: "OTHER", roleLabel: "صفة خاصة" }],
    });
    expect(dossierCreateSchema.safeParse(toDossierCreateInput(other)).success).toBe(true);
  });

  it("allows both lawyer and court references to be omitted", () => {
    const payload = toDossierCreateInput(withParties(existingClient));
    expect(payload).toMatchObject({ internalReference: undefined, courtReference: undefined });
    expect(dossierCreateSchema.safeParse(payload).success).toBe(true);
  });
});

describe("mapping issues onto controls", () => {
  const values = withParties(existingClient, existingParty, newName);

  it("keeps dossier fields on their own input", () => {
    expect(intakeFieldFor(values, ["title"])).toBe("title");
    expect(intakeFieldFor(values, "internalReference")).toBe("internalReference");
  });

  it("puts a client issue on the client's row", () => {
    expect(intakeFieldFor(values, ["client", "roleLabel"])).toBe(
      `party:${values.parties[0].key}:roleLabel`,
    );
  });

  it("puts a parties issue on the row it indexes, skipping الموكل", () => {
    expect(intakeFieldFor(values, ["parties", 1, "party", "displayName"])).toBe(
      `party:${values.parties[2].key}:displayName`,
    );
    expect(intakeFieldFor(values, "parties.0.roleLabel")).toBe(
      `party:${values.parties[1].key}:roleLabel`,
    );
  });
});
