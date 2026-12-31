// ci: checks.6 order=38
// scripts/kept-pkgsets.mjs: a kept package set goes into the build only whole, and as its name says; else the build stops
// in words, and nothing is copied.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addKeptSets } from "./kept-pkgsets.mjs";

const sha = (b) => createHash("sha256").update(b).digest("hex");
const top = mkdtempSync(join(tmpdir(), "sb-kept-sets-"));
let n = 0;
/** A build with the package files `files`, and a kept index naming `names` of them. */
function made(files, names = files, name = null) {
  const d = join(top, String(n++)), from = join(d, "kept"), dist = join(d, "dist");
  for (const x of [from, join(dist, "pkg"), join(dist, "pkgset")]) mkdirSync(x, { recursive: true });
  for (const f of files) writeFileSync(join(dist, "pkg", sha(f) + ".json"), f);
  const index = JSON.stringify({ packages: Object.fromEntries(names.map((f, i) => [`p${i}`, { src: { sha256: sha(f), size: f.length }, pre: {} }])) }), S = sha(index);
  writeFileSync(join(from, (name ?? S) + ".json"), index);
  writeFileSync(join(dist, "pkgset", "latest.json"), "{}");
  return { from, dist, S, index, sets: () => readdirSync(join(dist, "pkgset")) };
}
try {
  const good = made(["one", "two", "three"], ["one", "two"]);
  assert.deepEqual(addKeptSets(good.from, good.dist), [good.S]);
  assert.deepEqual(good.sets().sort(), [good.S + ".json", "latest.json"].sort());
  assert.equal(readFileSync(join(good.dist, "pkgset", good.S + ".json"), "utf8"), good.index);

  const stops = (m, words) => { assert.throws(() => addKeptSets(m.from, m.dist), words); assert.deepEqual(m.sets(), ["latest.json"]); };
  stops(made(["one"], ["one", "two"]), new RegExp(`this build has no pkg/${sha("two")}\\.json, which it names for p1 .*take the set out of web/pkgsets/`));
  stops(made(["one"], ["one"], "a".repeat(64)), /its name is not the SHA-256 of its bytes/);
  stops(made(["one"], ["one"], "readme"), /its name is not the SHA-256 of its bytes/);
  const other = made(["one"]);
  writeFileSync(join(other.dist, "pkg", sha("one") + ".json"), "eno");
  stops(other, /is not the file it names for p0/);

  // (the repository's own: each named by its bytes, and the build adds them after the set it names in latest.json)
  const kept = new URL("../web/pkgsets/", import.meta.url), files = readdirSync(kept);
  assert.ok(files.length > 0);
  for (const f of files) assert.equal(f, sha(readFileSync(new URL(f, kept))) + ".json");
  const build = readFileSync(new URL("../web/build.ts", import.meta.url), "utf8");
  const [latest, add, copy] = ['join(DIST, "pkgset", "latest.json")', 'addKeptSets(join(here, "pkgsets"), DIST);', 'cpSync(join(DIST, d), join(siteDir, "public", d)'].map((x) => build.indexOf(x));
  assert.ok(0 < latest && latest < add && add < copy, "web/build.ts adds the kept sets before the site's copy");
} finally { rmSync(top, { recursive: true, force: true }); }
console.log("kept-pkgsets: ok");
