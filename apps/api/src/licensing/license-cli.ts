import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomUUID,
  sign,
} from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { licenseClaimsSchema } from "@defaa/contracts";
import { licenseStatus, verifyLicense } from "./license-policy.js";

// Operator-only tooling. The signing key must never be installed on a client host.
try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      directory: { type: "string" },
      "private-key": { type: "string" },
      cabinet: { type: "string" },
      expires: { type: "string" },
      permanent: { type: "boolean" },
      output: { type: "string" },
      license: { type: "string" },
      "public-key": { type: "string" },
    },
  });
  if (positionals.length !== 1) throw new Error("Specify keygen, issue or verify");
  if (positionals[0] === "keygen") {
    if (!values.directory)
      throw new Error(
        "keygen requires --directory pointing to a protected directory outside the repository",
      );
    const privatePath = join(values.directory, "issuer.license-private.pem");
    const publicPath = join(values.directory, "issuer.license-public.txt");
    if (existsSync(privatePath) || existsSync(publicPath))
      throw new Error("Key files already exist; refusing to overwrite");
    const keys = generateKeyPairSync("ed25519");
    writeFileSync(privatePath, keys.privateKey.export({ format: "pem", type: "pkcs8" }), {
      mode: 0o600,
      flag: "wx",
    });
    writeFileSync(
      publicPath,
      keys.publicKey.export({ format: "der", type: "spki" }).toString("base64") + "\n",
      { flag: "wx", mode: 0o600 },
    );
    process.stdout.write(
      "Issuer key files created. Restrict their Windows ACLs before use; distribute only the public key.\n",
    );
  } else if (positionals[0] === "issue") {
    if (
      !values["private-key"] ||
      !values.output ||
      Boolean(values.expires) === Boolean(values.permanent)
    )
      throw new Error(
        "issue requires --private-key, --cabinet, --output and exactly one of --expires (UTC ISO timestamp) or --permanent",
      );
    const claims = licenseClaimsSchema.parse({
      version: 1,
      product: "defaa",
      licenseId: randomUUID(),
      cabinetId: values.cabinet,
      issuedAt: new Date().toISOString(),
      expiresAt: values.permanent ? null : values.expires,
    });
    const key = createPrivateKey(readFileSync(values["private-key"]));
    if (key.asymmetricKeyType !== "ed25519") throw new Error("An Ed25519 issuer key is required");
    const body = `DEFAA1.${Buffer.from(JSON.stringify(claims)).toString("base64url")}`;
    const token = `${body}.${sign(null, Buffer.from(body), key).toString("base64url")}`;
    writeFileSync(values.output, token + "\n", { flag: "wx", mode: 0o600 });
    process.stdout.write(
      "Licence written. Deliver the activation file to the cabinet administrator.\n",
    );
  } else if (positionals[0] === "verify") {
    // The delivery gate asks an operator to prove that an altered or foreign
    // key fails. Without this, the only way to try is to paste the file into a
    // running cabinet, which is the one place a bad licence must not be tested.
    if (!values.license || !values["public-key"] || !values.cabinet)
      throw new Error("verify requires --license, --public-key and --cabinet");
    const publicKey = createPublicKey({
      key: Buffer.from(readFileSync(values["public-key"], "utf8").trim(), "base64"),
      format: "der",
      type: "spki",
    });
    const claims = verifyLicense(
      readFileSync(values.license, "utf8").trim(),
      publicKey,
      values.cabinet,
    );
    if (!claims) {
      process.stdout.write(
        "REJECTED. The signature, the issuer key or the cabinet does not match this licence.\n",
      );
      process.exitCode = 1;
    } else {
      const status = licenseStatus(values.cabinet, claims, new Date());
      process.stdout.write(
        `ACCEPTED. licence ${status.licenseId}, cabinet ${status.cabinetId}, status ${status.status}, expires ${status.expiresAt ?? "never"}, writes ${status.canWrite ? "allowed" : "blocked"}.\n`,
      );
      if (!status.canWrite) process.exitCode = 1;
    }
  } else throw new Error("Unknown command; use keygen, issue or verify");
} catch {
  // Do not echo arguments or file contents: they can contain signing material.
  process.stderr.write(
    "Licence command failed. Check command arguments, key type, future expiry and file permissions. Existing files are never overwritten. See docs/runbooks/licensing.md.\n",
  );
  process.exitCode = 1;
}
