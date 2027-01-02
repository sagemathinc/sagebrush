// ci: checks.6 order=10
// Stateless size gate: boundary, record integrity, normalization and event binding.
// No build or network access.
import { gz } from "./latex-group.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluate, growthLimit, producerProblems, recordProblems, strictParse, measureFiles,
  examplesFiles, testedTransition, gateInputs, TOOLCHAIN, MAX_DEPTH, overCap, sha256,
  CONTENT_BUNDLES, CONTENT_ALLOWANCE, limitOf, welcomeDirs, targetBranch, LATEX_BUNDLES, latexLimit, isLatexChunk, latexChunkLimit, latexFiles, PAGE_BUNDLES, pageAsks, isPackModule, PACKS_FILE, loadLatexRecipe, tracksLatexRecipe, recipeSha256, measure, makeRecord } from "./size-measure.mjs";

// (the runner's own event never reaches these cases: on a push to track/*, GITHUB_REF made an event without a ref, like
// the push case below, a change into a track, which then needed origin/master in the case's scratch repository)
for (const k of ["GITHUB_EVENT_NAME", "GITHUB_EVENT_PATH", "GITHUB_REF", "SIZE_DISPATCH_MASTER"]) delete process.env[k];

const key = { ...TOOLCHAIN, measure_sha256: "a".repeat(64) };
const record = (sizes, commit = "merge", k = key) => ({
  format: "sagebrush-size-record", v: 1, repo: "sagemathinc/sagebrush",
  commit, tree: "tree", key: k, bundles: Object.keys(sizes).sort(), sizes, neutral: {},
  run: { id: "7", attempt: "2", job: "size-totals" },
});
const compare = (base, merge, k = key) => evaluate({ merge: { record: record(merge, "merge", k) },
  base: { commit: "base", record: record(base, "base") } });
assert.equal(growthLimit(0), 50000);
assert.equal(growthLimit(2_500_000), 50000);
for (const [base, delta, ok] of [
  [0, 50000, true], [0, 50001, false], [1000, 50000, true], [1000, 50001, false],
  [2_500_000, 50000, true], [2_500_000, 50001, false],
  [10_000_000, 200000, true], [10_000_000, 200001, false],
  [10_000_049, 200000, true], [10_000_049, 200001, false],
  [100000, 0, true], [100000, -100000, true],
]) assert.equal(compare({ x: base }, { x: base + delta }).ok, ok, base + "/" + delta);
// The examples gallery's content (fetched only when the gallery is opened): its own limit, 256,000 B, failing above it,
// whatever its base; exactly these three bundles.  Every other bundle, examples/welcome included, keeps the backstop.
assert.deepEqual(CONTENT_BUNDLES, ["examples/corpus", "site/examples", "examples/index.json"]);
assert.equal(CONTENT_ALLOWANCE, 256000);
for (const b of CONTENT_BUNDLES) for (const [base, delta, ok] of [[0, 256000, true], [0, 256001, false], [1_000_000, 256000, true], [1_000_000, 256001, false], [50_000_000, 256001, false], [400000, -400000, true]]) {
  const r = compare({ [b]: base }, { [b]: base + delta });
  assert.equal(r.ok, ok, b + " " + base + "/" + delta);
  if (!ok) assert.match(r.problems[0], /the examples content limit, 256,000 B/);
}
for (const b of ["examples/welcome", "cli/pyjs.cjs", "engine/sagebrush-worker.js", "examples/corpusx", "site/examples/x"]) {
  assert.equal(limitOf(b, 0), 50000, b);
  assert.equal(compare({ [b]: 1000 }, { [b]: 1000 + 50001 }).ok, false, b);
  assert.match(compare({ [b]: 1000 }, { [b]: 1000 + 50001 }).problems[0], /both 2% and 50,000 B/);
}
// (the algorithm packs' WebAssembly: an area's module at most 1,000,000 B in all, the command-line program's file of them
// 1,500,000 B in a change and 16,000,000 B in all; `null`: a row the base doesn't have, held to the same limits)
const AREA = "engine/lib/algos/scattered.wasm";
for (const [b, base, after, ok] of [
  [AREA, 575140, 626869, true], [AREA, 575140, 1000000, true], [AREA, 575140, 1000001, false], [AREA, 1000000, 1000001, false],
  [AREA, 1200000, 1200000, true], [AREA, 1200000, 1200001, false], [AREA, 1200000, 1100000, true], [AREA, 0, 1000001, false],
  [AREA, null, 1000000, true], [AREA, null, 1000001, false], [AREA, 1000000, null, true],
  [PACKS_FILE, 2025885, 3525885, true], [PACKS_FILE, 2025885, 3525886, false], [PACKS_FILE, 14500000, 16000000, true], [PACKS_FILE, 14500000, 16000001, false],
  [PACKS_FILE, 7900000, 9400000, true], [PACKS_FILE, 7900000, 9400001, false],
  [PACKS_FILE, 15900000, 16000000, true], [PACKS_FILE, 15900000, 16000001, false], [PACKS_FILE, 16100000, 16100000, true], [PACKS_FILE, 16100000, 16100001, false],
  [PACKS_FILE, null, 1500000, true], [PACKS_FILE, null, 1500001, false],
]) {
  const r = compare(base === null ? {} : { [b]: base }, after === null ? {} : { [b]: after });
  assert.equal(r.ok, ok, b + " " + base + " -> " + after);
  if (!ok) assert.match(r.problems.join("; "), b === AREA ? /^\S+: growth \+\d+ exceeds \d+ bytes \(a pack area's module: at most 1,000,000 B in all\)$/ : /^\S+: growth \+\d+ exceeds \d+ bytes \(the packs' file: 1,500,000 B in a change, 16,000,000 B in all\)$/);
}
assert.deepEqual([limitOf(AREA, 0), limitOf(AREA, 575140), limitOf(AREA, 1200000)], [1000000, 424860, 0]);
assert.deepEqual([limitOf(PACKS_FILE, 0), limitOf(PACKS_FILE, 15000000), limitOf(PACKS_FILE, 17000000)], [1500000, 1000000, 0]);
// (the packs' other files, their index and their Python, and names that only look like these keep the code backstop)
for (const b of ["engine/lib/algos/index", "engine/lib/algos/_packs/scattered_rbf.py", "engine/lib/algos/x/y.wasm", "engine/scattered.wasm", "cli/sagebrush-algos.bin.gz"]) {
  assert.equal(isPackModule(b), false, b);
  assert.equal(compare({ [b]: 1000 }, { [b]: 1000 + 50000 }).ok, true, b);
  assert.match(compare({ [b]: 1000 }, { [b]: 1000 + 50001 }).problems[0], /both 2% and 50,000 B/);
  assert.equal(compare({}, { [b]: 2000000 }).ok, true, "a new row of the others is reported, not failed");
}
// (the LaTeX group, #14607: 1% of its base, no 50,000 B floor; a new group (no base row) is reported, not failed)
assert.deepEqual(LATEX_BUNDLES, ["latex/group", "latex/group.gzip"]);
assert.equal(latexLimit(348352), 3483);
assert.equal(latexLimit(119569), 1195);
assert.equal(latexLimit(0), 0);
// (the other row of the pair, unchanged: the two always come together, #15685)
const latexPair = (b, n) => ({ "latex/group": 300000, "latex/group.gzip": 100000, [b]: n });
for (const b of LATEX_BUNDLES) for (const [base, delta, ok] of [[348352, 3483, true], [348352, 3484, false], [119569, 1195, true], [119569, 1196, false], [100, 1, true], [100, 2, false], [348352, -5000, true]]) {
  const r = compare(latexPair(b, base), latexPair(b, base + delta));
  assert.equal(r.ok, ok, b + " " + base + "/" + delta);
  if (!ok) assert.match(r.problems[0], /the LaTeX group's limit, 1% of its base/);
}
assert.equal(compare({}, { "latex/group": 348352, "latex/group.gzip": 119569 }).ok, true, "a first LaTeX row is new, not a failure");
// (each lazy LaTeX chunk: 2% of its base, at least 1,024 B raw and 400 B gzip; the exact boundary passes)
const BIB = "latex/sagebrush-latex-bib", NAMES = "latex/sagebrush-latex-names", DOC = "latex/sagebrush-latex-comments-doc";
// (whatever the file is called: a name outside [a-z0-9-] is no way out of the limit or the pair rule)
const ODD = ["arrows.meta", "tikz_plot", "tikzPlot"].map((n) => "latex/sagebrush-latex-" + n);
for (const b of [BIB, DOC, ...ODD, "latex/groupx"]) for (const row of [b, b + ".gzip"]) assert.equal(isLatexChunk(row), true, row);
for (const b of ["latex/group", "latex/group.gzip", "engine/sagebrush-latex-bib", "cli/sagebrush-latex.cjs", "site/latex/x"]) assert.equal(isLatexChunk(b), false, b);
assert.deepEqual([latexChunkLimit(BIB, 14094), latexChunkLimit(BIB + ".gzip", 5701), latexChunkLimit(NAMES, 96727), latexChunkLimit(NAMES + ".gzip", 35963)], [1024, 400, 1934, 719]);
const chunkPair = (b, n) => { const raw = b.replace(/\.gzip$/, ""); return { [raw]: 90000, [raw + ".gzip"]: 30000, [b]: n }; };
for (const [b, base, delta, ok] of [[BIB, 14094, 1024, true], [BIB, 14094, 1025, false], [BIB + ".gzip", 5701, 400, true], [BIB + ".gzip", 5701, 401, false],
  [NAMES, 96727, 1934, true], [NAMES, 96727, 1935, false], [NAMES + ".gzip", 35963, 719, true], [NAMES + ".gzip", 35963, 720, false], [BIB, 0, 1025, false], [BIB, 14094, -9000, true]]) {
  const r = compare(chunkPair(b, base), chunkPair(b, base + delta));
  assert.equal(r.ok, ok, b + " " + base + "/" + delta);
  if (!ok) { assert.equal(r.problems.length, 1); assert.match(r.problems[0], /a lazy LaTeX chunk's limit, 2% of its base and at least 1,024 B raw or 400 B gzip/); }
  // (every row is in the table, below the limit too)
  assert.deepEqual(r.rows.map((x) => x.bundle), Object.keys(chunkPair(b, base)).sort());
}
for (const b of ODD) {
  // (the figures chunk's growth from 3650e391b5, +1,530 raw and +567 gzip, under another name)
  const was = { [b]: 56726, [b + ".gzip"]: 21430 }, r = compare(was, { [b]: 58256, [b + ".gzip"]: 21997 });
  assert.deepEqual(r.problems.map((p) => p.replace(/ \(.*/, "")), [b + ": growth +1530 exceeds 1134 bytes", b + ".gzip: growth +567 exceeds 428 bytes"]);
  assert.match(compare(was, { [b]: 56726 }).problems.join("; "), /^merge: a lazy LaTeX chunk is measured incompletely/);
}
{
  const b = "latex/sagebrush-latex-a.gzip";
  assert.match(compare({}, { [b]: 9, [b + ".gzip"]: 9 }).problems.join("; "), /measured incompletely/, "a chunk whose own name ends in .gzip fails, not measured as another's gzip");
}
assert.equal(compare({}, { [BIB]: 14094, [BIB + ".gzip"]: 5701 }).ok, true, "a new chunk is reported as new (its ceiling is latex-group.mjs's)");
for (const [who, r] of [["merge", compare({ [BIB]: 9, [BIB + ".gzip"]: 9 }, { [BIB]: 9 })], ["merge", compare({}, { [BIB + ".gzip"]: 9 })], ["base", compare({ [BIB]: 9 }, { [BIB]: 9, [BIB + ".gzip"]: 9 })]]) {
  assert.equal(r.ok, false);
  assert(r.problems.some((p) => p.startsWith(who + ": a lazy LaTeX chunk is measured incompletely (")), r.problems.join("; "));
}
// (#15685: a merge that no longer measures the group its base measured fails closed, and the two rows come as a pair on
//  either side; a lazy chunk's row may still go, as the examples chunk did)
{
  const both = { "latex/group": 348352, "latex/group.gzip": 119569 };
  const gone = compare(both, {});
  assert.equal(gone.ok, false, "a vanished LaTeX group fails");
  assert.equal(gone.problems.filter((p) => /measured on the base but not on the merge/.test(p)).length, 2, gone.problems.join("; "));
  assert(!gone.problems.some((p) => /: growth \+\d+ exceeds \d+ bytes/.test(p)), "never a growth problem, so a size-accepted track pull can't excuse it");
  const half = compare(both, { "latex/group": 348352 });
  assert.equal(half.ok, false);
  assert(half.problems.some((p) => /^merge: the LaTeX group is measured incompletely \(latex\/group without latex\/group\.gzip\)/.test(p)), half.problems.join("; "));
  // (whatever the mode, and on the master side too: Codex HOLD on 49b9e131 and its backlog)
  for (const only of [{ "latex/group": 300000 }, { "latex/group.gzip": 100000 }]) {
    const abs = evaluate({ mode: "absolute", merge: { record: record(only) } });
    assert.equal(abs.ok, false, "an absolute run with an incomplete pair: " + JSON.stringify(only));
    assert.match(abs.problems.join("; "), /^merge: the LaTeX group is measured incompletely/);
  }
  assert.equal(evaluate({ mode: "absolute", merge: { record: record(both) } }).ok, true);
  const sided = evaluate({ merge: { record: record({ "latex/group": 306000, "latex/group.gzip": 100000 }) },
    base: { commit: "base", record: record({ "latex/group": 300000, "latex/group.gzip": 100000 }, "base") },
    side: { commit: "side", record: record({ "latex/group": 306000 }, "side") } });
  assert.equal(sided.ok, false, "an incomplete master-side record can't excuse the track's growth");
  assert.match(sided.problems.join("; "), /^master side: the LaTeX group is measured incompletely/);
  const halfBase = compare({ "latex/group.gzip": 119569 }, both);
  assert.equal(halfBase.ok, false);
  assert(halfBase.problems.some((p) => /^base: the LaTeX group is measured incompletely/.test(p)), halfBase.problems.join("; "));
  assert.equal(compare({ ...both, "latex/sagebrush-latex-examples": 12158, "latex/sagebrush-latex-examples.gzip": 4000 }, both).ok, true, "a lazy chunk's row may go (reported as removed)");
  assert.equal(compare({}, {}).ok, true, "no LaTeX editor on either side: nothing to measure");
}
{
  const dir = mkdtempSync(join(tmpdir(), "size-latex-"));
  try {
    assert.deepEqual(latexFiles(dir), { files: {}, extra: {} }, "no web/dist: no LaTeX rows");
    const dist = join(dir, "web", "dist");
    mkdirSync(join(dist, "engine"), { recursive: true });
    writeFileSync(join(dist, "other.js"), "x".repeat(500));
    assert.deepEqual(latexFiles(dir), { files: {}, extra: {} }, "a build without the LaTeX editor: no LaTeX rows");
    writeFileSync(join(dist, "sagebrush-latex.js"), "a".repeat(300));
    writeFileSync(join(dist, "sagebrush-latex-worker.js"), "b".repeat(200));
    writeFileSync(join(dist, "sagebrush-latex.css"), "c".repeat(50));
    writeFileSync(join(dist, "sagebrush-latex-bib.js"), "d".repeat(70));
    const r = latexFiles(dir);
    assert.deepEqual(Object.keys(r.files).sort(), ["latex/group", "latex/sagebrush-latex-bib"]);
    assert.deepEqual(r.files["latex/group"].map((f) => f.slice(dist.length + 1)).sort(), ["sagebrush-latex-worker.js", "sagebrush-latex.js"], "the group's JS only: not its CSS, a lazy chunk or another file");
    assert.ok(Number.isSafeInteger(r.extra["latex/group.gzip"]) && r.extra["latex/group.gzip"] > 0 && r.extra["latex/group.gzip"] < 500);
    const m = measureFiles(r.files, dir, { VERSION: "0.0.0", BUILD_ID: "id" }, r.extra, {});
    assert.equal(m.sizes["latex/group"], 500);
    assert.equal(m.sizes["latex/sagebrush-latex-bib"], 70);
    assert.equal(m.sizes["latex/sagebrush-latex-bib.gzip"], gz(Buffer.from("d".repeat(70))), "the chunk's gzip, its own row");
    assert.equal(Object.hasOwn(m.sizes, "latex/sagebrush-latex-run.gzip"), false, "a chunk not in the build has no row");
    assert.deepEqual(Object.keys(m.sizes).filter(isLatexChunk).sort(), ["latex/sagebrush-latex-bib", "latex/sagebrush-latex-bib.gzip"], "the rows latexFiles makes are the ones the chunk limit is for");
    // (each build with its own tree's lazy list: a base whose latex-group.mjs still lists a chunk the merge removed
    //  counts that chunk as lazy, not in its eager group, so the removal can't hide the merge's growth; Codex's HOLD
    //  on 70968cc2, the examples chunk removed between a3f1e30b and 3655725a)
    assert.equal(await loadLatexRecipe(dir) !== undefined, true, "a tree without scripts/latex-group.mjs: this script's own");
    writeFileSync(join(dist, "sagebrush-latex-examples.js"), "e".repeat(900));
    assert.deepEqual(latexFiles(dir).files["latex/group"].map((f) => f.slice(dist.length + 1)).sort(), ["sagebrush-latex-examples.js", "sagebrush-latex-worker.js", "sagebrush-latex.js"], "with this script's lazy list, the examples chunk is eager");
    mkdirSync(join(dir, "scripts"));
    const own = readFileSync(new URL("./latex-group.mjs", import.meta.url), "utf8");
    const withExamples = own.replace('  HL: "dist/sagebrush-latex-hl.js",\n', '  HL: "dist/sagebrush-latex-hl.js",\n  EXAMPLES: "dist/sagebrush-latex-examples.js",\n');
    assert.notEqual(withExamples, own, "the test's edit of the lazy list applies");
    writeFileSync(join(dir, "scripts", "latex-group.mjs"), withExamples);
    const old = latexFiles(dir, await loadLatexRecipe(dir));
    assert.deepEqual(old.files["latex/group"].map((f) => f.slice(dist.length + 1)).sort(), ["sagebrush-latex-worker.js", "sagebrush-latex.js"], "the base's own lazy list keeps its examples chunk out of its eager group");
    assert.deepEqual(old.files["latex/sagebrush-latex-examples"].map((f) => f.slice(dist.length + 1)), ["sagebrush-latex-examples.js"]);
    // (the replay: base group 500 B with the chunk lazy, merge group 500 + the chunk's 900 B once the merge's list drops
    //  it: the gate sees the 900 B as the group's growth and fails it)
    const mb = measureFiles(old.files, dir, { VERSION: "0.0.0", BUILD_ID: "id" }, old.extra, {});
    const nw = latexFiles(dir);
    const mm = measureFiles(nw.files, dir, { VERSION: "0.0.0", BUILD_ID: "id" }, nw.extra, {});
    assert.equal(mb.sizes["latex/group"], 500);
    assert.equal(mm.sizes["latex/group"], 1400);
    const g = compare({ "latex/group": mb.sizes["latex/group"], "latex/group.gzip": mb.sizes["latex/group.gzip"] }, { "latex/group": mm.sizes["latex/group"], "latex/group.gzip": mm.sizes["latex/group.gzip"] });
    assert.equal(g.ok, false, "a lazy chunk folded into the group is the group's growth");
    // (its own tree: a module is imported once per path)
    const bad = mkdtempSync(join(tmpdir(), "size-latex-bad-"));
    mkdirSync(join(bad, "scripts"));
    writeFileSync(join(bad, "scripts", "latex-group.mjs"), "export const nothing = 1;\n");
    await assert.rejects(loadLatexRecipe(bad), /no latexGroup and LATEX_LAZY/, "a tree whose latex-group.mjs can't measure fails closed");
    rmSync(bad, { recursive: true, force: true });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
// (#15685, Codex backlog on #15684: a checkout whose commit tracks scripts/latex-group.mjs but lacks it fails closed;
//  a directory that is not a checkout, or a commit without the file, still uses this script's own list)
{
  const dir = mkdtempSync(join(tmpdir(), "size-latex-tracked-"));
  try {
    const g = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: dir, encoding: "utf8" });
    g("init", "-q");
    writeFileSync(join(dir, "README"), "x\n");
    g("add", "README"); g("commit", "-qm", "one");
    assert.equal(tracksLatexRecipe(dir), false, "a commit without the file");
    assert.equal(await loadLatexRecipe(dir) !== undefined, true);
    mkdirSync(join(dir, "scripts"));
    writeFileSync(join(dir, "scripts", "latex-group.mjs"), readFileSync(new URL("./latex-group.mjs", import.meta.url)));
    g("add", "scripts/latex-group.mjs"); g("commit", "-qm", "two");
    assert.equal(tracksLatexRecipe(dir), true);
    rmSync(join(dir, "scripts", "latex-group.mjs"));
    await assert.rejects(loadLatexRecipe(dir), /is in this tree's commit but not in its checkout/, "tracked but missing fails closed");
    // (its blob gone too, as in a blobless or sparse checkout: the commit's tree entry still says tracked; Codex HOLD on
    //  49b9e131)
    const blob = g("rev-parse", "HEAD:scripts/latex-group.mjs").trim();
    rmSync(join(dir, ".git", "objects", blob.slice(0, 2), blob.slice(2)));
    assert.notEqual(spawnSync("git", ["-C", dir, "cat-file", "-e", blob]).status, 0, "the blob is really gone");
    assert.equal(tracksLatexRecipe(dir), true, "tracked by the tree entry, without the blob");
    await assert.rejects(loadLatexRecipe(dir), /is in this tree's commit but not in its checkout/);
    // (a lookup that fails in a checkout fails closed: here, no HEAD commit at all)
    const empty = join(dir, "empty");
    mkdirSync(empty); execFileSync("git", ["init", "-q"], { cwd: empty });
    assert.throws(() => tracksLatexRecipe(empty), /can't read its commit's tree/);
    assert.equal(tracksLatexRecipe(join(dir, "scripts")), false, "a subdirectory of a checkout is not that checkout");
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
// (#15685, Codex backlog on #15684: the same replay end to end through measure(), records and evaluate: base and
//  merge are built trees, each with its own scripts/latex-group.mjs; the base lists the examples chunk as lazy, the
//  merge folds it into the editor's bundle and drops it from its list)
{
  const tree = (latexJs, examplesJs, lazyExamples) => {
    const d = mkdtempSync(join(tmpdir(), "size-latex-e2e-"));
    mkdirSync(join(d, "web", "dist", "engine", "e"), { recursive: true });
    writeFileSync(join(d, "web", "dist", "engine", "latest.json"), JSON.stringify({ id: "e" }));
    writeFileSync(join(d, "web", "dist", "engine", "e", "manifest.json"), JSON.stringify({ files: {} }));
    mkdirSync(join(d, "build", "cli"), { recursive: true });
    for (const f of ["pyjs.cjs", "lib.gen.js", "packages.gen.js"]) writeFileSync(join(d, "build", "cli", f), "");
    mkdirSync(join(d, "packages", "sagebrush"), { recursive: true });
    writeFileSync(join(d, "packages", "sagebrush", "package.json"), JSON.stringify({ version: "0.0.0" }));
    mkdirSync(join(d, "scripts"));
    writeFileSync(join(d, "scripts", "build-id.mjs"), "export const libFiles = () => [];\nexport const buildId = () => \"id\";\n");
    const own = readFileSync(new URL("./latex-group.mjs", import.meta.url), "utf8");
    const list = lazyExamples ? own.replace('  HL: "dist/sagebrush-latex-hl.js",\n', '  HL: "dist/sagebrush-latex-hl.js",\n  EXAMPLES: "dist/sagebrush-latex-examples.js",\n') : own;
    assert.notEqual(list === own, lazyExamples, "the test's edit of the lazy list applies");
    writeFileSync(join(d, "scripts", "latex-group.mjs"), list);
    writeFileSync(join(d, "web", "dist", "sagebrush-latex.js"), latexJs);
    if (examplesJs) writeFileSync(join(d, "web", "dist", "sagebrush-latex-examples.js"), examplesJs);
    return d;
  };
  const examples = "e".repeat(900), editor = "a".repeat(50000);
  const baseDir = tree(editor, examples, true), mergeDir = tree(editor + examples, "", false);
  try {
    const k = { ...key, measure_sha256: recipeSha256("s", "l") };
    const rec = async (d, commit) => makeRecord({ commit, tree: "tree", event: "pull_request", run: { id: "7", attempt: "2", job: "size-totals" }, key: k, m: await measure(d) });
    const N = await rec(baseDir, "base"), M = await rec(mergeDir, "merge");
    assert.equal(N.sizes["latex/group"], 50000);
    assert.equal(N.sizes["latex/sagebrush-latex-examples"], 900);
    assert.equal(M.sizes["latex/group"], 50900);
    assert.ok(Object.hasOwn(N.sizes, "latex/group.gzip") && Object.hasOwn(M.sizes, "latex/group.gzip"));
    const r = evaluate({ merge: { record: M }, base: { commit: "base", record: N } });
    assert.equal(r.ok, false, "the folded chunk is the group's growth end to end: " + JSON.stringify(r.rows));
    assert.match(r.problems.join("; "), /latex\/group: growth \+900 exceeds 500 bytes/);
    assert.deepEqual(r.rows.find((x) => x.bundle === "latex/sagebrush-latex-examples"), { bundle: "latex/sagebrush-latex-examples", base: 900, merge: 0, delta: -900, limit: 1024, note: "removed" });
  } finally { for (const d of [baseDir, mergeDir]) rmSync(d, { recursive: true, force: true }); }
}
// (the measurement recipe is this script and the LaTeX group definition it imports: either changing is another recipe)
assert.notEqual(recipeSha256("s", "l"), recipeSha256("s", "l2"));
assert.notEqual(recipeSha256("s", "l"), recipeSha256("s2", "l"));
assert.equal(gateInputs(["scripts/latex-group.mjs"]).length, 1, "the LaTeX group definition is a gate input");
// (a gallery change and a code change in one PR: the code bundle still fails at its own limit)
assert.equal(compare({ "examples/corpus": 100, "cli/pyjs.cjs": 1000 }, { "examples/corpus": 200100, "cli/pyjs.cjs": 52000 }).ok, false);
assert.equal(compare({ "examples/corpus": 100, "cli/pyjs.cjs": 1000 }, { "examples/corpus": 200100, "cli/pyjs.cjs": 51000 }).ok, true);
assert.equal(compare({ a: 1000 }, { a: 1000, added: 50000 }).ok, true);
assert.equal(compare({ a: 1000 }, { a: 1000, added: 50001 }).ok, true);
const split = compare({ "engine/lib/sage.pre": 1_000_000, "engine/lib/sage.src": 500_000 },
  { "engine/lib/sage.pre": 463_204, "engine/lib/sage.src": 381_687,
    "engine/lib/mod-sage-ffmat.pre": 538_944, "engine/lib/mod-sage-ffmat.src": 119_962 });
assert.equal(split.ok, true, "a lazy split reports new chunks without failing them");
assert.deepEqual(split.rows.find(r => r.bundle === "engine/lib/mod-sage-ffmat.pre"),
  { bundle: "engine/lib/mod-sage-ffmat.pre", base: 0, merge: 538944, delta: 538944, limit: 50000, note: "new" });
assert.equal(compare({}, { standalone: 999_999_999 }).ok, true, "all genuinely new bundles are report-only");
assert.equal(compare({ x: 0 }, { x: 50001 }).ok, false, "present zero-byte bundle is not new");
assert.equal(compare({ x: 1000 }, { x: 51001, added: 999999 }).ok, false, "new bundle cannot exempt existing growth");
assert.deepEqual(compare({ gone: 1000 }, {}).rows[0],
  { bundle: "gone", base: 1000, merge: 0, delta: -1000, limit: 50000, note: "removed" });
assert.equal(compare({ a: 100000, b: 100000 }, { a: 0, b: 150001 }).ok, false, "shrink cannot offset another bundle");
const count = compare({ "registry/packages": 300 }, { "registry/packages": 50300 });
assert.equal(count.ok, true);
assert.deepEqual(count.rows, [], "package counts are not gated or reported as bytes");
assert.deepEqual(evaluate({ mode: "absolute", merge: { record: record({ "registry/packages": 50300 }) } }).rows, []);
assert.equal(compare({ x: 1 }, { "\n| forged |": 1 }).ok, false);
// A master merge into a track (design/size-gate.md): also compared with the master commit merged in, its side; a
// bundle fails only when it is over the limit against both the track's base and the side.
const sided = (base, side, merge, k = key) => evaluate({ merge: { record: record(merge, "merge", k) },
  base: { commit: "base", record: record(base, "base") }, side: { commit: "side".padEnd(40, "0"), record: record(side, "side".padEnd(40, "0")) } });
// (the packs' file that master has and the track's base doesn't, or has smaller, is master's own growth)
for (const base of [{}, { [PACKS_FILE]: 500000 }]) {
  assert.equal(sided(base, { [PACKS_FILE]: 4000000 }, { [PACKS_FILE]: 5000000 }).ok, true);
  assert.equal(sided(base, { [PACKS_FILE]: 4000000 }, { [PACKS_FILE]: 5500001 }).ok, false);
}
{
  // (#2200's shape: the track is far behind master; the growth is master's, within the limit against master)
  const r = sided({ "engine/lib/sci.pre": 2_046_211 }, { "engine/lib/sci.pre": 2_190_000 }, { "engine/lib/sci.pre": 2_193_988 });
  assert.equal(r.ok, true, "master's own growth passes");
  assert(r.notes.some((n) => /engine\/lib\/sci\.pre: \+147777 over the track's base, but \+3988 against master side0/.test(n)), r.notes.join("; "));
  assert(r.notes.some((n) => /A master merge into a track/.test(n)));
  assert.deepEqual(r.rows[0], { bundle: "engine/lib/sci.pre", base: 2_046_211, merge: 2_193_988, delta: 147777, limit: 50000, note: "" });
}
for (const [base, side, merge, ok, why] of [
  [1000, 1000, 51001, false, "over against both: the track's own growth fails"],
  [1000, 1001, 51001, true, "exactly the limit against the side passes"],
  [1000, 1000, 50999 + 2, false, "one byte over against both fails"],
  [1000, 900_000, 950_000, true, "within against the side"],
  [1000, 900_000, 950_001, false, "one byte over against the side too"],
  [1000, 1000, 1000, true, "no growth"],
]) assert.equal(sided({ x: base }, { x: side }, { x: merge }).ok, ok, why);
assert.equal(sided({ x: 1000 }, {}, { x: 900_000 }).ok, false, "a bundle the side doesn't have: the track's own, gated against the base alone");
assert.equal(sided({ x: 1000 }, { x: 900_000 }, { x: 900_000 }, { ...key, bun: "wrong" }).ok, false, "the merge's toolchain still checked");
assert.equal(evaluate({ merge: { record: record({ x: 900_000 }) }, base: { commit: "base", record: record({ x: 1000 }, "base") },
  side: { commit: "side", record: { ...record({ x: 900_000 }, "side"), key: { ...key, measure_sha256: "c".repeat(64) } } } }).ok, false, "a side under another recipe fails closed");
assert.equal(evaluate({ merge: { record: record({ x: 900_000 }) }, base: { commit: "base", record: record({ x: 1000 }, "base") },
  side: { commit: "side", record: undefined } }).ok, false, "a missing side record fails closed");
{
  // (the side excuses growth only bundle by bundle: another bundle over against both still fails, in the
  //  track-pull wording)
  const r = sided({ a: 1000, b: 1000 }, { a: 900_000, b: 1000 }, { a: 900_000, b: 60_000 });
  assert.equal(r.ok, false);
  assert.deepEqual(r.problems, ["b: growth +59000 exceeds 50000 bytes (both 2% and 50,000 B)"]);
}
assert.equal(targetBranch("pull_request", { pull_request: { base: { ref: "track/numeric" } } }), "track/numeric");
assert.equal(targetBranch("merge_group", { merge_group: { base_ref: "refs/heads/track/math" } }), "track/math");
assert.equal(targetBranch("push", { ref: "refs/heads/track/numeric" }), "track/numeric");
assert.equal(targetBranch("push", {}, "refs/heads/master"), "master");
assert.equal(targetBranch("schedule", {}), null);
for (const name of ["x\ry", "x\ty", "x\u001by", "x|y", "x y"])
  assert(recordProblems(record({ [name]: 1 })).length, name);
assert.equal(compare({ x: 1 }, { x: 1 }, { ...key, bun: "wrong" }).ok, false);
assert.equal(compare({ x: 1 }, { x: 1 }, { ...key, node: "wrong" }).ok, false);
assert.equal(compare({ x: 1 }, { x: 1 }, { ...key, measure_sha256: "b".repeat(64) }).ok, false);
assert.equal(evaluate({ merge: { record: record({ x: 1 }) } }).ok, false, "missing base fails closed");
assert.equal(evaluate({ mode: "absolute", merge: { record: record({ x: 999999999 }) } }).ok, true);
for (const sizes of [{ x: -1 }, { x: 0.1 }, { x: Number.MAX_SAFE_INTEGER + 1 }])
  assert(recordProblems(record(sizes)).length);
assert(recordProblems({ ...record({ x: 1 }), bundles: ["x", "x"] }).length);
assert(recordProblems({ ...record({ x: 1 }), bundles: [] }).length);
assert(recordProblems({ ...record({ x: 1 }), repo: "wrong" }).length);
const env = { GITHUB_RUN_ID: "7", GITHUB_RUN_ATTEMPT: "2" };
assert.deepEqual(producerProblems(record({ x: 1 }), "merge", "tree", "size-totals", env), []);
assert(producerProblems(record({ x: 1 }), "wrong", "tree", "size-totals", env).length);
assert(producerProblems(record({ x: 1 }), "merge", "wrong", "size-totals", env).length);
assert(producerProblems(record({ x: 1 }), "merge", "tree", "size-base", env).length);
assert(producerProblems(record({ x: 1 }), "merge", "tree", "size-totals", { ...env, GITHUB_RUN_ID: "8" }).length, "another run's record is refused");
// (the record is attempt 2's: "re-run failed jobs" keeps it for attempts 3 and 10; an earlier attempt can't have it)
const attempt = (got, now) => { const r = record({ x: 1 }); r.run = { ...r.run, attempt: got }; return producerProblems(r, "merge", "tree", "size-totals", { ...env, GITHUB_RUN_ATTEMPT: now }).length; };
for (const [got, now] of [["2", "2"], ["2", "3"], ["2", "10"], ["1", "2"]]) assert.equal(attempt(got, now), 0, `attempt ${got}'s record in attempt ${now}`);
for (const [got, now] of [["2", "1"], ["10", "9"], ["10", "2"], ["0", "2"], ["-1", "2"], ["1.5", "2"], ["1e0", "2"], [" 1", "2"], ["", "2"], [null, "2"], [undefined, "2"], [["1", "2"], "2"], ["x", "2"], ["1", undefined], ["1", ""], ["1", "x"]])
  assert.equal(attempt(got, now), 1, `attempt ${JSON.stringify(got)}'s record in attempt ${JSON.stringify(now)}: refused`);
assert.throws(() => strictParse('{"a":1,"a":2}'), /duplicate/);
assert.throws(() => strictParse('{"a":1e3}'), /integer/);
assert.throws(() => strictParse("[".repeat(MAX_DEPTH + 1) + "0" + "]".repeat(MAX_DEPTH + 1)), /nesting/);
assert(overCap("record", 262145, 262144));
assert.equal(overCap("record", 262144, 262144), null);
assert.equal(gateInputs(["scripts/size-measure.mjs"]).length, 1);
assert.equal(gateInputs(["README.md"]).length, 0);

// The Agents page: its start (the HTML and what it names) raw and gzip, and a row for each file it fetches later. Built
// trees, measured as the gate does: measure(), records, evaluate.
{
  assert.deepEqual(PAGE_BUNDLES, ["page/start", "page/start.gzip"]);
  assert.deepEqual(pageAsks(`<!-- <script src="/gone.js"></script> --><link rel="modulepreload" href="./a.js"><link rel="alternate Stylesheet " href='../s.css?v=1'>
    <link rel="icon" href="/icon.png"><link rel="expect" href="#note"><script>x = '<script src="/no.js">'</script><script src="https://other.example/x.js"></script>
    <style>a { background: url(/b.png) }</style><script type="module" src="/agents/a.js"></script><script async src=t.js></script>`, "/agents/"),
    { all: ["/agents/a.js", "/s.css", "/agents/t.js"], run: ["/agents/a.js", "/agents/t.js"] }, "each file once, however its address is written");
  const H = "0123456789abcdef", MAIN = `agents/agents-${H}.js`, inline = "early();\n", trees = [];
  const html = (more = "") => `<style>${"s".repeat(40)}</style><script>\n${inline}</script><link rel="modulepreload" href="/${MAIN}">${more}<script type="module" src="/${MAIN}"></script>`;
  const tree = (dist) => {
    const d = mkdtempSync(join(tmpdir(), "size-page-"));
    trees.push(d);
    const files = { "web/dist/engine/latest.json": '{"id":"e"}', "web/dist/engine/e/manifest.json": '{"files":{}}', "build/cli/pyjs.cjs": "", "build/cli/lib.gen.js": "", "build/cli/packages.gen.js": "",
      "packages/sagebrush/package.json": '{"version":"0.0.0"}', "scripts/build-id.mjs": 'export const libFiles = () => [];\nexport const buildId = () => "id";\n',
      ...Object.fromEntries(Object.entries(dist).map(([f, text]) => ["web/dist/" + f, text])) };
    for (const [f, text] of Object.entries(files)) { mkdirSync(join(d, f, ".."), { recursive: true }); writeFileSync(join(d, f), text); }
    return d;
  };
  const sizes = async (dist) => Object.fromEntries(Object.entries((await measure(tree(dist))).sizes).filter(([k]) => k.startsWith("page/")));
  const gate = async (base, merge) => compare(await sizes(base), await sizes(merge));
  const over = async (base, merge, row, delta, what) => assert.deepEqual((await gate(base, merge)).problems.map((p) => p.slice(0, p.indexOf(" exceeds"))), [`${row}: growth +${delta}`], what);
  try {
    assert.deepEqual(await sizes({}), {}, "a build without the page: no rows");
    assert.deepEqual(await sizes({ "index.html": '<script src="/sagebrush-app.js"></script>' }), {}, "another page at the root: no rows");
    const main = "m".repeat(700), page = html();
    const built = { "index.html": '<script src="/sagebrush-app.js"></script>', "agents/index.html": page, "agents/agents.js": main, [MAIN]: main, "agents/chats-early.js": inline, [`agents/notebook-sync-${H}.js`]: "n".repeat(30),
      "agents/board.js": "b".repeat(20), "agents/fleet/host.js": "h".repeat(10), "agents/part.mjs": "p".repeat(5), "agents/late.css": "c".repeat(6), "agents/connect.md": "doc", "agents/build.json": "{}" };
    const want = { "page/lazy/board": 20, "page/lazy/fleet/host": 10, "page/lazy/late.css": 6, "page/lazy/notebook-sync": 30, "page/lazy/part.mjs": 5,
      "page/start": page.length + 700, "page/start.gzip": gz(Buffer.from(page)) + gz(Buffer.from(main)) };
    assert.deepEqual(await sizes(built), want, "the script once, the copy and the inlined script not again");
    // (the page at the site's root, /agents/ only a redirect to it, which may still preload the script: the same rows)
    const moved = { ...built, "index.html": page, "agents/index.html": `<link rel="modulepreload" href="/${MAIN}"><meta http-equiv="refresh" content="0;url=/">` };
    assert.deepEqual(await sizes(moved), want);
    await over(built, { ...moved, "index.html": html(`<style>${"x".repeat(60000 - 15)}</style>`) }, "page/start", 60000, "growth that comes with the move");
    // (one file under two addresses is one download)
    const two = { ...built, "agents/index.html": page.replace(`href="/${MAIN}"`, `href="./agents-${H}.js"`) }, big = "m".repeat(60700);
    await over(two, { ...built, "agents/agents.js": big, [MAIN]: big }, "page/start", 60000 + "/agents/".length - "./".length, "counted once on both sides");
    // (a style sheet, its rel a list of words)
    const styled = (n) => ({ ...built, "agents/index.html": html('<link rel="stylesheet " href="/agents/theme.css">'), "agents/theme.css": "t".repeat(n) });
    await over(styled(1000), styled(61000), "page/start", 60000);
    // (a file fetched later has its own row, whatever its name and kind)
    const later = (start, n, f) => ({ ...built, "agents/agents.js": "m".repeat(start), [MAIN]: "m".repeat(start), ["agents/" + f]: "z".repeat(n) });
    await over(later(100000, 90000, "start.js"), later(160000, 30000, "start.js"), "page/start", 60000, "a lazy start.js can't pay for the start");
    for (const [f, row] of [["board.js", "board"], ["part.mjs", "part.mjs"], ["late.css", "late.css"], ["fast.wasm", "fast.wasm"]]) await over(later(700, 1000, f), later(700, 61000, f), "page/lazy/" + row, 60000);
    // (a second script the page names is the start's, not a lazy file's)
    const more = await sizes({ ...built, "agents/index.html": html('<script src="/agents/board.js"></script>') });
    assert.equal(more["page/start"], want["page/start"] + 40 + 20);
    assert.equal(Object.hasOwn(more, "page/lazy/board"), false);
    // (fails closed)
    const without = (o, ...names) => Object.fromEntries(Object.entries(o).filter(([k]) => !names.includes(k)));
    await assert.rejects(sizes(without(built, "agents/index.html")), /neither index\.html nor agents\/index\.html loads it/, "the script without its page");
    await assert.rejects(sizes(without(built, MAIN)), /names \/agents\/agents-0123456789abcdef\.js, which isn't in web\/dist/, "a script the page names, not built");
    await assert.rejects(sizes({ "index.html": page }), /which isn't in web\/dist/, "no folder of scripts at all");
    await assert.rejects(sizes({ ...styled(1), "agents/index.html": html('<link rel="stylesheet " href="/agents/gone.css">') }), /gone\.css, which isn't in web\/dist/);
    await assert.rejects(sizes({ ...built, [`agents/board-${H}.js`]: "2" }), /would both be the row page\/lazy\/board/);
  } finally { for (const d of trees) rmSync(d, { recursive: true, force: true }); }
  const both = { "page/start": 2_000_000, "page/start.gzip": 500_000 };
  assert.equal(compare({}, both).ok, true, "the rows are new once");
  assert.equal(compare(both, { ...both, "page/start": 2_050_000 }).ok, true);
  assert.match(compare(both, { ...both, "page/start": 2_050_001 }).problems.join(), /^page\/start: growth \+50001 exceeds 50000 bytes/);
  assert.equal(compare({ ...both, "page/lazy/board": 9 }, both).ok, true, "a lazy file may go");
  assert.equal(compare(both, {}).problems.filter((p) => /measured on the base but not on the merge/.test(p)).length, 2, "the start may not vanish");
  assert.match(compare(both, { "page/start": 1 }).problems.join(), /^merge: the Agents page's start is measured incompletely/);
}

const dir = mkdtempSync(join(tmpdir(), "stateless-size-"));
try {
  mkdirSync(join(dir, "examples"));
  writeFileSync(join(dir, "examples", "x.txt"), "x");
  assert.equal(examplesFiles(dir)["examples/corpus"].length, 1);
  assert.equal(examplesFiles(dir)["examples/welcome"], undefined, "no welcome.ts: no welcome bundle");
  // (the first-visit notebooks web/examples/welcome.ts names: their own bundle, out of the corpus)
  mkdirSync(join(dir, "web", "examples"), { recursive: true });
  for (const s of ["welcome", "sage-first-steps", "welcome-extra", "other"]) {
    mkdirSync(join(dir, "examples", "notebook", s), { recursive: true });
    writeFileSync(join(dir, "examples", "notebook", s, "main.ipynb"), s);
  }
  writeFileSync(join(dir, "web", "examples", "welcome.ts"), 'const WELCOME: Record<string, string> = { Welcome: "welcome", Sage: "sage-first-steps" };\n');
  const ex = examplesFiles(dir);
  assert.deepEqual(ex["examples/welcome"].map((f) => f.slice(dir.length + 1)), ["examples/notebook/sage-first-steps/main.ipynb", "examples/notebook/welcome/main.ipynb"]);
  assert.deepEqual(ex["examples/corpus"].map((f) => f.slice(dir.length + 1)).sort(), ["examples/notebook/other/main.ipynb", "examples/notebook/welcome-extra/main.ipynb", "examples/x.txt"], "a prefix-named sibling stays in the corpus");
  // (fail closed: a map that can't be read is an error, never "no welcome notebooks")
  for (const bad of ["const WELCOME = {};\n", 'const WELCOME: Record<string, string> = { Welcome: welcomeSlug };\n', 'const WELCOME: Record<string, string> = { Welcome: "welcome", Sage: SAGE };\n', "// nothing\n",
    // (an expression is valid TypeScript, but names a slug the reading can't see: refused, never its literal prefix)
    'const WELCOME: Record<string, string> = { Welcome: "welcome" + "-extra", Sage: "sage-first-steps" };\n',
    'const WELCOME: Record<string, string> = { Welcome: `welcome`, Sage: "sage-first-steps" };\n',
    'const WELCOME: Record<string, string> = { Welcome: "welcome".concat("-extra") };\n',
    'const WELCOME: Record<string, string> = { Welcome: "welcome" /* x */ };\n',
    'const WELCOME: Record<string, string> = { "Welcome": "welcome", , Sage: "sage-first-steps" };\n',
    'const WELCOME: Record<string, string> = { ...OTHER, Sage: "sage-first-steps" };\n',
    'const WELCOME: Record<string, string> = { Welcome: "Welcome" };\n']) {
    writeFileSync(join(dir, "web", "examples", "welcome.ts"), bad);
    assert.throws(() => welcomeDirs(dir), /WELCOME map can't be read/, bad);
  }
  // (a trailing comma is fine)
  writeFileSync(join(dir, "web", "examples", "welcome.ts"), 'const WELCOME: Record<string, string> = { Welcome: "welcome", Sage: "sage-first-steps", };\n');
  assert.deepEqual(welcomeDirs(dir).map((d) => d.slice(dir.length + 1)), ["examples/notebook/welcome", "examples/notebook/sage-first-steps"]);
  // (the real welcome.ts reads, and names the corpus's own first-visit notebooks)
  assert.deepEqual(welcomeDirs(join(import.meta.dirname, "..")).map((d) => d.split("/").slice(-1)[0]), ["welcome", "sage-first-steps"]);
  const f = join(dir, "bundle.js");
  writeFileSync(f, 'globalThis.__SAGEBRUSH_VERSION__="1";globalThis.__SAGEBRUSH_BUILD_ID__="id";' + dir);
  const values = { VERSION: "1", BUILD_ID: "id" };
  const files = Object.fromEntries(["cli/pyjs.cjs", "cli/lib.gen.js", "engine/sagebrush-worker.js"].map(k => [k, [f]]));
  const a = measureFiles(files, dir, values);
  assert.deepEqual(a.problems, []);
  writeFileSync(f, 'globalThis.__SAGEBRUSH_VERSION__="0.10.222";globalThis.__SAGEBRUSH_BUILD_ID__="long-id";' + dir);
  const b = measureFiles(files, dir, { VERSION: "0.10.222", BUILD_ID: "long-id" });
  assert.deepEqual(b.problems, []);
  assert.equal(a.sizes["cli/pyjs.cjs"], b.sizes["cli/pyjs.cjs"]);
  writeFileSync(f, "");
  assert(measureFiles({ "cli/pyjs.cjs": [f] }, dir, values).problems.length);

  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q"); git("config", "user.email", "size@test"); git("config", "user.name", "size");
  git("add", "."); git("commit", "-qm", "base");
  const base = git("rev-parse", "HEAD");
  git("checkout", "-qb", "feature");
  writeFileSync(join(dir, "feature"), "feature"); git("add", "."); git("commit", "-qm", "feature");
  const head = git("rev-parse", "HEAD");
  git("checkout", "-qb", "integration", base); git("merge", "--no-ff", "-qm", "tested merge", head);
  const merge = git("rev-parse", "HEAD");
  const t = testedTransition({ cwd: dir, name: "pull_request", ev: { pull_request: { head: { sha: head } } } });
  assert.deepEqual(t, { mode: "transition", base, head, merge });
  assert.throws(() => testedTransition({ cwd: dir, name: "pull_request", ev: { pull_request: { head: { sha: base } } } }));
  assert.equal(testedTransition({ cwd: dir, name: "push", ev: { before: base } }).base, base);
  // a queue group: head_sha is the tested commit, base_sha the queue's base, a different commit
  assert.deepEqual(testedTransition({ cwd: dir, name: "merge_group", ev: { merge_group: { base_sha: base, head_sha: merge } } }),
    { mode: "transition", merge, base, head: merge });
  assert.throws(() => testedTransition({ cwd: dir, name: "merge_group", ev: { merge_group: { base_sha: base } } }), /head_sha/);
  assert.throws(() => testedTransition({ cwd: dir, name: "merge_group", ev: { merge_group: { base_sha: base, head_sha: head } } }), /head_sha/);
  assert.throws(() => testedTransition({ cwd: dir, name: "merge_group", ev: { merge_group: { base_sha: merge, head_sha: merge } } }));
  // a later entry of a cumulative queue: HEAD^1 is the earlier entry, and the whole group is one transition from the base
  git("checkout", "-qb", "feature2", base);
  writeFileSync(join(dir, "feature2"), "feature2"); git("add", "."); git("commit", "-qm", "feature2");
  const head2 = git("rev-parse", "HEAD");
  git("checkout", "-qb", "queue", merge); git("merge", "--no-ff", "-qm", "second queue entry", head2);
  const merge2 = git("rev-parse", "HEAD");
  assert.equal(git("rev-parse", "HEAD^1"), merge);
  assert.deepEqual(testedTransition({ cwd: dir, name: "merge_group", ev: { merge_group: { base_sha: base, head_sha: merge2 } } }),
    { mode: "transition", merge: merge2, base, head: merge2 });
  assert.equal(testedTransition({ cwd: dir, name: "schedule" }).mode, "absolute");
  git("checkout", "-qb", "new-master", base);
  writeFileSync(join(dir, "unrelated"), "master moved"); git("add", "."); git("commit", "-qm", "master move");
  const tip = git("rev-parse", "HEAD"); git("checkout", "-q", "feature");
  assert.equal(testedTransition({ cwd: dir, name: "workflow_dispatch", master: tip }).base, base, "no forced master merge");
  git("checkout", "-q", "queue");
  assert.throws(() => testedTransition({ cwd: dir, name: "merge_group", ev: { merge_group: { base_sha: tip, head_sha: merge2 } } }), /merge-base|ancestor|Command failed/, "a base that isn't an ancestor");
  // A change into a track: when it merges master commits the track doesn't have, the master commit merged in (the
  // merge-base of the tested commit and master) is its side; otherwise there is none.
  let trackCase;
  {
    git("checkout", "-qb", "track-x", base);
    writeFileSync(join(dir, "track-work"), "track"); git("add", "."); git("commit", "-qm", "track work");
    const trackTip = git("rev-parse", "HEAD");
    git("checkout", "-qb", "sync", trackTip); git("merge", "--no-ff", "-qm", "Merge master into the track", tip);
    const syncHead = git("rev-parse", "HEAD");
    git("checkout", "-qb", "sync-pr", trackTip); git("merge", "--no-ff", "-qm", "tested merge of the sync", syncHead);
    const syncMerge = git("rev-parse", "HEAD");
    trackCase = { trackTip, syncHead, syncMerge };
    const pr = (ref, head = syncHead) => ({ pull_request: { head: { sha: head }, base: { ref } } });
    assert.deepEqual(testedTransition({ cwd: dir, name: "pull_request", ev: pr("track/x"), master: tip }),
      { mode: "transition", merge: syncMerge, base: trackTip, head: syncHead, side: tip, master: tip }, "a sync into a track: master's commit is the side");
    // (master has moved on since: the side is still the commit the change merges, not today's tip)
    git("checkout", "-qb", "master-later", tip);
    writeFileSync(join(dir, "later"), "later"); git("add", "."); git("commit", "-qm", "master later");
    const later = git("rev-parse", "HEAD");
    git("checkout", "-q", "sync-pr");
    assert.equal(testedTransition({ cwd: dir, name: "pull_request", ev: pr("track/x"), master: later }).side, tip);
    assert.equal(testedTransition({ cwd: dir, name: "pull_request", ev: pr("master"), master: tip }).side, undefined, "a pull request into master has no side");
    assert.equal(testedTransition({ cwd: dir, name: "merge_group", ev: { merge_group: { base_sha: trackTip, head_sha: syncMerge, base_ref: "refs/heads/track/x" } }, master: tip }).side, tip, "the track's queue too");
    assert.equal(testedTransition({ cwd: dir, name: "push", ev: { before: trackTip, ref: "refs/heads/track/x" }, master: tip }).side, tip, "the track's push too");
    // (a change into the track that brings no new master commits: no side)
    git("checkout", "-qb", "track-only", syncMerge);
    writeFileSync(join(dir, "more-track"), "more"); git("add", "."); git("commit", "-qm", "more track work");
    const plainHead = git("rev-parse", "HEAD");
    git("checkout", "-qb", "plain-pr", syncMerge); git("merge", "--no-ff", "-qm", "tested merge of track work", plainHead);
    const plain = testedTransition({ cwd: dir, name: "pull_request", ev: pr("track/x", plainHead), master: tip });
    assert.equal(plain.side, undefined, "no new master commits: gated against the track alone");
    assert.equal(plain.base, syncMerge);
    assert.equal(plain.master, tip, "master as resolved, kept even without a side, for the gate job");
    // (master merging the track change's own head, resolving its growth away there, doesn't make that head a side:
    //  the side is on master's first-parent line, and here the change brings no new master commit)
    git("checkout", "-qb", "master-took-track", tip); git("merge", "--no-ff", "-qm", "master merges the track work", plainHead);
    const masterTook = git("rev-parse", "HEAD");
    git("checkout", "-q", "plain-pr");
    assert.equal(testedTransition({ cwd: dir, name: "pull_request", ev: pr("track/x", plainHead), master: masterTook }).side, undefined,
      "the track's own head, reached by master through a second parent, is never the side");
    // (and when the change also merges a newer master commit, the side is that commit)
    git("checkout", "-qb", "sync2", plainHead); git("merge", "--no-ff", "-qm", "merge master again", masterTook);
    const sync2Head = git("rev-parse", "HEAD");
    git("checkout", "-qb", "sync2-pr", syncMerge); git("merge", "--no-ff", "-qm", "tested merge of the second sync", sync2Head);
    assert.equal(testedTransition({ cwd: dir, name: "pull_request", ev: pr("track/x", sync2Head), master: masterTook }).side, masterTook);
    git("checkout", "-q", "plain-pr");
    // (no origin/master and none given: refused, never silently gated against the track alone)
    assert.throws(() => testedTransition({ cwd: dir, name: "pull_request", ev: pr("track/x", plainHead), master: "" }), /refs\/remotes\/origin\/master/);
  }
  git("checkout", "-q", "feature");

  // Exercise the actual CLI, record admission, exit status and summary output.
  git("checkout", "-q", "integration");
  mkdirSync(join(dir, "scripts"));
  const source = readFileSync(new URL("./size-measure.mjs", import.meta.url));
  // (with the LaTeX group's measure, which it imports: #14607)
  const latexSource = readFileSync(new URL("./latex-group.mjs", import.meta.url));
  const script = join(dir, "scripts", "size-measure.mjs");
  writeFileSync(script, source);
  writeFileSync(join(dir, "scripts", "latex-group.mjs"), latexSource);
  const eventPath = join(dir, "event.json"), summary = join(dir, "summary.md");
  writeFileSync(eventPath, JSON.stringify({ pull_request: { head: { sha: head } } }));
  const make = (sizes, commit, job) => ({ ...record(sizes, commit, { ...key, measure_sha256: recipeSha256(source, latexSource) }),
    tree: git("rev-parse", commit + "^{tree}"), event: "pull_request", run: { id: "123", attempt: "1", job } });
  writeFileSync(join(dir, "base-record.json"), JSON.stringify(make({ x: 1_000_000 }, base, "size-base")));
  const put = n => writeFileSync(join(dir, "merge-record.json"), JSON.stringify(make({ x: n }, merge, "size-totals")));
  const run = (extra = [], overrides = {}) => spawnSync(process.execPath, [script, "--gate", "--records", dir, ...extra], {
    encoding: "utf8", env: { ...process.env, GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: eventPath,
      GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "1", GITHUB_STEP_SUMMARY: summary, ...overrides },
  });
  put(1_050_000);
  assert.equal(run().status, 0);
  assert.equal(run([], { GITHUB_RUN_ATTEMPT: "2" }).status, 0, "the gate re-run alone takes the earlier attempt's records");
  assert.equal(run([], { GITHUB_RUN_ID: "124", GITHUB_RUN_ATTEMPT: "2" }).status, 1, "another run's records are refused");
  const later = make({ x: 1_050_000 }, merge, "size-totals"); later.run.attempt = "2";
  writeFileSync(join(dir, "merge-record.json"), JSON.stringify(later));
  assert.equal(run().status, 1, "a later attempt's record is refused");
  assert.equal(run([], { GITHUB_RUN_ATTEMPT: "3" }).status, 0, "records of two earlier attempts, the base's of the first");
  put(1_050_001);
  assert.equal(run([], { GITHUB_RUN_ATTEMPT: "2" }).status, 1, "and growth over the limit still fails in a re-run");
  put(1_050_000);
  assert.equal(run().status, 0);
  assert.match(readFileSync(summary, "utf8"), /\| x \| 1000000 \| 1050000 \| \+50000 \| 50000 \|/);
  put(1_050_001);
  assert.equal(run().status, 1);
  writeFileSync(join(dir, "merge-record.json"), JSON.stringify(make({ x: 1_000_000, lazy: 538_944 }, merge, "size-totals")));
  assert.equal(run().status, 0, "actual gate accepts a new chunk");
  assert.match(readFileSync(summary, "utf8"), /\| lazy \| 0 \| 538944 \| \+538944 \| 50000 \| new \|/);
  assert.equal(run(["--docs-only"]).status, 0);
  assert.equal(run(["--docs-only"], { SIZE_GATE_NODE: "true" }).status, 1);
  const bad = make({ x: 1 }, merge, "size-totals"); bad.key.measure_sha256 = "a".repeat(64);
  writeFileSync(join(dir, "merge-record.json"), JSON.stringify(bad));
  assert.match(run().stdout, /recipe is not this run/);
  writeFileSync(join(dir, "merge-record.json"), JSON.stringify(make({ "\n| forged |": 1 }, merge, "size-totals")));
  const forged = run();
  assert.equal(forged.status, 1);
  assert.match(forged.stdout, /printable path-like/);
  assert(!forged.stdout.includes("\n| forged |"), "untrusted bundle names cannot inject summary rows");
  writeFileSync(join(dir, "merge-record.json"), " ".repeat(262145));
  assert.match(run().stdout, /refused before parsing/);
  // (the real gate on a master merge into a track: the base and the master side, both from size-base)
  {
    const { trackTip, syncHead, syncMerge } = trackCase;
    git("checkout", "-q", "sync-pr");
    writeFileSync(script, source);
    writeFileSync(join(dir, "scripts", "latex-group.mjs"), latexSource);
    const trackEvent = join(dir, "track-event.json");
    writeFileSync(trackEvent, JSON.stringify({ pull_request: { head: { sha: syncHead }, base: { ref: "track/x" } } }));
    writeFileSync(join(dir, "base-record.json"), JSON.stringify(make({ x: 1_000_000 }, trackTip, "size-base")));
    writeFileSync(join(dir, "merge-record.json"), JSON.stringify(make({ x: 1_200_000 }, syncMerge, "size-totals")));
    const trackRun = () => run([], { GITHUB_EVENT_PATH: trackEvent, SIZE_DISPATCH_MASTER: tip });
    assert.equal(trackRun().status, 1, "no side record: fails closed");
    writeFileSync(join(dir, "side-record.json"), JSON.stringify(make({ x: 1_190_000 }, tip, "size-base")));
    const ok = trackRun();
    assert.equal(ok.status, 0, "master's own growth passes: " + ok.stdout);
    assert.match(readFileSync(summary, "utf8"), /master side /);
    assert.match(readFileSync(summary, "utf8"), /x: \+200000 over the track's base, but \+10000 against master/);
    writeFileSync(join(dir, "side-record.json"), JSON.stringify(make({ x: 1_100_000 }, tip, "size-base")));
    assert.equal(trackRun().status, 1, "over against both fails");
    writeFileSync(join(dir, "side-record.json"), JSON.stringify(make({ x: 1_190_000 }, trackTip, "size-base")));
    assert.equal(trackRun().status, 1, "a side record of another commit is refused");
    writeFileSync(join(dir, "side-record.json"), JSON.stringify(make({ x: 1_190_000 }, tip, "size-totals")));
    const wrongJob = trackRun();
    assert.equal(wrongJob.status, 1, "a side record from another job is refused");
    assert.match(wrongJob.stdout, /record producer does not match this run, this or an earlier attempt, and size-base job/);
    rmSync(join(dir, "side-record.json"));
    writeFileSync(join(dir, "base-record.json"), JSON.stringify(make({ x: 1_000_000 }, base, "size-base")));
    git("checkout", "-q", "integration");
    writeFileSync(script, source);
    writeFileSync(join(dir, "scripts", "latex-group.mjs"), latexSource);
  }
  rmSync(join(dir, "base-record.json"));
  assert.equal(run().status, 1, "missing records fail closed");
} finally { rmSync(dir, { recursive: true, force: true }); }

// Workflow wiring: base always rebuilt under this run's recipe/pins, no epochs,
// and nothing reads the removed budget file.
const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
assert(!ci.includes("need_old")); assert(!ci.includes("--legacy"));
assert(ci.includes('bun-version: "' + TOOLCHAIN.bun + '"'));
// (no workflow permissions block grants pull-requests: write, so a size check can never comment on a pull request;
// an entry of a permissions: block, not the pins App's token input permission-pull-requests in the wasm-pins job)
// (block or flow style, the value quoted or not; and write-all, which grants it too)
const PR_WRITE = /(^|[{,])\s*pull-requests:\s*["']?write\b/m;
const WRITE_ALL = /\bpermissions:\s*["']?write-all\b/;
assert.doesNotMatch(ci, PR_WRITE);
assert.doesNotMatch(ci, WRITE_ALL);
for (const [what, text] of [
  ["a permissions block", "permissions:\n  contents: read\n  pull-requests: write\n"],
  ["a flow-style block", "permissions: { contents: read, pull-requests: write }\n"],
  ["a quoted value", "permissions:\n  pull-requests: \"write\"\n"],
]) assert.match(text, PR_WRITE, `${what} granting pull-requests: write is caught`);
assert.match("    permissions: write-all\n", WRITE_ALL, "permissions: write-all is caught");
assert.doesNotMatch("        with:\n          permission-pull-requests: write\n", PR_WRITE, "an App token's permission-pull-requests input is not a permissions entry");
// (ci.yml's Node is the repository's .node-version, which every setup-node step reads)
assert.equal(readFileSync(new URL("../.node-version", import.meta.url), "utf8"), TOOLCHAIN.node + "\n");
assert(ci.includes("node-version-file: .node-version") && !ci.includes("node-version:"));
assert(!readFileSync(new URL("./size-measure.mjs", import.meta.url), "utf8").includes("function epochReset"));
// (the master side of a master merge into a track: built and recorded by size-base, read by the gate as side-record.json)
assert.equal(ci.split("if: steps.resolve.outputs.side != ''").length - 1, 4, "size-base's four side steps (worktree, install, build, record) run when there is a side");
assert(ci.includes('--root "$RUNNER_TEMP/size-side" --out "$RUNNER_TEMP/size-records/side-record.json"'), "the side's record");
assert(ci.includes("for w in size-base size-side; do"), "both worktrees removed");
assert(readFileSync(new URL("./size-measure.mjs", import.meta.url), "utf8").includes('readRecord(dir, "side-record.json")'));
// A track pull (design/size-gate.md, "Track pulls"): the workflow excuses growth only when every problem
// matches this pattern, so evaluate's growth wording is pinned here; drift fails closed.
const TRACK_PULL_GROWTH = "/: growth \\+\\d+ exceeds \\d+ bytes/";
assert(ci.includes(TRACK_PULL_GROWTH + ".test(p)"), "the track-pull filter in ci.yml is this pattern");
const trackGrowth = new RegExp(": growth \\+\\d+ exceeds \\d+ bytes");
for (const r of [compare({ x: 1000 }, { x: 51001 }), compare({ "examples/corpus": 100 }, { "examples/corpus": 300000 })]) {
  assert.equal(r.ok, false); assert(r.rows.length > 0);
  assert(r.problems.every((q) => trackGrowth.test(q)), "growth wording matches the track-pull filter: " + r.problems);
}
assert(!recordProblems(undefined).some((q) => trackGrowth.test(q)), "a record problem is never excused as growth");
// The recorder runs to its end: here to its complaint that there is no build. (It imports size-budget.mjs while it runs;
// if that imported it back, node would leave with 13 and record nothing.)
{
  const empty = mkdtempSync(join(tmpdir(), "size-measure-"));
  const r = spawnSync(process.execPath, [new URL("./size-measure.mjs", import.meta.url).pathname, "--census", "--root", empty], { encoding: "utf8" });
  rmSync(empty, { recursive: true });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /[Ee]rror: .*(isn't built|not built|recording requires node|web\/dist|build)/);
}
console.log("test-size-measure: stateless boundaries, records, normalization, transitions and CI all pass");
