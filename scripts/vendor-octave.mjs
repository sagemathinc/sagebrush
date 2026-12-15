// node scripts/vendor-octave.mjs before bun web/build.ts. Use CI's Node (including
// its zlib). Opaque binary downloads only. Never unpack the environment here.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import pin from "../web/vendor/octave/manifest.json" with { type: "json" };

const cache = new URL("../build/octave/", import.meta.url);
mkdirSync(cache, { recursive: true });
function check(bytes, sha, name) {
  if (createHash("sha256").update(bytes).digest("hex") !== sha) throw new Error(`Octave SHA-256 mismatch: ${name}`);
}
for (const [name, { sha256, wire }] of Object.entries(pin.files)) {
  const file = new URL(wire + ".bin", cache);
  if (existsSync(file)) {
    check(readFileSync(file), wire, name);
    continue;
  }
  const r = await fetch(pin.base + name);
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  const raw = Buffer.from(await r.arrayBuffer());
  check(raw, sha256, name);
  // Transport compressed bytes even on a plain static server. Mounts already use gzip.
  const bytes = name.endsWith(".gz") ? raw : gzipSync(raw, { level: 9 });
  check(bytes, wire, name + " (gzip, check Node version)");
  writeFileSync(file, bytes);
  console.log(name, bytes.length, wire);
}
