// node scripts/vendor-octave.mjs before bun web/build.ts. Use CI's Node (including its zlib).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import pin from "../web/vendor/octave/manifest.json" with { type: "json" };
import { check, checkRuntime, checkWire, distribution, mirror, runtimeFile } from "./octave-sources.mjs";

// The default is the published Release. A local build, or a mirror with its layout, can be named instead.
const base = process.env.OCTAVE_RUNTIME_BASE || process.env.OCTAVE_RUNTIME_DIR || "";
const cache = new URL("../build/octave/", import.meta.url);

async function wrap(name, entry) {
  const raw = await runtimeFile(name, entry, base);
  return name.endsWith(".gz") ? raw : gzipSync(raw, { level: 9 });
}

if (process.argv.includes("--update-wire")) {
  checkRuntime(pin, false);
  for (const [name, entry] of Object.entries(pin.files)) {
    const bytes = await wrap(name, entry);
    entry.wire = createHash("sha256").update(bytes).digest("hex");
    console.log(name, bytes.length, entry.wire);
  }
  checkRuntime();
  writeFileSync(new URL("../web/vendor/octave/manifest.json", import.meta.url), JSON.stringify(pin, null, 2) + "\n");
} else {
  const { markdown } = distribution(mirror, true);
  writeFileSync(join(mirror, "source/SOURCES.md"), markdown);
  if (!process.argv.includes("--sources-only")) {
    for (const [name, entry] of Object.entries(pin.files)) {
      const file = new URL(entry.wire + ".bin", cache);
      if (existsSync(file)) {
        checkWire(name, readFileSync(file), entry);
        continue;
      }
      const bytes = await wrap(name, entry);
      check(bytes, entry.wire, name + " (gzip, check Node version)");
      mkdirSync(cache, { recursive: true });
      writeFileSync(file, bytes);
      console.log(name, bytes.length, entry.wire);
    }
  }
}
