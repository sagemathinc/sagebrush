// ci: checks.2 order=62
// Offline controls even when CI builds without Octave. --octave exercises the actual HTTP downloads.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { checkRuntime, checkWire, distribution, mirror, publishSources, releaseAssets, releaseBase, runtimeFile, sourceManifest, verifyRecipes } from "./octave-sources.mjs";
import expected from "./octave-build/expected.json" with { type: "json" };
import lock from "./octave-build/lock.json" with { type: "json" };
import pin from "../web/vendor/octave/manifest.json" with { type: "json" };
import inventory from "../web/vendor/octave/sources.json" with { type: "json" };

const { archives, markdown } = sourceManifest();
assert.equal(Object.keys(pin.files).length, 8);
assert.deepEqual(Object.keys(inventory.artifacts).sort(), Object.keys(pin.files).sort());
for (const [name, { sha256, wire }] of Object.entries(pin.files)) {
  assert.equal(sha256, expected.files[name].sha256);
  assert.ok(markdown.includes(`| ${name} | ${wire ? wire + ".bin" : "pending"} | ${sha256} |`));
  const mutant = structuredClone(inventory);
  delete mutant.artifacts[name];
  assert.throws(() => sourceManifest(mutant), /No Octave source entry/);
  const runtime = structuredClone(pin);
  runtime.files[name].sha256 = "0".repeat(64);
  assert.throws(() => checkRuntime(runtime, false), /artifact differs from expected.json/);
  delete runtime.files[name];
  assert.throws(() => checkRuntime(runtime, false), /build differs from expected.json/);
}
if (Object.values(pin.files).some(entry => entry.wire === null))
  assert.throws(() => distribution(), /Invalid Octave wire pin/);
else checkRuntime();
console.log("ok   all eight build outputs mapped, changed hashes and omitted artifacts rejected");

assert.equal(archives.filter(a => a.packageSha256).length, 19);
assert.equal(archives.filter(a => a.commit).length, 18);
assert.equal(archives.filter(a => a.file === "lapack-3.12.1.tar.gz").length, 1);
assert.equal(archives.find(a => a.file === "lock.json").sha256, expected.lockSha256);
assert.equal(lock.inputs.length, 233);
for (const row of lock.inputs) {
  assert.ok(row.url.startsWith("https://") && /^[0-9a-f]{64}$/.test(row.sha256));
  if (["upstream", "recipes"].includes(row.category))
    assert.ok(archives.some(a => a.url === row.url && a.sha256 === row.sha256));
}
for (const name of Object.keys(lock.unavailable)) assert.ok(markdown.includes(name));
for (const { file, sha256, url } of archives) {
  assert.ok(markdown.includes(`/source/${file}) | ${sha256} |`));
  assert.ok(markdown.includes(url));
}
for (const change of [
  d => delete d.build["lock.json"],
  d => delete d.build["build.sh"],
  d => delete d.snapshot,
  d => delete d.sources.octave,
  d => delete d.sources.splines,
  d => { d.sources["fuzzy-logic-toolkit"].sha256 = "0".repeat(64); },
  d => { d.sources.octave.url = d.sources.splines.url; },
  d => delete d.sources.libflang.recipeSha256,
  d => delete d.sources.pcre2,
  d => delete d.snapshots[d.sources.octave.revision],
  d => delete d.sources.libpng.packageSha256,
  d => { d.sources.liblapack.sha256 = "0".repeat(64); },
  d => { d.sources.octave.package = "octave-10.2.0-other"; },
]) {
  const mutant = structuredClone(inventory);
  change(mutant);
  assert.throws(() => sourceManifest(mutant), /Octave/);
}
console.log("ok   removed lock, build script, snapshot, GPL and dependency sources and changed upstream pins rejected");

if (process.argv.includes("--mirror")) {
  const result = distribution();
  assert.equal(readFileSync(join(mirror, "source/SOURCES.md"), "utf8"), result.markdown);
  execFileSync("python3", ["-B", "test_build.py"], { cwd: join(mirror, "source"), stdio: "inherit" });
  const patches = result.archives.filter(a => /^octave-\d+\.patch$/.test(a.file));
  assert.equal(patches.length, 19);
  for (const { url, file, sha256 } of patches)
    assert.ok(result.markdown.includes(url) && result.markdown.includes(`/source/${file}) | ${sha256} |`));
  for (const [change, error] of [
    [d => { d.sources.octave.sha256 = "0".repeat(64); }, /Recipe source mismatch/],
    [d => { d.sources.octave.inputs = []; }, /Missing recipe dependency/],
    [d => { d.sources.octave.inputs.pop(); }, /Compiler package mismatch/],
  ]) {
    const mutant = structuredClone(inventory);
    change(mutant);
    assert.throws(() => verifyRecipes(mirror, [], mutant), error);
  }
  console.log("ok   mirror checked against package metadata and locked snapshot, omitted dependencies rejected");
}

const dir = mkdtempSync(join(tmpdir(), "octave-sources-"));
try {
  const file = "octave-01.patch", src = join(dir, "source", file), dest = join(dir, "out");
  const sha256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
  const fixture = { archives: [{ file, sha256 }], markdown };
  mkdirSync(join(dir, "source"));
  writeFileSync(src, "abc");
  publishSources(dir, [dest], fixture);
  assert.equal(readFileSync(join(dest, "source", file), "utf8"), "abc");
  writeFileSync(src, "abd");
  assert.throws(() => publishSources(dir, [dest], fixture), /Octave SHA-256 mismatch/);
  rmSync(src);
  assert.throws(() => publishSources(dir, [dest], fixture), /ENOENT.*octave-01.patch/);
  const bytes = gzipSync("abc", { level: 9 });
  const wire = createHash("sha256").update(bytes).digest("hex");
  checkWire("fixture.so", bytes, { wire, sha256 });
  assert.throws(() => checkWire("fixture.so", bytes, { wire, sha256: wire }), /SHA-256 mismatch.*raw/);
  bytes[4] ^= 1;
  assert.throws(() => checkWire("fixture.so", bytes, { wire, sha256 }), /SHA-256 mismatch/);
  console.log("ok   changed or missing patch, incorrect raw content and altered gzip timestamp rejected");
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// The published Release: flat asset names, every byte checked, a missing or changed file named.
assert.equal(releaseBase, "https://github.com/sagemathinc/sagebrush/releases/download/octave-runtime-10.3.0-abd048e1");
assert.deepEqual(releaseAssets(), {
  "bin/xoctave.js": "xoctave.js",
  "bin/xoctave.wasm": "xoctave.wasm",
  "libxeus.so": "libxeus.so",
  "xoctave/liboctinterp.so": "liboctinterp.so",
  "xoctave/liboctave.so": "liboctave.so",
  "xoctave/libz.so": "libz.so",
  "kernel_packages/mount_0.tar.gz": "mount_0.tar.gz",
  "kernel_packages/mount_1.tar.gz": "mount_1.tar.gz",
});
assert.throws(() => releaseAssets(["bin/a.so", "lib/a.so"]), /same release asset name/);
{
  const raw = Buffer.from("runtime"), sha256 = createHash("sha256").update(raw).digest("hex");
  const asked = [];
  const get = body => async url => { asked.push(url); return body === null ? new Response("Not Found", { status: 404 }) : new Response(body); };
  for (const name of Object.keys(pin.files)) {
    const asset = `${releaseBase}/${releaseAssets()[name]}`, named = e => e.message.includes(`${name} `) && e.message.includes(asset);
    assert.deepEqual(await runtimeFile(name, { sha256 }, "", get(raw)), raw);
    assert.equal(asked.at(-1), asset);
    await assert.rejects(runtimeFile(name, { sha256 }, "", get(null)), e => named(e) && /couldn't be downloaded.*HTTP 404/.test(e.message));
    await assert.rejects(runtimeFile(name, { sha256 }, "", get("changed")), e => named(e) && /SHA-256 mismatch/.test(e.message));
  }
  await runtimeFile("xoctave/libz.so", { sha256 }, "https://mirror.example/octave/", get(raw));
  assert.equal(asked.at(-1), "https://mirror.example/octave/xoctave/libz.so");
  const local = mkdtempSync(join(tmpdir(), "octave-runtime-"));
  try {
    mkdirSync(join(local, "bin"));
    writeFileSync(join(local, "bin/xoctave.js"), raw);
    assert.deepEqual(await runtimeFile("bin/xoctave.js", { sha256 }, local), raw);
    await assert.rejects(runtimeFile("bin/xoctave.wasm", { sha256 }, local), /bin\/xoctave\.wasm couldn't be read: ENOENT/);
  } finally { rmSync(local, { recursive: true, force: true }); }
  console.log("ok   release assets mapped to their build paths, a missing or changed runtime file named");
}

const base = `/vendor/octave/${pin.version}/`;
const dist = new URL("../web/dist/index.html", import.meta.url);
const html = existsSync(dist) ? readFileSync(dist, "utf8") :
  readFileSync(new URL("../web/index.html", import.meta.url), "utf8").replaceAll("__OCTAVE_BASE__", base);
const about = html.match(/<p id="octave-info".*?<\/p>/)?.[0] ?? "";
const licenses = readFileSync(new URL("../web/vendor/octave/LICENSES", import.meta.url), "utf8");
assert.ok(about.includes("GPL-3.0-or-later") && about.includes(`href="${base}LICENSES"`));
for (const file of ["SOURCES.md", "lock.json"]) {
  const url = base + "source/" + file;
  assert.ok(about.includes(`href="${url}"`) && licenses.includes(url));
}
assert.ok(licenses.includes("GNU GENERAL PUBLIC LICENSE"));
console.log("ok   About and LICENSES point at the versioned inventory and build lock");
