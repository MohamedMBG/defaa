import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { validateRuntimeEnv } from "@defaa/config";
import { legalAnswerSchema } from "@defaa/contracts";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../app.module.js";
import { PrismaService } from "../prisma.service.js";
import { LEGAL_MESSAGES } from "./legal-messages.js";
import { requestsVerbatimText } from "./legal-answer.service.js";
import { LegalRetrievalService } from "./legal-retrieval.service.js";

/** Opt-in local smoke test: real HTTP, native login, guards, RLS and stored corpus. */
const env = validateRuntimeEnv();
assert.equal(env.NODE_ENV, "development", "Run only against a development database");
assert.ok(process.env.LEGAL_SMOKE_REPORT, "Set LEGAL_SMOKE_REPORT to the local JSON report path");
const app = await NestFactory.create(AppModule, { logger: false });
app.setGlobalPrefix("api/v1");
await app.listen(0, "127.0.0.1");
const base = `${await app.getUrl()}/api/v1`;
const prisma = app.get(PrismaService);
const retrieval = app.get(LegalRetrievalService);
const email = `legal-corpus-${randomUUID()}@example.invalid`;
const report: Record<string, unknown> = {};
const replies: unknown[] = [];
let userId: string | undefined;
try {
  const chunks = await prisma.legalChunk.findMany({
    where: { lawCode: "DOC", isCurrent: true, knowledgeDomain: "LEGAL_GLOBAL" },
    orderBy: { articleKey: "asc" },
  });
  assert.equal(chunks.length, 1311);
  assert.equal(new Set(chunks.map((chunk) => chunk.articleKey)).size, 1311);
  assert.ok(
    chunks.every(
      (chunk) =>
        chunk.content.trim() && chunk.sourceUrl && chunk.sourceName && chunk.chunkCount === 1,
    ),
  );
  report.database = { lawCode: "DOC", provisions: chunks.length, duplicates: 0, empty: 0 };
  const unauthenticated = await fetch(`${base}/legal/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "نص الفصل 230 ق ل ع" }),
  });
  assert.equal(unauthenticated.status, 401);
  const password = `Temporary-${randomUUID()}-aA9!`;
  const registered = await fetch(`${base}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      password,
      displayName: "اختبار النصوص الرسمية",
      cabinetName: "مكتب اختباري للنصوص الرسمية",
    }),
  });
  assert.equal(registered.status, 201, `Registration returned ${registered.status}`);
  const user = await prisma.user.findUniqueOrThrow({
    where: { email },
    include: { memberships: true },
  });
  userId = user.id;
  const membership = user.memberships[0]!;
  const login = await fetch(`${base}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(login.status, 204);
  const cookie = login.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  assert.ok(cookie);
  const queries = [
    ["أعطني نص الفصل 230 من قانون الالتزامات والعقود المغربي.", "230"],
    ["أعطني نص الفصل 231 من قانون الالتزامات والعقود.", "231"],
    ["نص الفصل 230 ق ل ع", "230"],
    ["أعطني الفصل ٢٣٠ من ق.ل.ع", "230"],
    ["DOC 230", "230"],
    ["أعطني الفصل 999999 من قانون الالتزامات والعقود", null, LEGAL_MESSAGES.missingReference],
    ["أعطني الفصل 230 من قانون اختباري غير موجود", null, LEGAL_MESSAGES.unknownLaw],
    ["ما هو النص القانوني المتعلق بتنفيذ الالتزام بحسن نية؟", "231"],
    [
      "ما هو النص القانوني الذي ينص على أن الالتزامات التعاقدية المنشأة على وجه صحيح تقوم مقام القانون بالنسبة لمنشئيها؟",
      "230",
    ],
  ] as const;
  for (const [question, expected, message] of queries) {
    const retrieved = await retrieval.retrieve({
      question,
      cabinetId: membership.cabinetId,
      includeHistorical: false,
      requestId: randomUUID(),
    });
    if (expected)
      assert.ok(
        retrieved.decision.accepted.some(
          (entry) => entry.chunk.lawCode === "DOC" && entry.chunk.articleNumber === expected,
        ),
        `Retrieval did not find ${expected}`,
      );
    const response = await fetch(`${base}/legal/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ question }),
    });
    assert.equal(response.status, 201, `Legal endpoint returned ${response.status}`);
    const answer = legalAnswerSchema.parse(await response.json());
    assert.equal(answer.grounded, Boolean(expected), question);
    if (expected) {
      assert.ok(
        answer.citations.some(
          (citation) => citation.lawCode === "DOC" && citation.articleNumber === expected,
        ),
        `Answer did not cite ${expected}`,
      );
      assert.ok(
        answer.citations.every((citation) => citation.sourceUrl && citation.officialSource),
      );
      if (requestsVerbatimText(question))
        assert.ok(
          answer.answer.includes(chunks.find((chunk) => chunk.articleNumber === expected)!.content),
          "An explicit text request must return the stored provision verbatim",
        );
    } else {
      assert.equal(answer.citations.length, 0);
      assert.equal(answer.answer, message, question);
    }
    replies.push({ question, expected, strategies: retrieved.strategies, answer });
  }
  // Removing the functional grant must be enforced on the very next request.
  await prisma.permissionGrant.deleteMany({
    where: { membershipId: membership.id, permission: "dossier.view" },
  });
  const forbidden = await fetch(`${base}/legal/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ question: "الفصل 230 ق ل ع" }),
  });
  assert.equal(forbidden.status, 403);
  report.authorization = { unauthenticated: 401, missingPermission: 403 };
  report.replies = replies;
  await writeFile(process.env.LEGAL_SMOKE_REPORT!, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(
    `PASS: ${queries.length} grounded/not-found endpoint checks; 1311 stored provisions; authentication and permission guards enforced.`,
  );
} finally {
  if (userId) {
    await prisma.session.updateMany({ where: { userId }, data: { revokedAt: new Date() } });
    await prisma.membership.updateMany({ where: { userId }, data: { status: "SUSPENDED" } });
    await prisma.user.update({ where: { id: userId }, data: { passwordHash: null } });
  }
  await app.close();
}
