import { copyFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const directory = dirname(fileURLToPath(import.meta.url));
const source = resolve(directory, "../src/invoices/mowakil-invoice-logo.png");
const destination = resolve(directory, "../dist/invoices/mowakil-invoice-logo.png");

await mkdir(dirname(destination), { recursive: true });
await copyFile(source, destination);
