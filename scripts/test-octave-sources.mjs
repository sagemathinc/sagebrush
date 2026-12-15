// ci: checks.2 order=62
// Offline controls even when CI builds without Octave. --octave exercises the actual HTTP downloads.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { check, distribution, publishSources, sourceManifest, verifyRecipes } from "./octave-sources.mjs";
import pin from "../web/vendor/octave/manifest.json" with { type: "json" };
import inventory from "../web/vendor/octave/sources.json" with { type: "json" };

const { archives, markdown, missing } = sourceManifest();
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

// Pinned repodata, paths and rendered sources. A component name or a locally
// measured release checksum cannot stand in for the package's own evidence.
assert.equal(archives.filter(a => a.packageSha256).length, 19);
assert.equal(archives.filter(a => a.commit).length, 18);
assert.equal(archives.filter(a => a.file === "lapack-3.12.1.tar.gz").length, 1);
assert.equal(inventory.sources.octave.sha256, "2fcb38dc062e440f1e06c069bbca840ed46dcc8f983e473e1558fcc38384ee6b");
assert.equal(inventory.sources["xeus-octave"].sha256, "e741fde4ee7abe94f74dd2a210041d40cdb89b4bd4c94b36650b47230034fc8d");
assert.equal(inventory.sources["xeus-octave"].package, "xeus-octave-0.7.0-h6cd6e3e_0");
for (const { file, sha256 } of archives) assert.ok(markdown.includes(`/source/${file}) | ${sha256} |`));
for (const name of Object.keys(pin.files)) {
  const matched = ["libxeus.so", "xoctave/liboctave.so", "xoctave/libz.so"].includes(name);
  assert.equal(missing.some(s => s.startsWith(name + " — ")), !matched);
  const mutant = structuredClone(inventory);
  mutant.outstanding = [];
  delete mutant.artifacts[name].missing;
  delete mutant.artifacts[name].sha256;
  assert.throws(() => sourceManifest(mutant), /No Octave package evidence/);
}
for (const change of [
  d => delete d.sources.libflang.recipeSha256,
  d => delete d.sources.pcre2,
  d => delete d.snapshots[d.sources.octave.revision],
  d => delete d.sources.libpng.packageSha256,
  d => delete d.sources.splines.missing,
  d => { d.sources.liblapack.sha256 = "0".repeat(64); },
  d => { d.sources.octave.package = "octave-10.2.0-other"; },
]) {
  const mutant = structuredClone(inventory);
  change(mutant);
  assert.throws(() => sourceManifest(mutant), /Octave/);
}
console.log("ok   package, recipe, release and per-file evidence required, conflicting LAPACK pins rejected");

if (process.argv.includes("--mirror")) {
  const cache = fileURLToPath(new URL("../build/octave-mirror/", import.meta.url));
  verifyRecipes(cache);
  for (const { file, sha256 } of archives) check(readFileSync(join(cache, "source", file)), sha256, file);
  assert.equal(readFileSync(join(cache, "source/SOURCES.md"), "utf8"), markdown);
  for (const [change, error] of [
    [d => { d.sources.octave.sha256 = "0".repeat(64); }, /Recipe source mismatch/],
    [d => { d.sources.octave.inputs = []; }, /Missing recipe dependency/],
    [d => { d.sources.octave.inputs.pop(); }, /Compiler package mismatch/],
    [d => { d.artifacts["bin/xoctave.js"].sha256 = pin.files["bin/xoctave.js"].sha256; }, /Package file mismatch/],
  ]) {
    const mutant = structuredClone(inventory);
    change(mutant);
    assert.throws(() => verifyRecipes(cache, [], mutant), error);
  }
  console.log("ok   mirror checked against package metadata, substituted source, omitted dependency and false match rejected");
}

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
