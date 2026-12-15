// node scripts/vendor-octave.mjs before bun web/build.ts. Use CI's Node (including
// its zlib). Opaque downloads only. Never unpack the environment or any source.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import pin from "../web/vendor/octave/manifest.json" with { type: "json" };
import { check, distribution } from "./octave-sources.mjs";

const { archives } = distribution();
const cache = new URL("../build/octave/", import.meta.url);
mkdirSync(new URL("source/", cache), { recursive: true });
async function stage(name, url, sha256, path, wire = sha256) {
  const file = new URL(path, cache);
  if (existsSync(file)) {
    check(readFileSync(file), wire, name);
    return;
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  const raw = Buffer.from(await r.arrayBuffer());
  check(raw, sha256, name);
  // Only the transport wrapper changes bytes. Mounts and source archives stay intact.
  const bytes = wire === sha256 ? raw : gzipSync(raw, { level: 9 });
  check(bytes, wire, name + " (gzip, check Node version)");
  writeFileSync(file, bytes);
  console.log(name, bytes.length, wire);
}
for (const { file, url, sha256 } of archives) await stage(file, url, sha256, "source/" + file);
for (const [name, { sha256, wire }] of Object.entries(pin.files))
  await stage(name, pin.base + name, sha256, wire + ".bin", wire);
