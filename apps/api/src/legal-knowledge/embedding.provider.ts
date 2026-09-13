import { createHash } from "node:crypto";

import type { EmbeddingConfig } from "@dossier-calm/config";

/**
 * Embedding generation for the legal corpus, behind one interface so the model
 * can change without touching retrieval, ingestion, or the answer pipeline.
 *
 * Groq — which writes the answers — does not offer an embeddings API, so this
 * is a separate, separately configured provider. That separation is deliberate
 * beyond the immediate necessity: the corpus is embedded once and queried
 * forever, so the embedding model is a long-lived commitment tied to the width
 * of a database column, while the answering model is swapped freely.
 *
 * `none` is a supported, safe state. Without an embedding credential the
 * retriever still answers from exact-reference and lexical matching, which is
 * degraded but never wrong — and it is what lets the whole pipeline be tested
 * offline.
 */
export interface EmbeddingProvider {
  readonly name: string;
  readonly model: string;
  readonly dimensions: number;
  /** False when no vector search is available; callers skip that strategy. */
  readonly enabled: boolean;
  /**
   * Embeds a batch in order. Throws {@link EmbeddingUnavailableError} on any
   * provider failure — a caller must treat a missing vector as a missing
   * retrieval strategy, never as an empty result.
   */
  embed(texts: readonly string[]): Promise<number[][]>;
}

export class EmbeddingUnavailableError extends Error {}

const EMBEDDING_TIMEOUT_MS = 20_000;
/** Providers cap batch size; this is below every supported provider's limit. */
const MAX_BATCH = 64;

class DisabledEmbeddingProvider implements EmbeddingProvider {
  readonly name = "none";
  readonly model = "none";
  readonly enabled = false;

  constructor(readonly dimensions: number) {}

  async embed(): Promise<number[][]> {
    throw new EmbeddingUnavailableError("No embedding provider is configured");
  }
}

/**
 * A local, dependency-free provider that hashes text into a fixed-width vector.
 *
 * It is NOT a semantic model: it captures token overlap and nothing more, so
 * two passages that mean the same thing in different words are far apart. It
 * exists so development and automated tests can exercise the vector path end to
 * end without a credential, and the runtime configuration refuses it in
 * production for exactly that reason.
 */
export class DeterministicEmbeddingProvider implements EmbeddingProvider {
  readonly name = "deterministic";
  readonly model = "deterministic-hash-v1";
  readonly enabled = true;

  constructor(readonly dimensions: number) {}

  async embed(texts: readonly string[]): Promise<number[][]> {
    return texts.map((text) => this.embedOne(text));
  }

  private embedOne(text: string): number[] {
    const vector = new Array<number>(this.dimensions).fill(0);
    const tokens = text.split(/\s+/u).filter(Boolean);

    for (const token of tokens) {
      const digest = createHash("sha256").update(token).digest();
      // Two independent draws per token: one picks the coordinate, the other
      // its sign, so unrelated tokens interfere far less than a single hash.
      const index = digest.readUInt32BE(0) % this.dimensions;
      const sign = digest[4]! % 2 === 0 ? 1 : -1;
      vector[index] += sign;
    }

    const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
    return norm === 0 ? vector : vector.map((value) => value / norm);
  }
}

interface HttpProviderSpec {
  name: string;
  url: string;
  headers: (apiKey: string) => Record<string, string>;
  body: (texts: readonly string[], model: string, dimensions: number) => unknown;
  parse: (payload: unknown) => number[][] | undefined;
}

const OPENAI_SPEC: HttpProviderSpec = {
  name: "openai",
  url: "https://api.openai.com/v1/embeddings",
  headers: (apiKey) => ({ Authorization: `Bearer ${apiKey}` }),
  // `dimensions` truncates a text-embedding-3-* vector server-side. Requesting
  // it keeps the stored width equal to the column width without a lossy local
  // truncation that would break the model's normalization.
  body: (texts, model, dimensions) => ({ model, input: texts, dimensions }),
  parse: (payload) => {
    const data = (payload as { data?: Array<{ embedding?: unknown; index?: number }> }).data;
    if (!Array.isArray(data)) return undefined;
    // The API documents that order is not guaranteed; it returns an index.
    const ordered = [...data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    return collectVectors(ordered.map((item) => item.embedding));
  },
};

const COHERE_SPEC: HttpProviderSpec = {
  name: "cohere",
  url: "https://api.cohere.com/v2/embed",
  headers: (apiKey) => ({ Authorization: `Bearer ${apiKey}` }),
  body: (texts, model) => ({
    model,
    texts,
    // Cohere embeds queries and documents into the same space but asks which
    // side is being embedded. Everything here is corpus or query text passed
    // through the same call, so `search_document` is used for both: mixing the
    // two input types across a single index is what degrades recall.
    input_type: "search_document",
    embedding_types: ["float"],
  }),
  parse: (payload) => {
    const embeddings = (payload as { embeddings?: { float?: unknown } }).embeddings;
    return collectVectors((embeddings?.float as unknown[]) ?? []);
  },
};

const JINA_SPEC: HttpProviderSpec = {
  name: "jina",
  url: "https://api.jina.ai/v1/embeddings",
  headers: (apiKey) => ({ Authorization: `Bearer ${apiKey}` }),
  body: (texts, model) => ({ model, input: texts, task: "retrieval.passage" }),
  parse: (payload) => {
    const data = (payload as { data?: Array<{ embedding?: unknown; index?: number }> }).data;
    if (!Array.isArray(data)) return undefined;
    const ordered = [...data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    return collectVectors(ordered.map((item) => item.embedding));
  },
};

const SPECS: Record<string, HttpProviderSpec> = {
  openai: OPENAI_SPEC,
  cohere: COHERE_SPEC,
  jina: JINA_SPEC,
};

class HttpEmbeddingProvider implements EmbeddingProvider {
  readonly enabled = true;
  readonly name: string;

  constructor(
    private readonly spec: HttpProviderSpec,
    readonly model: string,
    readonly dimensions: number,
    private readonly apiKey: string,
    private readonly baseUrl?: string,
  ) {
    this.name = spec.name;
  }

  async embed(texts: readonly string[]): Promise<number[][]> {
    const vectors: number[][] = [];
    for (let offset = 0; offset < texts.length; offset += MAX_BATCH) {
      vectors.push(...(await this.embedBatch(texts.slice(offset, offset + MAX_BATCH))));
    }
    return vectors;
  }

  private async embedBatch(texts: readonly string[]): Promise<number[][]> {
    let response: Response;
    try {
      response = await fetch(this.baseUrl ?? this.spec.url, {
        method: "POST",
        headers: {
          ...this.spec.headers(this.apiKey),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(this.spec.body(texts, this.model, this.dimensions)),
        signal: AbortSignal.timeout(EMBEDDING_TIMEOUT_MS),
      });
    } catch {
      // The provider's own message may quote the request. Nothing from it is
      // propagated, so a credential or a legal passage cannot reach a log.
      throw new EmbeddingUnavailableError(`${this.spec.name} embedding request failed`);
    }

    if (!response.ok) {
      throw new EmbeddingUnavailableError(
        `${this.spec.name} embedding rejected the request (${response.status})`,
      );
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new EmbeddingUnavailableError(`${this.spec.name} embedding returned invalid JSON`);
    }

    const vectors = this.spec.parse(payload);
    if (!vectors || vectors.length !== texts.length) {
      throw new EmbeddingUnavailableError(
        `${this.spec.name} embedding returned ${vectors?.length ?? 0} vectors for ${texts.length} inputs`,
      );
    }

    for (const vector of vectors) {
      // A vector of the wrong width cannot be stored and, worse, would compare
      // meaninglessly against the rest of the corpus if it could.
      if (vector.length !== this.dimensions) {
        throw new EmbeddingUnavailableError(
          `${this.spec.name} embedding returned ${vector.length} dimensions, expected ${this.dimensions}`,
        );
      }
    }

    return vectors;
  }
}

function collectVectors(raw: readonly unknown[]): number[][] | undefined {
  const vectors: number[][] = [];
  for (const item of raw) {
    if (!Array.isArray(item) || item.some((value) => typeof value !== "number")) return undefined;
    vectors.push(item as number[]);
  }
  return vectors;
}

/**
 * Wraps a provider with a bounded in-process cache keyed on the text.
 *
 * Re-embedding an unchanged article on every reindex is the dominant cost of
 * ingestion, and identical questions are common in a firm. The cache is
 * deliberately in-process and small rather than a shared store: it holds
 * derived numbers with a natural key, so a cold start costs one extra call and
 * nothing more.
 */
export class CachedEmbeddingProvider implements EmbeddingProvider {
  private readonly cache = new Map<string, number[]>();

  constructor(
    private readonly inner: EmbeddingProvider,
    private readonly maxEntries = 2000,
  ) {}

  get name(): string {
    return this.inner.name;
  }
  get model(): string {
    return this.inner.model;
  }
  get dimensions(): number {
    return this.inner.dimensions;
  }
  get enabled(): boolean {
    return this.inner.enabled;
  }

  async embed(texts: readonly string[]): Promise<number[][]> {
    const missing: string[] = [];
    for (const text of texts) {
      if (!this.cache.has(text) && !missing.includes(text)) missing.push(text);
    }

    if (missing.length > 0) {
      const fresh = await this.inner.embed(missing);
      missing.forEach((text, index) => this.remember(text, fresh[index]!));
    }

    return texts.map((text) => this.cache.get(text)!);
  }

  private remember(text: string, vector: number[]): void {
    // Insertion-ordered eviction. A true LRU would need a touch on every read
    // for a cache whose entries are all equally cheap to recompute.
    if (this.cache.size >= this.maxEntries) {
      const oldest = this.cache.keys().next();
      if (!oldest.done) this.cache.delete(oldest.value);
    }
    this.cache.set(text, vector);
  }
}

/**
 * Builds the configured provider. Never throws on a missing credential: the
 * runtime environment schema already rejects a half-configured provider, and a
 * disabled one is a supported operating mode rather than a failure.
 */
export function createEmbeddingProvider(config: EmbeddingConfig): EmbeddingProvider {
  if (config.provider === "none") return new DisabledEmbeddingProvider(config.dimensions);

  if (config.provider === "deterministic") {
    return new CachedEmbeddingProvider(new DeterministicEmbeddingProvider(config.dimensions));
  }

  const spec = SPECS[config.provider];
  if (!spec || !config.apiKey) return new DisabledEmbeddingProvider(config.dimensions);

  return new CachedEmbeddingProvider(
    new HttpEmbeddingProvider(spec, config.model, config.dimensions, config.apiKey, config.baseUrl),
  );
}

/** Formats a vector as a pgvector literal for a bound raw-SQL parameter. */
export function toVectorLiteral(vector: readonly number[]): string {
  return `[${vector.join(",")}]`;
}
