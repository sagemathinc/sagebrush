// ci: checks.2 order=62
// Offline controls even when CI builds without Octave. --octave exercises the actual HTTP downloads.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { distribution, publishSources, sourceManifest } from "./octave-sources.mjs";
import pin from "../web/vendor/octave/manifest.json" with { type: "json" };
import inventory from "../web/vendor/octave/sources.json" with { type: "json" };

const { markdown, missing } = sourceManifest();
assert.deepEqual(Object.keys(inventory.artifacts).sort(), Object.keys(pin.files).sort());
for (const [name, { wire }] of Object.entries(pin.files)) {
  assert.ok(markdown.includes(`| ${name} | ${wire}.bin | `));
  const mutant = structuredClone(inventory);
  delete mutant.artifacts[name];
  assert.throws(() => sourceManifest(mutant), /No Octave source entry/);
}
if (missing.length) {
  delete process.env.SAGEBRUSH_OCTAVE_TEST;
  assert.throws(distribution, /Incomplete Octave corresponding source/);
}
console.log("ok   every artifact mapped, deleted entries and incomplete distribution rejected");

const dir = mkdtempSync(join(tmpdir(), "octave-sources-"));
try {
  const file = "fixture.tar.gz", src = join(dir, "source", file), dest = join(dir, "out");
  const fixture = { archives: [{ file, sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad" }], markdown };
  mkdirSync(join(dir, "source"));
  writeFileSync(src, "abc");
  publishSources(dir, [dest], fixture);
  assert.equal(readFileSync(join(dest, "source", file), "utf8"), "abc");
  writeFileSync(src, "abd");
  assert.throws(() => publishSources(dir, [dest], fixture), /Octave SHA-256 mismatch/);
  console.log("ok   archive preserved byte for byte, one changed byte rejected");
} finally {
  rmSync(dir, { recursive: true, force: true });
}

const base = `/vendor/octave/${pin.version}/`;
const html = readFileSync(new URL("../web/dist/index.html", import.meta.url), "utf8");
const about = html.match(/<p id="octave-info".*?<\/p>/)?.[0] ?? "";
const linked = (p) => p.includes(`href="${base}source/SOURCES.md"`) && p.includes(`href="${base}LICENSES"`);
assert.ok(linked(about) && about.includes("GPL-3.0-or-later"));
assert.ok(!linked(about.replace("SOURCES.md", "MISSING.md")));
assert.ok(readFileSync(new URL("../web/vendor/octave/LICENSES", import.meta.url), "utf8").includes(base + "source/SOURCES.md"));
console.log("ok   About and LICENSES point at the versioned inventory, broken link rejected");
