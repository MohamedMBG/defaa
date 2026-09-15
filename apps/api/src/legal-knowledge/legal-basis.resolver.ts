import type { LegalBasisReference } from "@defaa/contracts";
import { Injectable } from "@nestjs/common";

import { normalizeArticleNumber } from "./arabic-text.js";
import { LegalChunkRepository } from "./legal-chunk.repository.js";
import { PrismaService } from "../prisma.service.js";

/**
 * Resolves «المادة 481 من القانون 58.25» to the row the corpus holds for it.
 *
 * This exists so a feature outside the legal module can cite an article without
 * ever being able to state one from a model. A citation that resolves comes
 * back with the corpus's own provenance — publisher, verification, source URL,
 * and optionally the stored text. A citation the corpus does not hold comes
 * back with `resolved: false` and nothing else, and the caller must say the
 * reference is unavailable rather than produce a plausible one.
 *
 * The lookup is exact: law code plus normalized article number, restricted to
 * the version in force. It never falls back to a search, because a nearby
 * article returned for a requested one is a mis-citation.
 */
@Injectable()
export class LegalBasisResolver {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: LegalChunkRepository,
  ) {}

  /**
   * Resolves a batch of citations, preserving input order.
   *
   * `cabinetId` scopes the tenant transaction; shared law is visible to every
   * cabinet under row-level security, so this reads the same corpus for all of
   * them and adds nothing cabinet-specific.
   */
  async resolve(
    cabinetId: string,
    citations: ReadonlyArray<{ lawCode: string; article: string }>,
    options: { includeExcerpt?: boolean } = {},
  ): Promise<LegalBasisReference[]> {
    if (citations.length === 0) return [];

    const wanted = citations.map((citation) => ({
      ...citation,
      articleKey: normalizeArticleNumber(citation.article),
    }));
    const lawCodes = [...new Set(wanted.map((entry) => entry.lawCode))];
    const articleKeys = [...new Set(wanted.map((entry) => entry.articleKey))];

    const rows = await this.prisma.withTenant(cabinetId, (tx) =>
      this.repository.findByReference(tx, articleKeys, lawCodes, {
        includeHistorical: false,
        allowTestFixtures: false,
        // One row per (law, article) is enough to describe the citation; the
        // cap is generous so a long article split into parts still resolves.
        limit: Math.max(50, articleKeys.length * lawCodes.length * 4),
      }),
    );

    const index = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      const key = `${row.lawCode}::${row.articleKey}`;
      const existing = index.get(key);
      // Keep the first chunk of the article, so an excerpt starts at its start.
      if (!existing || row.chunkIndex < existing.chunkIndex) index.set(key, row);
    }

    return wanted.map((entry) => {
      const row = index.get(`${entry.lawCode}::${entry.articleKey}`);
      if (!row) {
        return {
          lawCode: entry.lawCode,
          lawNameAr: entry.lawCode,
          article: entry.article,
          resolved: false,
        };
      }
      return {
        lawCode: row.lawCode,
        lawNameAr: row.lawNameAr,
        article: row.articleNumber ?? entry.article,
        resolved: true,
        verified: row.verification === "OFFICIAL_VERIFIED",
        sourceUrl: row.sourceUrl,
        ...(options.includeExcerpt ? { excerpt: row.content } : {}),
      };
    });
  }
}
