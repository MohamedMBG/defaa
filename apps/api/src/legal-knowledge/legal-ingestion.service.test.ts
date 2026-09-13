import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { LegalIngestionService } from "./legal-ingestion.service.js";

const tempDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function dataDirectory(catalog: unknown): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "dossier-calm-legal-verify-"));
  tempDirectories.push(directory);
  await writeFile(join(directory, "catalog.json"), JSON.stringify(catalog), "utf8");
  return directory;
}

function dryRunService(): LegalIngestionService {
  return new LegalIngestionService(
    {} as never,
    { invalidate() {} } as never,
    { enabled: false, name: "none", model: "none", dimensions: 0 } as never,
    {} as never,
  );
}

describe("offline legal corpus verification", () => {
  it("reports a requested law whose manifest is absent", async () => {
    const directory = await dataDirectory({
      codes: [
        {
          code: "DOC",
          nameAr: "قانون الالتزامات والعقود",
          officialSourceName: "الأمانة العامة للحكومة",
        },
      ],
    });

    const summary = await dryRunService().ingest({
      dataDir: directory,
      lawCodes: ["DOC"],
      dryRun: true,
    });

    expect(summary.runId).toBe("dry-run");
    expect(summary.errors).toContain('No manifest found for law code "DOC"');
  });

  it("reports malformed catalog JSON instead of throwing", async () => {
    const directory = await mkdtemp(join(tmpdir(), "dossier-calm-legal-verify-"));
    tempDirectories.push(directory);
    await writeFile(join(directory, "catalog.json"), "{", "utf8");

    const summary = await dryRunService().ingest({ dataDir: directory, dryRun: true });

    expect(summary.errors).toContain("catalog.json is not valid JSON");
  });
});
