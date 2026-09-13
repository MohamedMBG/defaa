import type { LegalCodeSummary } from "@dossier-calm/contracts";
import { Injectable } from "@nestjs/common";

import { PrismaService } from "../prisma.service.js";
import { createLawAliasResolver, type LawAliasResolver } from "./legal-reference.parser.js";

/**
 * The canonical law catalog, read from the database.
 *
 * Aliases are data, not code. A lawyer writes «ق.ل.ع», «قانون الالتزامات
 * والعقود», «DOC», or «قانون الإلتزامات والعقود» for the same text, and every
 * one of those spellings has to resolve. Registering a new one must be an
 * import, not a deployment — which is why they live in `legal_code_aliases`
 * rather than in a table scattered through the parser.
 *
 * The catalog changes only when someone imports law, so it is cached in
 * process. A stale entry costs one unresolved alias for at most the TTL; a
 * database round trip on every question would cost that on every question.
 */
const CACHE_TTL_MS = 5 * 60_000;

interface CatalogEntry {
  code: string;
  nameAr: string;
  aliases: string[];
}

@Injectable()
export class LegalCatalogService {
  private cache?: { loadedAt: number; resolver: LawAliasResolver; entries: CatalogEntry[] };

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Resolver over every active law. Read outside a tenant transaction: the
   * catalog is shared reference data with no cabinet, and its RLS policy makes
   * it readable to every tenant and writable by none.
   */
  async resolver(): Promise<LawAliasResolver> {
    return (await this.load()).resolver;
  }

  /** Drops the cache. Used by ingestion, which has just changed the catalog. */
  invalidate(): void {
    this.cache = undefined;
  }

  /**
   * The catalog as the interface shows it, with how much of each law is
   * actually stored. Coverage is part of the contract with a lawyer: a law in
   * the catalog with no verified passages cannot answer anything, and hiding
   * that would make an empty corpus look like a complete one.
   */
  async summaries(): Promise<LegalCodeSummary[]> {
    const [codes, counts] = await Promise.all([
      this.prisma.legalCode.findMany({
        where: { isActive: true },
        orderBy: { code: "asc" },
      }),
      this.prisma.legalChunk.groupBy({
        by: ["lawCode", "verification"],
        where: { knowledgeDomain: "LEGAL_GLOBAL", isCurrent: true },
        _count: { _all: true },
      }),
    ]);

    return codes.map((code) => {
      const forCode = counts.filter((row) => row.lawCode === code.code);
      const total = forCode.reduce((sum, row) => sum + row._count._all, 0);
      const verified = forCode
        .filter((row) => row.verification === "OFFICIAL_VERIFIED")
        .reduce((sum, row) => sum + row._count._all, 0);

      return {
        code: code.code,
        nameAr: code.nameAr,
        ...(code.nameFr ? { nameFr: code.nameFr } : {}),
        sourceType: code.sourceType,
        authorityLevel: code.authorityLevel,
        officialSourceName: code.officialSourceName,
        ...(code.officialSourceUrl ? { officialSourceUrl: code.officialSourceUrl } : {}),
        chunkCount: total,
        verifiedChunkCount: verified,
      };
    });
  }

  private async load(): Promise<{ resolver: LawAliasResolver; entries: CatalogEntry[] }> {
    const now = Date.now();
    if (this.cache && now - this.cache.loadedAt < CACHE_TTL_MS) return this.cache;

    const codes = await this.prisma.legalCode.findMany({
      where: { isActive: true },
      include: { aliases: true },
    });

    const entries: CatalogEntry[] = codes.map((code) => ({
      code: code.code,
      nameAr: code.nameAr,
      aliases: [...(code.nameFr ? [code.nameFr] : []), ...code.aliases.map((alias) => alias.alias)],
    }));

    const resolver = createLawAliasResolver(entries);
    this.cache = { loadedAt: now, resolver, entries };
    return this.cache;
  }
}
