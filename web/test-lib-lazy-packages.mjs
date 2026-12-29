// ci: web-browser/board-unit.2 order=131 runner=bun
// A package's pins in the browser's worker (web/lib-lazy.ts, web/lib-chunks.mts): the worker carries each package's
// registry entry without its per-file pins, and each package's directory, not each file; the pins come with the
// package's own src chunk, whose bytes the manifest pins, and are held to that chunk strictly before any of it is
// used (the SEC design conditions, #6906's size ruling).  Each check here has a mutant that fails it (the PR's list).
//   bun web/test-lib-lazy-packages.mjs
import { createHash } from "node:crypto";
import { libChunks } from "./lib-chunks.mts";

let fails = 0, checks = 0;
const ok = (c, what) => { checks++; if (!c) { fails++; console.log("FAIL " + what); } else console.log("ok   " + what); };
const sha = (b) => createHash("sha256").update(b).digest("hex");
const enc = (s) => new TextEncoder().encode(s);

const lib = { "core.py": "C = 1\n", "net/__init__.py": "N = 1\n" };
const A = "from .b import B\n", B = "B = 2\n";
const packages = {
  registry: { format: 1, modules: { networkx: "@sagebrush/networkx@1.0" }, packages: {
    "@sagebrush/networkx@1.0": { dir: "networkx", root: "py", manifest_sha256: "0".repeat(64), files: { "py/networkx/__init__.py": sha(A), "py/networkx/b.py": sha(B) } },
    "@sagebrush/other@1.0": { dir: "other", root: "py", manifest_sha256: "1".repeat(64), files: { "py/other.py": sha("O = 1\n") }, pypi: { project: "other", version: "1.0", known: [{ test: "t", reason: "r" }] } },
  } },
  files: { "networkx/py/networkx/__init__.py": A, "networkx/py/networkx/b.py": B, "other/py/other.py": "O = 1\n" },
};
const rec = { build: "b", modules: {} };
const built = libChunks(lib, { py: rec }, "b", packages);
const ref = built.manifest.chunks["pkg-networkx"].src;
const goodChunk = JSON.parse(built.chunks.get(ref.file).toString());

let n = 0;
// A fresh worker (lib-lazy is module state): the manifest, and the bytes each chunk file is fetched as
async function worker(manifest, served) {
  const g = globalThis;
  g.__SB_LIB__ = manifest;
  g.__SB_FILES__ = Object.fromEntries(Object.values(manifest.chunks).flatMap((c) => [c.src, c.pre].filter(Boolean).map((r) => [r.file, "x:" + r.file])));
  g.__SAGEBRUSH_FETCH_SYNC__ = (url) => {
    const b = served.get(url.slice(2));
    if (!b) throw new Error("HTTP 404");
    return b;
  };
  const m = await import("./lib-lazy.ts?w=" + ++n);
  return { P: g.__SAGEBRUSH_PACKAGES__, m };
}
// A build whose networkx chunk is `body` (its digest in the manifest: the trust root holds, the content is what's tested)
function withChunk(body) {
  const bytes = enc(JSON.stringify(body));
  const manifest = structuredClone(built.manifest), served = new Map(built.chunks);
  const file = `lib/pkg-networkx.src.${sha(bytes).slice(0, 16)}.json`;
  manifest.chunks["pkg-networkx"].src = { file, sha256: sha(bytes), size: bytes.length };
  served.set(file, bytes);
  return { manifest, served };
}
const refused = async (body, what, pattern) => {
  const { manifest, served } = withChunk(body);
  const { P } = await worker(manifest, served);
  let err = "";
  try { void P.registry.packages["@sagebrush/networkx@1.0"].files; } catch (e) { err = String(e.message); }
  let file = "";
  try { file = P.files["networkx/py/networkx/b.py"]; } catch (e) { file = "threw"; }
  ok(pattern.test(err) && file !== B, `${what}: refused, nothing of it installed: ${err}`);
};

// (the worker's manifest: no per-file pins, no per-file map)
ok(!JSON.stringify(built.manifest.packages).includes(sha(A)) && !JSON.stringify(built.manifest.packages).includes("py/networkx/b.py"), "the worker's manifest has neither the package's pins nor its file paths");

// (a good chunk: its pins and files, from the one checked chunk)
{
  const { P } = await worker(built.manifest, built.chunks);
  const e = P.registry.packages["@sagebrush/networkx@1.0"];
  ok(JSON.stringify(e.files) === JSON.stringify(packages.registry.packages["@sagebrush/networkx@1.0"].files), "a package's pins come from its chunk, as the registry has them");
  ok(P.files["networkx/py/networkx/b.py"] === B && Object.hasOwn(P.files, "networkx/py/networkx/__init__.py"), "...and its files");
  ok(e.manifest_sha256 === "0".repeat(64) && e.root === "py", "...the entry's other members as the registry's");
  ok(P.files["net/__init__.py"] === undefined && P.files["networkx/../core.py"] === undefined, "a library path, or one with '..', is no package's file");
}
// (a tampered chunk: its bytes not the manifest's: refused, sync and async)
{
  const served = new Map(built.chunks);
  served.set(ref.file, enc(JSON.stringify({ ...goodChunk, files: { ...goodChunk.files, "networkx/py/networkx/b.py": "evil()\n" } })));
  const { P, m } = await worker(built.manifest, served);
  await m.prefetchMode("networkx-mode", async (url) => served.get(url.slice(2)), () => {});
  let err = "";
  try { void P.registry.packages["@sagebrush/networkx@1.0"].files; } catch (e) { err = String(e.message); }
  ok(/not the chunk this worker was built with/.test(err), "a tampered chunk is refused: " + err);
  const built2 = libChunks(lib, { py: rec, mode: { build: "b", modules: { "py|networkx": { path: "pkg:networkx/py/networkx/__init__.py", code: "", lineMap: [] } } } }, "b", packages);
  const tampered = new Map(built2.chunks);
  const r2 = built2.manifest.chunks["pkg-networkx"].src;
  tampered.set(r2.file, enc(JSON.stringify({ ...JSON.parse(built2.chunks.get(r2.file).toString()), files: { "networkx/py/networkx/__init__.py": "evil()\n", "networkx/py/networkx/b.py": B } })));
  built2.manifest.modes = { sage: ["pkg-networkx"] };
  const w2 = await worker(built2.manifest, tampered);
  await w2.m.prefetchMode("sage", async (url) => tampered.get(url.slice(2)), () => {});
  let err2 = "";
  try { void w2.P.files["networkx/py/networkx/__init__.py"]; } catch (e) { err2 = String(e.message); }
  ok(/not the chunk/.test(err2), "the async prefetch with a tampered (cached) chunk installs nothing; the next use refuses it: " + err2);
}
// (the pins held to the chunk strictly: each refuses the whole package)
await refused({ ...goodChunk, files: { "networkx/py/networkx/__init__.py": A } }, "a pinned file missing from the chunk", /pinned but not there/);
await refused({ ...goodChunk, files: { ...goodChunk.files, "networkx/py/networkx/c.py": "C = 3\n" } }, "an extra, unpinned file", /has no pin/);
await refused({ ...goodChunk, pins: { ...goodChunk.pins, files: "not an object" } }, "pins that aren't an object", /no pins/);
await refused({ ...goodChunk, pins: { ...goodChunk.pins, files: { ...goodChunk.pins.files, "py/networkx/b.py": "XYZ" } } }, "a pin that isn't 64 hex digits", /64 hex digits/);
await refused({ ...goodChunk, pins: { ...goodChunk.pins, id: "@sagebrush/other@1.0" } }, "another package's pins", /not this package's/);
for (const [bad, what] of [["networkx/py/../../core.py", "'..'"], ["networkx//py/x.py", "an empty segment"], ["networkx/py\\x.py", "a backslash"], ["networkx/./x.py", "'.'"]]) {
  await refused({ ...goodChunk, files: { ...goodChunk.files, [bad]: "x" } }, `a path with ${what} in the chunk`, /not one of its own paths/);
}
await refused({ ...goodChunk, files: { ...goodChunk.files, "other/py/other.py": "evil()\n" } }, "another package's path in the chunk", /not one of its own paths/);
await refused({ ...goodChunk, files: { ...goodChunk.files, "net/__init__.py": "evil()\n" } }, "a library path in the chunk (net, beside networkx)", /not one of its own paths/);
{
  // (a leading "/": in the pins, as the files' would be "networkx//..." above)
  await refused({ ...goodChunk, pins: { ...goodChunk.pins, files: { ...goodChunk.pins.files, "/etc/x": "a".repeat(64) } } }, "a pin with a leading '/'", /not one of its own paths/);
}
{
  // (a library path under a package's directory, which scripts/packages.mjs refuses to build: still never the package's)
  const lib2 = { ...lib, "networkx/evil.py": "E = 1\n" };
  const b2 = libChunks(lib2, { py: rec }, "b", packages);
  const body = { ...goodChunk, files: { ...goodChunk.files, "networkx/evil.py": "evil()\n" }, pins: { ...goodChunk.pins, files: { ...goodChunk.pins.files, "evil.py": sha("evil()\n") } } };
  const bytes = enc(JSON.stringify(body));
  const manifest = structuredClone(b2.manifest), served = new Map(b2.chunks);
  const file = `lib/pkg-networkx.src.${sha(bytes).slice(0, 16)}.json`;
  manifest.chunks["pkg-networkx"].src = { file, sha256: sha(bytes), size: bytes.length };
  served.set(file, bytes);
  const { P } = await worker(manifest, served);
  let err = "";
  try { void P.registry.packages["@sagebrush/networkx@1.0"].files; } catch (e) { err = String(e.message); }
  ok(/not one of its own paths/.test(err), "a path the library owns, under the package's directory, is refused in its chunk: " + err);
}
await refused({ ...goodChunk, files: { ...goodChunk.files, "networkx/py/x\0.py": "x" } }, "a path with NUL in the chunk", /not one of its own paths/);
// (a package's compiled code: only its own paths, "pkg:<dir>/...", by directory at the segment boundary)
{
  const pre = { build: "b", group: "pkg-networkx", kind: "pre", modules: {
    "py|networkx": { path: "pkg:networkx/py/networkx/__init__.py", code: "(own)", lineMap: [] },
    "py|other": { path: "pkg:other/py/other.py", code: "(other's)", lineMap: [] },
    "py|net": { path: "pkg:net/__init__.py", code: "(lib's)", lineMap: [] },
    "py|dots": { path: "pkg:networkx/../core.py", code: "(dots)", lineMap: [] },
  } };
  const bytes = enc(JSON.stringify(pre));
  const manifest = structuredClone(built.manifest), served = new Map(built.chunks);
  const file = `lib/pkg-networkx.pre.${sha(bytes).slice(0, 16)}.json`;
  manifest.chunks["pkg-networkx"].pre = { file, sha256: sha(bytes), size: bytes.length };
  served.set(file, bytes);
  await worker(manifest, served);
  void globalThis.__SAGEBRUSH_PACKAGES__.registry.packages["@sagebrush/networkx@1.0"].files;
  const got = Object.keys(globalThis.__SAGEBRUSH_PRECOMPILED__.modules);
  ok(JSON.stringify(got) === JSON.stringify(["py|networkx"]), "its pre chunk installs only its own paths' code: " + JSON.stringify(got));
}

// (a PyPI package's known differences: in its chunk, not in the worker, and there when they are asked for)
{
  const { P } = await worker(built.manifest, new Map(built.chunks));
  const p = P.registry.packages["@sagebrush/other@1.0"].pypi;
  ok(!/"known"/.test(JSON.stringify(built.manifest)) && !/"known"/.test(JSON.stringify(P.registry)) && p.version === "1.0" && JSON.stringify(p.known) === '[{"test":"t","reason":"r"}]' && P.registry.packages["@sagebrush/networkx@1.0"].pypi === undefined, "a package's known differences are read from its own chunk: " + JSON.stringify(p.known));
}

// (the registry's JSON, as importlib.metadata and the docs search read it: no pins, and no package fetched, so a query
// about one package works with another's chunk unavailable)
{
  let fetched = 0;
  const served = new Map(built.chunks);
  served.delete(built.manifest.chunks["pkg-other"].src.file);
  const counting = new Map([...served].map(([k, v]) => [k, v]));
  const { manifest } = { manifest: built.manifest };
  const g = globalThis;
  const { P } = await worker(manifest, new Map([...counting].map(([k, v]) => [k, v])));
  const real = g.__SAGEBRUSH_FETCH_SYNC__;
  g.__SAGEBRUSH_FETCH_SYNC__ = (url) => (fetched++, real(url));
  let json = { packages: {} };
  try { json = JSON.parse(JSON.stringify(P.registry)); } catch (e) { fetched = String(e.message); }
  ok(fetched === 0 && Object.keys(json.packages).length === 2 && Object.values(json.packages).every((e) => !("files" in e)) && json.packages["@sagebrush/networkx@1.0"].root === "py", "the registry's JSON fetches no package's chunk and carries no pins, another package's chunk missing: " + fetched);
  void P.files["networkx/py/networkx/b.py"];
  ok(JSON.stringify(Object.keys(P.files).sort()) === JSON.stringify(["networkx/py/networkx/__init__.py", "networkx/py/networkx/b.py"]), "the package files installed so far are enumerable: " + JSON.stringify(Object.keys(P.files)));
}
// (a refused package's compiled code: never installed, the async prefetch's included, which may have it first)
{
  const pre = { build: "b", group: "pkg-networkx", kind: "pre", modules: { "py|networkx": { path: "pkg:networkx/py/networkx/__init__.py", code: "(own)", lineMap: [] } } };
  const preBytes = enc(JSON.stringify(pre));
  const { manifest, served } = withChunk({ ...goodChunk, pins: { ...goodChunk.pins, files: { ...goodChunk.pins.files, "py/networkx/b.py": "XYZ" } } });
  const file = `lib/pkg-networkx.pre.${sha(preBytes).slice(0, 16)}.json`;
  manifest.chunks["pkg-networkx"].pre = { file, sha256: sha(preBytes), size: preBytes.length };
  served.set(file, preBytes);
  manifest.modes = { sage: ["pkg-networkx"] };
  const { m } = await worker(manifest, served);
  const reported = [];
  m.onChunkInstalled((f) => reported.push(f));
  globalThis.__SB_FILES__ = undefined;
  globalThis.__SB_BASE__ = "http://x/";
  await m.prefetchMode("sage", async (url) => served.get(url.replace("http://x/", "")), () => {});
  ok(Object.keys(globalThis.__SAGEBRUSH_PRECOMPILED__.modules).length === 0 && reported.length === 0, "a refused package's compiled code is not installed by the async prefetch: " + JSON.stringify([Object.keys(globalThis.__SAGEBRUSH_PRECOMPILED__.modules), reported]));
  globalThis.__SB_BASE__ = undefined;
}
console.log(`${checks - fails}/${checks} checks passed`);
if (fails) process.exit(1);
