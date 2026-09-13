import { createPrivateKey, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { licenseClaimsSchema } from "@dossier-calm/contracts";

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
    },
  });
  if (positionals.length !== 1) throw new Error("Specify keygen or issue");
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
      product: "dossier-calm",
      licenseId: randomUUID(),
      cabinetId: values.cabinet,
      issuedAt: new Date().toISOString(),
      expiresAt: values.permanent ? null : values.expires,
    });
    const key = createPrivateKey(readFileSync(values["private-key"]));
    if (key.asymmetricKeyType !== "ed25519") throw new Error("An Ed25519 issuer key is required");
    const body = `MOWAKIL1.${Buffer.from(JSON.stringify(claims)).toString("base64url")}`;
    const token = `${body}.${sign(null, Buffer.from(body), key).toString("base64url")}`;
    writeFileSync(values.output, token + "\n", { flag: "wx", mode: 0o600 });
    process.stdout.write(
      "Licence written. Deliver the activation file to the cabinet administrator.\n",
    );
  } else throw new Error("Unknown command; use keygen or issue");
} catch {
  // Do not echo arguments or file contents: they can contain signing material.
  process.stderr.write(
    "Licence command failed. Check command arguments, key type, future expiry and file permissions. Existing files are never overwritten. See docs/runbooks/licensing.md.\n",
  );
  process.exitCode = 1;
}
