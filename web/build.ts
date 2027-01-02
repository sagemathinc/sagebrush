// bun web/build.ts  ->  web/dist/{index.html, llms.txt, sagebrush-worker.js, sagebrush-console.js,
//                                sagebrush-math.js, katex/, sagebrush-engine.wasm, sagebrush-raster.wasm}
// The pyjs compiler and runtime for browsers: Node APIs are replaced by
// web/shims, the Python library is fetched in chunks (lib/), and the
// Unicode name table is left out.
import { execFileSync } from "node:child_process";
import { DARK_CSS } from "./latex/dark";
import { mkdirSync, copyFileSync, statSync, readFileSync, writeFileSync, rmSync, readdirSync, existsSync, cpSync, mkdtempSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { tmpdir } from "node:os";
import { algorithmPlugins } from "./latex/algorithm-build.mjs";
import { latexModeName } from "./latex/build-mode.mjs";
import { bundledPackageDir } from "./build-package-dir.mjs";
import { UPDATE_MAX_BYTES } from "../src/output-cost";
import { checkWire, distribution, publishSources } from "../scripts/octave-sources.mjs";
import { wheels } from "./fallback/wheels.js";
import { builtAt } from "./build-time.mjs";
import { checkCloudCoreDefine } from "./cloud-core-define.mts";

/** A site page with the early-alpha notice's script (web/alpha-banner.js), just before </head>. */
// (the same tag that board/export.ts's assemble() takes out of every board it makes from a page)
const ALPHA_BANNER_TAG = '<script src="/alpha-banner.js" defer></script>\n';
function withAlphaBanner(html: string): string {
  if (!html.includes("</head>")) throw new Error("build: a page without </head> for the early-alpha notice");
  return html.replace("</head>", ALPHA_BANNER_TAG + "</head>");
}
const here = import.meta.dir;
// Where the site is written: web/dist, or SAGEBRUSH_OUT_DIR=<dir> for a second build beside it (a test build's:
// SAGEBRUSH_TEST_HOOKS=1 SAGEBRUSH_OUT_DIR=web/dist-hooks, served with web/serve.py's SB_DIST), so web/dist stays the
// build that ships.  A build with an out dir writes nothing outside it: not web/site (as SAGEBRUSH_NO_SITE=1), nor the
// hosted output shells (web/dist-output-shell), the offline test's service worker (web/dist-test), or the tracked
// lists (web/js-dependencies.json, build/latex-metafile.json), which web/dist's build writes.  As the build removes
// directories inside its output, the dir must be new, empty, or an earlier build's (its version.json).
const OUT_DIR = process.env.SAGEBRUSH_OUT_DIR ? resolve(process.env.SAGEBRUSH_OUT_DIR) : null;
const DIST = OUT_DIR ?? join(here, "dist");
if (OUT_DIR) {
  const inside = (d: string) => OUT_DIR === d || OUT_DIR.startsWith(d + "/") || d.startsWith(OUT_DIR + "/");
  const theirs = ["dist", "dist-test", "dist-output-shell", "dist-cocalc", "site"].map((d) => join(here, d)).find(inside);
  if (theirs) throw new Error(`SAGEBRUSH_OUT_DIR=${OUT_DIR}: ${theirs} is another build's (or holds one); give a directory of its own, web/dist-hooks say`);
  if (existsSync(OUT_DIR) && readdirSync(OUT_DIR).length && !existsSync(join(OUT_DIR, "version.json"))) throw new Error(`SAGEBRUSH_OUT_DIR=${OUT_DIR}: not empty and not an earlier build (no version.json); the build removes directories in it`);
}
// The LaTeX editor (web/latex/): ON everywhere a build has it: every host, the CLI's page, the desktop and phone apps
// (William, Nov 2 2026; Dec 17: always available). Built unless SAGEBRUSH_LATEX_PREVIEW=0 (a build without it:
// __SB_LATEX__ false in every bundle, its hooks fold away, no LaTeX file written); "test" is the same build with the
// test hooks (__SB_LATEX_TEST__) for the browser tests.
const LATEX_MODE = process.env.SAGEBRUSH_LATEX_PREVIEW || "1";
if (!["0", "1", "test"].includes(LATEX_MODE)) throw new Error(`SAGEBRUSH_LATEX_PREVIEW must be unset, 0, 1 or test, not ${JSON.stringify(LATEX_MODE)}`);
const LATEX = LATEX_MODE !== "0";
// (the editor is on wherever a build has it: no host list (William, Nov 2 2026: "include the latex editor
//  everywhere"; Dec 17: "the latex editor and examples are always available ... I have no idea why one would want to
//  hide either ever"); SAGEBRUSH_LATEX_PREVIEW=0 still builds without it)
// (__SB_TEX_EDITOR__: whether this build has the editor's page, for a bundle that hasn't the editor itself but gives a
//  .tex file's address (web/workspace/entry-url.ts) or opens one from its file panel: a board, the paired agent)
const BOARD_TEX = String(LATEX);
const LATEX_DEFINE = { __SB_TEX_EDITOR__: BOARD_TEX, ...(LATEX ? { __SB_LATEX__: "true", __SB_LATEX_TEST__: String(LATEX_MODE === "test") } : { __SB_LATEX__: "false" }) };
// (the LaTeX editor's bundles: each entry in web/latex/ and its file in dist/, which the site serves too. One a line, sorted
//  by file, so that two changes that each add a chunk don't conflict)
const LATEX_BUNDLES = [
  ["agent.ts", "sagebrush-latex-agent.js"],
  ["engine/algorithms.mjs", "sagebrush-latex-algorithms.js"],
  ["engine/beamer.mjs", "sagebrush-latex-beamer.js"],
  ["bib.ts", "sagebrush-latex-bib.js"],
  ["engine/boxes.mjs", "sagebrush-latex-boxes.js"],
  ["comments-doc.ts", "sagebrush-latex-comments-doc.js"],
  ["comments.ts", "sagebrush-latex-comments.js"],
  ["doc.ts", "sagebrush-latex-doc.js"],
  ["engine/docnames.mjs", "sagebrush-latex-docnames.js"],
  ["engine/exam.mjs", "sagebrush-latex-exam.js"],
  ["engine/figures.mjs", "sagebrush-latex-figures.js"],
  ["frame.ts", "sagebrush-latex-frame.js"],
  ["engine/frontmatter.mjs", "sagebrush-latex-frontmatter.js"],
  ["engine/geometry.mjs", "sagebrush-latex-geometry.js"],
  ["hl.ts", "sagebrush-latex-hl.js"],
  ["interact.ts", "sagebrush-latex-interact.js"],
  ["engine/journals.mjs", "sagebrush-latex-journals.js"],
  ["engine/lists.mjs", "sagebrush-latex-lists.js"],
  ["engine/internals.mjs", "sagebrush-latex-internals.js"],
  ["engine/mathfix.mjs", "sagebrush-latex-math.js"],
  ["names.ts", "sagebrush-latex-names.js"],
  ["engine/natbib.mjs", "sagebrush-latex-natbib.js"],
  ["engine/refnames.mjs", "sagebrush-latex-refnames.js"],
  ["engine/sageshow.mjs", "sagebrush-latex-sageshow.js"],
  ["sandbox.ts", "sagebrush-latex-sandbox.js"],
  ["present.ts", "sagebrush-latex-present.js"],
  ["engine/programming.mjs", "sagebrush-latex-programming.js"],
  ["engine/pythontex.mjs", "sagebrush-latex-pythontex.js"],
  ["run-core.mjs", "sagebrush-latex-run.js"],
  ["share.ts", "sagebrush-latex-share.js"],
  ["engine/tables.mjs", "sagebrush-latex-tables.js"],
  ["engine/lengths.mjs", "sagebrush-latex-lengths.js"],
  ["tools.ts", "sagebrush-latex-tools.js"],
  ["../timetravel/main.ts", "sagebrush-latex-timetravel.js"],
  ["view.ts", "sagebrush-latex-view.js"],
  ["worker.ts", "sagebrush-latex-worker.js"],
  ["page.ts", "sagebrush-latex.js"],
];
// The browser tests' seams in the workspace's own code (web/workspace/api.ts: __sbTestHeadless, the notebook journal
// write test's W13b-c): in a test build only, SAGEBRUSH_TEST_HOOKS=1 (CI's web-runner job), as __SB_TEST_HOOKS__ in
// every bundle; any other build defines it false, so the seams fold away and no bundle it writes has them (a site
// served on localhost or 127.0.0.1, the laptop bundle's, included). version.json says which (testHooks).
const TEST_HOOKS_MODE = process.env.SAGEBRUSH_TEST_HOOKS ?? "";
if (!["", "0", "1"].includes(TEST_HOOKS_MODE)) throw new Error(`SAGEBRUSH_TEST_HOOKS must be unset, 0 or 1, not ${JSON.stringify(TEST_HOOKS_MODE)}`);
const TEST_HOOKS = TEST_HOOKS_MODE === "1";
// The 3D view's hooks into the site (web/workspace/space3d.ts: Open in 3D in the file browser, and a .space.json in the
// Agents chat). Built unless SAGEBRUSH_SPACE=0 (then no 3D view file is written: not the /space/ page, its bundle or
// sagebrush-space3d.js), and offered on the hosts of SPACE_HOSTS: "*" for every host of the site
// (production, DEV and previews), or a list of host names matched exactly. This one entry is the switch: set it to a
// list (or build with SAGEBRUSH_SPACE=0) to take the 3D view off fast. web/workspace/space-gate.ts reads it, and never
// offers the 3D view in the desktop app. Their code is a chunk of its own, sagebrush-space3d.js, fetched when one is
// used: the pages carry the menu entries and the gate. (The board page's file panel doesn't offer it yet: its builds
// define it false, so nothing of it is in them.)
const SPACE_MODE = process.env.SAGEBRUSH_SPACE || "1";
if (!["0", "1"].includes(SPACE_MODE)) throw new Error(`SAGEBRUSH_SPACE must be unset, 0 or 1, not ${JSON.stringify(SPACE_MODE)}`);
const SPACE_HOSTS: "*" | string[] = "*";
const SPACE = SPACE_MODE !== "0";
const SPACE_DEFINE = !SPACE ? { __SB_SPACE__: "false", __SB_SPACE_HOSTS__: "[]" } : { __SB_SPACE__: "true", __SB_SPACE_HOSTS__: JSON.stringify(SPACE_HOSTS) };
// (web/site/ when it is here; see web/site-dir.mts)
const site = await import("./site-dir.mts");
const { siteDir } = site, hasSite = site.hasSite && !OUT_DIR;
const shims: Record<string, string> = {
  fs: "fs.ts", vm: "vm.ts", path: "path.ts", os: "os.ts", crypto: "crypto.ts",
};
// the engine's content hash, in the URL the worker fetches it from: a new
// engine is never served from a cache
const engineSha256 = new Bun.CryptoHasher("sha256").update(readFileSync(join(here, "..", "wasm", "sagebrush-engine.wasm"))).digest("hex");
const engineHash = engineSha256.slice(0, 16);
// and the PNG module's (src/runtime/raster.ts), fetched the same way, the
// first time a PNG is written or read
const rasterSha256 = new Bun.CryptoHasher("sha256").update(readFileSync(join(here, "..", "wasm", "sagebrush-raster.wasm"))).digest("hex");
const ndSha256 = new Bun.CryptoHasher("sha256").update(readFileSync(join(here, "..", "wasm", "sagebrush-nd.wasm"))).digest("hex");
// and the multiprecision core's (src/runtime/mpcore.ts), fetched the first time mpmath calls into it
const mpSha256 = new Bun.CryptoHasher("sha256").update(readFileSync(join(here, "..", "wasm", "sagebrush-mp.wasm"))).digest("hex");
// and the decision-tree kernel's (src/runtime/skltree.ts), fetched at the first sagebrush.skltree.dataset
const skltreeSha256 = new Bun.CryptoHasher("sha256").update(readFileSync(join(here, "..", "wasm", "sagebrush-skltree.wasm"))).digest("hex");
// and the browser cloud core's (web/workspace/cloud-core-wasm.ts: the drive's volume format), fetched by the cloud
// bundle, beside it at the site's root, the first time a page syncs; it checks these bytes before compiling them
const cloudCoreSha256 = new Bun.CryptoHasher("sha256").update(readFileSync(join(here, "..", "wasm", "sagebrush-cloud-core.wasm"))).digest("hex");
// (the define a bundle that imports cloud-core-wasm.ts passes: the module's name with ?h=, and its sha256)
const CLOUD_CORE_DEFINE = { __SB_CLOUD_CORE_HASH__: JSON.stringify(cloudCoreSha256) };
// The bundled compiler and library (build/cli, scripts/build-cli.mjs) must be
// the current sources': the library's chunks below hold that library, and
// its modules compiled ahead by that bundle.
const { buildId: currentBuildId } = await import("../scripts/build-id.mjs");
const buildId = /__SAGEBRUSH_BUILD_ID__ = "([0-9a-f]+)"/.exec(readFileSync(join(here, "..", "build", "cli", "lib.gen.js"), "utf8"))?.[1];
if (buildId !== currentBuildId(join(here, ".."))) throw new Error("build/cli is not the current sources' build: run node scripts/build-cli.mjs first");
// The Python library, in chunks fetched when they are first needed
// (web/lib-chunks.mts, web/lib-lazy.ts), with the modules each mode's start
// compiles compiled ahead (src/compile.ts, precompiled) by the CLI built from
// the same sources, so the worker does not compile 2 MB of Python at every
// page load.  Made before the worker, which carries their manifest: each
// chunk's SHA-256, checked before it is used (design/security.md, SEC-8D6-1:
// a cached copy is origin storage).
mkdirSync(DIST, { recursive: true });
// (each mode's start, recorded apart: the library's chunks are made from
// them, web/lib-chunks.mts)
const STARTS: Record<string, string[]> = {
  // (_limits: no start imports it when no limits are given, src/limits.ts,
  // but a python session given limits does at its start, and the sage
  // group's fetch would cost it ~0.3 s: kept in core, plan-coldstart-limits)
  py: ["-c", "import json, re, math, fractions, collections, random, itertools, functools, _limits"],
  // Record ipywidgets here for its precompiled code and the shared _interact in core.
  // Outside MODE_FAMILIES.sci it gets its own mod-ipywidgets group, fetched on import.
  // Leave the separate scipy.io package to compile on import, like other on-demand packages.
  sci: ["-c", "import numpy, matplotlib.pyplot, scipy, k3d, ipywidgets"],
  sage: ["--sage", "-c", "pass"],
  matlab: ["--matlab", "-c", "1;"],
  magma: ["--magma", "-c", "1;"],
  // (Rill's start, after the existing modes: design/rill.md §6.1)
  rill: ["--rill", "-c", "1"],
  // (Sprig's start, last: design/sprig-mvp.md §6.1)
  sprig: ["--sprig", "-c", "1"],
  // (no mode's start: finite fields, which modes import at their first use, are kept compiled ahead too)
  ff: ["-c", "import _sage_ff"],
};
// (the library modules recorded without their docstrings, by path prefix: front ends whose functions' __doc__
// nothing reads, each opting in apart; shared modules keep theirs, as the docs index reads them; src/compile.ts)
const NO_DOCSTRINGS = ["_rill/"];
const recDir = mkdtempSync(join(tmpdir(), "sagebrush-precompile-"));
const recordings: Record<string, any> = {};
await Promise.all(Object.entries(STARTS).map(async ([mode, args]) => {
  const out = join(recDir, mode + ".json");
  const p = Bun.spawn(["node", join(here, "..", "build", "cli", "pyjs.cjs"), ...args], { env: { ...process.env, SAGEBRUSH_PRECOMPILE_OUT: out, SAGEBRUSH_NO_COMPILE_CACHE: "1", SAGEBRUSH_PRECOMPILE_NODOC: NO_DOCSTRINGS.join(",") }, stdout: "ignore", stderr: "pipe" });
  if ((await p.exited) !== 0) throw new Error(`precompiling the library (${mode}): ${(await new Response(p.stderr).text()).slice(0, 500)}`);
  recordings[mode] = JSON.parse(readFileSync(out, "utf8"));
  if (recordings[mode].build !== buildId) throw new Error("precompiling the library: build/cli/pyjs.cjs is not this build (run node scripts/build-cli.mjs)");
}));
rmSync(recDir, { recursive: true, force: true });
const { libChunks } = await import("./lib-chunks.mts");
const { libFiles } = await import("../scripts/build-id.mjs");
const { readPackages } = await import("../scripts/packages.mjs");
// (the pinned zone data, for the browser's time: web/tzdata-chunks.mts)
const { tzdataChunks } = await import("./tzdata-chunks.mts");
const tz = tzdataChunks(join(here, ".."));
// (the packs: their code, modules and Python files, each fetched at its first use, web/algos-chunk.mts)
const { algosFiles, isPack } = await import("./algos-chunk.mts");
let library: ReturnType<typeof libChunks>, mat: any, packs: Awaited<ReturnType<typeof algosFiles>>;
// What the runner's broker may fetch for its interpreter, exactly (G-10, web/runner-fetch.mts): every bundle is
// built with it as __SB_RUNNER_FETCH__ (the one that uses it is web/notebook/runner-worker.js), and a bundle
// containing runner-worker.js without it fails the build; the list is also dist/runner-fetch.json
// (the packaged output shell's script hash: a srcdoc frame keeps its parent page's policy as well as its own, so every
// page that shows outputs lists it, web/csp.ts and the service worker's copies below; kept for a later `bun web/csp.ts`)
// (and the math assets' script hash, issue #3601: a math frame's srcdoc runs KaTeX's script inline, so it is listed
// wherever the shell's is)
let outputShellScriptHashes: string[] = [];
{
  const { runnerFetchList, checkRunnerDefine } = await import("./runner-fetch.mts");
  // (no bundle built here may take an input from the MS-RSL directory: scripts/check-no-server-imports.mjs)
  const { assertNoCloudInputs } = await import("../scripts/check-no-server-imports.mjs");
  const bunBuild = Bun.build.bind(Bun);
  const build0 = async (o: any) => {
    const r = await bunBuild({ ...o, metafile: true });
    if (r.success) assertNoCloudInputs(Object.keys(r.metafile?.inputs ?? {}), String(o.entrypoints?.[0] ?? "a bundle"));
    if (r.success) {
      const name = typeof o.naming === "string" ? o.naming : o.naming?.entry ?? relative(here, o.entrypoints[0]);
      await checkCloudCoreDefine(name, Object.keys(r.metafile?.inputs ?? {}), r.outputs, cloudCoreSha256, o.define);
    }
    return r;
  };
  // The worker needs synchronous deflate only for compressed MAT v5. Give the
  // CommonJS entry its own library chunk so the runner, offline copies and
  // direct workers all use the same pinned bytes (web/shims/deflate.ts).
  mat = await build0({ entrypoints: [require.resolve("pako/lib/deflate")], target: "browser", format: "cjs", minify: true });
  if (!mat.success || mat.outputs.length !== 1) throw new Error("building MAT deflate: " + mat.logs.join("\n"));
  const lib = libFiles(join(here, ".."));
  lib["_mat_deflate.js"] = `((exports) => {
${await mat.outputs[0].text()}
return exports.deflate;
})({})`;
  packs = await algosFiles(readFileSync(join(here, "..", "wasm", "sagebrush-algos.wasm")), lib);
  library = libChunks(Object.fromEntries(Object.entries(lib).filter(([p]) => !isPack(p))), recordings, buildId, readPackages(join(here, "..")));
  library.manifest.algos = packs.ref;
  // Include the JIT in the broker allowlist, engine, app and offline lists
  // through the same file map as library chunks, outside all mode starts.
  const { jitChunk } = await import("./jit-chunk.mts");
  const jit = await jitChunk();
  library.manifest.jit = jit.ref;
  library.chunks.set(jit.ref.file, jit.bytes);
  const list = runnerFetchList(engineSha256, rasterSha256, ndSha256, mpSha256, skltreeSha256, library.chunks.keys(), tz.ref, packs.ref);
  writeFileSync(join(DIST, "runner-fetch.json"), JSON.stringify(list) + "\n");
  // (the isolated output renderer, OUT-ISO phase 1: its packaged form is every bundle's __SB_OUTPUT_SHELL__, and its
  // hosted form one directory per environment's own site, web/dist-output-shell/<env>, never this site's dist; the
  // environments' shell URLs are empty until that site exists: web/output-shell/sites.mts)
  const { buildOutputShell, buildMathAssets, hostedShellFiles, packShell } = await import("./output-shell/build.mts");
  const { SITES, checkSites } = await import("./output-shell/sites.mts");
  const siteProblems = checkSites();
  if (siteProblems.length) throw new Error("web/output-shell/sites.mts: " + siteProblems.join("; "));
  // (math in the frame, issue #3601: KaTeX's script and its stylesheet with the fonts inlined, two files of this site,
  // fetched by a page as text, with their hashes as the fetch's integrity, and inlined only into a math frame's srcdoc)
  const math = buildMathAssets(join(here, "..", "node_modules", "katex", "dist"));
  writeFileSync(join(DIST, "output-shell-math.js"), math.js);
  writeFileSync(join(DIST, "output-shell-math.css"), math.css);
  const mathDefine = { js: "output-shell-math.js", css: "output-shell-math.css", jsIntegrity: math.jsIntegrity, cssIntegrity: math.cssIntegrity };
  const outputShell = await buildOutputShell(build0, join(here, "output-shell", "shell.js"), math);
  outputShellScriptHashes = outputShell.scriptHashes;
  // (web/dist's build only: an out dir's build writes nothing outside it)
  if (!OUT_DIR) {
    rmSync(join(here, "dist-output-shell"), { recursive: true, force: true });
    for (const [env, s] of Object.entries(SITES)) {
      mkdirSync(join(here, "dist-output-shell", env), { recursive: true });
      for (const [f, text] of Object.entries(hostedShellFiles(outputShell, s.ancestors))) writeFileSync(join(here, "dist-output-shell", env, f), text);
    }
    const { SHELL_HASH_FILE } = await import("./csp.ts");
    writeFileSync(join(here, "dist-output-shell", SHELL_HASH_FILE), outputShellScriptHashes.join("\n") + "\n");
  }
  console.log(`output shell: ${outputShell.srcdoc.length} B packaged, ${Object.keys(SITES).length} hosted configs (shell URLs: ${Object.values(SITES).filter((s) => s.shell).length} set)`);
  // (and the first visit's notebooks, web/examples/welcome.ts: in a bundle, its notebooks as literals, never its file
  // reading code)
  const { welcomeSource } = await import("./examples/welcome.ts");
  const welcome = welcomeSource();
  const examplesWelcomePlugin = { name: "examples-welcome", setup(b: any) { b.onLoad({ filter: /[\\/]web[\\/]examples[\\/]welcome\.ts$/ }, () => ({ contents: welcome, loader: "js" })); } };
  (Bun as any).build = async (o: any) => {
    const r = await build0({ ...o, plugins: [...(o.plugins ?? []), examplesWelcomePlugin], define: { ...(o.define ?? {}), __SB_TEST_HOOKS__: String(TEST_HOOKS), __SB_RUNNER_FETCH__: JSON.stringify(list), __SB_OUTPUT_SHELL__: JSON.stringify(packShell(outputShell.srcdoc)), __SB_OUTPUT_MATH__: JSON.stringify(mathDefine) } });
    if (r.success) checkRunnerDefine(String(o.entrypoints?.[0] ?? "a bundle"), Object.keys(r.metafile?.inputs ?? {}), await Promise.all(r.outputs.map((x: any) => x.text())));
    return r;
  };
}
const { manifest: libManifest, chunks: libChunkFiles } = library;
rmSync(join(DIST, "lib"), { recursive: true, force: true });
mkdirSync(join(DIST, "lib"), { recursive: true });
for (const [f, bytes] of libChunkFiles) writeFileSync(join(DIST, f), bytes);
libManifest.tzdata = tz.ref;
mkdirSync(join(DIST, "lib", "tzdata"), { recursive: true });
for (const [f, bytes] of tz.files) writeFileSync(join(DIST, f), bytes);
console.log(`zone data: tzdata ${tz.ref.version}, ${tz.files.size - 1} packs of zones (${([...tz.files.values()].reduce((n, b) => n + b.length, 0) / 1e3).toFixed(0)} kB), index ${(tz.ref.size / 1e3).toFixed(0)} kB`);
mkdirSync(join(DIST, "lib", "algos"), { recursive: true });
for (const [f, bytes] of packs.files) writeFileSync(join(DIST, f), bytes);
console.log(`packs: index ${(packs.ref.size / 1e3).toFixed(0)} kB; ` + [...packs.files].filter(([f]) => f !== packs.ref.file).map(([f, b]) => `${packs.names[f.slice("lib/algos/".length).split(".")[0]]} ${(b.length / 1e3).toFixed(0)} kB`).join(", "));
const LIB_CHUNKS = [...libChunkFiles.keys(), ...tz.files.keys()];
// (background loading's table, web/preload.ts: each library group's chunk files and bytes, each mode's groups, and the
// group of each top-level module's entry file (`a/__init__.py` or `a.py`), from this manifest, so the page fetches
// exactly the files the worker would)
const PRELOAD = (() => {
  // (a group: [its bytes, its src chunk's name hash, its pre chunk's], the files being lib/<group>.<kind>.<hash>.json)
  const groups: Record<string, [number, string, string?]> = {};
  const hash = (g: string, k: string, f: string) => {
    const h = f.slice(`lib/${g}.${k}.`.length, -".json".length);
    if (!f.startsWith(`lib/${g}.${k}.`) || !f.endsWith(".json") || !/^[0-9a-f]{16}$/.test(h)) throw new Error(`background loading's table: ${f} isn't lib/${g}.${k}.<hash>.json`);
    return h;
  };
  for (const [g, c] of Object.entries(libManifest.chunks)) groups[g] = [c.src.size + (c.pre?.size ?? 0), hash(g, "src", c.src.file), ...(c.pre ? [hash(g, "pre", c.pre.file)] : [])] as [number, string, string?];
  const tops: Record<string, string> = {};
  for (const [p, g] of Object.entries(libManifest.files)) {
    const m = /^([A-Za-z_]\w*)(?:\/__init__\.py|\.py)$/.exec(p);
    // (a private module (`_name`) is the library's own, never a notebook's import)
    if (m && !m[1].startsWith("_") && !(m[1] in tops)) tops[m[1]] = g;
  }
  // (only the groups a mode or a module names: no other is ever prefetched)
  const used = new Set([...Object.values(libManifest.modes).flat(), ...Object.values(tops)]);
  for (const g of Object.keys(groups)) if (!used.has(g)) delete groups[g];
  return { groups, modes: libManifest.modes, tops };
})();
console.log(`background loading's table: ${Object.keys(PRELOAD.groups).length} groups, ${Object.keys(PRELOAD.tops).length} modules, ${JSON.stringify(PRELOAD).length} B`);
console.log(`library: ${LIB_CHUNKS.length} chunks; ` + Object.entries(libManifest.chunks).map(([g, c]) => `${g} ${(c.src.size / 1e3).toFixed(0)}+${((c.pre?.size ?? 0) / 1e3).toFixed(0)} kB`).join(", "));
// Kept once used, but not in the offline download (web/sw.js, ONCE): large files that not everyone needs.  The first use
// needs a connection; the browser then keeps the file, across versions of the site too while it doesn't change.  To add
// to it, add a pattern of file names here (and the files to OFFLINE_FILES below, if they aren't library chunks).
const KEPT_ONCE = [
  /^lib\/mod-plotly\./,
  /^lib\/pkg-pypi-networkx\./,
  /^sagebrush-pdf[.-]/,
  /^sagebrush-plotly\.js$/,
];
const keptOnce = (p: string) => KEPT_ONCE.some((re) => re.test(p));
// (online only, neither kept nor in the offline catalog, one group a line, sorted. Fetched from the network as any file
// outside SHELL, LAZY, KEPT_ONCE and PAGES.  The packs (lib/algos/) aren't kept either, and so not scipy.cluster, which is
// of no use without its kernels.  A part of Rill's (rill-<part>) may be one: its functions then say offline that they need
// a connection.  Sprig, which no page can run yet (src/modes.ts has no such mode): out of this list when a page does)
const ONLINE_ONLY = new Set([
  "mod-scipy-cluster",
  "sprig",
]);
for (const g of ONLINE_ONLY) if (!Object.hasOwn(libManifest.chunks, g)) throw new Error(`web/build.ts: ONLINE_ONLY names ${g}, which is no group`);
// (each group's offline item, so an import that fails offline can name what to download: web/offline-inventory.mts,
// plan-b8-offline §2; a group no rule places fails the build here)
{
  const { itemOfGroup, checkStartCoverage } = await import("./offline-inventory.mts");
  // (never told to the service worker to keep; and the functions of Rill's parts among them say offline that they need a
  // connection: web/lib-lazy.ts)
  libManifest.onlineOnly = [...ONLINE_ONLY];
  // (offline, an import of one of these says that it needs a connection once; none is in a mode's start, which would
  // then not start offline)
  libManifest.keptOnce = Object.keys(libManifest.chunks).filter((g) => keptOnce(libManifest.chunks[g].src.file)).sort();
  for (const [m, gs] of Object.entries(libManifest.modes)) for (const g of gs) if (libManifest.keptOnce.includes(g)) throw new Error(`web/build.ts: KEPT_ONCE has ${g}, which ${m}'s start fetches`);
  (libManifest as any).items = Object.fromEntries(Object.keys(libManifest.chunks).sort().map((g) => [g, itemOfGroup(g)]));
  // (a mode's start fetches only groups its offline item holds or needs, so a mode downloaded for offline starts offline)
  checkStartCoverage(libManifest.modes);
}
// (the manifest, in the worker: web/lib-lazy.ts)
const libManifestHash = new Bun.CryptoHasher("sha256").update(JSON.stringify(libManifest)).digest("hex");
// (the licence texts of what the worker contains, whole, as `sagebrush --licenses` prints them: a file beside it, not a
// part of it, since no page reads them and every start would load them.  The licences ask that they come with each copy:
// the worker's first line names the file, and it goes wherever the worker does, the engine's folder and manifest
// (ENGINE_FILES), the site, a board downloaded with its Python (web/board/engine.ts carriedFiles) and the desktop app
// (app/build-frontend.mjs, app/engine/bundle.mjs): web/test-worker-licences.mjs)
const LICENCES = "sagebrush-licenses.txt";
{
  const { licenceFiles } = await import("../scripts/licence-files.mjs");
  const { licencesText } = await import("../src/licences.ts");
  writeFileSync(join(DIST, LICENCES), licencesText(licenceFiles(join(here, ".."))));
}
const result = await Bun.build(<any>{
  metafile: true,
  banner: `// The licences of Sagebrush and of what this file contains: ${LICENCES}, beside it.`,
  // (__dirname: Bun inlines a browser bundle's __dirname as the source's absolute directory, which made the
  // engine worker, and so its hash, the engine id and sw.js, depend on where the checkout is.  The worker's
  // only use is a Node-only fallback that looks for wasm/ beside the source (src/runtime/engine.ts, raster.ts),
  // unreachable in a browser; undefined sends it to process.cwd(), as when __dirname doesn't exist)
  define: { __SB_ENGINE_HASH__: JSON.stringify(engineSha256), __SB_RASTER_HASH__: JSON.stringify(rasterSha256), __SB_ND_HASH__: JSON.stringify(ndSha256), __SB_MP_HASH__: JSON.stringify(mpSha256), __SB_SKLTREE_HASH__: JSON.stringify(skltreeSha256), __SB_LIB__: JSON.stringify(libManifest), __dirname: "undefined" },
  entrypoints: [join(here, "worker.ts")],
  outdir: DIST,
  naming: "sagebrush-worker.js",
  target: "browser",
  format: "esm",
  minify: true,
  plugins: [
    {
      name: "node-shims",
      setup(build) {
        build.onResolve({ filter: /^(node:)?(fs|vm|path|os|crypto)$/ }, (args) => ({ path: join(here, "shims", shims[args.path.replace(/^node:/, "")]) }));
        build.onResolve({ filter: /^\.\/load$/ }, (args) => {
          if (args.importer.endsWith("/jit/dispatch.ts")) return { path: join(here, "jit-load.ts") };
        });
        build.onResolve({ filter: /^\.\/algos-load$/ }, () => ({ path: join(here, "algos-load.ts") }));
        build.onResolve({ filter: /^\.\/special-load$/ }, () => ({ path: join(here, "special-load.ts") }));
        build.onResolve({ filter: /^pako\/lib\/deflate$/ }, () => ({ path: join(here, "shims", "deflate.ts") }));
        build.onResolve({ filter: /unames\.gen$/ }, () => ({ path: join(here, "shims", "unames.ts") }));
      },
    },
  ],
});
for (const f of Object.keys(result.metafile.inputs)) {
  if (/(^|\/)jit\/(?!(?:dispatch|matlab-dispatch|state|auto|watch|types)\.ts$)/.test(f)) throw new Error(`compiler linked into worker: ${f}`);
}
// The console (xterm.js), loaded only when it is opened.
const consoleResult = await Bun.build(<any>{
  metafile: true,
  entrypoints: [join(here, "console.ts")],
  outdir: DIST,
  naming: "sagebrush-console.js",
  target: "browser",
  format: "esm",
  minify: true,
});
// Math in Markdown cells (KaTeX), loaded on first use.  (Markdown itself,
// small and usually in the first cell, is part of the page script.)
// (in a LaTeX build, the same module plus KaTeX's renderToString, for the LaTeX editor's worker: web/latex/math-dev.ts)
const mathResult = await Bun.build(<any>{ metafile: true, entrypoints: [LATEX ? join(here, "latex", "math-dev.ts") : join(here, "math.ts")], outdir: DIST, naming: "sagebrush-math.js", target: "browser", format: "esm", minify: true });
// A Jupytext MyST notebook's directives and roles (web/myst), loaded by the notebook only for one: never precached
// (LAZY, not SHELL), and an engine file for the component (plan-myst-notebooks r3 §8.1, §8.6)
const mystResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "myst", "index.ts")], outdir: DIST, naming: "sagebrush-myst.js", target: "browser", format: "esm", minify: true });
// The canvas view of a graph's picture (web/graph/view.ts), loaded by the
// notebook when Graph.plot's output first needs it
// Real Plotly is a separate entry. No notebook or page bundle imports its vendor code.
const plotlyResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "plotly", "view.js")], outdir: DIST, naming: "sagebrush-plotly.js", target: "browser", format: "esm", minify: true });
// The Files panel's PDF preview (web/pdf/view.ts, with the vendored PDF.js: web/vendor/pdfjs), loaded by the preview
// when a PDF is first opened; its worker is the vendored one, copied beside it unchanged (and checked against its
// provenance) after web/pdf/polyfill.ts (what PDF.js calls that an older browser lacks), which the chunk resolves
// from its own URL
const pdfResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "pdf", "view.ts")], outdir: DIST, naming: "sagebrush-pdf.js", target: "browser", format: "esm", minify: true });
// (and PDF.js's data, which the chunk asks for by these names (web/pdf/view.ts PDF_DATA): the predefined CMaps packed
// into one file, a 4-byte little-endian length, the JSON index { name: [offset, length] }, then the files; and the
// JPEG 2000 and JBIG2 decoders, copied.  Every vendored file read is checked against its provenance first)
// (the polyfill in front of the worker: a function of its own, so that none of its names meets the worker's)
const pdfPolyfill = await Bun.build(<any>{ entrypoints: [join(here, "pdf", "polyfill.ts")], target: "browser", format: "iife", minify: true });
const PDF_FILES = ["sagebrush-pdf.js", "sagebrush-pdf-worker.js", "sagebrush-pdf-cmaps.bin", "sagebrush-pdf-openjpeg.wasm", "sagebrush-pdf-jbig2.wasm"];
const pdfWorkerResult = await (async () => {
  const vdir = join(here, "vendor", "pdfjs"), prov = JSON.parse(readFileSync(join(vdir, "provenance.json"), "utf8")).files;
  const logs: string[] = [], inputs: Record<string, object> = {};
  const vendored = (f: string) => {
    const bytes = readFileSync(join(vdir, f)), want = prov[f];
    inputs[relative(process.cwd(), join(vdir, f))] = {};
    if (!want || bytes.length !== want.bytes || new Bun.CryptoHasher("sha256").update(bytes).digest("hex") !== want.sha256) logs.push(`web/vendor/pdfjs/${f}: not the file provenance.json records`);
    return bytes;
  };
  if (!pdfPolyfill.success) logs.push(...pdfPolyfill.logs.map(String));
  const polyfill = pdfPolyfill.success ? (await pdfPolyfill.outputs[0].text()).trimEnd() + "\n" : "";
  writeFileSync(join(DIST, "sagebrush-pdf-worker.js"), Buffer.concat([Buffer.from(polyfill), vendored("pdf.worker.min.mjs")]));
  inputs[relative(process.cwd(), join(here, "pdf", "polyfill.ts"))] = {};
  writeFileSync(join(DIST, "sagebrush-pdf-openjpeg.wasm"), vendored("wasm/openjpeg.wasm"));
  writeFileSync(join(DIST, "sagebrush-pdf-jbig2.wasm"), vendored("wasm/jbig2.wasm"));
  const names = readdirSync(join(vdir, "cmaps")).filter((f) => f.endsWith(".bcmap")).sort();
  const parts = names.map((f) => vendored("cmaps/" + f)), index: Record<string, [number, number]> = {};
  let at = 0;
  names.forEach((f, i) => { index[f] = [at, parts[i].length]; at += parts[i].length; });
  const head = Buffer.from(JSON.stringify(index)), len = Buffer.alloc(4);
  len.writeUInt32LE(head.length);
  writeFileSync(join(DIST, "sagebrush-pdf-cmaps.bin"), Buffer.concat([len, head, ...parts]));
  if (names.length < 100) logs.push(`web/vendor/pdfjs/cmaps: ${names.length} CMaps, not PDF.js's set`);
  return { success: !logs.length, logs, metafile: { inputs } };
})();
const graphResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "graph", "view.ts")], outdir: DIST, naming: "sagebrush-graphview.js", target: "browser", format: "esm", minify: true });
// The 3D viewer's headset mode (web/viewer3d-xr.js, with web/xr-input.js), loaded by the viewer only when "Enter VR"
// is pressed: never precached, and not an engine file (a page's own asset, as the notebook asks for it)
const viewerXrResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "viewer3d-xr.js")], outdir: DIST, naming: "sagebrush-viewer3d-xr.js", target: "browser", format: "esm", minify: true });
// The new Markdown editor in a notebook's cell (web/notebook/md-editor.ts), an option: fetched when one first writes in a
// Markdown cell with it on; like the headset mode, never precached
const mdEditorResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "notebook", "md-editor.ts")], outdir: DIST, naming: "sagebrush-mdeditor.js", target: "browser", format: "esm", minify: true });
// The notebook as a component (web/notebook), for other pages: web/embed.
const notebookResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "notebook", "index.js")], outdir: DIST, naming: "sagebrush-notebook.js", target: "browser", format: "esm", minify: true });
// TimeTravel's history (web/notebook/history.js, with patchflow), loaded after the notebook
const historyResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "notebook", "history-page.ts")], outdir: DIST, naming: "sagebrush-history.js", target: "browser", format: "esm", minify: true });
// TimeTravel as it's shown (web/timetravel/view.ts): a text file's panel, and every browser's versions of a notebook, board or
// text file, read in a worker, the same file. Fetched when TimeTravel is first shown.
const ttResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "timetravel", "view.ts")], outdir: DIST, naming: "sagebrush-tt.js", target: "browser", format: "esm", minify: true });
if (!ttResult.success) { for (const l of ttResult.logs) console.error(l); process.exit(1); }
// the app self-test's COI diagnosis and the Terminal's checks (web/notebook/selftest-entry.js), imported by
// selftest() only when the app's self-test runs; the app copies it (app/build-frontend.mjs), the CLI doesn't serve it
const selftestResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "notebook", "selftest-entry.js")], outdir: DIST, naming: "sagebrush-selftest.js", target: "browser", format: "esm", minify: true });
// the desktop app's own module (web/workspace/desktop-entry.ts): its workspace on disk, imported by its pages only in
// the app; the app copies it (app/build-frontend.mjs), neither the site nor the CLI serves it
const desktopResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "workspace", "desktop-entry.ts")], outdir: DIST, naming: "sagebrush-desktop.js", target: "browser", format: "esm", minify: true });
// The reactive notebook's analyzer (web/analyze-worker.ts): pyparse and
// src/dataflow.ts in a worker of their own
const analyzeResult = await Bun.build(<any>{
  metafile: true,
  entrypoints: [join(here, "analyze-worker.ts")],
  outdir: DIST,
  naming: "sagebrush-analyze.js",
  target: "browser",
  // (a classic worker: a module worker can't start from a blob: in a file,
  // which is how an exported board's engine runs; it has no imports anyway)
  format: "iife",
  minify: true,
  plugins: [{ name: "unames", setup(build) { build.onResolve({ filter: /unames\.gen$/ }, () => ({ path: join(here, "shims", "unames.ts") })); } }],
});
// A shared collection's page, /s/<id> (web/share-client/view.ts; design/sharing.md)
const shareResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "share-client", "view.ts")], outdir: DIST, naming: "sagebrush-share.js", target: "browser", format: "esm", minify: true, define: { __SB_PRELOAD__: JSON.stringify(PRELOAD), ...LATEX_DEFINE } });
// the reader's own copy from a shared collection (web/share-client/copy.ts, book links B1): the workspace, on demand
const shareCopyResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "share-client", "copy.ts")], outdir: DIST, naming: "sagebrush-share-copy.js", target: "browser", format: "esm", minify: true });
// the Share dialog's analysis worker (web/deps/deps-worker.ts, share-ux-plan r2 §3): its own
// chunk with the parser, loaded only when Share opens
const shareDepsResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "deps", "deps-worker.ts")], outdir: DIST, naming: "sagebrush-share-deps.js", target: "browser", format: "iife", minify: true });
// (Share folder…, book links B2: its dialog, loaded when chosen from a folder's ⋯)
const shareFolderResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "share-client", "folder-dialog.ts")], outdir: DIST, naming: "sagebrush-share-folder.js", target: "browser", format: "esm", minify: true });
// (Share… of a notebook on the Agents page: its dialog, loaded when chosen)
const shareNotebookResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "share-client", "notebook-pane.ts")], outdir: DIST, naming: "sagebrush-share-notebook.js", target: "browser", format: "esm", minify: true });
// A private link's files opened (web/share-client/private.ts), and one made (private-publish.ts): fetched only for one
for (const [entry, naming] of [["private.ts", "sagebrush-share-private.js"], ["private-publish.ts", "sagebrush-share-private-publish.js"]]) {
  const privateResult = await Bun.build(<any>{ entrypoints: [join(here, "share-client", entry)], outdir: DIST, naming, target: "browser", format: "esm", minify: true });
  if (!privateResult.success) { for (const l of privateResult.logs) console.error(l); process.exit(1); }
}
// Your shares (web/share-client/mine-dialog.ts): its dialog, loaded only when chosen
const shareMineResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "share-client", "mine-dialog.ts")], outdir: DIST, naming: "sagebrush-share-mine.js", target: "browser", format: "esm", minify: true });
// Connecting an agent on this computer to the notebook page (web/workspace/agent-entry.ts): fetched only when Agent is
// pressed, a ?pair= link opened, or an agent remembered.  The site's only: the desktop app and the CLI's page don't offer it
const agentResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "workspace", "agent-entry.ts")], outdir: DIST, naming: "sagebrush-agent.js", target: "browser", format: "esm", minify: true, define: { __SB_TEX_EDITOR__: BOARD_TEX } });
// (an agent's runs of code, chat plan PR 4a: a chunk of its own, fetched at an agent's first run; the site's only, with
// its own ceiling (web/workspace/test-agent-run-size.mjs, the hardening review's ruling))
const agentRunResult = await Bun.build(<any>{ entrypoints: [join(here, "workspace", "run-verbs.ts")], outdir: DIST, naming: "sagebrush-agent-run.js", target: "browser", format: "esm", minify: true });
if (!agentRunResult.success) { for (const l of agentRunResult.logs) console.error(l); process.exit(1); }
// The 3D view's hooks (web/workspace/space3d.ts): fetched when Open in 3D is chosen, or a .space.json is shown in the
// Agents chat, on the hosts that offer them (SPACE_DEFINE); the site's only
// (none in a build without the 3D view, SAGEBRUSH_SPACE=0: a stale one from an earlier build is removed)
rmSync(join(DIST, "sagebrush-space3d.js"), { force: true });
if (SPACE) {
  const space3dResult = await Bun.build(<any>{ entrypoints: [join(here, "workspace", "space3d.ts")], outdir: DIST, naming: "sagebrush-space3d.js", target: "browser", format: "esm", minify: true });
  if (!space3dResult.success) { for (const l of space3dResult.logs) console.error(l); process.exit(1); }
}
// The person's review of an agent's branch (web/workspace/review): a chunk of its own, fetched when a page that offers
// branches opens a review, never at its start; the site's only, with its own cap (web/workspace/review/test-review-size.mjs)
const reviewResult = await Bun.build(<any>{ entrypoints: [join(here, "workspace", "review", "review-page.ts")], outdir: DIST, naming: "sagebrush-review.js", target: "browser", format: "esm", minify: true });
if (!reviewResult.success) { for (const l of reviewResult.logs) console.error(l); process.exit(1); }
// End-to-end encryption's device keys and sealing kit (web/workspace/e2e-start.ts): fetched by the sync owner only when
// the signed-in account has a key chain (web/workspace/sync-e2e.ts), never at a page's start; the site's only
const e2eResult = await Bun.build(<any>{ entrypoints: [join(here, "workspace", "e2e-start.ts")], outdir: DIST, naming: "sagebrush-e2e.js", target: "browser", format: "esm", minify: true });
if (!e2eResult.success) { for (const l of e2eResult.logs) console.error(l); process.exit(1); }
// The DEV cloud drive: loaded by ?cloud= on the site, never precached.
const cloudResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "workspace", "cloud-boot.ts")], outdir: DIST, naming: "sagebrush-cloud.js", target: "browser", format: "esm", minify: true, define: CLOUD_CORE_DEFINE });
// A notebook's kernel on a host of the older fleet page (web/notebook/remote-ui.js): loaded only with ?host=.  Wherever
// the page goes, it goes too (the site; the CLI's embedded page, scripts/build-cli.mjs and src/notebook.ts; the
// app, app/build-frontend.mjs), but the service worker doesn't precache it.
const remoteResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "notebook", "remote-ui.js")], outdir: DIST, naming: "sagebrush-remote.js", target: "browser", format: "esm", minify: true });
// A terminal on one of your hosts (web/notebook/remote-terminal-view.ts: xterm over a stream the page hands it): loaded
// only when one is opened; on the site and in the app only (web/test-cli-assets.mjs SITE_ONLY), and not precached
const remoteTermResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "notebook", "remote-terminal-view.ts")], outdir: DIST, naming: "sagebrush-remote-terminal.js", target: "browser", format: "esm", minify: true });
// The Storage panel's "Export all current files (.zip)" (web/workspace/export, export plan E1 r2c): a chunk of its
// own and its worker, fetched only when the button is clicked, so the page's start doesn't carry them
const exportResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "workspace", "export", "entry.ts")], outdir: DIST, naming: "sagebrush-export.js", target: "browser", format: "esm", minify: true });
const exportWorkerResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "workspace", "export", "worker.ts")], outdir: DIST, naming: "sagebrush-export-worker.js", target: "browser", format: "esm", minify: true });
// "Push to GitHub" (Stage A MVP r1, DEV only, web/gitpush): its panel's chunk and its git worker (isomorphic-git),
// fetched only when the Storage panel's button is clicked in a browser with the flag
const gitpushResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "gitpush", "panel.ts")], outdir: DIST, naming: "sagebrush-gitpush-panel.js", target: "browser", format: "esm", minify: true });
// (packages put in place by small modules of its own, web/gitpush/shims: see each)
const gitShims = { name: "gitpush-shims", setup(b: any) {
  const shim = (f: string) => () => ({ path: join(here, "gitpush", "shims", f) });
  b.onResolve({ filter: /^sha\.js\/sha1(\.js)?$/ }, shim("sha1.ts"));
  b.onResolve({ filter: /^crc-32$/ }, shim("crc32.ts"));
  b.onResolve({ filter: /^(diff3|clean-git-ref|isomorphic-textencoder)$/ }, shim("unused.ts"));
} };
const gitpushWorkerResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "gitpush", "git-worker.ts")], outdir: DIST, naming: "sagebrush-gitpush-worker.js", target: "browser", format: "esm", minify: true, plugins: [gitShims] });
// File > Examples… (U7, web/examples/panel.ts): the gallery's panel and its copy path, fetched only when chosen
const examplesPanelResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "examples", "panel.ts")], outdir: DIST, naming: "sagebrush-examples-panel.js", target: "browser", format: "esm", minify: true });
// ...and the gallery itself, its catalog and pages (/examples/index.json, web/build-examples.ts), in every dist, as the
// site and the app have them: Examples… works wherever a dist is served (a dev server, the CLI's page through its
// sidecar). William, Dec 17 10:3x PM PST: "the latex editor and examples are always available. That's it. I have no idea
// why one would want to hide either ever." Lazy content: never in the service worker's SHELL or LAZY lists below.
{
  const { buildExamplesInto } = await import("./build-examples.ts");
  const pages = await buildExamplesInto(DIST);
  if (!pages.length) throw new Error("build: the examples corpus gave no examples for dist/examples/");
}
// File > Download > PDF for Gradescope… (web/notebook/gradescope/dialog.ts): the dialog, the measuring and the print
// view, fetched only when chosen
const gradescopeResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "notebook", "gradescope", "dialog.ts")], outdir: DIST, naming: "sagebrush-gradescope.js", target: "browser", format: "esm", minify: true });
// the code page (1a, web/code/page.ts): a .py, .sage, .m, .mag, .js, .json or .txt file at /?code=<fid>, fetched only there
const codePageResult = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "code", "page.ts")], outdir: DIST, naming: "sagebrush-code.js", target: "browser", format: "esm", minify: true });
const builds: [string, any][] = [["Plotly", plotlyResult], ["PDF previews", pdfResult], ["PDF previews' worker (copied)", pdfWorkerResult], ["the worker", result], ["the console", consoleResult], ["math", mathResult], ["MyST", mystResult], ["the graph view", graphResult], ["the 3D viewer's headset mode", viewerXrResult], ["the notebook component", notebookResult], ["TimeTravel", historyResult], ["TimeTravel's panel (sagebrush-tt.js)", ttResult], ["the analyzer", analyzeResult], ["the shared collection page", shareResult], ["the reader's own copy", shareCopyResult], ["the Share dialog's analysis", shareDepsResult], ["Share folder's dialog", shareFolderResult], ["Share's dialog on the Agents page", shareNotebookResult], ["Your shares' dialog", shareMineResult], ["the agent connection", agentResult], ["the cloud drive", cloudResult], ["the GPU kernel's preview", remoteResult], ["the terminal on your computer", remoteTermResult], ["the app self-test's COI diagnosis", selftestResult], ["the desktop app's own module", desktopResult], ["the export", exportResult], ["the export's worker", exportWorkerResult], ["Push to GitHub", gitpushResult], ["Push to GitHub's worker", gitpushWorkerResult], ["the Examples… panel", examplesPanelResult], ["PDF for Gradescope", gradescopeResult], ["the code page", codePageResult]];
for (const r of [result, consoleResult, mathResult, mystResult, plotlyResult, pdfResult, pdfWorkerResult, graphResult, viewerXrResult, mdEditorResult, notebookResult, historyResult, ttResult, analyzeResult, shareResult, shareCopyResult, shareDepsResult, shareFolderResult, shareNotebookResult, shareMineResult, agentResult, cloudResult, remoteResult, remoteTermResult, selftestResult, desktopResult, exportResult, exportWorkerResult, gitpushResult, gitpushWorkerResult, examplesPanelResult, gradescopeResult, codePageResult]) {
  if (!r.success) {
    for (const m of r.logs) console.error(m);
    process.exit(1);
  }
}
builds.push(["MAT v5 compression", mat]);
// index.html with its page script bundled (with web/notebook, the notebook
// component, and web/markdown.ts) and minified, wrapped in a function so its
// names stay out of the global scope.  The script is its own file,
// sagebrush-app.js, named in the page by its content's hash (?h=, as the
// engine's wasm is): the page is a small HTML file a browser revalidates
// cheaply, and the script is kept until its bytes change (William, Nov 12: the
// inline script, about 908 KB of the 957 KB page, made every visit download the whole page again).
// scripts/notebook-page.mjs puts it back inline for the measures that read the
// page as one file.
const octavePin = JSON.parse(readFileSync(join(here, "vendor/octave/manifest.json"), "utf8"));
const octaveCache = join(here, "../build/octave");
const hasOctave = existsSync(octaveCache);
const octaveSources = hasOctave ? distribution() : undefined;
let appHash = "";
{
  const html = readFileSync(join(here, "index.html"), "utf8").replaceAll("__OCTAVE_BASE__", `/vendor/octave/${octavePin.version}/`);
  const m = /<script id="app">([\s\S]*?)<\/script>/.exec(html)!;
  const tmp = join(here, "app.tmp.js"); // beside index.html: its imports are relative to web/
  // (without the LaTeX editor, its entry's import line is taken out first: its one use is in a branch the build drops)
  const LATEX_IMPORT = 'import { latexBoot, mountTex, texNew, texSandboxFor } from "./latex/boot.ts";\n';
  if (m[1].split(LATEX_IMPORT).length !== 2) throw new Error("index.html must import the LaTeX editor's entry exactly once");
  writeFileSync(tmp, (LATEX ? m[1] : m[1].replace(LATEX_IMPORT, "")) + "\nexport {};\n"); // an ES module: Bun would wrap a script in an uncalled CommonJS shim
  // (SAGEBRUSH_MEASURE_IDS=keep: the size gate's identifier-stable measuring variant, never shipped: identifiers kept,
  //  so the DEV page's script is PROD's with the DEV-only code inserted; scripts/line3-measure.mjs)
  const app = await Bun.build(<any>{ metafile: true, entrypoints: [tmp], target: "browser", format: "iife", minify: process.env.SAGEBRUSH_MEASURE_IDS === "keep" ? { whitespace: true, syntax: true, identifiers: false } : true, define: { ...LATEX_DEFINE, ...SPACE_DEFINE, __SB_OCTAVE__: String(hasOctave), __SB_PRELOAD__: JSON.stringify(PRELOAD) } });
  builds.push(["the notebook page", app]);
  if (!app.success) {
    for (const l of app.logs) console.error(l);
    process.exit(1);
  }
  rmSync(tmp);
  const js = (await app.outputs[0].text()).trim();
  // (still checked as if inlined: scripts/notebook-page.mjs puts it back inline for the measures, where an end tag inside
  // would end it early, and a <script after a <!-- would make the parser skip its real end tag)
  if (/<\/?script/i.test(js)) throw new Error("the notebook page's script contains <script or </script, which breaks it inlined in index.html");
  writeFileSync(join(DIST, "sagebrush-app.js"), js);
  appHash = new Bun.CryptoHasher("sha256").update(js).digest("hex").slice(0, 16);
  // (and its integrity (SRI): a page refuses bytes it wasn't built with, as across a deploy that lands between its HTML
  //  and its script, when the old URL would bring the new bytes (the correctness review's #1095 advisory; the coordinator: fail closed, a
  //  reload fixes it))
  const integrity = "sha384-" + new Bun.CryptoHasher("sha384").update(js).digest("base64");
  writeFileSync(join(DIST, "index.html"), html.slice(0, m.index) + `<script src="/sagebrush-app.js?h=${appHash}" integrity="${integrity}"></script>` + html.slice(m.index + m[0].length));
}
// The LaTeX editor's page and its engine worker (only in a LaTeX build): loaded only when a .tex file is opened.
// Every LaTeX-owned output is named sagebrush-latex* (the deploy's PROD check relies on that name).
for (const f of readdirSync(DIST)) if (f.startsWith("sagebrush-latex")) rmSync(join(DIST, f));
rmSync(join(DIST, "tex-frame"), { recursive: true, force: true });
if (LATEX) {
  // (the comments, comments.ts: a chunk of their own, fetched only when someone comments or a document has comments;
  // a document's live comments, comments-doc.ts with their core, another, so the frozen text's chunk stays small;
  // the agent tools' work, tools.ts, a third, fetched on an agent's first latex_check or latex_render; the presenter,
  // present.ts, a fourth, fetched when Present is pressed; and beamer's code, engine/beamer.mjs, the worker's, fetched
  // when a document first needs it: the class beamer, or an overlay command; TikZ's drawing, engine/figures.mjs, the worker's too,
  // fetched when a document has a tikzpicture; the tables', engine/tables.mjs, when it has a table; the lengths', engine/lengths.mjs, when it has lengths of its own; algorithms.mjs on a pseudocode or algorithm package; exam.mjs for the exam class; boxes.mjs for framed and tcolorbox; the math fix-ups,
  // engine/mathfix.mjs, when it has a formula KaTeX can't draw as written; PythonTeX's results pass,
  // engine/pythontex.mjs, the worker's too, fetched when a document has a PythonTeX result to read back; a .bib's
  // reading, bib.ts, the worker's too, fetched when a document has a .bib read)
  for (const [entry, name] of LATEX_BUNDLES) {
    const r = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "latex", entry)], outdir: DIST, naming: name, target: "browser", format: "esm", minify: true, define: LATEX_DEFINE, plugins: algorithmPlugins(entry) });
    builds.push([`the LaTeX editor (${name})`, r]);
    if (!r.success) { for (const l of r.logs) console.error(l); process.exit(1); }
  }
  // (the editor's own page, for a place's .tex in the Agents page's pane: /tex-frame/, frame.ts; a folder's
  //  page, which each server of the site gives, a preview's too)
  mkdirSync(join(DIST, "tex-frame"), { recursive: true });
  // (with the editor's dark colours in it, dark.ts, which its script needn't bring)
  const framePage = readFileSync(join(here, "latex", "frame.html"), "utf8");
  if (!framePage.includes("/* dark.ts */")) throw new Error("web/latex/frame.html: no place for dark.ts");
  writeFileSync(join(DIST, "tex-frame", "index.html"), framePage.replace("/* dark.ts */", () => DARK_CSS));
  // (for the asset budget gate, scripts/site-asset-budget.mjs: every bundle's inputs, by output, outside dist)
  if (!OUT_DIR) mkdirSync(join(here, "..", "build"), { recursive: true });
  if (!OUT_DIR) writeFileSync(join(here, "..", "build", "latex-metafile.json"), JSON.stringify(Object.fromEntries(builds.map(([what, r]) => [what, Object.keys(r.metafile?.inputs ?? {})])), null, 0) + "\n");
}
// MyST's renderer (web/myst) is in its own asset and in no other bundle: not the page's script, not the notebook
// component, nothing else built here (plan-myst-notebooks r3 §8.1: its laziness is this, and the network test's)
{
  const isMyst = (p: string) => /(^|\/)web\/myst\//.test(p.replace(/\\/g, "/"));
  // (a bun whose Bun.build gives no metafile, as 1.2.21's doesn't, can't be checked here, nor list the bundles' npm
  // packages below: CI's pin, DEVELOPMENT.md's bun, gives one)
  if (mystResult.metafile === undefined) throw new Error(`bun ${Bun.version}'s Bun.build gives no metafile, which this build reads; use bun 1.4.4 (CI's pin): bun upgrade, or curl -fsSL https://bun.sh/install | bash -s bun-v1.4.4`);
  if (!Object.keys(mystResult.metafile?.inputs ?? {}).some(isMyst)) throw new Error("sagebrush-myst.js doesn't contain web/myst");
  for (const [what, r] of builds) if (r !== mystResult && Object.keys(r.metafile?.inputs ?? {}).some(isMyst)) throw new Error(`${what} contains web/myst: MyST's renderer belongs only in sagebrush-myst.js`);
}
copyFileSync(join(here, "llms.txt"), join(DIST, "llms.txt"));
// the early-alpha notice, for the site's own pages only (web/alpha-banner.js, SECURITY.md)
copyFileSync(join(here, "alpha-banner.js"), join(DIST, "alpha-banner.js"));
// the desktop app self-test's notebook-output frame's script (web/workspace/ipc-probe-frame.js; app/build-frontend.mjs)
copyFileSync(join(here, "workspace", "ipc-probe-frame.js"), join(DIST, "sagebrush-ipc-probe.js"));
// and its Terminal check's probe, as its own file (web/notebook/selftest-terminal.js: the same text the shell worker gets)
copyFileSync(join(here, "notebook", "terminal-probe.js"), join(DIST, "sagebrush-terminal-probe.js"));
copyFileSync(join(here, "board-format.md"), join(DIST, "board-format.md"));
copyFileSync(join(here, "board-host-protocol.md"), join(DIST, "board-host-protocol.md"));
// (the format as a JSON Schema, written from web/board/doc.ts: scripts/board-format-schema.mjs)
copyFileSync(join(here, "board-format.schema.json"), join(DIST, "board-format.schema.json"));
copyFileSync(join(here, "_headers"), join(DIST, "_headers"));
// the engines (modular symbols, a_p ...), fetched by the worker on first use
copyFileSync(join(here, "..", "wasm", "sagebrush-engine.wasm"), join(DIST, "sagebrush-engine.wasm"));
// the PNG module (savefig's PNG, imread), fetched by the worker on first use;
// not in the service worker's shell, which every visitor downloads
copyFileSync(join(here, "..", "wasm", "sagebrush-raster.wasm"), join(DIST, "sagebrush-raster.wasm"));
// engine/nd's numerics module (np.linalg.cholesky, CHOL-1), fetched by the worker
// on first use; likewise not in the shell
copyFileSync(join(here, "..", "wasm", "sagebrush-nd.wasm"), join(DIST, "sagebrush-nd.wasm"));
// the multiprecision core (mpmath's backend), fetched by the worker on first use; likewise not in the shell
copyFileSync(join(here, "..", "wasm", "sagebrush-mp.wasm"), join(DIST, "sagebrush-mp.wasm"));
// the decision-tree kernel (sagebrush.skltree), fetched by the worker on first use; likewise not in the shell
copyFileSync(join(here, "..", "wasm", "sagebrush-skltree.wasm"), join(DIST, "sagebrush-skltree.wasm"));
// the browser cloud core (the drive's volume format), fetched by the cloud bundle on first use; likewise not in the shell
copyFileSync(join(here, "..", "wasm", "sagebrush-cloud-core.wasm"), join(DIST, "sagebrush-cloud-core.wasm"));
// The documentation indexes for the page's search box, one per language that
// has one: Sage's library (lib/_pyjs_docsearch.py), Python's numpy, scipy and
// standard library (lib/_python_docsearch.py), MATLAB's built-ins
// (lib/_matlab_docsearch.py) and Magma's intrinsics (lib/_magma_docsearch.py),
// and the capability map made from them (lib/_capability_map.py, for
// llms.txt), run by the CLI bundle (build it first with npm run build:cli)
for (const [mod, file, args] of [["_pyjs_docsearch", "docs-index.json", ["--index"]], ["_python_docsearch", "docs-index-python.json", ["--index"]], ["_matlab_docsearch", "docs-index-matlab.json", ["--index"]],
  ["_magma_docsearch", "docs-index-magma.json", ["--index"]], ["_capability_map", "capabilities.md", []]] as [string, string, string[]][]) {
  const r = Bun.spawnSync(["node", join(here, "..", "build", "cli", "pyjs.cjs"), "-m", mod, ...args]);
  if (r.exitCode !== 0) {
    console.error(`${file}: ` + r.stderr.toString());
    process.exit(1);
  }
  writeFileSync(join(DIST, file), r.stdout);
}
// The real systems' names each index lacks, for the search's Not yet results (web/upstream-names.mts): every
// catalog/<mode>/upstream.txt, less its index's names, split by what Sagebrush's runtime has
// (scripts/upstream-probe.py, run by the CLI bundle); a file for each mode the page has, and every list checked.
// Each file also holds its mode's areas, the line a query naming one shows (web/coverage-areas.mts: every mode's
// mapping checked here, and counted in the files' caps whether shipped or not)
const UPSTREAM_FILES: string[] = [];
{
  const { UPSTREAM_MODES, UPSTREAM_LISTS, parseUpstream, upstreamAsset, upstreamBytes, checkUpstreamTotal, withAreas } = await import("./upstream-names.mts");
  const { coverageRows, searchAreas } = await import("./coverage-areas.mts");
  const rows = coverageRows(join(here, ".."));
  const t0 = performance.now(), sizes: Record<string, number> = {};
  for (const m of UPSTREAM_LISTS) {
    const list = join(here, "..", "catalog", m, "upstream.txt");
    const r = Bun.spawnSync(["node", join(here, "..", "build", "cli", "pyjs.cjs"), ...(m === "sage" ? ["--sage"] : []), join(here, "..", "scripts", "upstream-probe.py"), m, list]);
    if (r.exitCode !== 0) {
      console.error(`upstream-probe ${m}: ` + r.stderr.toString());
      process.exit(1);
    }
    const index = (UPSTREAM_MODES as readonly string[]).includes(m) ? JSON.parse(readFileSync(join(DIST, m === "sage" ? "docs-index.json" : `docs-index-${m}.json`), "utf8")) : [];
    const asset = upstreamAsset(parseUpstream(readFileSync(list, "utf8"), m), new Set(r.stdout.toString().split("\n").filter(Boolean)), index);
    const bytes = upstreamBytes(withAreas(asset, searchAreas(rows, m), m), m);
    sizes[m] = bytes.length;
    if ((UPSTREAM_MODES as readonly string[]).includes(m)) {
      writeFileSync(join(DIST, `docs-upstream-${m}.json`), bytes);
      UPSTREAM_FILES.push(`docs-upstream-${m}.json`);
    }
  }
  checkUpstreamTotal(sizes);
  console.log(`upstream names: ${Object.entries(sizes).map(([m, n]) => `${m} ${(n / 1e3).toFixed(0)} kB`).join(", ")} (probed in ${((performance.now() - t0) / 1e3).toFixed(1)} s)`);
}
// KaTeX's stylesheet and (woff2) fonts, for math in Markdown cells
// (sorted: readdir's order depends on the filesystem, and these go into sw.js in this order)
const katexDir = join(here, "..", "node_modules", "katex", "dist");
const KATEX = ["katex/katex.min.css", ...readdirSync(join(katexDir, "fonts")).filter((f) => f.endsWith(".woff2")).sort().map((f) => "katex/fonts/" + f)];
mkdirSync(join(DIST, "katex", "fonts"), { recursive: true });
for (const f of KATEX) copyFileSync(join(katexDir, f.slice("katex/".length)), join(DIST, f));
// The atlas (web/atlas): its page script and engine worker, and llms.txt.
// Its pages are rendered by the site's Worker; its data (web/dist/atlas/data)
// comes from scripts/build-atlas.mjs and is not in git.
// atlas.js loads KaTeX and the templates (a split chunk) only to show a
// space computed in the browser.
for (const f of existsSync(join(DIST, "atlas")) ? readdirSync(join(DIST, "atlas")) : []) if (/^atlas-.*\.js$/.test(f)) rmSync(join(DIST, "atlas", f));
for (const [entry, name] of [["client.ts", "atlas.js"], ["engine-worker.ts", "atlas-engine.js"]]) {
  const r = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "atlas", entry)], outdir: join(DIST, "atlas"), naming: { entry: name, chunk: "atlas-[hash].js" }, splitting: true, target: "browser", format: "esm", minify: true });
  if (!r.success) {
    for (const l of r.logs) console.error(l);
    process.exit(1);
  }
  builds.push(["the atlas", r]);
}
copyFileSync(join(here, "atlas", "llms.txt"), join(DIST, "atlas", "llms.txt"));
if (!existsSync(join(DIST, "atlas", "data", "stats.json"))) console.warn("web/dist/atlas/data is missing: run scripts/build-atlas.mjs (see web/atlas/README.md)");
copyFileSync(join(here, "viewer3d.js"), join(DIST, "sagebrush-viewer3d.js"));
// the runner: the interpreter in an opaque-origin frame (web/runner; design/runner.md)
mkdirSync(join(DIST, "runner"), { recursive: true });
copyFileSync(join(here, "runner", "index.html"), join(DIST, "runner", "index.html"));
// (the fallback runtimes' page, prototype: web/fallback/index.html, the notebook's CPython, GNU R and GNU Octave)
mkdirSync(join(DIST, "fallback"), { recursive: true });
// (with Sagebrush's own widget modules inlined (lib/ipywidgets and its helpers): the Python
//  (CPython) runtime's widgets, drawn by the page; inlined so the frame fetches nothing more, its CSP unchanged)
{
  const page = readFileSync(join(here, "fallback", "index.html"), "utf8");
  const MARK = "/*SB:widget-modules*/{}";
  if (page.split(MARK).length !== 2) throw new Error("web/fallback/index.html: the widget modules' mark isn't there exactly once");
  const libDir = join(here, "..", "lib");
  const files = ["_figures.py", "_graphics.py", "_interact.py", "_sage_interact.py", "ipywidgets/__init__.py"];
  const modules = Object.fromEntries(files.map((file) => [file, readFileSync(join(libDir, file), "utf8")]));
  // (as a JSON literal: no </script> can end the page's script early)
  const json = JSON.stringify(modules).replace(/</g, "\\u003c");
  writeFileSync(join(DIST, "fallback", "index.html"), page.replace("/*SB:update-max*/0", String(UPDATE_MAX_BYTES)).replace(MARK, () => json));
}
// The optional Octave distribution is prepared separately (scripts/vendor-octave.mjs).
// Ordinary builds stay offline.
{
  const roots = [DIST, ...(hasSite ? [join(siteDir, "public")] : [])];
  for (const root of roots) rmSync(join(root, "vendor/octave"), { recursive: true, force: true });
  if (octaveSources) {
    const dir = join("vendor/octave", octavePin.version);
    publishSources(join(here, "../build/octave-mirror"), roots.map(root => join(root, dir)), octaveSources);
    for (const [artifact, entry] of Object.entries(octavePin.files) as [string, { wire: string, sha256: string }][]) {
      const name = entry.wire + ".bin", bytes = readFileSync(join(octaveCache, name));
      checkWire(artifact, bytes, entry);
      for (const root of roots) writeFileSync(join(root, dir, name), bytes);
    }
    for (const root of roots) copyFileSync(join(here, "vendor/octave/LICENSES"), join(root, dir, "LICENSES"));
  }
}
// Fetched by the notebook only on import. Keep these out of the offline catalog and the initial bundles.
const fallbackFiles = ["fallback/numba.json"];
for (const { file, sha256 } of Object.values(wheels)) {
  const bytes = readFileSync(join(here, "vendor", "python", file));
  if (new Bun.CryptoHasher("sha256").update(bytes).digest("hex") !== sha256) throw new Error(`fallback: wrong wheel for ${file}`);
  writeFileSync(join(DIST, "fallback", file), bytes);
  fallbackFiles.push("fallback/" + file);
}
const shim = join(here, "..", "optional", "numba", "py");
const modules = [...new Bun.Glob("numba/**/*.py").scanSync({ cwd: shim })].sort();
writeFileSync(join(DIST, "fallback", "numba.json"), JSON.stringify(Object.fromEntries(modules.map((f) => [f, readFileSync(join(shim, f), "utf8")]))));
const { scriptHashes } = await import("./csp.ts");
const MIME: Record<string, string> = { tzif: "application/octet-stream", bin: "application/octet-stream", html: "text/html; charset=utf-8", js: "text/javascript", json: "application/json", wasm: "application/wasm", css: "text/css", woff2: "font/woff2", png: "image/png", svg: "image/svg+xml", webmanifest: "application/manifest+json" };
// The engine, by its content (design/engines.md): what runs code, published
// at sagebrush.space/engine/<id>/ and kept forever (scripts/publish-engine.mjs),
// so that a board or notebook saved with one can keep running with it (an
// exported HTML file pins its id).  <id> is a hash of its api and each
// file's hash, size and response headers (web/engine-id.mts); the headers are
// in the manifest, which the site's Worker serves them with.  `api` is the version of the interface between a page
// and these files (WorkerKernel, RunnerWorker, the worker's messages): a page
// uses another engine only if its api is the same.
// (3: the Python library in chunks, lib/..., web/lib-chunks.mts)
const ENGINE_API = 3;
let ENGINE: { id: string; api: number; files: Record<string, string> } = { id: "", api: ENGINE_API, files: {} };
const ENGINE_FILES = ["sagebrush-worker.js", LICENCES, "sagebrush-engine.wasm", "sagebrush-raster.wasm", "sagebrush-nd.wasm", "sagebrush-mp.wasm", "sagebrush-skltree.wasm", "sagebrush-notebook.js", "sagebrush-analyze.js", "sagebrush-viewer3d.js", "sagebrush-graphview.js", "sagebrush-myst.js", "sagebrush-plotly.js", "runner/index.html", ...LIB_CHUNKS, ...packs.files.keys()];
// (each one's name as the site's Worker serves engine files: web/engines.ts)
for (const f of ENGINE_FILES) if (!/^[a-z0-9][a-z0-9./-]*$/.test(f)) throw new Error(`engine file ${f}: not a name web/engines.ts serves`);
{
  const { runnerPolicy } = await import("./csp-policy.mts");
  const { engineIdText } = await import("./engine-id.mts");
  const sha = (b: Uint8Array | string) => new Bun.CryptoHasher("sha256").update(b).digest("hex");
  const files: Record<string, { sha256: string; size: number; headers: Record<string, string> }> = {};
  for (const f of ENGINE_FILES) {
    const bytes = readFileSync(join(DIST, f));
    const headers: Record<string, string> = { "Content-Type": f === LICENCES ? "text/plain; charset=utf-8" : MIME[f.split(".").pop()!] };
    if (f.endsWith(".html")) Object.assign(headers, { "Content-Security-Policy": runnerPolicy(scriptHashes(bytes.toString("utf8"))), "Cross-Origin-Embedder-Policy": "require-corp", "Cross-Origin-Opener-Policy": "same-origin" });
    files[f] = { sha256: sha(bytes), size: bytes.length, headers };
  }
  const id = sha(engineIdText(ENGINE_API, files)).slice(0, 20);
  rmSync(join(DIST, "engine"), { recursive: true, force: true });
  for (const f of ENGINE_FILES) {
    mkdirSync(dirname(join(DIST, "engine", id, f)), { recursive: true });
    copyFileSync(join(DIST, f), join(DIST, "engine", id, f));
  }
  writeFileSync(join(DIST, "engine", id, "manifest.json"), JSON.stringify({ format: "sagebrush-engine", id, api: ENGINE_API, files }, null, 1) + "\n");
  writeFileSync(join(DIST, "engine", "latest.json"), JSON.stringify({ id, api: ENGINE_API }) + "\n");
  if (hasSite) mkdirSync(join(siteDir, "public", "engine"), { recursive: true });
  if (hasSite) copyFileSync(join(DIST, "engine", "latest.json"), join(siteDir, "public", "engine", "latest.json"));
  // (compiled into the board's script: without the packs' files, which a downloaded board doesn't carry, so that a pack adds
  // nothing to it; the id is that of the whole manifest)
  ENGINE = { id, api: ENGINE_API, files: Object.fromEntries(Object.entries(files).filter(([f]) => !packs.files.has(f)).map(([f, d]) => [f, d.sha256])) };
  console.log(`engine ${id} (api ${ENGINE_API}): ${relative(join(here, ".."), join(DIST, "engine", id))}/`);
}
// A board page takes only the 4 KiB MyST rule (web/notebook/myst-head.ts), never the MyST reader
// (web/notebook/myst.js) or renderer (web/myst): plan-myst-notebooks-p2 r2 §11.3 (its uploads and "Open as a board"
// need only the rule; a MyST .md opened as a notebook goes to the notebook page)
function boardMystClosure(what: string, r: any) {
  const inputs = Object.keys(r.metafile?.inputs ?? {}).map((p) => p.replace(/\\/g, "/"));
  if (!inputs.some((p) => /(^|\/)web\/notebook\/myst-head\.(js|ts)$/.test(p))) throw new Error(`${what} doesn't contain web/notebook/myst-head.ts`);
  const heavy = inputs.filter((p) => /(^|\/)web\/notebook\/myst\.js$|(^|\/)web\/myst\//.test(p));
  if (heavy.length) throw new Error(`${what} contains ${heavy.join(", ")}: a board page takes only web/notebook/myst-head.ts`);
}
// (the examples the board page ships, each file's SHA-256 by its name, compiled into both its builds: only these, their
// very bytes, count as Sagebrush's own code there, web/board/capability.ts isShippedExample)
const { boardFiles } = await import("./examples/boards.ts");
const { SHIPPED_NAME } = await import("./board/capability.ts");
const SHIPPED_BOARDS = JSON.stringify(Object.fromEntries(boardFiles().filter(([f]) => SHIPPED_NAME.test(f)).map(([f, path]) => [f, new Bun.CryptoHasher("sha256").update(readFileSync(path)).digest("hex")])));
// Boards (design/board.md), at /board/, with their example documents
{
  const r = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "board", "page.ts")], outdir: join(DIST, "board"), naming: "board.js", target: "browser", format: "esm", minify: true,
    // (the engine it was built with, by its files' SHA-256s: an exported board pins it, design/engines.md)
    define: { __SB_LATEX__: "false", __SB_TEX_EDITOR__: BOARD_TEX, __SB_SPACE__: "false", __SB_SPACE_HOSTS__: "[]", __SB_ENGINE__: JSON.stringify(ENGINE), __SB_NO_SYNC__: "false", __SB_SHIPPED_BOARDS__: SHIPPED_BOARDS } });
  if (!r.success) {
    for (const l of r.logs) console.error(l);
    process.exit(1);
  }
  builds.push(["the board", r]);
  boardMystClosure("the board", r);
  // (the command line's `board render` math, MathJax: in the CLI's bundle,
  // not a page's; built here only to list its packages, so that the
  // packages that carry the CLI name them, src/board-math.ts)
  const cliMath = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "..", "src", "board-math.ts")], outdir: join(DIST, ".cli-math"), target: "node", format: "cjs" });
  if (!cliMath.success) { for (const m of cliMath.logs) console.error(m); process.exit(1); }
  rmSync(join(DIST, ".cli-math"), { recursive: true, force: true });
  builds.push(["the command line's board render (math)", cliMath]);
  // (the site's board page gets the early-alpha notice; the template itself doesn't, so neither the frame
  // other sites embed (below) nor a downloaded board (export.ts) ever carries it)
  writeFileSync(join(DIST, "board", "index.html"), withAlphaBanner(readFileSync(join(here, "board", "index.html"), "utf8")));
  mkdirSync(join(DIST, "board", "examples"), { recursive: true });
  // (the corpus's boards, examples/board/<slug>/, under their own file names: web/examples/boards.ts)
  for (const [f, path] of boardFiles()) copyFileSync(path, join(DIST, "board", "examples", f));
  // (and the generated ones: scripts/board-examples.mjs)
  const gen = Bun.spawnSync(["node", join(here, "..", "scripts", "board-examples.mjs"), join(DIST, "board", "examples")]);
  if (gen.exitCode !== 0) { console.error(gen.stderr.toString()); process.exit(1); }
}
// The frame other sites show a board in (/frame/board/, design/frame.md):
// the exported board's page with every part inline but the document, which
// its parent posts (export.ts frameHtml)
{
  const { frameHtml, katexFontsInline } = await import("./board/export.ts");
  const css = katexFontsInline(readFileSync(join(DIST, "katex", "katex.min.css"), "utf8"), (f) => "data:font/woff2;base64," + readFileSync(join(DIST, "katex", f)).toString("base64"));
  mkdirSync(join(DIST, "frame", "board"), { recursive: true });
  // (the page without sync, for the frame (inlined) and for exports: dist/board/board-nosync.js, which the site's
  // "Download as HTML" fetches beside board.js (export.ts), so an export click fetches less than board.js, never the
  // frame page)
  const nosyncDir = join(DIST, ".board-nosync");
  // (the owner, the panel's sync section and the rows' icons resolved to a stub: their every use is behind
  // __SB_NO_SYNC__, never reached, and the stub keeps the modules themselves, and the client behind them, out of
  // this copy)
  const noSync = { name: "no-sync", setup(b: any) { b.onResolve({ filter: /(^|\/)sync-(owner|panel|rows)(\.ts)?$/ }, () => ({ path: join(here, "board", "no-sync-stub.ts") })); } };
  const ns = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "board", "page.ts")], outdir: nosyncDir, naming: "board.js", target: "browser", format: "esm", minify: true, plugins: [noSync], define: { __SB_LATEX__: "false", __SB_TEX_EDITOR__: BOARD_TEX, __SB_SPACE__: "false", __SB_SPACE_HOSTS__: "[]", __SB_ENGINE__: JSON.stringify(ENGINE), __SB_NO_SYNC__: "true", __SB_SHIPPED_BOARDS__: SHIPPED_BOARDS } });
  if (!ns.success) { for (const l of ns.logs) console.error(l); process.exit(1); }
  boardMystClosure("the board without sync (the frame, exports)", ns);
  // (its packages are the board build's: a subset, already listed in js-dependencies.json)
  const nosync = readFileSync(join(nosyncDir, "board.js"), "utf8");
  writeFileSync(join(DIST, "board", "board-nosync.js"), nosync);
  rmSync(nosyncDir, { recursive: true, force: true });
  writeFileSync(join(DIST, "frame", "board", "index.html"), frameHtml(readFileSync(join(here, "board", "index.html"), "utf8"), nosync, readFileSync(join(DIST, "sagebrush-math.js"), "utf8"), css));
}
// The frame a person's own .html file is shown in (/page-frame/, web/csp-policy.mts pageFramePolicy): its policy as a meta tag too
{
  const { pageFrameMeta } = await import("./csp-policy.mts"), page = readFileSync(join(here, "page-frame", "index.html"), "utf8"), MARK = "<!--SB:policy-->";
  if (page.split(MARK).length !== 2) throw new Error("web/page-frame/index.html: the policy's mark isn't there exactly once");
  mkdirSync(join(DIST, "page-frame"), { recursive: true });
  writeFileSync(join(DIST, "page-frame", "index.html"), page.replace(MARK, `<meta http-equiv="Content-Security-Policy" content="${pageFrameMeta()}">`));
}
// The next UI's open models (web/agents/om): Pi's agent loop, the OpenAI SDK, the model picker, a chunk of their own
// (/agents/open-models.js), fetched by the Agents page (page/open-models.ts) only when a chat in this browser needs it.
// Built here, so that its packages are in the notices below; copied into /agents/ with the page.
{
  const r = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "agents", "om", "chunk.ts")], outdir: join(DIST, ".agents-om"), naming: "open-models.js", target: "browser", format: "esm", minify: true });
  if (!r.success) { for (const l of r.logs) console.error(l); process.exit(1); }
  builds.push(["the Agents page's open models (agents/open-models.js)", r]);
  // (the new Markdown editor as the message box, fetched when the person starts to write: agents/page/md-composer.ts)
  const e = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "agents", "md-editor.ts")], outdir: join(DIST, ".agents-om"), naming: "md-editor.js", target: "browser", format: "esm", minify: true });
  if (!e.success) { for (const l of e.logs) console.error(l); process.exit(1); }
  builds.push(["the Agents page's Markdown editor (agents/md-editor.js)", e]);
  // (the message board of the person's computers, the next UI's: a file of its own, fetched when it's first opened)
  const bd = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "agents", "board", "view.ts")], outdir: join(DIST, ".agents-om"), naming: "board.js", target: "browser", format: "esm", minify: true });
  if (!bd.success) { for (const l of bd.logs) console.error(l); process.exit(1); }
  builds.push(["the Agents page's message board (agents/board.js)", bd]);
  // (TimeTravel of a text file beside a chat, web/timetravel/: fetched at the first change to one, or as it's first shown)
  const tt = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "timetravel", "main.ts")], outdir: join(DIST, ".agents-om"), naming: "timetravel.js", target: "browser", format: "esm", minify: true });
  if (!tt.success) { for (const l of tt.logs) console.error(l); process.exit(1); }
  builds.push(["the Agents page's TimeTravel of text files (agents/timetravel.js)", tt]);
  // (a project's window: as the board)
  const pw = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "agents", "projects", "window.ts")], outdir: join(DIST, ".agents-om"), naming: "project-window.js", target: "browser", format: "esm", minify: true });
  if (!pw.success) { for (const l of pw.logs) console.error(l); process.exit(1); }
  builds.push(["the Agents page's window of a project (agents/project-window.js)", pw]);
  // (the person's bookmarks, the next UI's: as the board)
  const bm = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "agents", "bookmarks", "view.ts")], outdir: join(DIST, ".agents-om"), naming: "bookmarks.js", target: "browser", format: "esm", minify: true });
  if (!bm.success) { for (const l of bm.logs) console.error(l); process.exit(1); }
  builds.push(["the Agents page's bookmarks (agents/bookmarks.js)", bm]);
  // (what can wake the person's agents, the next UI's window: a file of its own, fetched when it's first opened)
  const ac = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "agents", "activity", "view.ts")], outdir: join(DIST, ".agents-om"), naming: "activity.js", target: "browser", format: "esm", minify: true });
  if (!ac.success) { for (const l of ac.logs) console.error(l); process.exit(1); }
  builds.push(["the Agents page's activity (agents/activity.js)", ac]);
  // (what they used and what it costs, the next UI's window: as the one above)
  const us = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "agents", "usage", "view.ts")], outdir: join(DIST, ".agents-om"), naming: "usage.js", target: "browser", format: "esm", minify: true });
  if (!us.success) { for (const l of us.logs) console.error(l); process.exit(1); }
  builds.push(["the Agents page's usage (agents/usage.js)", us]);
  // (Settings, the next UI's window: as the two above)
  const se = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "agents", "settings", "view.ts")], outdir: join(DIST, ".agents-om"), naming: "settings.js", target: "browser", format: "esm", minify: true });
  if (!se.success) { for (const l of se.logs) console.error(l); process.exit(1); }
  builds.push(["the Agents page's Settings (agents/settings.js)", se]);
  // (the memory of the person's computers, the next UI's window: as the three above)
  const me = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "agents", "memory", "view.ts")], outdir: join(DIST, ".agents-om"), naming: "memory.js", target: "browser", format: "esm", minify: true });
  if (!me.success) { for (const l of me.logs) console.error(l); process.exit(1); }
  builds.push(["the Agents page's memory (agents/memory.js)", me]);
  // (the memory and the board all of the person's agents share, the next UI's: this browser's copy, page/global.ts)
  const gl = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "agents", "global", "index.ts")], outdir: join(DIST, ".agents-om"), naming: "global.js", target: "browser", format: "esm", minify: true });
  if (!gl.success) { for (const l of gl.logs) console.error(l); process.exit(1); }
  builds.push(["the Agents page's global memory (agents/global.js)", gl]);
  // (importing and exporting an agent, only on request)
  const af = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "agents", "page", "host-agent-file.ts")], outdir: join(DIST, ".agents-om"), naming: "agent-file.js", target: "browser", format: "esm", minify: true });
  if (!af.success) { for (const l of af.logs) console.error(l); process.exit(1); }
  builds.push(["the Agents page's agent files (agents/agent-file.js)", af]);
  // (what this browser kept before the page's files were listed, or while they were closed: page/older-files.ts)
  const of = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "agents", "page", "older-files.ts")], outdir: join(DIST, ".agents-om"), naming: "older-files.js", target: "browser", format: "esm", minify: true });
  if (!of.success) { for (const l of of.logs) console.error(l); process.exit(1); }
  builds.push(["the Agents page's older files (agents/older-files.js)", of]);
  // (WebLLM, for a model on this browser's GPU: its worker, a file of its own (/agents/webllm-worker.js, ~6 MB), fetched
  //  only when a chat uses such a model; never in agents.js or open-models.js. __dirname, which Bun inlines as the
  //  package's absolute directory in this checkout: undefined, as for the engine worker above; only Node would use it)
  const w = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "agents", "om", "webllm", "worker.ts")], outdir: join(DIST, ".agents-om"), naming: "webllm-worker.js", target: "browser", format: "esm", minify: true, define: { __dirname: "undefined" } });
  if (!w.success) { for (const l of w.logs) console.error(l); process.exit(1); }
  builds.push(["the Agents page's in-browser models (agents/webllm-worker.js)", w]);
}
// The npm packages the bundles above contain (their metafiles' inputs) and
// KaTeX (its stylesheet and fonts, copied): web/js-dependencies.json, from
// which scripts/third-party-notices.mjs writes their notices; the page and
// the site carry packages/sagebrush/THIRD-PARTY-NOTICES.txt (it covers what
// the page runs: the runtime, its Python library, the engines, these).
{
  const root = join(here, "..");
  const pkgs = new Map<string, { dir: string; in: Set<string> }>();
  const vendored = new Map<string, string>(); // store dir -> the version actually bundled
  const add = (dir: string, what: string) => {
    if (!existsSync(join(root, dir, "package.json"))) {
      // code a package's own build vendored (patchflow's dist holds
      // @cocalc/diff-match-patch): the package from its .pnpm store entry
      const m = /\/\.pnpm\/([^/]+)\/node_modules\/((?:@[^/]+\/)?[^/]+)$/.exec(dir);
      // (the store's spelling of a scope separator: "+" or, before, "_")
      let store = m && [m[1], m[1].replace("_", "+"), m[1].replace("+", "_")].map((e) => `node_modules/.pnpm/${e}/node_modules/${m[2]}`).find((d) => existsSync(join(root, d, "package.json")));
      if (!store && m) {
        // another version of it in the store, the same major version: its
        // license (recorded as such below)
        const [, name, ver] = /^(.*)@([^@]+)$/.exec(m[1])!;
        const major = ver.split(".")[0];
        const alt = readdirSync(join(root, "node_modules", ".pnpm")).find((e) => [name, name.replace("_", "+")].some((n) => e.startsWith(n + "@" + major + ".")));
        if (alt) {
          store = `node_modules/.pnpm/${alt}/node_modules/${m[2]}`;
          vendored.set(store, ver);
        }
      }
      if (!store) throw new Error("no package.json for bundled code in " + dir);
      dir = store;
    }
    const j = JSON.parse(readFileSync(join(root, dir, "package.json"), "utf8"));
    if (what === "the worker" && j.name === "pako") throw new Error("pako belongs in the lazy MAT v5 compression chunk");
    const key = j.name + "@" + j.version;
    (pkgs.get(key) ?? pkgs.set(key, { dir, in: new Set() }).get(key)!).in.add(what);
  };
  for (const [what, r] of builds) {
    for (const input of Object.keys(r.metafile?.inputs ?? {})) {
      if (/(^|\/)(build\/octave(-mirror)?\/|vendor\/octave\/(sources\.json|[^/]+\/source\/))/.test(input.replaceAll("\\", "/")))
        throw new Error(`${what} bundles Octave source material: ${input}`);
      const dir = bundledPackageDir(input, process.cwd());
      if (dir !== null) add(dir, what);
    }
  }
  // (WebLLM's lib/index.js is a bundle of its own: what it inlines (its dependencies: the TVM web runtime, the tokenizers,
  //  xgrammar, loglevel) is listed with it, from the package's own store entry)
  {
    const what = builds.find(([w]) => w.includes("webllm-worker.js"))?.[0];
    if (what) {
      const llm = realpathSync(join(root, "node_modules", "@mlc-ai", "web-llm"));
      for (const name of ["@mlc-ai/web-runtime", "@mlc-ai/web-tokenizers", "@mlc-ai/web-xgrammar", "loglevel"]) add(relative(root, realpathSync(join(llm, "..", "..", name))), what);
    }
  }
  add("node_modules/katex", "KaTeX's stylesheet and fonts (copied)");
  const list = [...pkgs].sort((a, b) => a[0].localeCompare(b[0])).map(([, p]) => {
    const j = JSON.parse(readFileSync(join(root, p.dir, "package.json"), "utf8"));
    const v = vendored.get(p.dir);
    return { name: j.name, version: v ?? j.version, license: j.license ?? null, path: p.dir, ...(v ? { license_from_version: j.version } : {}), in: [...p.in].sort() };
  });
  let text = JSON.stringify({ note: "generated by web/build.ts: the npm packages in the web bundles", packages: list }, null, 1) + "\n";
  // (a build without the LaTeX editor has a part of what the whole one has, whose list and notices are the ones kept)
  if (!LATEX) {
    const whole = readFileSync(join(here, "js-dependencies.json"), "utf8"), had = new Map<string, { in: string[] }>(JSON.parse(whole).packages.map((p: any) => [`${p.name}@${p.version}`, p]));
    if (list.every((p) => { const w = had.get(`${p.name}@${p.version}`); return !!w && p.in.every((i) => w.in.includes(i)); })) text = whole;
  }
  if (!OUT_DIR) writeFileSync(join(here, "js-dependencies.json"), text);
  const hash = new Bun.CryptoHasher("sha256").update(text).digest("hex").slice(0, 16);
  const notices = readFileSync(join(here, "..", "packages", "sagebrush", "THIRD-PARTY-NOTICES.txt"), "utf8");
  if (!notices.includes(`web/js-dependencies.json ${hash}`)) {
    console.error("web/js-dependencies.json changed: run node scripts/third-party-notices.mjs, then this build again");
    // (its own exit code, so scripts/build-all.sh can write the notices and build again; CI fails on any)
    process.exit(3);
  }
  writeFileSync(join(DIST, "THIRD-PARTY-NOTICES.txt"), notices);
}
// The Cloudflare site (web/site, when it is here: web/site-dir.mts) serves the same files.
// (every write into web/site below is guarded by hasSite)
// (what an earlier build left in the same folders, web/site-shell.mjs)
{
  const { removeOldBundles } = await import("./site-shell.mjs");
  for (const d of [DIST, ...(hasSite ? [join(siteDir, "public")] : [])]) removeOldBundles(d, (f: string) => rmSync(f, { force: true }));
}
// (the atlas isn't served by the site: none of it goes into its public files; an old copy is removed)
if (hasSite) rmSync(join(siteDir, "public", "atlas"), { recursive: true, force: true });
// the site Worker's build id
if (hasSite) writeFileSync(join(siteDir, "src", "build-id.ts"), `// written by web/build.ts\nexport const BUILD = ${JSON.stringify(Date.now().toString(36))};\n`);
// boards (/board/)
if (hasSite) rmSync(join(siteDir, "public", "board"), { recursive: true, force: true });
if (hasSite) cpSync(join(DIST, "board"), join(siteDir, "public", "board"), { recursive: true });
if (hasSite) rmSync(join(siteDir, "public", "frame"), { recursive: true, force: true });
if (hasSite) cpSync(join(DIST, "frame"), join(siteDir, "public", "frame"), { recursive: true });
if (hasSite) rmSync(join(siteDir, "public", "page-frame"), { recursive: true, force: true });
if (hasSite) cpSync(join(DIST, "page-frame"), join(siteDir, "public", "page-frame"), { recursive: true });
// (KaTeX's stylesheet and fonts, which the page links and the service worker precaches: the site serves its own copy)
if (hasSite) mkdirSync(join(siteDir, "public", "katex", "fonts"), { recursive: true });
if (hasSite) for (const f of KATEX) copyFileSync(join(DIST, f), join(siteDir, "public", f));
// the 3D viewer, loaded by the page when a Graphics3d is shown
// The app (PWA): manifest, icons, and the service worker with the files it
// keeps for offline use, versioned by their content
// (sorted, as KATEX: so that sw.js is the same from any checkout)
const ICONS = readdirSync(join(here, "icons")).sort().map((f) => "icons/" + f);
mkdirSync(join(DIST, "icons"), { recursive: true });
for (const f of ICONS) copyFileSync(join(here, f), join(DIST, f));
copyFileSync(join(here, "manifest.webmanifest"), join(DIST, "manifest.webmanifest"));
// SHELL is what the service worker precaches when it installs: what the
// notebook needs to start and run offline.  LAZY is kept once it is used
// online (fetched under the service worker, verified by its digest like the
// shell): the engine (only some code needs it), the documentation
// indexes (only the search box does), and the Python library's chunks (a
// mode's, when it is first used; offline, a module whose sources were
// never fetched can't be imported, and one whose compiled code wasn't is
// compiled from its source: src/compile.ts)
// ONCE, KEPT_ONCE's files (the Files panel's PDF preview, Plotly, networkx), is in neither: sw.js has it as a list of its own.
// (PDF for Gradescope… among them: the student's PDF is made on this computer, so its first use works offline too)
const SHELL = ["./", `sagebrush-app.js?h=${appHash}`, "sagebrush-worker.js", "sagebrush-console.js", "sagebrush-math.js", "sagebrush-viewer3d.js", "sagebrush-graphview.js", "sagebrush-history.js", "sagebrush-analyze.js", "sagebrush-gradescope.js", "manifest.webmanifest", "offline-inventory.json", ...ICONS, ...KATEX];
const OFFLINE_FILES = ["docs-index.json", "docs-index-python.json", "docs-index-matlab.json", "docs-index-magma.json", ...UPSTREAM_FILES, "sagebrush-myst.js", "sagebrush-plotly.js", ...PDF_FILES, `sagebrush-engine.wasm?h=${engineHash}`, ...LIB_CHUNKS.filter((p) => !ONLINE_ONLY.has(/^lib\/([a-z0-9][a-z0-9-]*)\.(?:src|pre)\./.exec(p)?.[1] ?? ""))];
const LAZY = OFFLINE_FILES.filter((p) => !keptOnce(p)), ONCE = OFFLINE_FILES.filter(keptOnce);
{
  for (const re of KEPT_ONCE) if (!ONCE.some((p) => re.test(p))) throw new Error(`web/build.ts: KEPT_ONCE's ${re} is no file of the build`);
  const sizes = ONCE.map((p) => statSync(join(DIST, p)).size), over = ONCE.filter((_, i) => sizes[i] > 8 * 1024 * 1024);
  if (over.length) throw new Error(`web/build.ts: kept once used, but over 8 MiB: ${over.join(", ")}`);
  console.log(`kept once used: ${ONCE.length} files, ${sizes.reduce((t, n) => t + n, 0)} bytes`);
}
// What "Storage -> Offline" lists and "download all" fetches (plan-b8-offline §2-§3): LAZY as items, with each one's
// file count, stored bytes (exact) and transfer bytes (brotli at quality 5 here, the build's estimate of the wire); the
// build refuses a catalog over its caps (web/offline-inventory.mts), and the inventory over its own size caps.
{
  const { offlineInventory, inventoryBytes, OFFLINE_CAPS } = await import("./offline-inventory.mts");
  const { brotliCompressSync, gzipSync, constants: zc } = await import("node:zlib");
  const fileOf = (p: string) => p.split("?")[0];
  const stored = new Map(LAZY.map((p) => [p, statSync(join(DIST, fileOf(p))).size]));
  const transfer = new Map(LAZY.map((p) => [p, brotliCompressSync(readFileSync(join(DIST, fileOf(p))), { params: { [zc.BROTLI_PARAM_QUALITY]: 5 } }).length]));
  const inv = offlineInventory(LAZY, stored, transfer);
  writeFileSync(join(DIST, "offline-inventory.json"), inventoryBytes(inv, (b) => gzipSync(b, { level: 9 })));
  console.log(`offline: ${inv.items.length} items; totals (bytes, against the caps in web/offline-inventory.mts): files ${inv.totals.files}/${OFFLINE_CAPS.files}, stored ${inv.totals.stored}/${OFFLINE_CAPS.stored}, transfer ${inv.totals.transfer}/${OFFLINE_CAPS.transfer}, maxEntry ${inv.totals.maxEntry}/${OFFLINE_CAPS.maxEntry}`);
}
// (the app's icons, which the manifest names and the service worker precaches)
if (hasSite) mkdirSync(join(siteDir, "public", "icons"), { recursive: true });
if (hasSite) for (const f of ICONS) copyFileSync(join(DIST, f), join(siteDir, "public", f));
// the shell worker's bootstrap (web/shell/worker-boot.js; plan-bash-shell r3
// §6), served with its own policy (web/csp.ts); the shell's module comes from a
// package set, never from this build
mkdirSync(join(DIST, "shell"), { recursive: true });
copyFileSync(join(here, "shell", "worker-boot.js"), join(DIST, "shell", "worker-boot.js"));
if (hasSite) {
  mkdirSync(join(siteDir, "public", "shell"), { recursive: true });
  copyFileSync(join(here, "shell", "worker-boot.js"), join(siteDir, "public", "shell", "worker-boot.js"));
}
// the notebook component's demo page (web/embed)
mkdirSync(join(DIST, "embed"), { recursive: true });
copyFileSync(join(here, "embed", "index.html"), join(DIST, "embed", "index.html"));
// the questions preview (web/questions): auto-graded questions on the same component and kernel. Flagged, off by
// default: built only for a hosted preview (scripts/preview.sh sets SAGEBRUSH_PREVIEW_HOST) or with SAGEBRUSH_QUESTIONS=1
// (dist isn't cleared between builds: the directory is removed either way, so a flagged build's page never outlives it)
rmSync(join(DIST, "questions"), { recursive: true, force: true });
if (process.env.SAGEBRUSH_PREVIEW_HOST || process.env.SAGEBRUSH_QUESTIONS === "1") {
  mkdirSync(join(DIST, "questions"), { recursive: true });
  copyFileSync(join(here, "questions", "index.html"), join(DIST, "questions", "index.html"));
}
// the terminal's module (plan-bash-shell r8c step 6, web/shell/terminal.ts): loaded by the notebook page only when
// its ⋯ ▸ Terminal is first opened, so the page carries none of the shell's host, loader or panel
{
  const r = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "shell", "terminal.ts")], outdir: join(DIST, "shell"), naming: "terminal.js", target: "browser", format: "esm", minify: true });
  builds.push(["the terminal (shell/terminal.js)", r]);
  if (!r.success) { for (const l of r.logs) console.error(l); process.exit(1); }
  if (hasSite) copyFileSync(join(DIST, "shell", "terminal.js"), join(siteDir, "public", "shell", "terminal.js"));
}
// the Terminal commands' bridge (python, sage, matlab, magma; web/shell/term-bridge.ts): a chunk of its own beside
// terminal.js, imported by it on the first command; online only (web/shell/test-term-bridge-size.mjs bounds it)
{
  const r = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "shell", "term-bridge.ts")], outdir: join(DIST, "shell"), naming: "term-bridge.js", target: "browser", format: "esm", minify: true });
  builds.push(["the Terminal commands' bridge (shell/term-bridge.js)", r]);
  if (!r.success) { for (const l of r.logs) console.error(l); process.exit(1); }
  if (hasSite) copyFileSync(join(DIST, "shell", "term-bridge.js"), join(siteDir, "public", "shell", "term-bridge.js"));
}
// the terminal's package set (plan-bash-shell r8c step 6, web/shell/panel.ts): no site serves pkgset/ or pkg/ yet,
// so every build carries the bash package set itself (scripts/optional-packages.mjs, the same build the optional tier
// publishes), names it in shell/preview-set.json, and copies both into the site.  (Was flagged, for hosted previews
// and SAGEBRUSH_TERMINAL=1 only, until the terminal's preview/DEV host gate was removed; the variable is now a no-op.)
for (const d of ["pkg", "pkgset", "pkgmeta"]) rmSync(join(DIST, d), { recursive: true, force: true });
rmSync(join(DIST, "shell", "preview-set.json"), { force: true });
{
  const { execFileSync } = await import("node:child_process");
  const S = execFileSync("node", [join(here, "..", "scripts", "optional-packages.mjs"), "build", "--out", DIST, "bash"], { encoding: "utf8" }).trim().split("\n").pop()!;
  if (!/^[0-9a-f]{64}$/.test(S)) throw new Error(`the terminal preview's package set: not an id: ${JSON.stringify(S)}`);
  mkdirSync(join(DIST, "shell"), { recursive: true });
  writeFileSync(join(DIST, "shell", "preview-set.json"), JSON.stringify({ S }) + "\n");
  // the notebooks' package set (QRPM 1b): pandas, sklearn and sklearn's datasets, numba's no-op decorators, and PIL's Image subset, source only, so its id changes only when the package does,
  // never with the core's build; named in pkgset/latest.json, which a notebook without a pin resolves once and
  // pins (index.html notebookPkgset, plan-modular-packages-r4 §4.4).  Nothing is fetched until a cell imports
  // it (web/pkgset-browser.ts).  For notebooks only: no grading context admits pandas or sklearn yet
  // (src/pkgset.ts gradingExcluded).
  const N = execFileSync("node", [join(here, "..", "scripts", "optional-packages.mjs"), "build", "--out", DIST, "pandas", "sklearn", "sklearn-datasets", "numba", "pil"], { encoding: "utf8" }).trim().split("\n").pop()!;
  if (!/^[0-9a-f]{64}$/.test(N)) throw new Error(`the notebooks' package set: not an id: ${JSON.stringify(N)}`);
  writeFileSync(join(DIST, "pkgset", "latest.json"), JSON.stringify({ id: N }) + "\n");
  // (and the sets named there before, for the notebooks that keep one: web/pkgsets/, checked against this build's files)
  const { addKeptSets } = await import("../scripts/kept-pkgsets.mjs");
  addKeptSets(join(here, "pkgsets"), DIST);
  if (hasSite) {
    for (const d of ["pkg", "pkgset", "pkgmeta"]) {
      rmSync(join(siteDir, "public", d), { recursive: true, force: true });
      cpSync(join(DIST, d), join(siteDir, "public", d), { recursive: true });
    }
    mkdirSync(join(siteDir, "public", "shell"), { recursive: true });
    copyFileSync(join(DIST, "shell", "preview-set.json"), join(siteDir, "public", "shell", "preview-set.json"));
  }
}
// the Agents page (web/agents): a full-page chat with artifacts, with the scripted demo or with Claude on the person's own
// computer (sagebrush-agent, over the loopback address).  Built in every build and served by the site at /agents, on
// the site's own origin, so it opens the same browser workspace as the notebook and board pages (William, Nov 8: "How
// to connect your agent", the localhost option).  SAGEBRUSH_AGENTS=1, which CI and the agents tests set, still works
// and changes nothing.
rmSync(join(DIST, "agents"), { recursive: true, force: true });
if (hasSite) rmSync(join(siteDir, "public", "agents"), { recursive: true, force: true });
{
  // (the relays the page may reach hosts through: the same exact origins the page's policy names, and the hosts on which
  //  its own origin's relay is one too (DEV's), csp-policy.mts)
  const { RELAY_ORIGINS, RELAY_SELF_HOSTS } = await import("./csp-policy.mts");
  // (where "Add a host" installs a host from; not set: the page says hosts can't be added from it)
  const { hostReleasesFrom } = await import("./workspace/hostlink/install-line.ts");
  // (what carries notebooks' contents, a file of its own that only a page whose sync is on fetches (workspace/page-sync.ts),
  //  named by its hash, so that a page never gets another build's)
  const ns = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "workspace", "notebook-sync.ts")], outdir: join(DIST, ".agents-om"), naming: "notebook-sync.js", target: "browser", format: "esm", minify: true });
  if (!ns.success) { for (const l of ns.logs) console.error(l); process.exit(1); }
  const nsBytes = readFileSync(join(DIST, ".agents-om", "notebook-sync.js")), notebookSync = `notebook-sync-${new Bun.CryptoHasher("sha256").update(nsBytes).digest("hex").slice(0, 16)}.js`;
  // (the page's build id (agents/page/page-version.ts): a placeholder in agents.js, then the hash of the page's own files
  //  (agents.js with the placeholder, index.html, chats-early.js, first-paint.js) in its place and in build.json beside it, so an open
  //  page can tell a newer one is there; the same sources, the same id)
  const PAGE_BUILD_TOKEN = "sbpagebuild00000";
  // (…and the commit it's made from, for About (agents/page/about.ts), put in after the hash too: of a commit that changes
  //  nothing in the page's files the page is the same. Its time is the commit's, so two builds of one commit are the
  //  same, byte for byte. Where there's no git: SAGEBRUSH_COMMIT="<id> <ISO time>", or it isn't known)
  const PAGE_FROM_TOKEN = "sbpagefrom000000";
  const pageFrom = (() => {
    const git = (...a: string[]) => execFileSync("git", a, { cwd: here, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    let line = process.env.SAGEBRUSH_COMMIT?.trim() ?? "", changed = false;
    if (!line) try { line = git("show", "-s", "--format=%H %cI", "HEAD"); changed = git("status", "--porcelain", "--untracked-files=no", "--", ".") !== ""; } catch {}
    const m = /^([0-9a-f]{40}) (\S+)$/.exec(line);
    return m && !Number.isNaN(Date.parse(m[2])) ? { commit: m[1], at: new Date(m[2]).toISOString(), ...(changed ? { changed } : {}) } : null;
  })();
  let agentsNamed = "";
  const r = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "agents", "page.ts")], outdir: join(DIST, "agents"), naming: "agents.js", target: "browser", format: "esm", minify: true, define: { ...LATEX_DEFINE, ...SPACE_DEFINE, __SB_PAGE_BUILD__: JSON.stringify(PAGE_BUILD_TOKEN), __SB_PAGE_FROM__: JSON.stringify(PAGE_FROM_TOKEN), __SB_NOTEBOOK_SYNC__: JSON.stringify(notebookSync), __SB_RELAYS__: JSON.stringify(RELAY_ORIGINS), __SB_RELAY_SELF_HOSTS__: JSON.stringify(RELAY_SELF_HOSTS), __SB_HOST_RELEASE__: JSON.stringify(hostReleasesFrom(process.env.SAGEBRUSH_HOST_RELEASE)) } });
  if (!r.success) {
    for (const l of r.logs) console.error(l);
    process.exit(1);
  }
  {
    const js = join(DIST, "agents", "agents.js"), text = readFileSync(js, "utf8");
    if (!text.includes(PAGE_BUILD_TOKEN)) throw new Error("agents.js: the page's build id placeholder isn't in it (agents/page/page-version.ts)");
    const h = new Bun.CryptoHasher("sha256");
    for (const part of [text, readFileSync(join(here, "agents", "index.html"), "utf8"), readFileSync(join(here, "agents", "chats-early.js"), "utf8"), readFileSync(join(here, "agents", "first-paint.js"), "utf8"), readFileSync(join(here, "agents", "old-address.js"), "utf8")]) h.update(part);
    const pageBuild = h.digest("hex").slice(0, PAGE_BUILD_TOKEN.length);
    // (within quotes of the minifier's choice: as JSON whose own quotes are escaped)
    if (!text.includes(PAGE_FROM_TOKEN)) throw new Error("agents.js: the place for its commit isn't in it (agents/page/page-version.ts)");
    writeFileSync(js, text.replaceAll(PAGE_BUILD_TOKEN, pageBuild).replaceAll(PAGE_FROM_TOKEN, () => JSON.stringify(pageFrom).replaceAll('"', "\\x22")));
    // (the file the page asks for: the same script by its build's name, which a browser keeps for good (_headers), so a
    //  reload of the page asks for no script at all. A name of its own, not a ?h= of agents.js: a page of another build
    //  never gets this one's script by its own name, it's not found)
    agentsNamed = `agents-${pageBuild}.js`;
    for (const f of readdirSync(join(DIST, "agents"))) if (/^(agents|notebook-sync)-[0-9a-f]+\.js$/.test(f)) rmSync(join(DIST, "agents", f));
    writeFileSync(join(DIST, "agents", notebookSync), nsBytes);
    copyFileSync(js, join(DIST, "agents", agentsNamed));
    writeFileSync(join(DIST, "agents", "build.json"), JSON.stringify({ build: pageBuild, ...pageFrom }) + "\n");
  }
  // (the next UI's open models' chunk, built above with the bundles whose packages the notices list: /agents/open-models.js)
  copyFileSync(join(DIST, ".agents-om", "open-models.js"), join(DIST, "agents", "open-models.js"));
  copyFileSync(join(DIST, ".agents-om", "md-editor.js"), join(DIST, "agents", "md-editor.js"));
  copyFileSync(join(DIST, ".agents-om", "timetravel.js"), join(DIST, "agents", "timetravel.js"));
  copyFileSync(join(DIST, ".agents-om", "webllm-worker.js"), join(DIST, "agents", "webllm-worker.js"));
  copyFileSync(join(DIST, ".agents-om", "board.js"), join(DIST, "agents", "board.js"));
  copyFileSync(join(DIST, ".agents-om", "bookmarks.js"), join(DIST, "agents", "bookmarks.js"));
  copyFileSync(join(DIST, ".agents-om", "project-window.js"), join(DIST, "agents", "project-window.js"));
  copyFileSync(join(DIST, ".agents-om", "activity.js"), join(DIST, "agents", "activity.js"));
  copyFileSync(join(DIST, ".agents-om", "usage.js"), join(DIST, "agents", "usage.js"));
  copyFileSync(join(DIST, ".agents-om", "settings.js"), join(DIST, "agents", "settings.js"));
  copyFileSync(join(DIST, ".agents-om", "memory.js"), join(DIST, "agents", "memory.js"));
  copyFileSync(join(DIST, ".agents-om", "global.js"), join(DIST, "agents", "global.js"));
  copyFileSync(join(DIST, ".agents-om", "agent-file.js"), join(DIST, "agents", "agent-file.js"));
  copyFileSync(join(DIST, ".agents-om", "older-files.js"), join(DIST, "agents", "older-files.js"));
  rmSync(join(DIST, ".agents-om"), { recursive: true, force: true });
  // (and "How to connect your agent to Sagebrush", a static page with no inline script: /agents/connect/, a directory's
  // index so that every host serves it without a .html: the site's assets and the preview Worker alike)
  mkdirSync(join(DIST, "agents", "connect"), { recursive: true });
  // (its Copy buttons' script, connect/copy.js, a file of the site's own: the page has no inline script; and the full
  //  reference for agents, connect.md, the long text the page's boxes stand on)
  for (const f of ["index.html", "chats-early.js", "connect/index.html", "connect.md"]) copyFileSync(join(here, "agents", f), join(DIST, "agents", f));
  const copy = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "agents", "connect", "copy.js")], outdir: join(DIST, "agents", "connect"), target: "browser", format: "iife", minify: true });
  if (!copy.success) { for (const l of copy.logs) console.error(l); process.exit(1); }
  // (the page's first scripts, small, put into it: they wait for no request; their hashes are in the page's policy, csp.ts)
  {
    const page = join(DIST, "agents", "index.html");
    writeFileSync(page, readFileSync(page, "utf8").replace(/<script src="\/agents\/(old-address|chats-early|first-paint)\.js"(?: async)?><\/script>/g, (_, f) => {
      const js = readFileSync(join(here, "agents", `${f}.js`), "utf8");
      if (/<\/script|<!--/i.test(js)) throw new Error(`agents/${f}.js: can't be put into the page`);
      return `<script>\n${js}</script>`;
    }).replaceAll('"/agents/agents.js"', `"/agents/${agentsNamed}"`)
      // (the 3D view's buttons on Home, there from the first paint: the sites this build has it on, none in one without it)
      .replace('id="home" data-3d', `id="home" data-3d="${!SPACE ? "" : SPACE_HOSTS === "*" ? "*" : SPACE_HOSTS.join(" ")}"`)
      // (Home's "Add a host", there from the first paint where this build has an installer: the sites it has one for)
      .replace('id="sb-hosts-home"', `id="sb-hosts-home" data-at="${hostReleasesFrom(process.env.SAGEBRUSH_HOST_RELEASE).map((x) => (x.includes("=") ? x.slice(0, x.indexOf("=")) : "*")).join(" ")}"`));
  }
  // (the reviewed sagebrush-agent tarball the help box points to: not committed; placed in web/agents by the publisher)
  for (const f of readdirSync(join(here, "agents"))) if (/^sagebrush-agent-\d+\.\d+\.\d+\.tgz$/.test(f)) copyFileSync(join(here, "agents", f), join(DIST, "agents", f));
  // (the person's Autonomous fleet, read only: /agents/fleet/, a page and a script of its own, so none of the fleet
  //  code loads for people without a fleet (pages-fleet r2.1, Q3))
  mkdirSync(join(DIST, "agents", "fleet"), { recursive: true });
  const fr = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "agents", "fleet", "page.ts")], outdir: join(DIST, "agents", "fleet"), naming: "fleet.js", target: "browser", format: "esm", minify: true });
  if (!fr.success) {
    for (const l of fr.logs) console.error(l);
    process.exit(1);
  }
  // (one host's channel for the notebook page's "Runs on: your machine" (?host=<id>): host.js, loaded by index.html only
  //  on that choice, so no fleet code loads in a notebook otherwise)
  const hr = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "agents", "fleet", "host-session.ts")], outdir: join(DIST, "agents", "fleet"), naming: "host.js", target: "browser", format: "esm", minify: true });
  if (!hr.success) {
    for (const l of hr.logs) console.error(l);
    process.exit(1);
  }
  copyFileSync(join(here, "agents", "fleet", "index.html"), join(DIST, "agents", "fleet", "index.html"));
  // (the site's copy: the pages and the script; the help box points at the reviewed tarball's own immutable URL, so
  // no tarball is served from the site)
  if (hasSite) {
    mkdirSync(join(siteDir, "public", "agents"), { recursive: true });
    mkdirSync(join(siteDir, "public", "agents", "connect"), { recursive: true });
    mkdirSync(join(siteDir, "public", "agents", "fleet"), { recursive: true });
    // (the Agents page itself is the site's first page: SITE_MOVED)
    rmSync(join(siteDir, "public", "agents", "index.html"), { force: true });
    for (const f of ["agents.js", agentsNamed, notebookSync, "build.json", "chats-early.js", "md-editor.js", "timetravel.js", "open-models.js", "webllm-worker.js", "board.js", "bookmarks.js", "project-window.js", "activity.js", "usage.js", "settings.js", "memory.js", "global.js", "agent-file.js", "older-files.js", "connect/index.html", "connect/copy.js", "connect.md", "fleet/index.html", "fleet/fleet.js", "fleet/host.js"]) copyFileSync(join(DIST, "agents", f), join(siteDir, "public", "agents", f));
  }
}
// The site's own pages at other addresses than here in web/dist, whose first page is the notebook page (the CLI, the apps and
// the CoCalc entry are made of it): on the site, / is the Agents page and /notebook the notebook page; /agents/ is sent on to
// / (web/agents-moved.ts). A file of web/site/public, by its name there -> its bytes here.
const homeSite = (html: string) => Buffer.from(html.replace("<html ", "<html data-home-site "));
const SITE_MOVED: Record<string, () => Uint8Array> = {
  "index.html": () => readFileSync(join(DIST, "agents", "index.html")),
  "notebook.html": () => readFileSync(join(DIST, "index.html")),
  "s/index.html": () => homeSite(readFileSync(join(here, "share-client", "view.html"), "utf8")),
  // (the whiteboard's page fades to the notebook page alone, which asks for that as well)
  "board/index.html": () => {
    const html = readFileSync(join(DIST, "board", "index.html"), "utf8"), was = 'if (to !== "/" && to !== "/board/")';
    if (html.split(was).length !== 2) throw new Error("web/build.ts: the whiteboard's page doesn't say which pages it fades to");
    return homeSite(html.replace(was, 'if (to !== "/notebook" && to !== "/board/")'));
  },
  // (a file opened with the installed app is opened by the notebook page)
  "manifest.webmanifest": () => {
    const m = JSON.parse(readFileSync(join(DIST, "manifest.webmanifest"), "utf8"));
    if (!m.file_handlers?.length) throw new Error("web/build.ts: the manifest has no file_handlers");
    return Buffer.from(JSON.stringify({ ...m, description: SITE_DESCRIPTION, file_handlers: m.file_handlers.map((h: object) => ({ ...h, action: "./notebook" })) }, null, 2) + "\n");
  },
};
const SITE_DESCRIPTION = /<meta name="description" content="([^"]+)">/.exec(readFileSync(join(here, "agents", "index.html"), "utf8"))![1];
// The service worker, once every page it keeps is written: web/dist's, and the site's
const shellHash = new Bun.CryptoHasher("sha256");
for (const f of ["index.html", "sagebrush-app.js", "docs-index.json", "docs-index-python.json", "docs-index-matlab.json", "docs-index-magma.json", ...UPSTREAM_FILES, "sagebrush-worker.js", "sagebrush-console.js", "sagebrush-math.js", "sagebrush-viewer3d.js", "sagebrush-graphview.js", "sagebrush-history.js", "sagebrush-analyze.js", "sagebrush-gradescope.js", "manifest.webmanifest", "offline-inventory.json"]) shellHash.update(readFileSync(join(DIST, f)));
shellHash.update(engineHash + libManifestHash);
// (each of them by its SHA-256, and the response it is served as: the service
// worker serves a kept copy only if it still has those bytes, and then as a
// response it makes, with this status and these headers, never the kept
// response's own; design/security.md, SEC-8D6-1, SEC-522-1)
const { agentsPagePolicy, machinePagePolicy, pagePolicy, frameOptions } = await import("./csp-policy.mts");
// The site's other pages that work offline once they were opened (web/sw.js), each with its scripts: the Agents page,
// with the notebook it opens beside a chat, and the whiteboard; and the LaTeX editor, which starts in the notebook
// page, by its first script, with the page of its own it has in a pane.
// (not the open models' two chunks: they are of use only with a model, gigabytes the browser keeps by itself or not)
const AGENTS_FILES = [...readdirSync(join(DIST, "agents")).filter((f) => /^(agents|notebook-sync)-[0-9a-f]{16}\.js$|^(activity|board|bookmarks|global|md-editor|memory|older-files|settings|timetravel|usage)\.js$/.test(f)).sort().map((f) => "agents/" + f), "sagebrush-notebook.js", "sagebrush-tt.js"];
const OTHER_PAGES: Record<string, string[]> = {
  "board/": ["board/board.js"],
  ...(existsSync(join(DIST, "sagebrush-latex.js")) ? { "sagebrush-latex.js": [...readdirSync(DIST).filter((f) => /^sagebrush-latex-[a-z-]+\.js$/.test(f)).sort(), "tex-frame/"] } : {}),
};
// (and what is kept with one of them if it can be had: a person's own boards open without the board /board/ shows)
const EXTRAS: Record<string, string[]> = { "board/": ["board/examples/sagebrush.board.json"] };
/** One of the two: the files it keeps from the start (`shell`), its pages, the addresses it sends on to its first page. */
type Worker = { shell: string[]; pages: Record<string, string[]>; moved: string[]; bytes(file: string): Uint8Array };
const WORKER: Worker = { shell: SHELL, pages: { "agents/": AGENTS_FILES, ...OTHER_PAGES }, moved: [], bytes: (f) => readFileSync(join(DIST, f)) };
// (the site's: its first page is kept, with its files, once it was opened, as any page is; so is the notebook page, whose own
//  scripts nobody else needs)
const OLD_PAGE_ONLY = (p: string) => /^sagebrush-(app|gradescope)\.js(\?|$)/.test(p);
const SITE_WORKER: Worker = {
  shell: SHELL.filter((p) => p !== "./" && !OLD_PAGE_ONLY(p)),
  pages: { "./": AGENTS_FILES, notebook: SHELL.filter(OLD_PAGE_ONLY), ...OTHER_PAGES },
  moved: ["agents/", "agents", "agents/index.html"],
  bytes: (f) => (Object.hasOwn(SITE_MOVED, f) ? SITE_MOVED[f]() : readFileSync(join(DIST, f))),
};
const { stripHook } = await import("./sw-hook.mts");
const { shortDigests, checkExpansion } = await import("./sw-digests.mjs");
const { STALL_LIMIT_MS } = await import("./stall-fetch.js");
/** web/sw.js filled in, with its test-only hook block. */
function workerFor(w: Worker, site: boolean): string {
  const { shell, pages: PAGES } = w;
  const PAGE_FILES = [...Object.entries(PAGES).flatMap(([p, files]) => [...files, p]), ...Object.values(EXTRAS).flat()];
  // (a file is kept by one rule: sw.js answers for a kept-once file before it looks at PAGES, and never as a page)
  for (const f of PAGE_FILES) if (keptOnce(f)) throw new Error(`web/build.ts: KEPT_ONCE has ${f}, which is one of PAGES' files`);
  const FULL_DIGESTS = Object.fromEntries([...shell, ...LAZY, ...ONCE, ...PAGE_FILES].map((p) => {
    const file = p === "./" ? "index.html" : p === "notebook" ? "notebook.html" : p.endsWith("/") ? p + "index.html" : p.split("?")[0];
    const bytes = w.bytes(file);
    const mime = MIME[file.split(".").pop()!];
    if (!mime) throw new Error(`sw.js: no type for ${file}`);
    // (as web/_headers and web/csp.ts give it: every file cross-origin isolated, a page its policy)
    const headers: Record<string, string> = { "Content-Type": mime, "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" };
    // (the notebook page's kept copy as it is served, web/csp.ts: with the machines' ways in)
    if (file.endsWith(".html")) {
      const policy = (file === (site ? "notebook.html" : "index.html") ? machinePagePolicy : file === "index.html" || file.startsWith("agents/") ? agentsPagePolicy : pagePolicy)([...scriptHashes(Buffer.from(bytes).toString("utf8")), ...outputShellScriptHashes]);
      Object.assign(headers, { "Content-Security-Policy": policy, "X-Frame-Options": frameOptions(policy)! });
    }
    return [p.split("?")[0], { sha256: new Bun.CryptoHasher("sha256").update(bytes).digest("hex"), size: bytes.length, headers }];
  }));
  // (written in the short form, web/sw-digests.mjs: a page keeps its headers, every other entry's are the default sw.js
  // rebuilds, about 140 B less per file; the build checks below that sw.js serves each with exactly these headers)
  const DIGESTS = shortDigests(FULL_DIGESTS);
  // (a change of one of those pages is a new version too)
  const version = shellHash.copy().update(JSON.stringify([...PAGE_FILES, ...(site ? shell : [])].map((p) => p.split("?")[0]).map((f) => [f, FULL_DIGESTS[f].sha256])));
  // (the shipped service worker is web/sw.js minus its test-only hook block, byte for byte, asserted in
  // web/sw-hook.mts; a test build, SAGEBRUSH_OFFLINE_TEST=1, also writes the file with the block as dist/sw.test.js)
  // (the stall bound the page's and the worker's chunk fetches use, web/stall-fetch.js: one constant, given to sw.js)
  const template = readFileSync(join(here, "sw.js"), "utf8");
  // (sw.js serves an entry without headers with the type its TYPES gives the extension: the same table as MIME, and
  // every entry's served headers the full record's, or the build fails)
  const types = /^const TYPES = (\{.*\});$/m.exec(template);
  if (!types || JSON.stringify(JSON.parse(types[1])) !== JSON.stringify(MIME)) throw new Error("web/sw.js: TYPES is not web/build.ts's MIME");
  checkExpansion(template, FULL_DIGESTS, DIGESTS);
  return template.replace("__STALL_LIMIT_MS__", String(STALL_LIMIT_MS)).replace("__VERSION__", version.digest("hex").slice(0, 16)).replace("__SHELL__", JSON.stringify(shell)).replace("__MOVED__", JSON.stringify(w.moved)).replace("__LAZY__", JSON.stringify(LAZY)).replace("__PAGES__", JSON.stringify(PAGES)).replace("__EXTRAS__", JSON.stringify(EXTRAS)).replace("__KEPT_ONCE__", JSON.stringify(ONCE)).replace("__DIGESTS__", JSON.stringify(DIGESTS));
}
{
  const full = workerFor(WORKER, false);
  writeFileSync(join(DIST, "sw.js"), stripHook(full));
  if (hasSite) writeFileSync(join(siteDir, "public", "sw.js"), stripHook(workerFor(SITE_WORKER, true)));
  if (!OUT_DIR) rmSync(join(here, "dist-test"), { recursive: true, force: true });
  if (!OUT_DIR && process.env.SAGEBRUSH_OFFLINE_TEST === "1") (mkdirSync(join(here, "dist-test")), writeFileSync(join(here, "dist-test", "sw.test.js"), full));
}
// a space in 3D (web/space, /space/): the viewer, its page and the format's description. Its code loads only there:
// three.js in its own bundle, chunks split out, nothing in any other page's bundle. None of it in a build without the
// 3D view (SAGEBRUSH_SPACE=0); a stale copy from an earlier build is removed either way.
rmSync(join(DIST, "space"), { recursive: true, force: true });
if (SPACE) {
  const out = join(DIST, "space");
  // (the commit this is built from: the one commit of the repository the viewer reads files of, web/space/src/read.ts)
  const SPACE_COMMIT = execFileSync("git", ["-C", join(here, ".."), "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  if (!/^[0-9a-f]{40}$/.test(SPACE_COMMIT)) throw new Error(`web/build.ts: HEAD isn't a commit hash: ${SPACE_COMMIT}`);
  const r = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "space", "src", "main.ts")], outdir: out, naming: { entry: "space.js", chunk: "chunks/[name]-[hash].js" }, splitting: true, target: "browser", format: "esm", minify: true, define: { __SB_SPACE_COMMIT__: JSON.stringify(SPACE_COMMIT), __SB_SPACE_ENGINE__: JSON.stringify([buildId, engineHash]) } });
  if (!r.success) {
    for (const l of r.logs) console.error(l);
    process.exit(1);
  }
  for (const f of ["index.html", "format.md"]) copyFileSync(join(here, "space", f), join(out, f));
  // A cold Sage worker can take longer to start than the whole preview should take.
  const { preview } = await import("./space/src/cayley.ts");
  const first = execFileSync("node", [join(here, "..", "build", "cli", "pyjs.cjs"), "--sage", "-c", preview], { encoding: "utf8", timeout: 20000 });
  writeFileSync(join(out, "cayley.json"), JSON.stringify(JSON.parse(first)));
  // (the example spaces: the page's list, spaces.json, is what it offers)
  const examples = readdirSync(join(here, "space", "examples")).filter((f) => f.endsWith(".space.json")).sort();
  for (const f of examples) copyFileSync(join(here, "space", "examples", f), join(out, f));
  // (and a small project as a tree: its files, served beside it (/space/project/), and its space, written here from them
  //  so the lengths it carries are the files' own)
  const project = join(here, "space", "examples", "project"), files: [string, number][] = [];
  const walk = (dir: string, rel = "") => {
    for (const e of readdirSync(join(dir, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(dir, p);
      else files.push([p, readFileSync(join(dir, p), "utf8").replace(/\n$/, "").split("\n").length]);
    }
  };
  walk(project);
  cpSync(project, join(out, "project"), { recursive: true });
  writeFileSync(join(out, "project.space.json"), JSON.stringify({ format: "sagebrush-space", version: 1, title: "A small project", summary: "Its folders and files as rooms: enter a folder, a file, or a class in it; an import leads to the file it names.", tree: { name: "project", commit: "", base: "/space/project/", files, imports: [] } }) + "\n");
  examples.push("project.space.json");
  // (the larger examples, generated from this checkout: each is fetched only when picked from the page's list, so none
  //  adds to what the page loads first)
  const { modularSpace } = await import("./space/examples/modular.ts");
  writeFileSync(join(out, "modular-forms.space.json"), JSON.stringify(modularSpace(join(here, ".."))) + "\n");
  examples.push("modular-forms.space.json");
  // (and the 3D view's own code, with tours: previews of its files and parts, so nothing is fetched)
  const { selfSpace } = await import("./space/examples/self.ts");
  writeFileSync(join(out, "self.space.json"), JSON.stringify(selfSpace(here)) + "\n");
  examples.push("self.space.json");
  // (and the repository at this commit: paths, lengths and links only; a file's text is read from GitHub when opened)
  const { repositorySpace } = await import("./space/examples/repo.ts");
  writeFileSync(join(out, "repository.space.json"), JSON.stringify(repositorySpace(join(here, ".."))) + "\n");
  examples.push("repository.space.json");
  examples.sort();
  writeFileSync(join(out, "spaces.json"), JSON.stringify(examples) + "\n");
  // (everything written here for the page passes the repository's push text check: generated spaces carry paths,
  //  documentation and code that no diff shows)
  const { textProblems } = await import("./space/examples/text-check.ts");
  const texts = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? texts(join(dir, e.name)) : /\.(json|md|html|py|sage|js|ts|rs|ipynb|txt)$/.test(e.name) && dir !== join(out, "chunks") && !(dir === out && e.name === "space.js") ? [join(dir, e.name)] : []);
  for (const f of texts(out)) {
    const hits = textProblems(readFileSync(f, "utf8"));
    if (hits.length) throw new Error(`web/build.ts: ${relative(here, f)} fails the push text check: ${hits.slice(0, 3).join(", ")}`);
  }
}
// the numerics core's browser-threads demo (web/threads, numerics-core r4.2 milestone M0): a dense product on 1 and N
// threads of the tab, through engine/nd's WebAssembly module (wasm/sagebrush-nd.wasm). Flagged like the questions
// preview: built only for a hosted preview (scripts/preview.sh sets SAGEBRUSH_PREVIEW_HOST) or with SAGEBRUSH_THREADS=1
rmSync(join(DIST, "threads"), { recursive: true, force: true });
if (process.env.SAGEBRUSH_PREVIEW_HOST || process.env.SAGEBRUSH_THREADS === "1") {
  for (const [entry, naming] of [["page.ts", "threads.js"], ["worker.ts", "threads-worker.js"]]) {
    const r = await Bun.build(<any>{ metafile: true, entrypoints: [join(here, "threads", entry)], outdir: join(DIST, "threads"), naming, target: "browser", format: "esm", minify: true });
    builds.push([`the threads demo (threads/${naming})`, r]);
    if (!r.success) {
      for (const l of r.logs) console.error(l);
      process.exit(1);
    }
  }
  copyFileSync(join(here, "threads", "index.html"), join(DIST, "threads", "index.html"));
  copyFileSync(join(here, "..", "wasm", "sagebrush-nd.wasm"), join(DIST, "threads", "sagebrush-nd.wasm"));
}
if (hasSite) mkdirSync(join(siteDir, "public", "embed"), { recursive: true });
if (hasSite) mkdirSync(join(siteDir, "public", "runner"), { recursive: true });
if (hasSite) mkdirSync(join(siteDir, "public", "fallback"), { recursive: true });
// the shared collection page, served for /s/<id> by the site's Worker
mkdirSync(join(DIST, "s"), { recursive: true });
copyFileSync(join(here, "share-client", "view.html"), join(DIST, "s", "index.html"));
// (its link preview's image, board's design: committed as rendered, never generated here; og.svg is its source)
copyFileSync(join(here, "share-client", "og.png"), join(DIST, "s", "og.png"));
// ("Open in Sagebrush", the badge a GitHub README links to its notebook's /gh/ page with: web/gh)
mkdirSync(join(DIST, "badge"), { recursive: true });
copyFileSync(join(here, "gh", "badge.svg"), join(DIST, "badge", "open-in-sagebrush.svg"));
if (hasSite) mkdirSync(join(siteDir, "public", "s"), { recursive: true });
// /version.json: what this build is, for an agent (or a person) asking a site which code it runs: the core commit it was
// built from (HEAD of the core tree the build ran in: a deploy's, at its core.lock), when (SOURCE_DATE_EPOCH if set:
// web/build-time.mjs), its engine's and library's ids, whether the LaTeX editor is in it, and how (latexMode: shipped,
// test (with the LaTeX tests' seams) or off), and whether it has the browser tests' other seams (testHooks). Never cached (web/_headers), and outside the service worker's shell, so
// always this deploy's.
{
  const git = (...a: string[]) => { try { return execFileSync("git", a, { cwd: join(here, ".."), encoding: "utf8" }).trim(); } catch { return null; } };
  const sha = git("rev-parse", "HEAD");
  writeFileSync(join(DIST, "version.json"), JSON.stringify({
    core: sha && /^[0-9a-f]{40}$/.test(sha) ? sha : null,
    built: builtAt(),
    engine: engineHash,
    build: buildId,
    latex: LATEX,
    latexMode: latexModeName(LATEX_MODE),
    testHooks: TEST_HOOKS,
  }, null, 1) + "\n");
}
// The site's files from web/dist (the cloud overlay deploys web/site/public). Every top-level bundle is one of them,
// or named as not for the site: a lazy chunk left off this list is a 404 on sagebrush.space (the zip export and
// the GitHub push were, until Nov 2).
// (the 3D view's workspace module, in a build with it only; kept out of the list literal below, which tests read)
const SPACE_FILES = SPACE ? ["sagebrush-space3d.js"] : [];
const SITE_FILES = ["version.json", "sagebrush-app.js", ...SPACE_FILES, "sagebrush-viewer3d-xr.js", "sagebrush-mdeditor.js", "alpha-banner.js", "THIRD-PARTY-NOTICES.txt", LICENCES, "llms.txt", "board-format.md", "board-host-protocol.md", "board-format.schema.json", "capabilities.md", "docs-index.json", "docs-index-python.json", "docs-index-matlab.json", "docs-index-magma.json", ...UPSTREAM_FILES, "sagebrush-worker.js", "sagebrush-console.js", "sagebrush-math.js", "sagebrush-myst.js", "sagebrush-plotly.js", ...PDF_FILES, "sagebrush-viewer3d.js", "sagebrush-graphview.js", "sagebrush-notebook.js", "sagebrush-history.js", "sagebrush-tt.js", "sagebrush-analyze.js", "sagebrush-share.js", "sagebrush-share-copy.js", "s/index.html", "sagebrush-share-deps.js", "sagebrush-share-folder.js", "sagebrush-share-notebook.js", "sagebrush-share-mine.js", "sagebrush-share-private.js", "sagebrush-share-private-publish.js", "sagebrush-agent.js", "sagebrush-agent-run.js", "sagebrush-review.js", "sagebrush-e2e.js", "sagebrush-cloud.js", "sagebrush-remote.js", "sagebrush-remote-terminal.js", "s/og.png", "badge/open-in-sagebrush.svg", "runner/index.html", "fallback/index.html", ...fallbackFiles, "embed/index.html", "sagebrush-engine.wasm", "offline-inventory.json", "sagebrush-raster.wasm", "sagebrush-nd.wasm", "sagebrush-mp.wasm", "sagebrush-skltree.wasm", "sagebrush-cloud-core.wasm", "sagebrush-export.js", "sagebrush-export-worker.js", "sagebrush-gitpush-panel.js", "sagebrush-gitpush-worker.js", "sagebrush-examples-panel.js", "sagebrush-gradescope.js", "sagebrush-code.js"];
/** web/dist's top-level bundles the site doesn't serve: the desktop app's self-test (app/build-frontend.mjs). */
const NOT_ON_SITE = ["sagebrush-selftest.js", "sagebrush-desktop.js", "sagebrush-ipc-probe.js", "sagebrush-terminal-probe.js"]; // (and the LaTeX editor's, sagebrush-latex*, copied below in a LaTeX build)
{
  const left = readdirSync(DIST).filter((f) => /^sagebrush-.*\.(js|wasm)$/.test(f) && !f.startsWith("sagebrush-latex") && !SITE_FILES.includes(f) && !NOT_ON_SITE.includes(f));
  if (left.length) throw new Error(`web/build.ts: ${left.join(", ")} in web/dist but not in SITE_FILES (served on the site) or NOT_ON_SITE`);
}
for (const f of SITE_FILES) {
  if (hasSite) mkdirSync(dirname(join(siteDir, "public", f)), { recursive: true });
  if (hasSite) copyFileSync(join(DIST, f), join(siteDir, "public", f));
}
if (hasSite) for (const [f, bytes] of Object.entries(SITE_MOVED)) writeFileSync(join(siteDir, "public", f), bytes());
// (every file the service worker precaches is one the site serves: web/site-shell.mjs)
if (hasSite) {
  const { missingShell } = await import("./site-shell.mjs");
  // (a regular file each: a directory in its place is a 404 to a static GET)
  const miss = missingShell(SITE_WORKER.shell, (f) => statSync(join(siteDir, "public", f), { throwIfNoEntry: false })?.isFile() === true);
  if (miss.length) throw new Error(`web/build.ts: the site would not serve the service worker's SHELL files ${miss.join(", ")}`);
}
// (the LaTeX editor's files, in a LaTeX build only; a stale copy from an earlier one is removed either way)
if (hasSite) for (const f of readdirSync(join(siteDir, "public"))) if (f.startsWith("sagebrush-latex")) rmSync(join(siteDir, "public", f));
if (hasSite && LATEX) for (const [, f] of LATEX_BUNDLES) copyFileSync(join(DIST, f), join(siteDir, "public", f));
if (hasSite) rmSync(join(siteDir, "public", "tex-frame"), { recursive: true, force: true });
if (hasSite && LATEX) cpSync(join(DIST, "tex-frame"), join(siteDir, "public", "tex-frame"), { recursive: true });
// (the library's chunks)
if (hasSite) rmSync(join(siteDir, "public", "lib"), { recursive: true, force: true });
if (hasSite) cpSync(join(DIST, "lib"), join(siteDir, "public", "lib"), { recursive: true });
// (the 3D view's page, /space/: its viewer, chunks, examples and the small project, with its own policy in _headers)
if (hasSite) rmSync(join(siteDir, "public", "space"), { recursive: true, force: true });
// (a stale module from an earlier build with the 3D view; a build with it has just copied its own, above)
if (hasSite && !SPACE) rmSync(join(siteDir, "public", "sagebrush-space3d.js"), { force: true });
if (hasSite && SPACE) cpSync(join(DIST, "space"), join(siteDir, "public", "space"), { recursive: true });
// (a build with the 3D view serves all of them; a build without it writes none: the viewer page, its bundle and the
//  workspace's 3D module)
if (SPACE) {
  const missing = [join(DIST, "space", "space.js"), join(DIST, "sagebrush-space3d.js"), ...(hasSite ? [join(siteDir, "public", "space", "space.js"), join(siteDir, "public", "sagebrush-space3d.js")] : [])].filter((f) => !existsSync(f));
  if (missing.length) throw new Error(`web/build.ts: the 3D view's files are missing: ${missing.map((f) => relative(here, f)).join(", ")}`);
}
if (!SPACE) {
  const made = [join(DIST, "space"), join(DIST, "sagebrush-space3d.js"), ...(hasSite ? [join(siteDir, "public", "space"), join(siteDir, "public", "sagebrush-space3d.js")] : [])].filter((f) => existsSync(f));
  if (made.length) throw new Error(`web/build.ts: SAGEBRUSH_SPACE=0 but the 3D view's files were written: ${made.map((f) => relative(here, f)).join(", ")}`);
}
// (the articles, the blog and the examples gallery, and the sitemap of them all: web/build-sitemap.ts)
if (hasSite) await (await import("./build-sitemap.ts")).buildSitemap();
// (the service worker's test hook is in no deployable directory: web/sw-hook.mts)
{
  const { assertNoHookIn } = await import("./sw-hook.mts");
  await assertNoHookIn(DIST);
  if (hasSite) await assertNoHookIn(join(siteDir, "public"));
}
// every page's Content-Security-Policy, in _headers (web/csp.ts)
(await import("./csp.ts")).writeHeaders(outputShellScriptHashes, [...(hasSite ? [join(siteDir, "public")] : []), DIST]);
const size = statSync(join(DIST, "sagebrush-worker.js")).size;
console.log(`${relative(join(here, ".."), join(DIST, "sagebrush-worker.js"))} ${(size / 1e6).toFixed(2)} MB, sagebrush-console.js ${(statSync(join(DIST, "sagebrush-console.js")).size / 1e3).toFixed(0)} kB`);
