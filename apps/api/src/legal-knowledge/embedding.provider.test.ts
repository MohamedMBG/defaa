import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CachedEmbeddingProvider,
  createEmbeddingProvider,
  DeterministicEmbeddingProvider,
  EmbeddingUnavailableError,
  toVectorLiteral,
  type EmbeddingProvider,
} from "./embedding.provider.js";

afterEach(() => vi.unstubAllGlobals());

describe("createEmbeddingProvider", () => {
  it("returns a disabled provider when none is configured", async () => {
    const provider = createEmbeddingProvider({
      provider: "none",
      model: "none",
      dimensions: 1024,
    });

    expect(provider.enabled).toBe(false);
    // Retrieval must treat this as a missing strategy, never as an empty
    // result set that looks like "nothing matched".
    await expect(provider.embed(["نص"])).rejects.toBeInstanceOf(EmbeddingUnavailableError);
  });

  it("returns a disabled provider when a hosted provider has no key", () => {
    expect(
      createEmbeddingProvider({
        provider: "cohere",
        model: "embed-multilingual-v3.0",
        dimensions: 1024,
      }).enabled,
    ).toBe(false);
  });

  it("calls the configured hosted provider and validates the vector width", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ embeddings: { float: [[1, 0, 0, 0]] } }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetch);

    const provider = createEmbeddingProvider({
      provider: "cohere",
      model: "embed-multilingual-v3.0",
      apiKey: "test-key",
      dimensions: 4,
    });

    await expect(provider.embed(["نص"])).resolves.toEqual([[1, 0, 0, 0]]);
    expect(fetch).toHaveBeenCalledWith(
      "https://api.cohere.com/v2/embed",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("refuses a vector of the wrong width instead of storing it", async () => {
    // A mis-sized vector cannot be stored, and comparing it against the rest of
    // the corpus would be meaningless even if it could.
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ embeddings: { float: [[1, 0]] } }), { status: 200 }),
        ),
    );

    const provider = createEmbeddingProvider({
      provider: "cohere",
      model: "embed-multilingual-v3.0",
      apiKey: "test-key",
      dimensions: 4,
    });

    await expect(provider.embed(["نص"])).rejects.toThrow(/2 dimensions, expected 4/);
  });

  it("does not repeat the provider's message, which can quote the request", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "invalid key sk-secret for نص سري" }), {
          status: 401,
        }),
      ),
    );

    const provider = createEmbeddingProvider({
      provider: "openai",
      model: "text-embedding-3-small",
      apiKey: "test-key",
      dimensions: 1024,
    });

    await expect(provider.embed(["نص سري"])).rejects.toThrow(
      /openai embedding rejected the request \(401\)/,
    );
    await expect(provider.embed(["نص سري"])).rejects.not.toThrow(/sk-secret/);
  });

  it("asks OpenAI for the configured width rather than truncating locally", async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [{ index: 0, embedding: [1, 0, 0] }] }), {
        status: 200,
      }),
    );
    vi.stubGlobal("fetch", fetch);

    await createEmbeddingProvider({
      provider: "openai",
      model: "text-embedding-3-small",
      apiKey: "test-key",
      dimensions: 3,
    }).embed(["نص"]);

    expect((fetch.mock.calls[0]?.[1] as RequestInit).body).toContain('"dimensions":3');
  });
});

describe("DeterministicEmbeddingProvider", () => {
  const provider = new DeterministicEmbeddingProvider(64);

  it("produces a stable, unit-length vector of the configured width", async () => {
    const [first] = await provider.embed(["القوة الملزمة للعقد"]);
    const [second] = await provider.embed(["القوة الملزمة للعقد"]);

    expect(first).toHaveLength(64);
    expect(first).toEqual(second);
    expect(Math.hypot(...first!)).toBeCloseTo(1, 6);
  });

  it("separates texts that share no words", async () => {
    const [contract, employment] = await provider.embed([
      "القوة الملزمة للعقد بين المتعاقدين",
      "مدة عقد الشغل المحدد المدة وأجل الإشعار",
    ]);

    expect(cosine(contract!, employment!)).toBeLessThan(0.5);
  });

  it("handles empty text without producing NaN", async () => {
    const [vector] = await provider.embed([""]);
    expect(vector!.every((value) => Number.isFinite(value))).toBe(true);
  });
});

describe("CachedEmbeddingProvider", () => {
  it("embeds each distinct text once", async () => {
    const embed = vi.fn(async (texts: readonly string[]) => texts.map(() => [1, 0]));
    const inner = {
      name: "test",
      model: "test",
      dimensions: 2,
      enabled: true,
      embed,
    } satisfies EmbeddingProvider;
    const cached = new CachedEmbeddingProvider(inner);

    await cached.embed(["أ", "ب", "أ"]);
    await cached.embed(["أ"]);

    expect(embed).toHaveBeenCalledTimes(1);
    expect(embed).toHaveBeenCalledWith(["أ", "ب"]);
  });

  it("returns a vector for every input, in order", async () => {
    const inner = {
      name: "test",
      model: "test",
      dimensions: 1,
      enabled: true,
      embed: async (texts: readonly string[]) => texts.map((text) => [text.length]),
    } satisfies EmbeddingProvider;

    await expect(new CachedEmbeddingProvider(inner).embed(["ab", "c", "ab"])).resolves.toEqual([
      [2],
      [1],
      [2],
    ]);
  });

  it("stays bounded", async () => {
    const inner = {
      name: "test",
      model: "test",
      dimensions: 1,
      enabled: true,
      embed: async (texts: readonly string[]) => texts.map(() => [1]),
    } satisfies EmbeddingProvider;
    const cached = new CachedEmbeddingProvider(inner, 4);

    for (let index = 0; index < 50; index += 1) {
      await cached.embed([`نص ${index}`]);
    }

    await expect(cached.embed(["نص 49"])).resolves.toEqual([[1]]);
  });
});

describe("toVectorLiteral", () => {
  it("formats a vector the way pgvector parses it", () => {
    expect(toVectorLiteral([1, -0.5, 0])).toBe("[1,-0.5,0]");
  });
});

function cosine(a: readonly number[], b: readonly number[]): number {
  return a.reduce((sum, value, index) => sum + value * b[index]!, 0);
}
