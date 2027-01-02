// ci: checks.3 order=148
// The flake quarantine's list and wiring (scripts/quarantine.mjs, test/quarantine.json): a malformed entry is refused,
// one entry each way; the node arguments skip exactly the named test, a name with regex characters included, and its
// nested form, and nothing else; the nextest filter is exact; the long tier (SB_QUARANTINE=off) skips nothing; and every
// CI step that runs the node or rust suites reads the list, skips its tests, and turns it off in the long tier.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { FAST_SHARDS, SHARDS, nodeTestFiles } from "./node-test-shards.mjs";
import { LIST, SHARD_SLOTS, UNWIRED, WEIGHTS, expired, expiringSoon, inForce, notYet, today, nextestArgs, plan, problems, read, shardFiles } from "./quarantine.mjs";
import { CLOUD_ROOT } from "./check-no-server-imports.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const script = fileURLToPath(new URL("./quarantine.mjs", import.meta.url));
let n = 0;

// (every date here is relative to an injected today, never the wall clock: the entries' weeks below are in force on it;
//  quarantine.mjs and the scripts it's run through read it from SB_QUARANTINE_TODAY, which no workflow sets)
process.env.SB_QUARANTINE_TODAY = "2026-12-03";
const node = { suite: "node", name: "ratchet (a) [b] $x", file: "dist/test/conformance-numeric.test.js", issue: 3600, since: "2026-12-02", expires: "2026-12-09", evidence: [46805063318, 46854173059] };
const rust = { suite: "rust", name: "nmod::tests::fast_alloc", binary: "sagebrush-nmod", issue: 3601, since: "2026-12-02", expires: "2026-12-04", evidence: [46805063318] };

// ---- the list's form
assert.deepEqual(problems([node, rust, { ...rust, binary: undefined, name: "a::b" }].map((e) => JSON.parse(JSON.stringify(e)))), []);
assert.deepEqual(problems([]), []);
assert.ok(Array.isArray(read(LIST, {})), "the checked-in list (the working tree's, whatever the event) is well formed");
// (one flaky test inside a protected node file is listed by its own name, like any other)
assert.deepEqual(problems([{ ...node, name: "a sealed token is refused after sign-out", file: "dist/test/security.test.js" }]), [], "a per-test entry in a protected node file is accepted");
n += 3;
const bad = [
  [{ ...node, owner: "x" }, /unknown key owner/],
  [{ ...node, suite: "browser", file: undefined }, /suite must be node, rust or web/],
  [{ ...node, suite: "web", file: undefined }, /a web name is its suite's script/],
  [{ ...node, suite: "web", name: "web/x/test-a.mjs" }, /file is for node entries/],
  [{ ...node, suite: "web", name: "../web/test-a.mjs", file: undefined }, /a web name is its suite's script/],
  [{ ...node, suite: "web", name: "web/x/helper.mjs", file: undefined }, /a web name is its suite's script/],
  [{ ...node, suite: "web", name: "web/./test-a.mjs", file: undefined }, /a web name is its suite's script/],
  [{ ...node, suite: "web", name: "web/x/../test-a.mjs", file: undefined }, /a web name is its suite's script/],
  [{ ...node, name: "" }, /name must be one line/],
  [{ ...node, name: "a\nb" }, /name must be one line/],
  [{ ...node, name: "x".repeat(301) }, /name must be one line/],
  [{ ...rust, name: "a::b(c)" }, /a rust name is a test path/],
  [{ ...node, file: undefined }, /a node entry names its file/],
  [{ ...node, file: "../x.test.js" }, /a node entry names its file/],
  [{ ...rust, file: "dist/test/x.test.js" }, /file is for node entries/],
  [{ ...node, binary: "x" }, /binary is a rust entry's/],
  [{ ...rust, binary: "x y" }, /binary is a rust entry's/],
  [{ ...node, issue: 0 }, /issue must be/],
  [{ ...node, issue: "3600" }, /issue must be/],
  [{ ...node, since: "2026-12-2" }, /must be dates/],
  [{ ...node, expires: "2026-13-01" }, /must be dates/],
  // (a date that doesn't exist, which Date.parse rolls over to March 2, and an array of one date)
  [{ ...node, since: "2026-02-30", expires: "2026-03-03" }, /must be dates/],
  [{ ...node, since: ["2026-12-02"] }, /must be dates/],
  [{ ...node, expires: ["2026-12-09"] }, /must be dates/],
  [{ ...node, expires: "2026-12-10" }, /expires must be 1 to 7 days after since/],
  [{ ...node, expires: "2026-12-02" }, /expires must be 1 to 7 days after since/],
  [{ ...node, evidence: [] }, /evidence must list/],
  [{ ...node, file: "dist/test/local-gateway.test.js" }, /also run by scripts\/native-ci\.sh/],
  [{ ...node, file: "dist/test/notebook-run.test.js" }, /also run by \.github\/workflows\/delegate-confine\.yml/],
  [{ ...node, evidence: ["46805063318"] }, /evidence must list/],
  [{ ...node, name: null }, /name must be one line/],
  // (the security suites never leave the gate, SEC review of #14357: a web entry for one, or a node entry for
  // security.test.js, fails the list)
  [{ suite: "web", name: CLOUD_ROOT + "keys/test-signer-page.mjs", issue: 3600, since: "2026-12-02", expires: "2026-12-09", evidence: [46805063318] }, /guards security and never leaves the gate/],
  // (the session-end and revocation suite, ruled Dec 14 after #15217)
  [{ suite: "web", name: CLOUD_ROOT + "sync/test-socket-deadline.mjs", issue: 14353, since: "2026-12-13", expires: "2026-12-20", evidence: [49105983243] }, /guards security and never leaves the gate/],
  [{ suite: "web", name: "scripts/test-quarantine.mjs", issue: 3600, since: "2026-12-02", expires: "2026-12-09", evidence: [46805063318] }, /checks the quarantine itself/],
  [{ ...node, name: "dist/test/security.test.js", file: "dist/test/security.test.js" }, /guards security and never leaves the gate whole/],
];
for (const [e, want] of bad) {
  const got = problems([JSON.parse(JSON.stringify(e))]);
  assert.equal(got.length, 1, `${want}: ${got.join("; ")}`);
  assert.match(got[0], want);
  n++;
}
assert.match(problems([node, { ...node }]).join(), /listed twice/);
// (the same title in another file: a second entry, not a duplicate)
assert.deepEqual(problems([node, { ...node, file: "dist/test/other.test.js" }]), []);
n++;
assert.match(problems({}).join(), /not an array/);
assert.deepEqual(expired([node, rust], "2026-12-05").map((e) => e.name), [rust.name], "past its expiry: the day after");
assert.deepEqual(expired([node, rust], "2026-12-04"), [], "on its expiry day: not yet");
assert.deepEqual(inForce([node, rust], "2026-12-04").map((e) => e.name), [node.name, rust.name], "in force through its expiry day");
assert.deepEqual(inForce([node, rust], "2026-12-05").map((e) => e.name), [node.name], "inert the day after");
assert.deepEqual(expiringSoon([node, rust], "2026-12-02").map((e) => e.name), [], "two days left: not yet");
assert.deepEqual(expiringSoon([node, rust], "2026-12-03").map((e) => e.name), [rust.name], "the day before its expiry");
assert.deepEqual(expiringSoon([node, rust], "2026-12-04").map((e) => e.name), [rust.name], "on its expiry day");
assert.deepEqual(expiringSoon([node, rust], "2026-12-05"), [], "expired: no longer soon");
// (a since still to come: not in force, never stretched past its week; a SEC review of #15825)
assert.deepEqual(inForce([node, rust], "2026-12-01"), [], "before its since: not in force");
assert.deepEqual(notYet([node, rust], "2026-12-01").map((e) => e.name), [node.name, rust.name]);
assert.deepEqual(notYet([node, rust], "2026-12-02"), [], "on its since: in force");
assert.deepEqual(inForce([{ ...node, since: "2026-12-09", expires: "2026-12-16" }], "2026-12-03"), [], "a since written ahead skips nothing");
assert.equal(today({ SB_QUARANTINE_TODAY: "2026-12-03" }), "2026-12-03");
assert.match(today({ SB_QUARANTINE_TODAY: "soon" }), /^\d{4}-\d{2}-\d{2}$/, "an invalid injected date is ignored");
assert.notEqual(today({ SB_QUARANTINE_TODAY: "2026-13-40" }), "2026-13-40");
n += 17;

// ---- node: the wrapper runs each file with a quarantined test alone, with its skips, and the rest together: a skip
// never reaches another file, whatever its tests are called; real node --test runs
const skipOf = (name) => `--test-skip-pattern=^${name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`;
{
  // (the plan: the rest together first, then each entry's file alone; with no weights a shard is every Nth file from
  // the Kth, so the shards together run each file exactly once; no run is empty)
  const files = ["a", "b", "q1", "c", "q2"].map((x) => `dist/test/${x}.test.js`);
  const list = [{ ...node, file: files[2] }, { ...node, name: "other", file: files[2] }, { ...node, file: files[4] }];
  assert.deepEqual(plan(list, files), [
    { files: [files[0], files[1], files[3]], skips: [] },
    { files: [files[2]], skips: [skipOf(node.name), skipOf("other")] },
    { files: [files[4]], skips: [skipOf(node.name)] },
  ]);
  for (const n of [1, 2, 3, 7]) {
    const seen = [];
    for (let k = 1; k <= n; k++) for (const r of plan(list, files, [k, n])) seen.push(...r.files);
    assert.deepEqual(seen.sort(), [...files].sort(), `${n} shards: each file once`);
  }
  assert.deepEqual(plan(list, [files[2]], [2, 2]), [], "an empty shard: no run");
  assert.deepEqual(plan([], files), [{ files, skips: [] }], "nothing quarantined: one run, as before");
  assert.deepEqual(plan(list, ["./dist/test/q1.test.js"]), [{ files: ["./dist/test/q1.test.js"], skips: [skipOf(node.name), skipOf("other")] }], "paths compared as the run names them");
  n += 8;
}

// ---- the shards packed by recorded seconds (test/node-test-weights.json): each file once, heaviest first into the
// shard that would finish soonest with it, a file without a weight counting the median, the given order kept within a shard
{
  const f = (x) => `dist/test/${x}.test.js`;
  const files = ["a", "b", "c", "d", "e", "f"].map(f);
  const weights = { [f("a")]: 10, [f("b")]: 1, [f("c")]: 9, [f("d")]: 2, [f("e")]: 5 };
  // (greedy: a 10 -> 1; c 9 -> 2; e 5 -> 2 (9 < 10); f, the median 5 -> 1 (10 < 14); d 2 -> 2 (14 < 15); b 1 -> 1 (15 < 16))
  assert.deepEqual(shardFiles(files, [1, 2], weights), [f("a"), f("b"), f("f")], "shard 1 of 2, packed");
  assert.deepEqual(shardFiles(files, [2, 2], weights), [f("c"), f("d"), f("e")], "shard 2 of 2, packed");
  for (const n of [1, 2, 3, 4, 7]) {
    const seen = [];
    for (let k = 1; k <= n; k++) seen.push(...shardFiles(files, [k, n], weights));
    assert.deepEqual(seen.sort(), [...files].sort(), `${n} packed shards: each file once`);
  }
  assert.deepEqual(shardFiles(files, [2, 3]), [f("b"), f("e")], "no weights: every Nth file from the Kth, as before");
  assert.deepEqual(shardFiles(["./dist/test/a.test.js", f("c")], [1, 2], weights), ["./dist/test/a.test.js"], "paths compared as the run names them");
  // (the committed weights: test files' paths and seconds, and 4 shards of them within 10% of each other)
  const recorded = JSON.parse(readFileSync(WEIGHTS, "utf8"));
  const names = Object.keys(recorded);
  assert.ok(names.length > 100 && names.every((x) => /^(dist\/test|target)\/[A-Za-z0-9_.-]+\.test\.js$/.test(x)), "weights: test files' paths");
  assert.ok(Object.values(recorded).every((v) => Number.isFinite(v) && v >= 0), "weights: seconds");
  // (every suite the node-tests step finds in target/, its find there: a refresh that harvests only dist/test/ dropped
  // target/semantics.test.js, which then weighed the median, #4371; dist/test/ is a build's output, not checked here)
  const inTarget = readdirSync(join(root, "target"))
    .filter((x) => x.endsWith(".test.js") && !/^(magma|matlab)\.test\.js$|^sprig/.test(x))
    .map((x) => `target/${x}`);
  assert.ok(inTarget.includes("target/semantics.test.js"), "weights: target/'s suites found");
  assert.deepEqual(inTarget.filter((x) => !Object.hasOwn(recorded, x)), [], "weights: every target/ suite the node-tests step runs has its seconds");
  const loads = [1, 2, 3, 4].map((k) => shardFiles(names, [k, 4], recorded).reduce((t, x) => t + recorded[x], 0));
  assert.ok(Math.max(...loads) <= 1.1 * Math.min(...loads), `weights: 4 shards within 10% (${loads.map(Math.round).join(", ")} s)`);
  // (with node --test's slots: a shard finishes when its files, started in path order in the first free slot, end.
  // One slot (the default) is the least-loaded packing above; with 2, the same files by least load leave shard 1 a
  // tail: d 2 and e 4 fill both slots, then z 6 starts at 2 and ends at 8; packed by finish, both shards end at 6)
  const tail = ["a", "b", "c", "d", "e", "z"].map(f);
  const tw = { [f("a")]: 2, [f("b")]: 4, [f("c")]: 4, [f("d")]: 2, [f("e")]: 4, [f("z")]: 6 };
  assert.deepEqual([1, 2].map((k) => shardFiles(tail, [k, 2], tw)), [[f("d"), f("e"), f("z")], [f("a"), f("b"), f("c")]], "one slot: by load");
  assert.deepEqual([1, 2].map((k) => shardFiles(tail, [k, 2], tw, 2)), [[f("e"), f("z")], [f("a"), f("b"), f("c"), f("d")]], "two slots: by finish");
  assert.deepEqual([1, 2].map((k) => shardFiles([...tail].reverse(), [k, 2], tw, 2)), [[f("z"), f("e")], [f("d"), f("c"), f("b"), f("a")]], "two slots: path order, not the given order, and the given order kept");
  for (const slots of [2, 3, 4])
    for (const n of [1, 2, 3, 4, 7]) {
      const seen = [];
      for (let k = 1; k <= n; k++) seen.push(...shardFiles(tail, [k, n], tw, slots));
      assert.deepEqual(seen.sort(), [...tail].sort(), `${n} shards of ${slots} slots: each file once`);
    }
  // (one slot is the least-loaded packing to the bit: fractional seconds summed in another order would tie-break
  // differently; and any number of slots, past the files, Infinity or a fraction, packs as many as there are files)
  const frac = ["a", "b", "c", "d", "e"].map(f);
  const fw = { [f("a")]: 0.4, [f("b")]: 0.4, [f("c")]: 0.2, [f("d")]: 0.1, [f("e")]: 0.2 };
  assert.deepEqual([1, 2].map((k) => shardFiles(frac, [k, 2], fw, 1)), [[f("a"), f("c"), f("d")], [f("b"), f("e")]], "one slot: by load exactly");
  for (const slots of [6, 200000, Infinity, 2.5]) {
    const want = [1, 2].map((k) => shardFiles(tail, [k, 2], tw, slots === 2.5 ? 2 : 6));
    assert.deepEqual([1, 2].map((k) => shardFiles(tail, [k, 2], tw, slots)), want, `${slots} slots: no crash, as ${slots === 2.5 ? 2 : "the files' count"}`);
  }
  // (a file as long as the others' whole shards: its shard's free slot takes its share of the rest, 6 + 2 + 2 of 30 s)
  const hw = Object.fromEntries([["a", 6], ..."bcdefghijklm"].map((x) => [f(x[0]), x === x[0] ? 2 : 6]));
  const heavy = [1, 2, 3].map((k) => shardFiles(Object.keys(hw), [k, 3], hw, 2));
  assert.ok(heavy[0].includes(f("a")), "the heaviest file is in shard 1");
  assert.deepEqual(heavy.map((x) => x.reduce((t, y) => t + hw[y], 0)), [10, 10, 10], "a heavy file's shard isn't left with it alone");
  // (the committed weights as node-tests runs them: every shard has its share of the work)
  const share = Array.from({ length: SHARDS }, (_, i) => shardFiles(names, [i + 1, SHARDS], recorded, SHARD_SLOTS).reduce((t, x) => t + recorded[x], 0));
  assert.ok(Math.min(...share) >= 0.8 * Math.max(...share), `weights: ${SHARDS} shards' work within 20% (${share.map(Math.round).join(", ")} s)`);
  // (the committed weights at CI's 4 slots: no shard later than by least load, and within 15% of the best any packing
  // could do, the larger of a quarter of a shard's share and the heaviest file)
  const end = (fs) => {
    const free = [0, 0, 0, 0];
    for (const x of [...fs].sort()) free[free.indexOf(Math.min(...free))] += recorded[x];
    return Math.max(...free);
  };
  const byLoad = Math.max(...[1, 2, 3, 4].map((k) => end(shardFiles(names, [k, 4], recorded))));
  const byEnd = Math.max(...[1, 2, 3, 4].map((k) => end(shardFiles(names, [k, 4], recorded, 4))));
  const best = Math.max(Object.values(recorded).reduce((t, v) => t + v, 0) / 16, ...Object.values(recorded));
  assert.ok(byEnd <= byLoad && byEnd <= 1.15 * best, `weights: 4 shards of 4 slots end by ${Math.round(byEnd)} s (by load ${Math.round(byLoad)}, best ${Math.round(best)})`);
  // (a fast pull request's shards: together at least a fifth of the work and of the files, what shard 1 of five had)
  const all = nodeTestFiles(root, recorded), median = Object.values(recorded).sort((a, b) => a - b)[names.length >> 1];
  const work = (fs) => fs.reduce((t, x) => t + (recorded[x] ?? median), 0);
  const fast = FAST_SHARDS.flatMap((k) => shardFiles(all, [k, SHARDS], recorded, SHARD_SLOTS));
  assert.ok(new Set(fast).size === fast.length && FAST_SHARDS.every((k) => k >= 1 && k <= SHARDS), "fast shards: distinct ones");
  assert.ok(work(fast) >= work(all) / 5 && fast.length >= all.length / 5, `fast shards ${FAST_SHARDS}: ${fast.length} of ${all.length} files, ${Math.round((100 * work(fast)) / work(all))}% of the work`);
  n += 43;
}
{
  const dir = mkdtempSync(join(tmpdir(), "sb-quarantine-"));
  try {
    // (the run's files under dist/test/ in this test's own directory, the wrapper run from it: as in CI, paths as the
    // list names them; an ES module package, so a .js file may import)
    mkdirSync(join(dir, "dist/test"), { recursive: true });
    writeFileSync(join(dir, "package.json"), `{"type": "module"}`);
    const at = (f) => `dist/test/${f.replace(".test.mjs", ".test.js")}`;
    const put = (f, body) => writeFileSync(join(dir, at(f)), `import test from "node:test";\n${body}\n`);
    // (the entry's file: the flake, look-alikes, and a nested flake)
    put("q.test.mjs", `test(${JSON.stringify(node.name)}, () => { throw new Error("the flake"); });
test(${JSON.stringify(node.name + " more")}, () => {});
test("x" + ${JSON.stringify(node.name)}, () => {});
test("outer", async (t) => { await t.test("inner flake", () => { throw new Error("nested"); }); await t.test("inner fine", () => {}); });`);
    // (another file with the same titles, flat and nested, failing: they must run, and fail the run)
    put("same.test.mjs", `test(${JSON.stringify(node.name)}, () => { throw new Error("not quarantined here"); });
test("outer", async (t) => { await t.test("inner flake", () => { throw new Error("not quarantined here"); }); });`);
    // (and one with a longer title that contains the quarantined one, passing)
    put("longer.test.mjs", `test(${JSON.stringify("prefix: " + node.name)}, () => {});`);
    put("other.test.mjs", `test("other", () => {});`);
    const entries = [{ ...node, file: at("q.test.mjs") }, { ...node, name: "outer inner flake", file: at("q.test.mjs") }];
    const listFile = join(dir, "list.json");
    writeFileSync(listFile, JSON.stringify(entries));
    const wrap = (files, { shard, env = {}, opts = [] } = {}) => {
      const r = spawnSync(process.execPath, [script, "run", ...(shard ? ["--shard", shard] : []), "--", process.execPath, "--test", "--test-reporter=tap", ...opts, "--files", ...files.map(at)],
        { cwd: dir, encoding: "utf8", env: { ...process.env, SB_QUARANTINE: "on", SB_QUARANTINE_LIST: listFile, ...env } });
      return { status: r.status, out: r.stdout, err: r.stderr, ok: [...r.stdout.matchAll(/^\s*ok \d+ - (.*)$/gm)].map((m) => m[1]).filter((t) => !/# SKIP/.test(t)).sort(), bad: [...r.stdout.matchAll(/^\s*not ok \d+ - (.*)$/gm)].map((m) => m[1]).sort() };
    };
    const alone = wrap(["q.test.mjs"]);
    assert.equal(alone.status, 0, alone.out + alone.err);
    assert.deepEqual(alone.ok, [`${node.name} more`, "inner fine", "outer", `x${node.name}`].sort(), "only the named tests are skipped, a nested one by its full name");
    assert.match(alone.err, /quarantine: skipped in dist\/test\/q\.test\.js \(it runs nightly\)/);
    // (Codex's first and third cases: the same titles in another file run and fail it, together or on another shard)
    const together = wrap(["q.test.mjs", "same.test.mjs", "other.test.mjs"]);
    assert.equal(together.status, 1, "the other file's same-named tests ran and failed");
    assert.deepEqual(together.bad.filter((t) => t !== "outer"), [node.name, "inner flake"].sort());
    assert.ok(together.ok.includes("other"));
    const s1 = wrap(["q.test.mjs", "same.test.mjs"], { shard: "1/2" }), s2 = wrap(["q.test.mjs", "same.test.mjs"], { shard: "2/2" });
    assert.equal(s1.status, 0, "shard 1: the entry's file, its flake skipped");
    assert.equal(s2.status, 1, "shard 2: the other file, its same-named tests run");
    // (the run's shard weights reach the packer: SB_TEST_WEIGHTS's seconds put the third heaviest file, wa, in shard 3
    // of 4, where every Nth file would put wc; with any slot count, four distinct weights fill the four shards in turn)
    for (const x of ["wa", "wb", "wc", "wd"]) put(`${x}.test.mjs`, `test(${JSON.stringify(`weighted ${x}`)}, () => {});`);
    const weighted = ["wa.test.mjs", "wb.test.mjs", "wc.test.mjs", "wd.test.mjs"], weightsFile = join(dir, "weights.json");
    writeFileSync(weightsFile, JSON.stringify({ [at("wa.test.mjs")]: 20, [at("wb.test.mjs")]: 10, [at("wc.test.mjs")]: 30, [at("wd.test.mjs")]: 40 }));
    const packed = wrap(weighted, { shard: "3/4", env: { SB_TEST_WEIGHTS: weightsFile } });
    assert.equal(packed.status, 0, packed.out + packed.err);
    assert.deepEqual(packed.ok, ["weighted wa"], "shard 3 of 4 by SB_TEST_WEIGHTS's seconds");
    // (the contrast, without running a weightless shard: since #6574 a shard that can't read the weights fails, checked
    // below; with no weights the packer would put wc, the every 4th file from the 3rd, in shard 3, so wa came from them)
    assert.deepEqual(shardFiles(weighted.map(at), [3, 4]), [at("wc.test.mjs")], "no weights: shard 3 of 4 would be wc, so the weights put wa there");
    n += 3;
    // (and with SB_TEST_WEIGHTS unset, as in CI, the committed weights reach it: four of its files, in path order, with
    // distinct seconds (so one per shard, whatever the slots) whose shard 3 by weight isn't the every-Nth one)
    const committed = JSON.parse(readFileSync(WEIGHTS, "utf8"));
    const names = Object.keys(committed).filter((x) => /^dist\/test\/[a-z0-9_.-]+\.test\.js$/.test(x)).sort();
    let four = null;
    for (let i = 0; i + 4 <= names.length && !four; i++) {
      const fs = names.slice(i, i + 4);
      if (new Set(fs.map((x) => committed[x])).size === 4 && shardFiles(fs, [3, 4], committed)[0] !== fs[2]) four = fs;
    }
    assert.ok(four, "the committed weights have four files that weighted packing places apart from every Nth");
    const base = four.map((x) => x.slice("dist/test/".length).replace(/\.test\.js$/, ".test.mjs"));
    for (const x of base) put(x, `test(${JSON.stringify(`committed ${x}`)}, () => {});`);
    const ci = wrap(base, { shard: "3/4", env: { SB_TEST_WEIGHTS: undefined } });
    assert.equal(ci.status, 0, ci.out + ci.err);
    assert.deepEqual(ci.ok, [`committed ${base.find((x) => at(x) === shardFiles(four, [3, 4], committed)[0])}`], "shard 3 of 4 by the committed weights");
    assert.doesNotMatch(ci.err, /no shard weights/);
    n += 4;
    // (Codex's second case: a longer title containing the quarantined one runs, and passes)
    const longer = wrap(["q.test.mjs", "longer.test.mjs"]);
    assert.equal(longer.status, 0);
    assert.ok(longer.ok.includes(`prefix: ${node.name}`));
    // (Codex's case: the same failing title quarantined in two files, one entry each: both files pass, their other
    // tests run; through the CLI, so the list's own validation is part of it)
    put("twin.test.mjs", `test(${JSON.stringify(node.name)}, () => { throw new Error("the twin flake"); });\ntest("twin control", () => {});`);
    const both = [...entries, { ...node, file: at("twin.test.mjs") }];
    writeFileSync(listFile, JSON.stringify(both));
    const twins = wrap(["q.test.mjs", "twin.test.mjs"]);
    writeFileSync(listFile, JSON.stringify(entries));
    assert.equal(twins.status, 0, twins.out + twins.err);
    assert.ok(twins.ok.includes("twin control") && twins.ok.includes("inner fine"), "both files' other tests ran");
    n += 2;
    // (#6572: each shard's runner plans all the shards and keeps its own, so they plan at SHARD_SLOTS whatever the
    // runner's --test-concurrency or CPUs: planned at its own, 1 slot's shard 1 (d, e, z) and 2 slots' shard 2 (a, b, c,
    // d) ran d twice; with 5 shards at CPUs [4, 2, 4, 4, 4], 85 of 623 files ran in none)
    const sw = { a: 2, b: 4, c: 4, d: 2, e: 4, z: 6 };
    for (const x of Object.keys(sw)) put(`s${x}.test.mjs`, `test("shard s${x}", () => {});`);
    const sfiles = Object.keys(sw).map((x) => `s${x}.test.mjs`);
    writeFileSync(join(dir, "weights.json"), JSON.stringify(Object.fromEntries(sfiles.map((x, i) => [at(x), Object.values(sw)[i]]))));
    const senv = { SB_TEST_WEIGHTS: join(dir, "weights.json") };
    const ran = (shard, opts) => {
      const r = wrap(sfiles, { shard, env: senv, opts });
      assert.equal(r.status, 0, r.out + r.err);
      return r.ok;
    };
    const one = ran("1/2", ["--test-concurrency=1"]), two = ran("2/2", ["--test-concurrency=2"]);
    assert.deepEqual([...one, ...two].sort(), sfiles.map((x) => `shard ${x.replace(".test.mjs", "")}`).sort(), "shards at different --test-concurrency: each file once");
    assert.ok(one.length && two.length, "both shards run files");
    assert.deepEqual(ran("1/2", ["--test-concurrency=3"]), one, "shard 1's files whatever its --test-concurrency");
    assert.deepEqual(ran("1/2", []), one, "and with node's default, this machine's CPUs");
    assert.deepEqual(one, shardFiles(sfiles.map(at), [1, 2], JSON.parse(readFileSync(senv.SB_TEST_WEIGHTS, "utf8")), SHARD_SLOTS).map((x) => `shard ${x.slice("dist/test/".length, -".test.js".length)}`), "planned at SHARD_SLOTS");
    n += 5;
    // (the long tier: everything runs, so the flake fails the run)
    assert.equal(wrap(["q.test.mjs"], { env: { SB_QUARANTINE: "off" } }).status, 1);
    // (a failing run fails the wrapper even when a later one passes)
    assert.equal(wrap(["same.test.mjs", "q.test.mjs"]).status, 1);
    n += 12;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
// ---- nextest: one filter, exact matches, a binary narrowing its entry
assert.deepEqual(nextestArgs([node]), []);
assert.deepEqual(nextestArgs([rust, { ...rust, name: "a::b", binary: undefined }]), ["-E", "not ((binary_id(=sagebrush-nmod) & test(=nmod::tests::fast_alloc)) | test(=a::b))"]);
n += 3;

// ---- the command: NUL-separated arguments; none in the long tier; a malformed list fails the step
{
  const dir = mkdtempSync(join(tmpdir(), "sb-quarantine-cli-"));
  try {
    const list = join(dir, "q.json");
    writeFileSync(list, JSON.stringify([node, rust]));
    const cli = (cmd, env = {}) => spawnSync(process.execPath, [script, cmd], { encoding: "utf8", env: { ...process.env, SB_QUARANTINE: "on", SB_QUARANTINE_LIST: list, ...env } });
    // (run's arguments: a shard K/N with 1 <= K <= N, then --, the command, --files and the files)
    for (const args of [["run"], ["run", "--", "--files", "x"], ["run", "node", "--files", "x"], ["run", "--shard", "3/2", "--", "node", "--files", "x"], ["run", "--shard", "0/2", "--", "node", "--files", "x"], ["run", "--", "node", "x"]]) {
      const r = spawnSync(process.execPath, [script, ...args], { encoding: "utf8", env: { ...process.env, SB_QUARANTINE_LIST: list } });
      assert.equal(r.status, 2, args.join(" "));
    }
    // (no files at all: an error, and the command isn't run (node --test would find test files of its own); a shard with
    // none of the files: nothing run, a pass)
    const wrapRun = (args, env = {}) => spawnSync(process.execPath, [script, "run", ...args], { encoding: "utf8", env: { ...process.env, SB_QUARANTINE_LIST: list, ...env } });
    // (a test file in the command itself, before --files: refused, nothing run)
    // (anything positional in the command, before --files: a test file, any other file, a directory, a glob: refused,
    // nothing run; an option whose value names a test file is an option, and runs)
    // (a bare -- too: node reads everything after it, the quarantine's skips included, as positional)
    for (const extra of ["dist/test/sandbox-env.test.js", "test-extra.js", "dist/test", "dist/test/*.js", "-e", "--"]) {
      const strayRun = wrapRun(["--", process.execPath, "--test", extra, "--files", "dist/test/security.test.js"]);
      assert.equal(strayRun.status, 1, extra);
      assert.match(strayRun.stderr, /the command takes options only/, extra);
      n++;
    }
    // (the slot right after the program is checked too)
    for (const first of ["dist/test", "--"]) {
      const strayRun = wrapRun(["--", process.execPath, first, "--test", "--files", "dist/test/security.test.js"]);
      assert.equal(strayRun.status, 1, first);
      assert.match(strayRun.stderr, /the command takes options only/, first);
      n++;
    }
    assert.equal(wrapRun(["--", process.execPath, "--test-name-pattern=loads fixture.test.js", "--eval=process.exit(0)", "--files", "dist/test/x.test.js"]).status, 0, "an option naming a test file");
    n++;
    const none = wrapRun(["--", process.execPath, "--eval=process.exit(0)", "--files"]);
    assert.equal(none.status, 1);
    assert.match(none.stderr, /::error::quarantine\.mjs run: no test files given/);
    assert.equal(wrapRun(["--shard", "2/2", "--", process.execPath, "--eval=process.exit(9)", "--files", "dist/test/only.test.js"]).status, 0, "an empty shard");
    // (issue #6574: a shard that can't read the weights, or reads no {file: seconds} object, fails and runs nothing,
    // rather than fall back alone to every Nth file while the others pack by the weights: with a.test.js weighing 1 and
    // b.test.js 2 at 4 slots, that ran a.test.js in both shards and b.test.js in neither, both passing)
    const weighed = join(dir, "w.json");
    writeFileSync(weighed, JSON.stringify({ "a.test.js": 1, "b.test.js": 2 }));
    const shardOf = (k, wfile) => wrapRun(["--shard", `${k}/2`, "--", process.execPath, "--test-concurrency=4", "--eval=console.log(JSON.stringify(process.argv.slice(1)))", "--files", "a.test.js", "b.test.js"], { SB_TEST_WEIGHTS: wfile });
    const ran = [1, 2].map((k) => shardOf(k, weighed));
    assert.ok(ran.every((r) => r.status === 0), ran.map((r) => r.stderr).join(""));
    assert.deepEqual(ran.flatMap((r) => JSON.parse(r.stdout)).sort(), ["a.test.js", "b.test.js"], "weights read by both shards: each file once");
    // (and each shard packs by them: b.test.js, the heavier, first into shard 1; every Nth file would swap them)
    assert.deepEqual(ran.map((r) => JSON.parse(r.stdout)), [["b.test.js"], ["a.test.js"]], "weights read by both shards: packed by them");
    const badWeights = { missing: join(dir, "missing.json"), "not JSON": join(dir, "bad.json"), null: join(dir, "null.json"), array: join(dir, "array.json"), number: join(dir, "number.json"), string: join(dir, "string.json"), "invalid UTF-8": join(dir, "utf8.json") };
    writeFileSync(badWeights["not JSON"], "{\"a.test.js\": 1,");
    writeFileSync(badWeights.null, "null");
    writeFileSync(badWeights.array, "[1, 2]");
    writeFileSync(badWeights.number, "3");
    writeFileSync(badWeights.string, "\"a.test.js\"");
    // (the issue's weights with the "a" of "a.test.js" replaced by 0xff: decoded leniently, a key naming no file)
    writeFileSync(badWeights["invalid UTF-8"], Buffer.concat([Buffer.from("{\""), Buffer.from([0xff]), Buffer.from(".test.js\":1,\"b.test.js\":2}")]));
    for (const [what, wfile] of Object.entries(badWeights)) {
      for (const k of [1, 2]) {
        const r = shardOf(k, wfile);
        assert.equal(r.status, 1, `${what} weights, shard ${k}/2: a failure`);
        assert.equal(r.stdout, "", `${what} weights, shard ${k}/2: nothing run`);
        assert.match(r.stderr, new RegExp(`::error::quarantine\\.mjs run: .*shard weights .*shard ${k}/2`), `${what} weights, shard ${k}/2`);
        n++;
      }
    }
    // (without --shard the weights aren't read: an unreadable file changes nothing)
    assert.equal(wrapRun(["--", process.execPath, "--eval=process.exit(0)", "--files", "a.test.js"], { SB_TEST_WEIGHTS: badWeights.missing }).status, 0, "no shard, no weights read");
    n += 2;
    // (a run killed by a signal, which has no exit status, fails the wrapper)
    if (process.platform !== "win32") assert.equal(wrapRun(["--", process.execPath, "--eval=process.kill(process.pid, 'SIGKILL')", "--files", "dist/test/x.test.js"]).status, 1, "a signal-killed run");
    // (and a run that exits 2, not 1, fails it too)
    assert.equal(wrapRun(["--", process.execPath, "--eval=process.exit(2)", "--files", "dist/test/x.test.js"]).status, 1);
    n += 5;
    assert.deepEqual(cli("nextest").stdout.split("\0"), [...nextestArgs([rust]), ""]);
    assert.equal(cli("nextest", { SB_QUARANTINE: "off" }).stdout, "");
    // (an entry that expired in the past: an error annotation, inert, and the list still passes; the coordinator's ruling
    //  of Dec 15 2026.  Its rust test is out of nextest's filter, so it runs, and its node test gets no skip pattern)
    writeFileSync(list, JSON.stringify([{ ...node, since: "2026-11-20", expires: "2026-11-25" }, { ...rust, since: "2026-11-20", expires: "2026-11-25" }]));
    const checked = cli("check");
    assert.equal(checked.status, 0);
    assert.match(checked.stdout, /::error::quarantine expired: rust "nmod::tests::fast_alloc" \(#3601, expired 2026-11-25\): it no longer skips anything/);
    assert.doesNotMatch(checked.stdout, /::warning::quarantine expired/);
    const nx = cli("nextest");
    assert.equal(nx.stdout, "", "an expired rust entry: no filter");
    assert.match(nx.stderr, /quarantine: not in force \(since 2026-11-20, until 2026-11-25\), so it runs: "nmod::tests::fast_alloc"/);
    const echo = wrapRun(["--", process.execPath, "--eval=0", "--files", node.file]);
    assert.equal(echo.status, 0, echo.stderr);
    assert.doesNotMatch(echo.stderr, /quarantine: skipped in/, "an expired node entry: no skip pattern");
    assert.match(echo.stderr, /quarantine: not in force \(since 2026-11-20, until 2026-11-25\), so it runs: "ratchet/);
    // (one in its last 48 hours, expiring today or tomorrow: a warning, still in force; the day before that, nothing)
    // (dates around the injected today, 2026-12-03)
    for (const [left, warned] of [[0, true], [1, true], [2, false]]) {
      writeFileSync(list, JSON.stringify([{ ...rust, since: "2026-12-01", expires: `2026-12-0${3 + left}` }]));
      const c = cli("check");
      assert.equal(c.status, 0);
      (warned ? assert.match : assert.doesNotMatch)(c.stdout, /::warning::quarantine expires soon: rust "nmod::tests::fast_alloc"/, `${left} days left`);
      assert.deepEqual(cli("nextest").stdout.split("\0"), [...nextestArgs([rust]), ""], `${left} days left: still in force`);
    }
    // (a since still to come: an error to check, and inert)
    writeFileSync(list, JSON.stringify([{ ...rust, since: "2026-12-05", expires: "2026-12-09" }]));
    const ahead = cli("check");
    assert.equal(ahead.status, 0);
    assert.match(ahead.stdout, /::error::quarantine not yet in force: rust "nmod::tests::fast_alloc" \(#3601, since 2026-12-05\)/);
    assert.equal(cli("nextest").stdout, "", "a since still to come: no filter");
    // (no workflow or CI script fixes today: SB_QUARANTINE_TODAY is the tests' alone)
    for (const dir of [".github/workflows", "ci", "scripts"]) {
      for (const f of execFileSync("git", ["ls-files", dir], { cwd: root, encoding: "utf8" }).split("\n").filter((f) => /\.(ya?ml|sh|mjs|js|py)$/.test(f) && f !== "scripts/quarantine.mjs" && f !== "scripts/test-quarantine.mjs")) {
        assert.doesNotMatch(readFileSync(join(root, f), "utf8"), /SB_QUARANTINE_TODAY/, `${f} sets the quarantine's today`);
      }
    }
    n += 13;
    writeFileSync(list, JSON.stringify([{ ...node, issue: 0 }]));
    for (const cmd of ["run", "nextest", "check"]) {
      const r = cmd === "run" ? spawnSync(process.execPath, [script, "run", "--", process.execPath, "--eval=0", "--files", "x"], { encoding: "utf8", env: { ...process.env, SB_QUARANTINE_LIST: list } }) : cli(cmd);
      assert.equal(r.status, 1, cmd);
      assert.equal(r.stdout, "", cmd);
      assert.match(r.stderr, /::error::the flake quarantine list is malformed/);
    }
    n += 13;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---- the workflow guards' parsing: a line's commands and words as the shell splits them; each node in them that runs
// its test runner (--test anywhere in its arguments); a wrapper run's command is every word between run's -- and
// --files (a second -- among them included); an unwired run names its test files explicitly
// (a shell line's commands, each a list of its words: quotes and backslashes taken off, so a quoted value with a space
// in it is one word; split at an unquoted ; & | ( or ), and ended by a # comment)
function commands(line) {
  const out = [[]];
  let w = null;
  const end = () => {
    if (w !== null) out.at(-1).push(w);
    w = null;
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (/\s/.test(c)) {
      end();
      continue;
    }
    if (/[;&|()]/.test(c)) {
      end();
      if (out.at(-1).length) out.push([]);
      continue;
    }
    if (c === "#" && w === null) break;
    w ??= "";
    if (c === "'") {
      const j = line.indexOf("'", i + 1);
      if (j < 0) throw new Error(`an unterminated ' in: ${line}`);
      w += line.slice(i + 1, j);
      i = j;
    } else if (c === '"') {
      for (i++; i < line.length && line[i] !== '"'; i++) w += line[i] === "\\" && /["\\$`]/.test(line[i + 1] ?? "") ? line[++i] : line[i];
      if (i >= line.length) throw new Error(`an unterminated " in: ${line}`);
    } else if (c === "\\") w += line[++i] ?? "";
    else w += c;
  }
  end();
  return out.filter((c) => c.length);
}
// (the line's node runs of the test runner: each one's arguments, whichever slot --test is in (node options before it,
// with or without a separate value, included); the first node of a command owns the rest of it, a wrapped one included;
// only a line with both words is parsed, so a YAML name's apostrophe isn't taken for a quote)
function nodeTests(line) {
  if (!/(^|[^\w.-])node([\s"';&|()]|$)/.test(line) || !/--test([\s"';&|()]|$)/.test(line)) return [];
  return commands(line).flatMap((cmd) => {
    const at = cmd.findIndex((a) => a === "node" || a.endsWith("/node"));
    return at >= 0 && cmd.includes("--test", at + 1) ? [cmd.slice(at + 1)] : [];
  });
}
const isWrapper = (args) => /(^|\/)quarantine\.mjs$/.test(args[0] ?? "") && args[1] === "run";
// (a wrapper line's words that aren't the program and its --name or --name=value options; none for a good line)
function strays(line) {
  const w = nodeTests(line).find(isWrapper) ?? [];
  const dd = w.indexOf("--"), files = dd < 0 ? -1 : w.indexOf("--files", dd + 1);
  if (files < 0) return ["(no -- CMD... --files)"];
  const cmd = w.slice(dd + 1, files);
  return [...(cmd[0] === "node" ? [] : [cmd[0] ?? "(no program)"]), ...cmd.slice(1).filter((a) => !/^--[a-z][a-z-]*(=.+)?$/.test(a))];
}
// (an unwired run's operands: its explicit test files, and the ones refused: a glob, a directory or any other path, a
// shell expansion; a word that is none of these, after an option, is that option's value ("native sessions"))
function operands(args) {
  const files = [], refused = [];
  for (const a of args) {
    if (a.startsWith("-")) continue;
    if (/^[\w./-]+\.test\.m?js$/.test(a)) files.push(a);
    else if (/[/*?[\]{}$`]|\.[cm]?[jt]s$/.test(a)) refused.push(a);
  }
  return { files, refused };
}
{
  const Q = "node scripts/quarantine.mjs run";
  assert.deepEqual(commands(`a  'b c' "d \\"e\\" $f" g\\ h "" i`), [["a", "b c", 'd "e" $f', "g h", "", "i"]]);
  assert.deepEqual(commands(`cd x && a "b;c" | d; (e) # f; g`), [["cd", "x"], ["a", "b;c"], ["d"], ["e"]]);
  assert.deepEqual(commands(`# node --test x`), []);
  assert.throws(() => commands(`a "b`), /unterminated/);
  for (const [line, want] of [
    [`${Q} -- node --test --test-timeout=300000 --test-concurrency="$SAGEBRUSH_CPUS" --files "\${files[@]}"`, []],
    [`SAGEBRUSH_HARDENED=0 ${Q} --shard 1/2 -- node --test --files dist/test/a.test.js`, []],
    // (node options before --test)
    [`${Q} -- node --max-old-space-size=4096 --test --files dist/test/a.test.js`, []],
    // (a quoted option value with a space: one word, an option, as run itself sees it)
    [`${Q} -- node --test "--test-name-pattern=a b" --test-skip-pattern='c d' --files x`, []],
    // (a bare --, and everything after a second --, checked)
    [`${Q} -- node --test -- --files x`, ["--"]],
    [`${Q} -- node --test -- dist/test/a.test.js --test-timeout=1 --files x`, ["--", "dist/test/a.test.js"]],
    // (the slot right after the program)
    [`${Q} -- node dist/test --test --files x`, ["dist/test"]],
    [`${Q} -- node --test -e --files x`, ["-e"]],
    [`${Q} -- bun --test --files x`, ["bun"]],
    [`${Q} -- node --test x.test.js`, ["(no -- CMD... --files)"]],
  ]) {
    assert.deepEqual(strays(line), want, line);
    n++;
  }
  // (node options before --test, a separate value or a quoted one with a space included; never a comment, a word in a
  // name filter, or a script's own --test)
  for (const line of ["node --test dist/test/a.test.js", "cd web && node --max-old-space-size=4096 --test dist/test/a.test.js", "(node --test-timeout=1 --test x.test.mjs)", "node --test-concurrency 1 --test dist/test/a.test.js", `node --test-name-pattern="selected case" --test dist/test/a.test.js`, "run node --test x.test.mjs | tee log", `${Q} -- node dist/test --test --files x`]) {
    assert.equal(nodeTests(line).length, 1, line);
    n++;
  }
  for (const line of ["# To reproduce: node --max-old-space-size=4096 --test dist/test/a.test.js", "node --test-reporter=spec x.test.js", "nodes --test x.test.js", "echo x # node --test y.test.js", `echo "node --test x.test.js"`]) {
    assert.deepEqual(nodeTests(line), [], line);
    n++;
  }
  const ops = (line) => operands(nodeTests(line)[0]);
  assert.deepEqual(ops(`node --test --test-concurrency=1 "dist/test/[ab].test.js" dist/test/b.test.js`), { files: ["dist/test/b.test.js"], refused: ["dist/test/[ab].test.js"] });
  assert.deepEqual(ops(`node --test "dist/*/security*" dist/test/*.test.js target/a?.test.js dist/test/b.test.js`).refused, ["dist/*/security*", "dist/test/*.test.js", "target/a?.test.js"]);
  assert.deepEqual(ops(`node --test dist/test dist/test/b.test.js "$f" \`ls\` setup.mjs`).refused, ["dist/test", "$f", "`ls`", "setup.mjs"]);
  assert.deepEqual(ops(`node --test --test-name-pattern "native sessions" dist/test/a.test.js x.test.mjs # Do not use dist/test/*.test.js here`), { files: ["dist/test/a.test.js", "x.test.mjs"], refused: [] });
  assert.deepEqual(ops(`node --test --test-name-pattern='target/.*' dist/test/a.test.js`), { files: ["dist/test/a.test.js"], refused: [] });
  n += 9;
}

// ---- the workflow: every step that runs node --test does so only through the wrapper, on the files it names (so no
// file is added after the list is read, or run beside it); nextest reads the list on its own line (a failure stops the
// step: never in an && list or a process substitution); both are off in the long tier
{
  const ci = JSON.parse(execFileSync("bun", ["-e", "console.log(JSON.stringify(Bun.YAML.parse(await Bun.file(process.argv[1]).text())))", join(root, ".github/workflows/ci.yml")], { encoding: "utf8" }));
  const LONG_OFF = "${{ needs.changes.outputs.long == 'true' && 'off' || 'on' }}";
  const runsTests = (l) => nodeTests(l).length > 0 || /nextest run/.test(l);
  const steps = Object.entries(ci.jobs).flatMap(([job, j]) => (j.steps ?? []).filter((s) => (s.run ?? "").split("\n").some(runsTests)).map((st) => [job, st]));
  // (the jobs that run them today; a new one is checked the same way)
  for (const job of ["node-tests", "sprig", "checks", "windows-smoke", "engine-wasm", "engine-rust"]) assert.ok(steps.some(([j]) => j === job), job);
  for (const [job, st] of steps) {
    const lines = st.run.split("\n").map((l) => l.trim());
    assert.equal(st.env?.SB_QUARANTINE, LONG_OFF, `${job}: off in the long tier`);
    const runs = lines.map((l, i) => (runsTests(l) ? i : -1)).filter((i) => i >= 0);
    if (/nextest run/.test(st.run)) {
      const load = lines.indexOf(`node ../scripts/quarantine.mjs nextest > "$RUNNER_TEMP/quarantine"`);
      // (mapfile, or the read loop macOS's bash 3.2 needs, as make test runs this there too; only comments between)
      const map = lines.findIndex((l) => l === `mapfile -d '' skip < "$RUNNER_TEMP/quarantine"` || l === `skip=(); while IFS= read -r -d '' a; do skip+=("$a"); done < "$RUNNER_TEMP/quarantine"`);
      assert.equal(runs.length, 1, `${job}: one nextest command`);
      assert.ok(load >= 0 && map > load && lines.slice(load + 1, map).every((l) => l.startsWith("#")) && runs[0] > map, `${job}: the list read on its own line, before the suites`);
      assert.match(lines[runs[0]], /"\$\{skip\[@\]\}"$/, `${job}: the skips passed`);
    } else {
      // (every node --test in the step is the wrapper's command, with --files last and nothing after the files; node
      // options may come before --test)
      for (const i of runs) assert.match(lines[i], /^(SAGEBRUSH_HARDENED=0 )?node scripts\/quarantine\.mjs run (--shard \$\{\{ matrix\.shard \}\}\/([1-9][0-9]*|\$\{\{ strategy\.job-total \}\}) )?-- node ([^ ]+ )*?--test [^]*--files ("\$\{files\[@\]\}"|(dist\/test\/[a-z0-9-]+\.test\.js ?)+)$/, `${job}: node --test only through the wrapper: ${lines[i]}`);
      assert.ok(runs.length >= 1);
      // (node's own sharding would split the wrapper's runs again: the wrapper shards)
      for (const i of runs) assert.doesNotMatch(lines[i], /--test-shard/, `${job}: the wrapper shards, not node`);
      // (and no test file in the command part, before --files: it would run outside the plan)
      // (and the command part is the program and its options only: nothing positional before --files, a bare -- included,
      // as run itself requires; every word up to --files, split as the shell splits it)
      for (const i of runs) assert.deepEqual(strays(lines[i]), [], `${job}: only options before --files: ${lines[i]}`);
    }
    n += 3;
  }
}
// ---- every node --test that CI runs outside `run`, in any workflow or a shell script under scripts/: it names its test
// files explicitly (never a directory or a glob), and each is in UNWIRED with that place, so an entry for it is refused
{
  const { readdirSync, readFileSync } = await import("node:fs");
  const places = [
    ...readdirSync(join(root, ".github/workflows")).filter((f) => /\.ya?ml$/.test(f)).map((f) => `.github/workflows/${f}`),
    ...readdirSync(join(root, "scripts")).filter((f) => f.endsWith(".sh")).map((f) => `scripts/${f}`),
  ];
  const seen = new Set();
  for (const place of places) {
    readFileSync(join(root, place), "utf8").split("\n").forEach((line, i) => {
      for (const args of nodeTests(line)) {
        if (isWrapper(args)) continue;
        const { files: named, refused } = operands(args);
        assert.deepEqual(refused, [], `${place}:${i + 1}: node --test with a glob, a directory or another non-test path, not an explicit test file: ${line.trim()}`);
        assert.ok(named.length, `${place}:${i + 1}: node --test with no explicit test file: ${line.trim()}`);
        const files = named.map((f) => /\b(dist\/test|target)\/[A-Za-z0-9._-]+\.test\.js$/.exec(f)?.[0]).filter(Boolean);
        for (const f of files) {
          assert.equal(UNWIRED[f], place, `${place}:${i + 1}: ${f} is run outside the quarantine wrapper; add it to UNWIRED`);
          seen.add(f);
        }
      }
    });
  }
  // (and UNWIRED names no file that nothing runs outside the wrapper, the Magma and MATLAB suites aside: their runner is a .mjs)
  for (const [f, place] of Object.entries(UNWIRED)) if (place.endsWith(".sh") || place.endsWith(".yml")) assert.ok(seen.has(f), `UNWIRED: ${f} is no longer run by ${place}`);
  n += 2;
}
// ---- web: a listed suite is skipped in the gate's runs, pull requests', merge groups' and pushes' (master's and next's
// pushes must not go red on a flake either), and runs everywhere else and with SB_QUARANTINE=off
{
  const { quarantined } = await import("./web-tests.mjs");
  const web = { suite: "web", name: "web/test-a.mjs", issue: 3602, since: "2026-12-02", expires: "2026-12-09", evidence: [46805063318] };
  const runs = [{ file: "web/test-a.mjs" }, { file: "web/test-b.mjs" }];
  for (const ev of ["pull_request", "merge_group", "push"]) {
    const { keep, skipped } = quarantined(runs, [web], { GITHUB_EVENT_NAME: ev });
    assert.deepEqual([keep.map((r) => r.file), skipped.map((s) => s.run.file)], [["web/test-b.mjs"], ["web/test-a.mjs"]], `web: skipped in a ${ev} run`);
    n++;
  }
  for (const env of [{ GITHUB_EVENT_NAME: "schedule" }, { GITHUB_EVENT_NAME: "workflow_dispatch" }, {}, { GITHUB_EVENT_NAME: "push", SB_QUARANTINE: "off" }]) {
    const { keep, skipped } = quarantined(runs, [web], env);
    assert.deepEqual([keep.length, skipped.length], [2, 0], `web: runs in ${JSON.stringify(env)}`);
    n++;
  }
}
// ---- the Magma and MATLAB case shards (scripts/test-name-shard.mjs, run by ci.yml outside the wrapper): a listed test
// of the compiled file is left out of its shard's pattern, in the gate; the other shards are as they were; the long
// tier (SB_QUARANTINE=off) and another file's entry leave it in.  (If test-name-shard stops reading the list, the first
// assertion fails.)
{
  const shardScript = fileURLToPath(new URL("./test-name-shard.mjs", import.meta.url));
  const listed = (k, env) => JSON.parse(execFileSync(process.execPath, [shardScript, "test/magma.test.ts", "dist/test/magma.test.js", `${k}/3`, "--list"],
    { cwd: root, encoding: "utf8", env: { ...process.env, ...env } }));
  const plain = [1, 2, 3].map((k) => listed(k, { SB_QUARANTINE: "off" }));
  const victim = plain[1][0];
  const dir = mkdtempSync(join(tmpdir(), "sb-quarantine-shard-"));
  try {
    const entry = { ...node, name: victim, file: "dist/test/magma.test.js" };
    writeFileSync(join(dir, "q.json"), JSON.stringify([entry]));
    writeFileSync(join(dir, "other.json"), JSON.stringify([{ ...entry, file: "dist/test/matlab.test.js" }]));
    const q = join(dir, "q.json");
    assert.deepEqual(listed(2, { SB_QUARANTINE: "on", SB_QUARANTINE_LIST: q }), plain[1].filter((x) => x !== victim), "test-name-shard: a quarantined case left out of its shard");
    assert.deepEqual([listed(1, { SB_QUARANTINE: "on", SB_QUARANTINE_LIST: q }), listed(3, { SB_QUARANTINE: "on", SB_QUARANTINE_LIST: q })], [plain[0], plain[2]], "test-name-shard: the other shards unchanged");
    assert.deepEqual(listed(2, { SB_QUARANTINE: "off", SB_QUARANTINE_LIST: q }), plain[1], "test-name-shard: the long tier runs it");
    assert.deepEqual(listed(2, { SB_QUARANTINE: "on", SB_QUARANTINE_LIST: join(dir, "other.json") }), plain[1], "test-name-shard: another file's entry of the same name leaves it in");
    writeFileSync(join(dir, "old.json"), JSON.stringify([{ ...entry, since: "2026-11-20", expires: "2026-11-25" }]));
    assert.deepEqual(listed(2, { SB_QUARANTINE: "on", SB_QUARANTINE_LIST: join(dir, "old.json") }), plain[1], "test-name-shard: an expired entry leaves it in");
    n += 5;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  // (and ci.yml's case-shard step turns the quarantine off in the long tier, as the node and rust steps do)
  const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  const step = ci.slice(ci.indexOf("- name: Magma and MATLAB Node tests"), ci.indexOf("node scripts/test-name-shard.mjs test/matlab.test.ts"));
  assert.match(step, /SB_QUARANTINE: \$\{\{ needs\.changes\.outputs\.long == 'true' && 'off' \|\| 'on' \}\}/, "ci.yml: the case shards' step sets SB_QUARANTINE");
  n++;
}
// ---- the two roles of the list in a pull request's or merge group's run (Codex round 3 on #14357): its skips use the
// base commit's list, but `check` validates the change's own (working tree's) list, so a protected or duplicate entry
// fails the change before it merges; and a malformed base list skips nothing and fails nothing, so a fix can land
{
  const dir = mkdtempSync(join(tmpdir(), "sb-quarantine-base-"));
  try {
    mkdirSync(join(dir, "scripts")); mkdirSync(join(dir, "test"));
    writeFileSync(join(dir, "scripts", "quarantine.mjs"), readFileSync(script));
    writeFileSync(join(dir, "scripts", "check-no-server-imports.mjs"), readFileSync(fileURLToPath(new URL("./check-no-server-imports.mjs", import.meta.url))));
    const q = join(dir, "test", "quarantine.json");
    const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, encoding: "utf8" }).trim();
    const valid = [{ ...node }];
    const base = (list) => { writeFileSync(q, typeof list === "string" ? list : JSON.stringify(list)); git("add", "-A"); git("commit", "-q", "-m", "base", "--allow-empty"); return git("rev-parse", "HEAD"); };
    git("init", "-q");
    const ev = join(dir, "event.json");
    const check = (sha, tree) => {
      writeFileSync(ev, JSON.stringify({ pull_request: { base: { sha } } }));
      writeFileSync(q, typeof tree === "string" ? tree : JSON.stringify(tree));
      const env = { ...process.env, GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: ev };
      delete env.SB_QUARANTINE_LIST;
      return spawnSync(process.execPath, [join(dir, "scripts", "quarantine.mjs"), "check"], { cwd: dir, encoding: "utf8", env });
    };
    const skips = (sha, tree) => {
      writeFileSync(ev, JSON.stringify({ pull_request: { base: { sha } } }));
      writeFileSync(q, typeof tree === "string" ? tree : JSON.stringify(tree));
      const env = { ...process.env, GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: ev, SB_QUARANTINE: "on" };
      delete env.SB_QUARANTINE_LIST;
      return spawnSync(process.execPath, ["--input-type=module", "-e", `import { read } from ${JSON.stringify(join(dir, "scripts", "quarantine.mjs"))}; console.log(JSON.stringify(read().map((e) => e.name)));`], { cwd: dir, encoding: "utf8", env });
    };
    const good = base(valid);
    const prot = check(good, [...valid, { suite: "web", name: "web/test-app-sri.mjs", issue: 7, since: "2026-12-02", expires: "2026-12-09", evidence: [1] }]);
    assert.ok(prot.status === 1 && /guards security/.test(prot.stderr), `the change's own list with a protected suite fails its check, though its base is valid (${prot.status}: ${prot.stderr})`);
    const dup = check(good, [...valid, { ...node }]);
    assert.ok(dup.status === 1 && /listed twice/.test(dup.stderr), `the change's own list with a duplicate fails its check (${dup.status}: ${dup.stderr})`);
    const bad = base([...valid, { suite: "web", name: "web/test-app-sri.mjs", issue: 7, since: "2026-12-02", expires: "2026-12-09", evidence: [1] }]);
    const fix = check(bad, valid);
    assert.equal(fix.status, 0, `a change fixing a malformed base list passes its check (${fix.stderr})`);
    const s1 = skips(bad, valid);
    assert.ok(s1.status === 0 && s1.stdout.trim() === "[]" && /malformed[\s\S]*nothing is skipped/.test(s1.stderr), `a malformed base list: nothing skipped, no failure (${s1.status}: ${s1.stdout} ${s1.stderr})`);
    const s2 = skips(good, []);
    assert.ok(s2.status === 0 && s2.stdout.trim() === JSON.stringify([node.name]), `the skips still come from the base's list, not the change's (${s2.stdout})`);
    n += 5;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
// ---- engine-rust's last step names nextest's failing tests from this job's own JUnit report only: the main step removes
// any earlier report and marks its start in RUNNER_TEMP (a job's own), and the reader prints nothing of a report without
// that mark, as when the job failed before its test run on a reused checkout (#15103's Codex review)
{
  const ci = JSON.parse(execFileSync("bun", ["-e", "console.log(JSON.stringify(Bun.YAML.parse(await Bun.file(process.argv[1]).text())))", join(root, ".github/workflows/ci.yml")], { encoding: "utf8" }));
  const steps = ci.jobs["engine-rust"].steps;
  const main = steps.find((st) => /nextest run/.test(st.run ?? ""));
  const reader = steps[steps.length - 1];
  assert.equal(reader.name, "nextest's failing tests, again", "the reader is the job's last step");
  const lines = main.run.split("\n").map((l) => l.trim());
  const rm = lines.indexOf("rm -f target/nextest/default/junit.xml"), mark = lines.indexOf(': > "$RUNNER_TEMP/nextest-started"');
  const runs = lines.findIndex((l) => /nextest run/.test(l));
  assert.ok(rm >= 0 && mark > rm && runs > mark, "the old report removed, then the mark, then the test run");
  const junit = (cases) => `<?xml version="1.0" encoding="UTF-8"?><testsuites tests="${cases.length}">${cases.map(([n, k]) => `<testcase classname="sagebrush-x" name="${n}">${k ? `<${k} type="t" message="m"/>` : ""}</testcase>`).join("")}</testsuites>`;
  const run = (setup) => {
    const dir = mkdtempSync(join(tmpdir(), "nextest-report-")), temp = join(dir, "temp"), eng = join(dir, "engine");
    mkdirSync(temp); mkdirSync(join(eng, "target/nextest/default"), { recursive: true });
    setup({ temp, report: join(eng, "target/nextest/default/junit.xml") });
    const r = spawnSync("bash", ["-e", "-c", reader.run], { cwd: eng, env: { ...process.env, RUNNER_TEMP: temp }, encoding: "utf8" });
    rmSync(dir, { recursive: true, force: true });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  // (a reused checkout's report from an earlier run, and this job failed before its test run: none of it named)
  const stale = run(({ report }) => writeFileSync(report, junit([["old::a", "failure"], ["old::b", "error"]])));
  assert.match(stale, /didn't start in this job/);
  assert.doesNotMatch(stale, /old::/);
  // (this job's own run: its failures and errors named, passes not)
  const own = run(({ temp, report }) => { writeFileSync(join(temp, "nextest-started"), ""); writeFileSync(report, junit([["new::ok"], ["new::bad", "failure"], ["new::sig", "error"]])); });
  assert.match(own, /3 tests, 2 failed/);
  assert.match(own, /FAILURE sagebrush-x new::bad \(t m\)/);
  assert.match(own, /ERROR sagebrush-x new::sig \(t m\)/);
  assert.doesNotMatch(own, /new::ok/);
  // (started, but no report: a note, never a failure)
  assert.match(run(({ temp }) => writeFileSync(join(temp, "nextest-started"), "")), /no JUnit report/);
  n += 7;
}
console.log(`quarantine: ${n} checks pass`);
