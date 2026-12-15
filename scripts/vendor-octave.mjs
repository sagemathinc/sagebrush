// node scripts/vendor-octave.mjs before bun web/build.ts. Use CI's Node (including
// its zlib). Only conda metadata is extracted. Upstream archives stay opaque.
import { fileURLToPath } from "node:url";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import pin from "../web/vendor/octave/manifest.json" with { type: "json" };
import { check, distribution, sourceManifest, verifyRecipes } from "./octave-sources.mjs";

const onlySources = process.argv.includes("--sources-only");
const { archives, markdown } = onlySources ? sourceManifest() : distribution();
const cache = new URL("../build/octave/", import.meta.url);
const mirror = new URL("../build/octave-mirror/", import.meta.url);
mkdirSync(new URL("source/", mirror), { recursive: true });
async function stage(name, url, sha256, file, wire = sha256) {
  if (existsSync(file)) {
    check(readFileSync(file), wire, name);
    return;
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  const raw = Buffer.from(await r.arrayBuffer());
  check(raw, sha256, name);
  // Only the transport wrapper changes bytes. Mounts stay intact.
  const bytes = wire === sha256 ? raw : gzipSync(raw, { level: 9 });
  check(bytes, wire, name + " (gzip, check Node version)");
  writeFileSync(file, bytes);
  console.log(name, bytes.length, wire);
}
const pending = archives.filter(a => !existsSync(new URL("source/" + a.file, mirror)));
verifyRecipes(fileURLToPath(mirror), pending);
for (const { file, sha256 } of archives) check(readFileSync(new URL("source/" + file, mirror)), sha256, file);
writeFileSync(new URL("source/SOURCES.md", mirror), markdown);
if (!onlySources) {
  mkdirSync(cache, { recursive: true });
  for (const [name, { sha256, wire }] of Object.entries(pin.files))
    await stage(name, pin.base + name, sha256, new URL(wire + ".bin", cache), wire);
}
