// ci: checks.3 order=134 test
// The vendored PDF.js files (web/vendor/pdfjs): each one's bytes as provenance.json records them, the package's
// Apache-2.0 license, its notice in NOTICE.md and the package notices' generator, and no local path in any of them.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const root = fileURLToPath(new URL("..", import.meta.url));
const dir = join(root, "web/vendor/pdfjs");
const read = (f) => readFileSync(join(dir, f));
const sha = (b) => createHash("sha256").update(b).digest("hex");
const VERSION = "6.5.438";
test("the pinned PDF.js files are the registry package's, byte for byte as provenance records them", () => {
  const p = JSON.parse(read("provenance.json"));
  assert.equal(p.format, "sagebrush-pdfjs-vendor-1");
  assert.equal(p.package, "pdfjs-dist");
  assert.equal(p.version, VERSION);
  assert.equal(p.license, "Apache-2.0");
  assert.equal(p.tarball, `https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-${VERSION}.tgz`);
  assert.match(p.tarball_integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
  assert.deepEqual(Object.keys(p.files).sort(), ["LICENSE", "pdf.min.mjs", "pdf.worker.min.mjs"]);
  for (const [f, d] of Object.entries(p.files)) {
    const b = read(f);
    assert.equal(sha(b), d.sha256, `${f}: sha256`);
    assert.equal(b.length, d.bytes, `${f}: bytes`);
  }
  // (only these files and their notes are vendored: no fonts, cMaps or wasm)
  assert.deepEqual(readdirSync(dir).sort(), ["LICENSE", "README.md", "pdf.min.mjs", "pdf.worker.min.mjs", "provenance.json"]);
  // (the display layer's own version, and its license header)
  for (const f of ["pdf.min.mjs", "pdf.worker.min.mjs"]) {
    const text = read(f).toString();
    assert.match(text.slice(0, 1200), /Copyright 2024 Mozilla Foundation[\s\S]*Licensed under the Apache License, Version 2\.0/, `${f}: its license header`);
  }
  assert.ok(read("pdf.min.mjs").toString().includes(`"${VERSION}"`), "pdf.min.mjs is version " + VERSION);
});
test("the license is Apache-2.0, and it reaches the package notices", () => {
  const license = read("LICENSE").toString();
  assert.match(license, /^\s*Apache License\s+Version 2\.0, January 2004/);
  assert.match(license, /END OF TERMS AND CONDITIONS\s*$/);
  const readme = read("README.md").toString();
  assert.ok(readme.includes(`PDF.js ${VERSION}`) && readme.includes("Apache-2.0") && readme.includes("@napi-rs/canvas"), "README.md names the version, the license and the unused native dependency");
  const notice = readFileSync(join(root, "NOTICE.md"), "utf8");
  assert.ok(notice.includes(`\n### PDF.js ${VERSION} (Apache-2.0)\n`), "NOTICE.md has its section");
  const gen = readFileSync(join(root, "scripts/third-party-notices.mjs"), "utf8");
  assert.match(gen, /pdfjs: \(\) => section\("PDF\.js"\) \+ "\\n\\n" \+ readFileSync\(join\(root, "web\/vendor\/pdfjs\/LICENSE"\)/);
  assert.match(gen, /file: "packages\/sagebrush\/THIRD-PARTY-NOTICES\.txt"[^\n]*"pdfjs"/);
  // (no dependency on the package: the vendored files are the only copy)
  for (const f of ["package.json", "pnpm-lock.yaml"]) assert.ok(!readFileSync(join(root, f), "utf8").includes("pdfjs-dist"), `${f} doesn't name pdfjs-dist`);
});
test("no local path in the vendored files", () => {
  for (const f of readdirSync(dir)) assert.doesNotMatch(read(f).toString(), /[/](?:scratch|home)[/]/, f);
});
