// Build pyjs as one JavaScript file with the Python library embedded, and
// from it self-contained executables.
//
//   node scripts/build-cli.mjs           build/cli/pyjs.cjs (run with node or bun)
//   node scripts/build-cli.mjs --sea     + build/cli/pyjs-node   (Node single executable)
//   node scripts/build-cli.mjs --bun     + build/cli/pyjs-bun    (bun build --compile; --target=<triple>, also several, cross-compiles)
//   node scripts/build-cli.mjs --deno    + build/cli/pyjs-deno   (deno compile; --target=<triple> cross-compiles)
//   node scripts/build-cli.mjs --sandbox + build/cli/pyjs-sandbox (deno compile with no permissions:
//                                          no files, env, network or subprocesses; programs on stdin)
//
// The bundle is made by Bun (fast TypeScript bundler); the Python files in
// lib/ become globalThis.__PYJS_LIB__ (see libDir() in src/compile.ts).
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { gzipSync } from "node:zlib";
import { licenceFiles } from "./licence-files.mjs";
import { algosSide } from "./algos-archive.mjs";
import { SIDE_FILE, sidecarFrom, writeSidecar } from "./cli-sidecar.mjs";
import { buildId as computeBuildId, libFiles } from "./build-id.mjs";
import { mkdtempSync, copyFileSync, existsSync } from "node:fs";
import { parseAllow, sandboxEntry } from "./sandbox-env.mjs";
import { asciiSource } from "./ascii-source.mjs";
import { assertNoCloudInputs } from "./check-no-server-imports.mjs";
import { fileURLToPath } from "node:url";

// deno compile embeds node_modules when it finds a package.json above the
// entry point; compile a copy of the bundle from an empty directory.  With
// `launcher`, the entry is the launcher (packages/sagebrush/bin/sagebrush.cjs,
// which runs a program in a worker thread so that Ctrl-C reaches it), and the
// bundle, beside it as pyjs.cjs, is included.  With `entryText`, the entry is that text (the sandbox's).
function denoCompile(flags, exe, launcher = false, entryText = null) {
  const dir = mkdtempSync(join(tmpdir(), "sagebrush-deno-"));
  if (launcher) {
    copyFileSync(bundle, join(dir, "pyjs.cjs"));
    copyFileSync(join(out, "sagebrush-latex.cjs"), join(dir, "sagebrush-latex.cjs"));
    copyFileSync(join(root, "packages", "sagebrush", "bin", "sagebrush.cjs"), join(dir, "sagebrush.cjs"));
    copyFileSync(join(out, packs.file), join(dir, packs.file));
    flags = [...flags, "--include", join(dir, "pyjs.cjs"), "--include", join(dir, "sagebrush-latex.cjs"), "--include", join(dir, packs.file)];
  } else if (entryText !== null) writeFileSync(join(dir, "sagebrush.cjs"), entryText);
  else copyFileSync(bundle, join(dir, "sagebrush.cjs"));
  run("deno", ["compile", "--no-check", "--no-config", ...flags, "-o", exe, join(dir, "sagebrush.cjs")], { cwd: dir });
  // Windows targets get ".exe" appended.
  return existsSync(exe) ? exe : exe + ".exe";
}

// (a sandbox grant that can't be taken is refused before anything is built)
if (process.argv.includes("--sandbox")) parseAllow(process.env.PYJS_SANDBOX_ALLOW);

const root = fileURLToPath(new URL("..", import.meta.url));
const out = join(root, "build", "cli");
mkdirSync(out, { recursive: true });
// (the one-file programs carry a Bun: that one, and the one that makes them, are checked first, scripts/bun-runtimes.mjs)
const bunRuntimes = process.argv.includes("--bun") ? await import("./bun-runtimes.mjs") : null;
bunRuntimes?.checkBun();
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", cwd: root, ...opts });
// (the npm package's bundles take no input from web/cloud/, which is MS-RSL: scripts/check-no-server-imports.mjs;
// bun build's metafile keys its inputs relative to the working directory, root)
const noCloudInputs = (meta) => assertNoCloudInputs(Object.keys(JSON.parse(readFileSync(meta, "utf8")).inputs ?? {}), meta, root, root);

// 1. The Python library, as a JS object.
const lib = libFiles(root);
const version = JSON.parse(readFileSync(join(root, "packages", "sagebrush", "package.json"), "utf8")).version;
// The licenses and third-party notices, for `sagebrush --licenses` (the
// standalone executables are one file, with no room for a NOTICE beside it)
const notices = licenceFiles(root);
// The build id names this compiler and library for the per-user compile
// cache (src/compile.ts): a hash of src/ and lib/.
// (scripts/build-id.mjs: the compiler, runtime and library, hashed)
const buildId = computeBuildId(root, lib);
// (the library itself gzipped, base64: src/lib-embed.ts decodes it once, when src/compile.ts first reads
// __PYJS_LIB__ at startup; a quarter of the bundle otherwise)
// (and the files scripts/lazy-lib.mjs lists in a second one, decoded on the first import of one of them)
// (and each keyed family, design/rill.md §6.3, in a blob of its own: scripts/lazy-lib.mjs LAZY_FAMILIES)
const { isLazyLib, familyOf } = await import("./lazy-lib.mjs");
const eagerLib = {}, lazyLib = {}, familyLibs = {};
for (const [k, v] of Object.entries(lib)) {
  const fam = familyOf(k);
  if (fam !== null) (familyLibs[fam] ??= {})[k] = v;
  else (isLazyLib(k) ? lazyLib : eagerLib)[k] = v;
}
const gzipLib = (files) => {
  const bytes = gzipSync(Buffer.from(JSON.stringify(files), "utf8"), { level: 9 });
  // (deterministic: node's gzip header has no file name (FLG 0) and MTIME 0; asserted, as no option sets them)
  if (bytes[3] !== 0 || bytes.readUInt32LE(4) !== 0) throw new Error("lib.gen.js: the library's gzip header has a name or a time");
  return bytes.toString("base64");
};
const libGz = gzipLib(eagerLib);
const lazyNames = Object.keys(lazyLib);
const lazyGz = lazyNames.length ? gzipLib(lazyLib) : null;
const families = Object.fromEntries(Object.keys(familyLibs).sort().map((k) => [k, [gzipLib(familyLibs[k]), Object.keys(familyLibs[k])]]));
const famArg = Object.keys(families).length ? `, ${JSON.stringify(families)}` : "";
const lazyArgs = lazyGz === null ? (famArg ? `, undefined, undefined${famArg}` : "") : `, ${JSON.stringify(lazyGz)}, ${JSON.stringify(lazyNames)}${famArg}`;
// (the split, for the size marker's reason: daybreak2's P3a requirement)
const srcBytes = (files) => Object.values(files).reduce((n, t) => n + Buffer.byteLength(t, "utf8"), 0);
console.log(`lib.gen.js: eager ${Object.keys(eagerLib).length} files, ${libGz.length} B base64; lazy ${lazyNames.length} files, ${lazyGz?.length ?? 0} B base64 (${srcBytes(lazyLib)} B of source), names list ${JSON.stringify(lazyNames).length} B`);
for (const [k, [gz, names]] of Object.entries(families)) console.log(`lib.gen.js: family ${k}: ${names.length} files, ${gz.length} B base64 (${srcBytes(familyLibs[k])} B of source)`);
writeFileSync(join(out, "lib.gen.js"), `import { installEmbeddedLib } from "../../src/lib-embed";\nglobalThis.__SAGEBRUSH_BUILD_ID__ = ${JSON.stringify(buildId)};\nglobalThis.__SAGEBRUSH_VERSION__ = ${JSON.stringify(version)};\ninstallEmbeddedLib(globalThis, ${JSON.stringify(libGz)}${lazyArgs});\nglobalThis.__SAGEBRUSH_NOTICES__ = ${JSON.stringify(notices)};\n`);
// (the same without the library, for the browser's worker, which fetches it
// in chunks: web/lib-lazy.ts; and without the licence texts, which are a file beside the worker: web/build.ts)
writeFileSync(join(out, "lib-meta.gen.js"), `globalThis.__SAGEBRUSH_BUILD_ID__ = ${JSON.stringify(buildId)};\nglobalThis.__SAGEBRUSH_VERSION__ = ${JSON.stringify(version)};\n`);
// The packages (packages/<name>/, scripts/packages.mjs): the registry and
// their files, which src/compile.ts imports on a sys.path miss after
// checking each against the registry's SHA-256
const { readPackages, packagesGenSource } = await import("./packages.mjs");
const packages = readPackages(root);
if (JSON.stringify(packages.registry, null, 2) + "\n" !== readFileSync(join(root, "packages", "registry.json"), "utf8")) throw new Error("packages/registry.json is out of date: run node scripts/packages.mjs");
// (each package's files in a gzip blob of its own, decoded on the first read of one of them, never at startup:
// scripts/packages.mjs packagesGenSource, src/lib-embed.ts installEmbeddedPackages)
writeFileSync(join(out, "packages.gen.js"), packagesGenSource(packages));
// The engines (wasm/sagebrush-engine.wasm), embedded: the bundle stays one file.
// (and the PNG module, wasm/sagebrush-raster.wasm, decoded when a PNG is
// first written or read: src/runtime/raster.ts; the multiprecision core,
// wasm/sagebrush-mp.wasm, at mpmath's first call into it: src/runtime/mpcore.ts;
// and engine/nd's numerics
// module, wasm/sagebrush-nd.wasm, at np.linalg.cholesky's first call:
// src/runtime/nd.ts; and the decision-tree kernel, wasm/sagebrush-skltree.wasm, at the
// first sagebrush.skltree.dataset: src/runtime/skltree.ts)
// (and nd's thread-pool helper, src/runtime/nd-helper.ts: the code each helper thread of nd.ts's pool runs, as a
// worker_threads Worker; one copy)
const ndHelper = execFileSync("bun", ["build", join(root, "src", "runtime", "nd-helper.ts"), "--target=node", "--format=esm", "--minify"], { cwd: root, encoding: "utf8" });
writeFileSync(join(out, "engine.gen.js"), `globalThis.__SAGEBRUSH_ENGINE__ = ${JSON.stringify(readFileSync(join(root, "wasm", "sagebrush-engine.wasm")).toString("base64"))};\n` +
  `globalThis.__SAGEBRUSH_RASTER__ = ${JSON.stringify(readFileSync(join(root, "wasm", "sagebrush-raster.wasm")).toString("base64"))};\n` +
  `globalThis.__SAGEBRUSH_MP__ = ${JSON.stringify(readFileSync(join(root, "wasm", "sagebrush-mp.wasm")).toString("base64"))};\n` +
  `globalThis.__SAGEBRUSH_ND__ = ${JSON.stringify(readFileSync(join(root, "wasm", "sagebrush-nd.wasm")).toString("base64"))};\n` +
  `globalThis.__SAGEBRUSH_SKLTREE__ = ${JSON.stringify(readFileSync(join(root, "wasm", "sagebrush-skltree.wasm")).toString("base64"))};\n` +
  `globalThis.__SAGEBRUSH_ND_HELPER__ = ${JSON.stringify(ndHelper)};\n`);
// The packs' modules (engine/algos-<area>), compressed, in a file beside the bundle, sagebrush-algos.bin, each read at the
// first call of one of its kernels (src/runtime/algos-modules.ts); the bundle has only where each is and its SHA-256.  An
// executable, which is one file, has that file's bytes in it (algosInline).
const packs = await algosSide(readFileSync(join(root, "wasm", "sagebrush-algos.wasm")));
writeFileSync(join(out, packs.file), packs.blob);
writeFileSync(join(out, "algos-side.gen.js"), `globalThis.__SAGEBRUSH_ALGOS_SIDE__ = ${JSON.stringify({ file: packs.file, areas: packs.areas })};\n`);
const algosInline = `globalThis.__SAGEBRUSH_ALGOS_BIN__ = ${JSON.stringify(packs.blob.toString("base64"))};\n`;
// The notebook page for `sagebrush notebook` (src/notebook.ts), from web/dist
// (`bun web/build.ts`, which needs lib.gen.js: so on a fresh checkout run this
// script, the web build, then this script again).  Python runs natively
// there, so the page's worker and the wasm engines are not needed.
const web = {};
const webDir = join(root, "web", "dist");
for (const f of ["index.html", "sagebrush-app.js", "sagebrush-console.js", "sagebrush-math.js", "sagebrush-myst.js", "sagebrush-plotly.js", "sagebrush-viewer3d.js", "sagebrush-viewer3d-xr.js", "sagebrush-mdeditor.js", "sagebrush-graphview.js", "sagebrush-history.js", "sagebrush-gradescope.js", "sagebrush-code.js", "sagebrush-analyze.js", "sagebrush-remote.js", "sagebrush-export.js", "sagebrush-export-worker.js", "docs-index.json", "THIRD-PARTY-NOTICES.txt"]) {
  if (existsSync(join(webDir, f))) web[f] = readFileSync(join(webDir, f)).toString("base64");
}
// (the site's early-alpha notice is for sagebrush.space, not the page `sagebrush notebook` serves on this
// machine: its script tag and comment are taken out, web/alpha-banner.js)
if (web["index.html"]) {
  const page = Buffer.from(web["index.html"], "base64").toString("utf8");
  const without = page.replace(/<!-- the early-alpha notice[^\n]*-->\n<script src="\/alpha-banner\.js" defer><\/script>\n/, "");
  // (the script's own name: the page's CSS also names the notice's height, --sb-alpha-banner)
  if (page.includes("/alpha-banner.js") && without.includes("/alpha-banner.js")) throw new Error("build-cli: the early-alpha notice's tag in web/dist/index.html changed; update its removal here");
  web["index.html"] = Buffer.from(without, "utf8").toString("base64");
}
// (`sagebrush board open`'s page, src/board-open.ts: the frame other sites show a board in, gzipped (1.4 MB, of
// which it serves only one copy; its scripts are text: 43%), and the policy the site serves it with, in _headers)
if (existsSync(join(webDir, "frame/board/index.html"))) web["frame/board/index.html.gz"] = gzipSync(readFileSync(join(webDir, "frame/board/index.html")), { level: 9 }).toString("base64");
if (existsSync(join(webDir, "_headers"))) web["_headers"] = readFileSync(join(webDir, "_headers")).toString("base64");
const katexDir = join(webDir, "katex");
const walkKatex = (dir) => {
  for (const f of existsSync(dir) ? readdirSync(dir) : []) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walkKatex(p);
    // (keyed with "/" on every system, as the page asks for them)
    else web[relative(webDir, p).split(sep).join("/")] = readFileSync(p).toString("base64");
  }
};
walkKatex(katexDir);
if (!web["index.html"]) console.log("note: no web/dist/index.html: `sagebrush notebook` will not be available in this bundle");
writeFileSync(join(out, "web.gen.js"), web["index.html"] ? `globalThis.__SAGEBRUSH_WEB__ = ${JSON.stringify(web)};\n` : "");
// The page's sidecar (#18145, scripts/cli-sidecar.mjs): the LaTeX editor's modules and the examples gallery's files as
// one file beside the bundle, page-sidecar.bin, and their manifest (each file's parts' offsets and sha256s), embedded in
// the bundle (src/notebook.ts serves exactly its names, each read checked against its sha256s). Not inlined: the bundle's size is
// unchanged but for the manifest.
const side = sidecarFrom(webDir, join(root, "examples"));
writeSidecar(join(out, SIDE_FILE), side);
writeFileSync(join(out, "web-side.gen.js"), `globalThis.__SAGEBRUSH_WEB_SIDE__ = ${JSON.stringify({ file: SIDE_FILE, files: side.files })};\n`);
// The function catalog (catalog/SCHEMA.md), for search away from a source
// tree: {mode: {groups: {group: entries}, missing: [names]}} as JSON text, in
// the CLI only (the browser worker imports lib.gen.js, not this).
const catalog = {};
const catalogDir = join(root, "catalog");
for (const mode of existsSync(catalogDir) ? readdirSync(catalogDir).sort() : []) {
  const d = join(catalogDir, mode);
  if (!statSync(d).isDirectory()) continue;
  const groups = {};
  for (const f of readdirSync(d).sort()) if (f.endsWith(".json")) groups[f.slice(0, -".json".length)] = JSON.parse(readFileSync(join(d, f), "utf8"));
  const miss = existsSync(join(d, "missing.txt")) ? readFileSync(join(d, "missing.txt"), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")) : [];
  // (a mode with only the real system's names, upstream.txt, has no catalog: those are the web search's only,
  // web/upstream-names.mts)
  if (Object.keys(groups).length || miss.length) catalog[mode] = { groups, missing: miss };
}
// (and the commit it is built from, for the catalog's links to the source,
// lib/_catalog.py source_url: only from a clean tree, whose lines are that
// commit's; none otherwise)
let commit = null;
try {
  const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8" }).trim();
  if (git("status", "--porcelain", "--untracked-files=no") === "") commit = git("rev-parse", "HEAD");
} catch {
  // (no git: no links)
}
writeFileSync(join(out, "catalog.gen.js"), `globalThis.__SAGEBRUSH_CATALOG__ = ${JSON.stringify(JSON.stringify(catalog))};\nglobalThis.__SAGEBRUSH_COMMIT__ = ${JSON.stringify(commit)};\n`);
writeFileSync(join(out, "entry.ts"), `import "./lib.gen.js";\nimport "./packages.gen.js";\nimport "./engine.gen.js";\nimport "./algos-side.gen.js";\nimport "./web.gen.js";\nimport "./web-side.gen.js";\nimport "./catalog.gen.js";\nimport "../../src/cli";\n`);

// 2. One CommonJS file for Node 22+ and Bun.
run("bun", ["build", join(out, "entry.ts"), "--target=node", "--format=cjs", "--minify-syntax", "--minify-whitespace",
  "--outfile", join(out, "pyjs.cjs"), "--metafile=" + join(out, "pyjs.meta.json")]);
noCloudInputs(join(out, "pyjs.meta.json"));
const bundle = join(out, "pyjs.cjs");
// (in ASCII: scripts/ascii-source.mjs says why)
writeFileSync(bundle, "#!/usr/bin/env node\n" + asciiSource(readFileSync(bundle, "utf8").replace(/^#!.*\n/, "")));
// 2b. `sagebrush latex` (src/latex-cli.ts: the LaTeX editor's engine, KaTeX and its WOFF2 fonts) in a file of its own,
// sagebrush-latex.cjs beside the bundle, which loads it only for that command (src/cli.ts loadLatex)
{
  const kdir = join(root, "node_modules", "katex", "dist");
  const fonts = {};
  for (const f of readdirSync(join(kdir, "fonts")).sort()) if (f.endsWith(".woff2")) fonts[f] = readFileSync(join(kdir, "fonts", f)).toString("base64");
  writeFileSync(join(out, "latex-assets.gen.js"), `globalThis.__SAGEBRUSH_LATEX_ASSETS__ = ${JSON.stringify({ css: readFileSync(join(kdir, "katex.min.css"), "utf8"), fonts })};\n`);
  writeFileSync(join(out, "latex-entry.ts"), `import "./latex-assets.gen.js";\nexport { latexCommand } from "../../src/latex-cli";\n`);
  run("bun", ["build", join(out, "latex-entry.ts"), "--target=node", "--format=cjs", "--minify-syntax", "--minify-whitespace", "--outfile", join(out, "sagebrush-latex.cjs"), "--metafile=" + join(out, "latex.meta.json")]);
  noCloudInputs(join(out, "latex.meta.json"));
  writeFileSync(join(out, "sagebrush-latex.cjs"), asciiSource(readFileSync(join(out, "sagebrush-latex.cjs"), "utf8")));
}
// The launcher (packages/sagebrush/bin/sagebrush.cjs, the npm package's
// command): Node's compile cache on, and a program run in a worker thread so
// that Ctrl-C raises KeyboardInterrupt in it.
writeFileSync(join(out, "pyjs"), readFileSync(join(root, "packages", "sagebrush", "bin", "sagebrush.cjs"), "utf8"), { mode: 0o755 });
// The npm package `sagebrush` (packages/sagebrush) ships this bundle.
mkdirSync(join(root, "packages", "sagebrush", "dist"), { recursive: true });
writeFileSync(join(root, "packages", "sagebrush", "dist", "sagebrush.cjs"), readFileSync(bundle, "utf8").replace(/^#!.*\n/, ""));
copyFileSync(join(out, "sagebrush-latex.cjs"), join(root, "packages", "sagebrush", "dist", "sagebrush-latex.cjs"));
// (and the page's sidecar beside it, part of the release artifact: the npm package's files list has it)
writeSidecar(join(root, "packages", "sagebrush", "dist", SIDE_FILE), side);
copyFileSync(join(out, packs.file), join(root, "packages", "sagebrush", "dist", packs.file));
// (checked on the files as they ship: whatever is added to them later must go through asciiSource too)
for (const f of [bundle, join(out, "sagebrush-latex.cjs"), join(root, "packages", "sagebrush", "dist", "sagebrush.cjs")]) if (/[^\x00-\x7f]/.test(readFileSync(f, "utf8"))) throw new Error(`build-cli: ${f} has a character outside ASCII: each start would read all of it as two-byte text (scripts/ascii-source.mjs)`);
console.log(`bundle: ${bundle} (${(statSync(bundle).size / 1e6).toFixed(2)} MB, ${Object.keys(lib).length} library files); sagebrush-latex.cjs ${(statSync(join(out, "sagebrush-latex.cjs")).size / 1e6).toFixed(2)} MB`);

// 3a. Node single executable application (node --build-sea, Node >= 25.5).
if (process.argv.includes("--sea")) {
  const cfg = join(out, "sea-config.json"), one = join(out, "pyjs-one.cjs");
  writeFileSync(one, algosInline + readFileSync(bundle, "utf8").replace(/^#!.*\n/, ""));
  writeFileSync(cfg, JSON.stringify({ main: one, output: join(out, "pyjs-node"), disableExperimentalSEAWarning: true, useCodeCache: true }));
  run(process.execPath, ["--build-sea", cfg]);
  console.log(`node SEA: ${join(out, "pyjs-node")} (${(statSync(join(out, "pyjs-node")).size / 1e6).toFixed(1)} MB)`);
}

// 3b. Bun single-file executable: --target=<triple> (Rust's names, as the released files') cross-compiles. In it, as
// files beside its entry (scripts/bun-entry.cjs and bun-parts.cjs, then the launcher): the bundle and `sagebrush latex`'s module, each
// with its bytecode, the packs, the page's sidecar, and the library compiled ahead (scripts/lib-ahead.mjs).
if (process.argv.includes("--bun")) {
  // (a processor without AVX2, on x64: Bun's baseline builds)
  const TARGETS = { "x86_64-unknown-linux-gnu": "bun-linux-x64-baseline", "aarch64-unknown-linux-gnu": "bun-linux-arm64", "x86_64-apple-darwin": "bun-darwin-x64-baseline", "aarch64-apple-darwin": "bun-darwin-arm64", "x86_64-pc-windows-msvc": "bun-windows-x64-baseline" };
  const triples = process.argv.filter((a) => a.startsWith("--target=")).map((a) => a.slice(9));
  for (const t of triples) if (!Object.hasOwn(TARGETS, t)) throw new Error(`build-cli: no such target: ${t} (${Object.keys(TARGETS).join(", ")})`);
  const NATIVE_NAMES = { "x86_64-unknown-linux-gnu": "linux-x64-gnu", "aarch64-unknown-linux-gnu": "linux-arm64-gnu", "x86_64-apple-darwin": "darwin-x64", "aarch64-apple-darwin": "darwin-arm64", "x86_64-pc-windows-msvc": "win32-x64" };
  const hostTriple = `${process.arch === "arm64" ? "aarch64" : "x86_64"}-${process.platform === "darwin" ? "apple-darwin" : "unknown-linux-gnu"}`;
  const { AHEAD_FILE, libAhead } = await import("./lib-ahead.mjs");
  const dir = mkdtempSync(join(tmpdir(), "sagebrush-bun-"));
  writeFileSync(join(dir, AHEAD_FILE), await libAhead(root, buildId));
  copyFileSync(join(root, "packages", "sagebrush", "dist", SIDE_FILE), join(dir, SIDE_FILE));
  copyFileSync(join(out, "sagebrush-latex.cjs"), join(dir, "sagebrush-latex.cjs"));
  copyFileSync(join(out, packs.file), join(dir, packs.file));
  copyFileSync(join(root, "packages", "sagebrush", "bin", "sagebrush.cjs"), join(dir, "sagebrush.cjs"));
  // (--addon=TRIPLE=FILE, or --addon=FILE for this computer's: the native engine for a target, engine/node, pinned here)
  const addons = Object.fromEntries(process.argv.filter((a) => a.startsWith("--addon=")).map((a) => a.slice(8)).map((a) => {
    const t = Object.keys(TARGETS).find((t) => a.startsWith(t + "="));
    return [t ?? "", resolve(t ? a.slice(t.length + 1) : a)];
  }));
  for (const t of triples) if (!addons[t]) throw new Error(`build-cli: no native engine given for ${t} (--addon=${t}=FILE)`);
  const said = { PROGRAM: "sagebrush", SOURCE: commit ?? `of version ${version}`, BUILD: [
    "pnpm install --frozen-lockfile && node scripts/wasm-fetch.mjs && pnpm run build",
    "node scripts/build-cli.mjs && SAGEBRUSH_AGENTS=1 bun web/build.ts",
    ...(addons[""] || triples.length ? ["sh engine/node/build.sh"] : []),
    `node scripts/build-cli.mjs --bun${addons[""] || triples.length ? " --addon=engine/node/sagebrush.node" : ""}`,
  ].map((l) => "    " + l).join("\n") };
  // (and beside it, for the release's files)
  const bunNotices = readFileSync(join(root, "packages", "sagebrush", "BUN-NOTICES.txt"), "utf8").replace(/\{\{(PROGRAM|SOURCE|BUILD)\}\}/g, (_, k) => said[k]);
  for (const f of [join(dir, "bun-notices.bin"), join(out, "BUN-NOTICES.txt")]) writeFileSync(f, bunNotices);
  const entry = readFileSync(join(root, "scripts", "bun-entry.cjs"), "utf8"), partsText = readFileSync(join(root, "scripts", "bun-parts.cjs"), "utf8"), bundleText = readFileSync(bundle, "utf8");
  for (const t of triples.length ? triples : [null]) {
    const addon = addons[t ?? ""] ? readFileSync(addons[t ?? ""]) : null;
    if (addon) writeFileSync(join(dir, "sagebrush.node"), addon);
    // (the engine's sha256 stands in the program itself: src/runtime/native-load.ts)
    const platform = NATIVE_NAMES[t ?? hostTriple], pin = addon ? { [platform]: { sha256: createHash("sha256").update(addon).digest("hex"), size: addon.length } } : {};
    if (addon && !platform) throw new Error(`build-cli: no native engine is made for ${t ?? hostTriple}`);
    const own = partsText.replace("__SAGEBRUSH_ADDON_PIN__ = {}", () => `__SAGEBRUSH_ADDON_PIN__ = ${JSON.stringify(pin)}`);
    writeFileSync(join(dir, "entry.cjs"), entry.replace("//PARTS\n", () => own));
    writeFileSync(join(dir, "pyjs.cjs"), own + bundleText.replace(/^#!.*\n/, ""));
    const exe = join(out, "pyjs-bun" + (t ? "-" + t : "") + (t?.includes("windows") ? ".exe" : ""));
    // (without a target, the Bun that makes it)
    const carried = t ? await bunRuntimes.runtime(TARGETS[t]) : null;
    // (it reads no settings from the folder it starts in)
    run("bun", ["build", "--compile", "--no-compile-autoload-bunfig", "--no-compile-autoload-dotenv", ...(t ? [`--target=${TARGETS[t]}`, `--compile-executable-path=${carried.file}`] : []), "--bytecode", "--format=cjs", "--asset-naming=[name].[ext]",
      "entry.cjs", "pyjs.cjs", "sagebrush-latex.cjs", packs.file, SIDE_FILE, AHEAD_FILE, "bun-notices.bin", ...(addon ? ["sagebrush.node"] : []), "--outfile", exe], { cwd: dir });
    carried?.remove();
    console.log(`bun executable: ${exe} (${(statSync(exe).size / 1e6).toFixed(1)} MB)`);
  }
  rmSync(dir, { recursive: true, force: true });
}

// 3c. Deno single-file executable (same V8 as Node; cross-compiles with
// --target, e.g. aarch64-apple-darwin, x86_64-pc-windows-msvc).
if (process.argv.includes("--deno")) {
  const target = process.argv.find((a) => a.startsWith("--target="));
  const exe = denoCompile(["-A", ...(target ? [target] : [])], join(out, "pyjs-deno" + (target ? "-" + target.slice(9) : "")), true);
  console.log(`deno executable: ${exe} (${(statSync(exe).size / 1e6).toFixed(1)} MB)`);
}

// 3d. The sandbox: a Deno executable granted nothing (its entry is the
// bundle itself, not the launcher: a program in it runs on the main thread).  Permissions are fixed
// at compile time and --no-prompt makes every denial a PermissionError
// instead of a question on the terminal.  Programs come on stdin or as the
// interactive prompt; the embedded library still imports.  Add scoped grants
// with e.g. PYJS_SANDBOX_ALLOW="--allow-read=."  The entry and its flags are
// scripts/sandbox-env.mjs's: the bundle with an env adapter first (a key Deno
// refuses reads as unset), and --no-prompt plus those grants, nothing more.
if (process.argv.includes("--sandbox")) {
  const target = process.argv.find((a) => a.startsWith("--target="));
  // (the #! line stays first: sandboxEntry puts the env adapter after it, before anything runs)
  const sb = sandboxEntry({ bundleText: "#!/usr/bin/env node\n" + algosInline + readFileSync(bundle, "utf8").replace(/^#!.*\n/, ""), allow: process.env.PYJS_SANDBOX_ALLOW ?? "", target });
  const exe = denoCompile(sb.flags, join(out, "pyjs-sandbox" + (target ? "-" + target.slice(9) : "")), false, sb.entryText);
  const grants = sb.flags.slice(1, target ? -1 : undefined);
  console.log(`sandbox executable: ${exe} (${(statSync(exe).size / 1e6).toFixed(1)} MB)${grants.length ? " grants: " + grants.join(" ") : ""}`);
}
