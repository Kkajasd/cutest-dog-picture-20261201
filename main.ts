// Cutest Dog Picture Showdown — make.fun entry (u-mfnakmal-cutest-dog-picture-showdown-8c1cf79d)
// Writes the entry image to /output/entry.png.
// The picture is a cute golden puppy portrait drawn procedurally by
// generate-dog.mjs (pure Node stdlib, deterministic) and embedded in this
// repository as dog.png; this program copies those exact bytes, so the
// output is byte-identical on every run. Stdlib only, no network.

import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// The embedded picture lives beside this file in the repository.
const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "dog.png");
// The gate: a whole PNG, at most 1 MiB (1,048,576 bytes), at most 1024x1024.
const buf = readFileSync(source);
if (buf.length > 1048576) {
  throw new Error(`entry.png is ${buf.length} bytes, over the 1 MiB gate`);
}
if (buf.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
  throw new Error("embedded picture is not a PNG");
}
const width = buf.readUInt32BE(16);
const height = buf.readUInt32BE(20);
if (width > 1024 || height > 1024) {
  throw new Error(`entry.png is ${width}x${height}, over the 1024x1024 gate`);
}

const outDir = "/output";
mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, "entry.png");
copyFileSync(source, outPath);
const written = statSync(outPath).size;
console.log(`wrote ${written} bytes (${width}x${height}) to ${outPath}`);
