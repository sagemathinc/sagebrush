// ci: web-artifacts.1 order=5
// The LaTeX group's absolute ceiling (scripts/latex-group.mjs, the site asset budget's check 4), in CI: on the DEV
// web/dist this job has just built (bun web/build.ts; the LaTeX editor is in a build by default), the group's JS must
// be within LATEX_CAPS, raw and gzip, and each lazy chunk within its own cap (LATEX_LAZY_CAPS). Before it, small synthetic trees check the measure itself: at the cap passes, one
// byte over (raw, or gzip) fails, an empty group fails, and the lazy chunks are left out. The caps are the shipped
// build's: the build says its mode in web/dist/version.json (latexMode), and a test build (SAGEBRUSH_LATEX_PREVIEW=test,
// which carries the LaTeX tests' seams and hosts) is refused with how to rebuild, not measured against them.
//   bun web/build.ts && node scripts/test-latex-group-budget.mjs
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync, existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname, relative } from "node:path";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { latexGroup, latexLazy, LATEX_CAPS, LATEX_LAZY, LATEX_LAZY_CAPS, gz } from "./latex-group.mjs";
import { latexAdvice, safelyAppendPullRequestSummary } from "./size-advice.mjs";

const fails = [];
let checks = 0;
let latexReport = null;
const check = (ok, what, detail) => { checks++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail === undefined ? "" : " " + JSON.stringify(detail)}`); if (!ok) fails.push(what); };

// (a web/ tree's files: "dist/..." to the file on disk, as the site asset budget's inventory gives them)
function files(web) {
  const out = new Map();
  (function walk(d) {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p); else if (e.isFile()) out.set(relative(web, p), p);
    }
  })(join(web, "dist"));
  return out;
}

// ---- the caps themselves, as approved (a change to them is a ruling: this line changes with it)
check(LATEX_CAPS.raw === 400000 && LATEX_CAPS.gzip === 140000, "the group's ceiling is 400,000 B raw and 140,000 B gzip (#14607: a long-term ceiling; each change's growth is checked by the size gate's latex/group rows, 1% of the base)");

// (and each lazy chunk's, as approved: comments 16/6, comments-doc 40/16, agent 47,645 / 16,403 B (2026-11-10, for the
//  grant's "May run code"; 45,952 / 16,000 for the grant's id and hold, 44/15.5 on 2026-11-04, before), tools
//  16/6, present 16/6, run 19,644 / 7,812 B (Nov 12, a shared talk's Run on the share page, renewed after its review fixes: its measurement + 64; 19,465 / 7,779 B before; 18,672 / 7,574 B, Nov 12, running code while presenting, renewed after its review fixes: its measurement + 64; 17,965 / 7,272 B, Nov 11, Magma in LaTeX: its landing measurement + 64; 17/7 KiB on Nov 8, the session script's @interact capture; 15.5/6.5 for the record of what a Run imported before, 12/5.25 before
//  that), interact 5/2.5 (the same design, measured), in KiB)
// (agent 50,581 / 17,299 B: Nov 18 2026, what an agent creates (the created record, the bar's Open), its measurement with
//  the board page's forward merged + 64; was 49,666 / 16,943)
// (agent 50,816 / 17,368 B: Nov 18 2026, the check before a created notebook runs by itself (mayRunCreated), its
//  measurement with the board page's forward merged + 64)
// (agent 51,193 / 17,561 B: Nov 19 2026, workspace_create's description of a notebook's language, its measurement in CI
//  at 1055da1d + 64)
// (agent 51,283 / 17,591 B: Nov 19 2026, a non-reload record discarded, said as not a reload: measured 51,219 / 17,527
//  on master 25de21b2 with it, + 64)
// (agent 51,671 / 17,686 B: Nov 19 2026, Connect's one field for the agent's link (readConnect), its measurement +
//  64; was 50,816 / 17,368, measured 50,767 / 17,305 on master 35e6a6d0)
// (agent 52,033 / 17,878 B: the two above together, measured on their merge (master 25de21b2): 51,969 / 17,814, + 64)
// (agent 52,123 / 17,908 B: Nov 19 2026, the non-reload record discarded with Connect's one field, measured on their
//  merge (master 0c4267c5): 52,059 / 17,844, + 64)
// (agent 54,145 / 18,691 B: Nov 19 2026, the answers' entry with its page's address (url): 54,081 / 18,627 measured
//  on master 4bcbb434 with it, + 64)
// (agent 53,214 / 18,327 B: Nov 19 2026, the agent's bar docked in the page's own row, with the one-link change merged
//  on master 25de21b2: 53,150 / 18,263 measured + 64)
// (agent 53,304 / 18,358 B: Nov 19 2026, the reload record's handling with the bar docked, master 4bcbb434: 53,240 /
//  18,294 measured + 64)
// (agent 53,887 / 18,520 B: Nov 19 2026, the reload record's handling on master aadff4d0: 53,823 / 18,456 measured + 64)
// (agent 54,819 / 18,896 B: Nov 19 2026, the reload record's handling on master 3c4319ba: 54,755 / 18,832 measured + 64)
// (agent 56,431 / 19,403 B: Nov 19 2026, the reload record's handling on master a3f1e30b: 56,367 / 19,339 measured + 64)
// (agent 62,408 / 21,455 B: Nov 20 2026, the agent's bar as a compact chip with its menu (keyboard, focus kept across
//  updates, controls only for the pairing shown): 62,344 / 21,391 measured with bun 1.4.4 and node 24.21.0, + 64; was
//  57,557 / 19,786)
// (tools 16,546 / 6,950 B: Nov 11 2026: latex_build's own code moved here out
//  of the eager group, its landing measurement + 64; was 16/6 KiB)
// (tools 17,335 / 7,231 B: renewed at the landing merge on master 14279164, 17,271 / 7,167 measured + 64; its +777 / +286
//  over 16,494 / 6,881 is inherited from a shared check's and the tools' changes)
// (the examples' chunk, EXAMPLES, gone with the editor's own list of examples: the gallery's panel is the only one)
// (agent 70,904 / 24,149 B: 2026-11-27: durable local grant cleanup and superseded reconnect ownership; CI eb19a26c
//  70840/24085 +64 (#2346); was 68,867 / 23,606)
// (agent 71,735 / 24,521 B: Nov 28 2026, #1962 merged with master: CI's 71,671 / 24,457 on 1e35108e, + 64)
// (agent 71,996 / 24,544 B: Dec 16 2026, #16907 the Agents page's composer and steering in agent-chat: CI's 71,932 / 24,527
//  on train auto-1216-0909, + 64; was 71,819 / 24,544)
// (agent 72,448 / 24,788 B: Dec 23 2026, #9987 Delegate's missing-reason, remembered choice, whole-character titles and
//  pinned Allow: 72,384 / 24,724 measured on a fresh build of the head merged with master 54f4079c, + 64; was 71,996 / 24,576)
// (tools 18,359 / 7,685 B: Dec 10 2026, latex_check's message for an undefined control sequence in math (#5907): 18,295 /
//  7,621 measured + 64; was 18,228 / 7,640)
// (bib 13,959 / 5,662 B: Dec 13 2026, an @string's boundary spaces kept across # (#5733): 13,895 / 5,598 measured + 64;
//  was 13,818 / 5,601)
// (tools 18,365 / 7,690 B: Dec 15 2026, #5907 merged with master after #5734: 18,301 / 7,626 measured + 64; was
//  18,359 / 7,685)
// (bib 14,158 / 5,765 B: Dec 15 2026, #5734 merged with master after #5733: 14,094 / 5,701 measured + 64; was 13,959 / 5,662)
// (tools 18,682 / 7,776 B: Dec 16 2026, the TeX Live class names check (#10220) merged with master after #5907 and #5734:
//  18,618 / 7,712 measured + 64; was 18,365 / 7,690)
// (figures 50,991 / 19,423 B: Dec 18 2026, TikZ's drawing moved to a lazy chunk of its own: 50,927 / 19,359 measured + 64)
// (math 3,363 / 1,521 B: Dec 22 2026, the math fix-ups, a lazy chunk of their own: 3,299 / 1,457 measured + 64, Node's gzip)
// (math 4,436 / 2,025 B: Dec 19 2026, a document's own math symbols (\DeclareMathSymbol): 4,372 / 1,961 measured + 64)
// (math 5,390 / 2,374 B: Dec 20 2026, a \mathalpha letter in a math alphabet: 5,326 / 2,310 measured + 64, Node's gzip)
// (math 5,543 / 2,458 B: Dec 22 2026, a text command's argument outside a math alphabet: 5,479 / 2,394 measured + 64, Node's gzip)
// (math 6,460 / 2,933 B: Dec 22 2026, a math alphabet followed by TeX's groups: 6,396 / 2,869 measured + 64, Node's gzip)
// (math 7,663 / 3,021 B: Dec 18 2026, the math fix-ups, a lazy chunk of their own: 7,599 / 2,957 measured + 64)
// (math 7,663 / 3,034 B: Dec 22 2026, the physics fix-ups re-measured: 7,599 / 2,970 measured + 64, Node's gzip)
// (math 10,868 / 4,077 B: Dec 18 2026, the math fix-ups, a lazy chunk of their own: 10,804 / 4,013 measured + 64)
// (math 10,868 / 4,088 B: Dec 22 2026, tabular in math re-measured: 10,804 / 4,024 measured + 64, Node's gzip)
// (math 9,694 / 3,879 B: Dec 24 2026, both together, 9,630 / 3,815 measured + 64, Node's gzip)
// (math 12,899 / 4,940 B: Dec 24 2026, the tabular with both, 12,835 / 4,876 measured + 64, Node's gzip)
// (math 13,978 / 5,475 B: Dec 24 2026, with a math alphabet followed by TeX's groups, 13,914 / 5,411 measured + 64, Node's gzip)
// (one chunk a line, sorted by name: a new chunk adds its line, and no count is written anywhere below, so two changes
//  that each add a chunk don't conflict)
const lazyPinned = {
  AGENT: [72894, 24943],
  ALGORITHMS: [9046, 3612],
  BEAMER: [21727, 9080],
  BIB: [22635, 9348],
  BOXES: [5408, 2457],
  COMMENTS: [16384, 6144],
  COMMENTS_DOC: [41864, 16405],
  DOC: [3584, 1792],
  DOCNAMES: [17321, 7359],
  EXAM: [5887, 2782],
  FIGURES: [77863, 30045],
  FRONTMATTER: [15151, 5961],
  GEOMETRY: [6979, 3180],
  HL: [4474, 2419],
  INTERACT: [10264, 4129],
  INTERNALS: [9133, 3518],
  JOURNALS: [2064, 858],
  LENGTHS: [8508, 4072],
  LISTS: [26317, 10214],
  MATH: [13978, 5475],
  NAMES: [96791, 36027],
  NATBIB: [12680, 5542],
  PRESENT: [16384, 6144],
  PROGRAMMING: [34257, 13357],
  PYTHONTEX: [5120, 2304],
  REFNAMES: [4719, 2273],
  RUN: [20122, 7934],
  SAGESHOW: [8956, 3881],
  SHARE: [4473, 2270],
  TABLES: [12668, 5559],
  TOOLS: [26579, 10773],
  VIEW: [3378, 1672],
};
const CHUNKS = Object.keys(lazyPinned).length;
const byName = (rows) => JSON.stringify(rows.sort(([a], [b]) => (a < b ? -1 : 1)));
check(byName(Object.entries(LATEX_LAZY_CAPS).map(([k, c]) => [k, [c.raw, c.gzip]])) === byName(Object.entries(lazyPinned)), "each lazy chunk's cap as ruled", LATEX_LAZY_CAPS);

// ---- which build is measured: only the shipped LaTeX build (version.json's latexMode "shipped"); anything else is a
// failure that says why, never a measurement against the shipped build's caps
/** The verdict for a build's version.json (parsed, or null): `ok`, or `why` it isn't measured. */
export function buildMode(version) {
  const mode = version?.latexMode;
  if (!version || typeof version !== "object") return { ok: false, why: "web/dist/version.json is missing or not JSON (build it first: bun web/build.ts)" };
  if (mode === "shipped") return { ok: true, mode };
  if (mode === "test") return { ok: false, mode, why: "this is a test build (latexMode test), and the LaTeX group's caps are the shipped build's; rebuild without SAGEBRUSH_LATEX_PREVIEW=test" };
  if (mode === "off") return { ok: false, mode, why: "this build has no LaTeX editor (latexMode off); build it with the editor: bun web/build.ts" };
  return { ok: false, mode, why: `version.json's latexMode is ${JSON.stringify(mode)}, not shipped, test or off` };
}
{
  const v = (latexMode) => ({ latex: latexMode !== "off", latexMode });
  check(buildMode(v("shipped")).ok, "the shipped build is measured");
  check(!buildMode(v("test")).ok && /rebuild without SAGEBRUSH_LATEX_PREVIEW=test/.test(buildMode(v("test")).why), "a test build is refused, saying how to rebuild", buildMode(v("test")));
  check(!buildMode(v("off")).ok && !buildMode(null).ok && !buildMode({}).ok && !buildMode(v("SHIPPED")).ok, "a build without the editor, a missing version.json, no mode or an unknown one: refused, never measured", [v("off"), null, {}, v("SHIPPED")].map((x) => buildMode(x).why));
}

// ---- the measure, on synthetic trees
const tmp = mkdtempSync(join(tmpdir(), "latex-group-"));
const tree = (name, members) => {
  const web = join(tmp, name);
  mkdirSync(join(web, "dist"), { recursive: true });
  for (const [f, bytes] of Object.entries(members)) writeFileSync(join(web, "dist", f), bytes);
  return latexGroup(files(web));
};
try {
  // (zeros: tiny gzip, so only raw is near its cap; random bytes: gzip about raw, so only gzip is near its cap)
  const zeros = (n) => Buffer.alloc(n);
  const atRaw = tree("at-raw", { "sagebrush-latex.js": zeros(LATEX_CAPS.raw - 100), "sagebrush-latex-worker.js": zeros(100) });
  check(atRaw.ok && atRaw.raw === LATEX_CAPS.raw, "a group exactly at the raw cap passes", { raw: atRaw.raw });
  const overRaw = tree("over-raw", { "sagebrush-latex.js": zeros(LATEX_CAPS.raw - 100), "sagebrush-latex-worker.js": zeros(101) });
  check(!overRaw.ok && overRaw.raw === LATEX_CAPS.raw + 1, "one byte over the raw cap fails", { raw: overRaw.raw });
  // (random bytes trimmed until the gzip of the whole group is just at the cap, then one more random byte)
  let n = LATEX_CAPS.gzip - 64, r = randomBytes(LATEX_CAPS.gzip + 64);
  while (gz(r.subarray(0, n + 1)) <= LATEX_CAPS.gzip) n++;
  const atGz = tree("at-gzip", { "sagebrush-latex.js": r.subarray(0, n) });
  const overGz = tree("over-gzip", { "sagebrush-latex.js": r.subarray(0, n + 1) });
  check(atGz.ok && atGz.gzip <= LATEX_CAPS.gzip && atGz.raw < LATEX_CAPS.raw, "a group at the gzip cap passes", { raw: atGz.raw, gzip: atGz.gzip });
  check(!overGz.ok && overGz.gzip > LATEX_CAPS.gzip && overGz.raw < LATEX_CAPS.raw, "over the gzip cap (raw within its own) fails", { raw: overGz.raw, gzip: overGz.gzip });
  // (the gzip is each file's own, summed: two files are measured as two, not as one stream)
  const split = tree("split", { "sagebrush-latex.js": r.subarray(0, 1000), "sagebrush-latex-worker.js": r.subarray(1000, 2000) });
  check(split.gzip === gz(r.subarray(0, 1000)) + gz(r.subarray(1000, 2000)), "the gzip is the sum of each file's own", { gzip: split.gzip });
  const empty = tree("empty", { "index.js": zeros(10) });
  check(!empty.ok && empty.js.length === 0, "no LaTeX file at all fails (a build without the editor is not a pass)", empty.js);
  const lazy = Object.fromEntries(Object.values(LATEX_LAZY).map((p) => [p.slice("dist/".length), zeros(LATEX_CAPS.raw + 1)]));
  const withLazy = tree("lazy", { "sagebrush-latex.js": zeros(1000), ...lazy, "sagebrush-latex.css": zeros(10), "other.js": zeros(LATEX_CAPS.raw + 1) });
  check(withLazy.ok && withLazy.raw === 1000 && withLazy.js.join() === "dist/sagebrush-latex.js" && withLazy.css.join() === "dist/sagebrush-latex.css", "the lazy chunks and other files are not in the group; CSS is listed apart", { js: withLazy.js, css: withLazy.css });
  // (a lazy chunk: at its cap passes, one byte over fails, a missing one is not a pass)
  const lazyTree = (name, bytes) => {
    const web = join(tmp, name);
    mkdirSync(join(web, "dist"), { recursive: true });
    if (bytes) writeFileSync(join(web, "dist", "sagebrush-latex-tools.js"), bytes);
    return latexLazy(files(web)).find((c) => c.key === "TOOLS");
  };
  const tAt = lazyTree("tools-at", zeros(LATEX_LAZY_CAPS.TOOLS.raw)), tOver = lazyTree("tools-over", zeros(LATEX_LAZY_CAPS.TOOLS.raw + 1)), tNone = lazyTree("tools-none", null);
  check(tAt.ok && !tOver.ok && tOver.raw === LATEX_LAZY_CAPS.TOOLS.raw + 1 && !tNone.present && !tNone.ok, "a lazy chunk at its cap passes, one byte over fails, a missing one is not a pass", { at: tAt.raw, over: tOver.raw, missing: tNone.present });
  // (each chunk measured from its own file: all at distinct sizes, each row's name and raw its own)
  // (400 + 53 i: the largest stays under the smallest cap, the journals' 1,847, up to 28 chunks)
  const sizes = Object.fromEntries(Object.keys(LATEX_LAZY).map((k, i) => [k, 400 + 53 * i]));
  const allWeb = join(tmp, "lazy-all");
  mkdirSync(join(allWeb, "dist"), { recursive: true });
  for (const [k, n] of Object.entries(sizes)) writeFileSync(join(allWeb, LATEX_LAZY[k]), zeros(n));
  const rows = latexLazy(files(allWeb));
  check(rows.length === CHUNKS && rows.every((r) => r.present && r.name === LATEX_LAZY[r.key] && r.raw === sizes[r.key] && r.ok), `each lazy chunk is measured from its own file (${CHUNKS} at distinct sizes)`, rows.map((r) => [r.key, r.name, r.raw]));
  // (over its gzip cap with raw well within its own: random bytes just past the gzip cap)
  const tGz = lazyTree("tools-gzip", randomBytes(LATEX_LAZY_CAPS.TOOLS.gzip + 64));
  check(!tGz.ok && tGz.gzip > LATEX_LAZY_CAPS.TOOLS.gzip && tGz.raw < LATEX_LAZY_CAPS.TOOLS.raw, "a lazy chunk over its gzip cap (raw within its own) fails", { raw: tGz.raw, gzip: tGz.gzip });
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

// ---- the real DEV build
const web = join(dirname(fileURLToPath(import.meta.url)), "..", "web");
// (only the shipped LaTeX build is measured against the caps: any other fails this row, and nothing below is measured)
let version = null;
try { version = JSON.parse(readFileSync(join(web, "dist", "version.json"), "utf8")); } catch {}
const mode = buildMode(version);
check(mode.ok, "this build is the shipped LaTeX build (web/dist/version.json: latexMode shipped)", mode.ok ? undefined : { latexMode: mode.mode ?? null, why: mode.why });
if (!existsSync(join(web, "dist", "sagebrush-latex.js"))) check(false, "web/dist has the LaTeX editor's bundle (build it first: bun web/build.ts)");
else if (mode.ok) {
  const g = latexGroup(files(web));
  const lazyRows = latexLazy(files(web));
  for (const c of lazyRows) check(c.present && c.ok, `this build's ${c.label} within ${c.cap.raw} B raw and ${c.cap.gzip} B gzip`, c.present ? { raw: c.raw, gzip: c.gzip, room: { raw: c.cap.raw - c.raw, gzip: c.cap.gzip - c.gzip } } : { missing: c.name });
  check(g.ok, `this build's LaTeX group within ${LATEX_CAPS.raw} B raw and ${LATEX_CAPS.gzip} B gzip (scripts/latex-group.mjs)`,
    { files: g.js, raw: g.raw, gzip: g.gzip, room: { raw: LATEX_CAPS.raw - g.raw, gzip: LATEX_CAPS.gzip - g.gzip }, node: process.version, zlib: process.versions.zlib });
  // (the group's growth is the size gate's (latex/group rows), so the advice table covers the lazy chunks only: the
  //  ceiling is not a measurement + 64)
  latexReport = { group: { raw: g.raw, gzip: g.gzip }, lazy: lazyRows };
  // (KaTeX's layout tree, a private export the sizes of TikZ nodes' text are read from: a KaTeX without it would give
  //  estimated sizes, silently)
  const math = join(web, "dist", "sagebrush-math.js");
  check(existsSync(math) && /__renderToHTMLTree/.test(readFileSync(math, "utf8")), "the LaTeX build's sagebrush-math.js exports KaTeX's layout tree (__renderToHTMLTree), which TikZ nodes' sizes are read from");
  // (the site serves every one of them: web/build.ts copies the LaTeX editor's files to web/site/public by name, and
  //  one left off that list is a 404 on sagebrush.space only; as web/site-dir.mts decides the site)
  const site = join(web, "site", "public");
  if (process.env.SAGEBRUSH_NO_SITE === "1" || !existsSync(join(web, "site"))) console.log("skip the site's copies: this build has no web/site (SAGEBRUSH_NO_SITE=1, or no web/site)");
  else {
    const ours = [...g.js, ...Object.values(LATEX_LAZY)].map((n) => n.slice("dist/".length));
    const bad = ours.filter((f) => !existsSync(join(site, f)) || !readFileSync(join(site, f)).equals(readFileSync(join(web, "dist", f))));
    const stale = readdirSync(site).filter((f) => f.startsWith("sagebrush-latex") && !existsSync(join(web, "dist", f)));
    check(ours.length === g.js.length + CHUNKS && bad.length === 0 && stale.length === 0, `the site serves each of this build's ${ours.length} LaTeX editor files: web/site/public's copy is web/dist's, byte for byte, and none stale`, { bad, stale });
  }
  // (the app ships every one of them too: app/build-frontend.mjs copies web/dist's files by name (FILES), and one left
  //  off it is missing from the native app only)
  const appSrc = readFileSync(join(web, "..", "app", "build-frontend.mjs"), "utf8");
  const appFiles = new Set([...(/const FILES = \[([^\]]*)\]/.exec(appSrc)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]));
  const ourJs = [...g.js, ...Object.values(LATEX_LAZY)].map((n) => n.slice("dist/".length));
  const notInApp = ourJs.filter((f) => !appFiles.has(f));
  check(appFiles.size > 0 && notInApp.length === 0, `the app ships each of this build's ${ourJs.length} LaTeX editor files (app/build-frontend.mjs FILES)`, { notInApp });
}

// ---- every input of the LaTeX editor's bundles selects the full tier on a pull request (scripts/ci-paths.mjs fullTierPaths), so
// a change that grows the group is checked here before it merges, not first on master
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const metaFile = join(root, "build", "latex-metafile.json");
if (!existsSync(metaFile)) check(false, "build/latex-metafile.json is there (bun web/build.ts writes it)");
else {
  const meta = JSON.parse(readFileSync(metaFile, "utf8"));
  // (the group's two bundles and each lazy chunk: every LaTeX editor bundle the metafile names)
  const bundles = Object.keys(meta).filter((k) => k.startsWith("the LaTeX editor ("));
  const inputs = [...new Set(bundles.flatMap((k) => meta[k]))].sort();
  check(bundles.length === 2 + Object.keys(LATEX_LAZY).length, "the metafile names both main bundles and all lazy chunks", bundles);
  const boxes = bundles.filter((k) => meta[k].includes("web/latex/engine/boxes.mjs"));
  check(boxes.length === 1 && boxes[0] === "the LaTeX editor (sagebrush-latex-boxes.js)", "only the boxes chunk bundles boxes.mjs", boxes);
  // (Run's code stays in Run's chunk: the page imports it only lazily (loadRun) or as a type, so the page bundle's
  //  inputs never list run-core.mjs; Bun tree-shakes an eager import of a re-export down to a few bytes the caps don't
  //  see, so it is the inputs that are checked (Nov 7))
  const pageIn = meta["the LaTeX editor (sagebrush-latex.js)"] ?? [], runIn = meta["the LaTeX editor (sagebrush-latex-run.js)"] ?? [];
  check(pageIn.length > 0 && !pageIn.includes("web/latex/run-core.mjs") && runIn.includes("web/latex/run-core.mjs"), "run-core.mjs is an input of the Run chunk only, not of the page bundle", { page: pageIn.filter((f) => /run-core/.test(f)), run: runIn.filter((f) => /run-core/.test(f)) });
  const dir = mkdtempSync(join(tmpdir(), "latex-group-paths-"));
  const notFull = inputs.filter((f) => {
    writeFileSync(join(dir, "files.txt"), f + "\n");
    const r = spawnSync(process.execPath, [join(root, "scripts", "ci-paths.mjs")], { encoding: "utf8", cwd: root,
      env: { ...process.env, CI_PATHS_FILES: join(dir, "files.txt"), GITHUB_EVENT_NAME: "pull_request", GITHUB_REF: "refs/pull/1/merge", CI_PR_LABELS: "" } });
    if (r.status !== 0 || !/^full=true$/m.test(r.stdout)) return true;
    // (and under PR CI light, which turns the full tier off, it still keeps web-artifacts: latex_budget)
    const light = spawnSync(process.execPath, [join(root, "scripts", "ci-paths.mjs")], { encoding: "utf8", cwd: root,
      env: { ...process.env, CI_PATHS_FILES: join(dir, "files.txt"), GITHUB_EVENT_NAME: "pull_request", GITHUB_REF: "refs/pull/1/merge", CI_PR_LABELS: "", CI_PR_LIGHT: "true" } });
    return light.status !== 0 || !/^latex_budget=true$/m.test(light.stdout);
  });
  rmSync(dir, { recursive: true, force: true });
  check(inputs.length > 0 && notFull.length === 0, `each of the LaTeX bundles' ${inputs.length} inputs selects the full tier, and web-artifacts under PR CI light (scripts/ci-paths.mjs)`, { notFull });
}

const status = fails.length ? 1 : 0;
if (latexReport) safelyAppendPullRequestSummary(() => latexAdvice(latexReport.group, latexReport.lazy));
console.log(fails.length ? `FAIL: the LaTeX group's budget, ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: the LaTeX group's budget, ${checks} checks`);
process.exit(status);
