// ci: checks.3 order=148
// The flake quarantine's list and wiring (scripts/quarantine.mjs, test/quarantine.json): a malformed entry is refused,
// one entry each way; the node arguments skip exactly the named test, a name with regex characters included, and its
// nested form, and nothing else; the nextest filter is exact; the long tier (SB_QUARANTINE=off) skips nothing; and every
// CI step that runs the node or rust suites reads the list, skips its tests, and turns it off in the long tier.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { LIST, UNWIRED, WEIGHTS, expired, nextestArgs, plan, problems, read, shardFiles } from "./quarantine.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const script = fileURLToPath(new URL("./quarantine.mjs", import.meta.url));
let n = 0;

const node = { suite: "node", name: "ratchet (a) [b] $x", file: "dist/test/conformance-numeric.test.js", issue: 3600, since: "2026-12-02", expires: "2026-12-09", evidence: [46805063318, 46854173059] };
const rust = { suite: "rust", name: "nmod::tests::fast_alloc", binary: "sagebrush-nmod", issue: 3601, since: "2026-12-02", expires: "2026-12-04", evidence: [46805063318] };

// ---- the list's form
assert.deepEqual(problems([node, rust, { ...rust, binary: undefined, name: "a::b" }].map((e) => JSON.parse(JSON.stringify(e)))), []);
assert.deepEqual(problems([]), []);
assert.ok(Array.isArray(read(LIST)), "the checked-in list is well formed");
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
  [{ ...node, file: "dist/test/magma.test.js" }, /also run by scripts\/test-name-shard\.mjs/],
  [{ ...node, file: "dist/test/matlab.test.js" }, /also run by scripts\/test-name-shard\.mjs/],
  [{ ...node, file: "dist/test/local-gateway.test.js" }, /also run by scripts\/native-ci\.sh/],
  [{ ...node, file: "dist/test/notebook-run.test.js" }, /also run by \.github\/workflows\/delegate-confine\.yml/],
  [{ ...node, evidence: ["46805063318"] }, /evidence must list/],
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
n += 4;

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
  assert.ok(names.length > 100 && names.every((x) => /^(dist\/test|target)\/[a-z0-9_.-]+\.test\.js$/.test(x)), "weights: test files' paths");
  assert.ok(Object.values(recorded).every((v) => Number.isFinite(v) && v >= 0), "weights: seconds");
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
  n += 36;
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
    const wrap = (files, { shard, env = {} } = {}) => {
      const r = spawnSync(process.execPath, [script, "run", ...(shard ? ["--shard", shard] : []), "--", process.execPath, "--test", "--test-reporter=tap", "--files", ...files.map(at)],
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
    // (a run killed by a signal, which has no exit status, fails the wrapper)
    if (process.platform !== "win32") assert.equal(wrapRun(["--", process.execPath, "--eval=process.kill(process.pid, 'SIGKILL')", "--files", "dist/test/x.test.js"]).status, 1, "a signal-killed run");
    // (and a run that exits 2, not 1, fails it too)
    assert.equal(wrapRun(["--", process.execPath, "--eval=process.exit(2)", "--files", "dist/test/x.test.js"]).status, 1);
    n += 5;
    assert.deepEqual(cli("nextest").stdout.split("\0"), [...nextestArgs([rust]), ""]);
    assert.equal(cli("nextest", { SB_QUARANTINE: "off" }).stdout, "");
    // (an entry that expired in the past: reported, and the list still passes)
    writeFileSync(list, JSON.stringify([node, { ...rust, since: "2026-11-20", expires: "2026-11-25" }]));
    const checked = cli("check");
    assert.equal(checked.status, 0);
    assert.match(checked.stdout, /::warning::quarantine expired: rust "nmod::tests::fast_alloc" \(#3601, expired 2026-11-25\)/);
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
console.log(`quarantine: ${n} checks pass`);
