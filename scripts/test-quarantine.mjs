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
import { LIST, expired, nextestArgs, nodeArgs, problems, read } from "./quarantine.mjs";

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
  [{ ...node, suite: "web", file: undefined }, /suite must be node or rust/],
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
  [{ ...node, evidence: ["46805063318"] }, /evidence must list/],
];
for (const [e, want] of bad) {
  const got = problems([JSON.parse(JSON.stringify(e))]);
  assert.equal(got.length, 1, `${want}: ${got.join("; ")}`);
  assert.match(got[0], want);
  n++;
}
assert.match(problems([node, { ...node }]).join(), /listed twice/);
assert.match(problems({}).join(), /not an array/);
assert.deepEqual(expired([node, rust], "2026-12-05").map((e) => e.name), [rust.name], "past its expiry: the day after");
assert.deepEqual(expired([node, rust], "2026-12-04"), [], "on its expiry day: not yet");
n += 4;

// ---- node: the arguments skip exactly the named test, alone and nested, and its look-alikes run; only in a run of the
// entry's own file; and a run where another file names the test too is refused, never a silent skip there
{
  const dir = mkdtempSync(join(tmpdir(), "sb-quarantine-"));
  try {
    const file = join(dir, "q.test.mjs"), other = join(dir, "other.test.mjs"), same = join(dir, "same.test.mjs");
    writeFileSync(file, `import test from "node:test";
test(${JSON.stringify(node.name)}, () => { throw new Error("the flake"); });
test(${JSON.stringify(node.name + " more")}, () => {});
test("x" + ${JSON.stringify(node.name)}, () => {});
test("outer", async (t) => { await t.test("inner flake", () => { throw new Error("nested"); }); await t.test("inner fine", () => {}); });
`);
    writeFileSync(other, `import test from "node:test";\ntest("other", () => {});\n`);
    // (another file with a test of the same name, its name written with JSON escapes)
    writeFileSync(same, `import test from "node:test";\ntest("${JSON.stringify(node.name).slice(1, -1)}", () => {});\n`);
    const at = (e) => ({ ...e, file });
    const run = (args, files = [file]) => {
      const r = spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...args, ...files], { encoding: "utf8" });
      return { status: r.status, ok: [...r.stdout.matchAll(/^\s*ok \d+ - (.*)$/gm)].map((m) => m[1]).filter((t) => !/# SKIP/.test(t)).sort() };
    };
    const off = run([]);
    assert.notEqual(off.status, 0, "unquarantined, the flake fails the run");
    const on = run(nodeArgs([at(node), at({ ...node, name: "inner flake" })], [file]));
    assert.equal(on.status, 0, "quarantined, it passes");
    assert.deepEqual(on.ok, [`${node.name} more`, "inner fine", "outer", `x${node.name}`].sort(), "only the named tests are skipped");
    const full = run(nodeArgs([at(node), at({ ...node, name: "outer inner flake" })], [file]));
    assert.equal(full.status, 0, "a nested test by its full name");
    n += 4;
    // (a run without the entry's file: no skip; with it and an unrelated file: the skip, both files run)
    assert.deepEqual(nodeArgs([at(node)], [other]), [], "not in the run: no skip");
    const both = run(nodeArgs([at(node), at({ ...node, name: "outer inner flake" })], [file, other]), [file, other]);
    assert.equal(both.status, 0);
    assert.ok(both.ok.includes("other"), "the other file's tests run");
    // (paths compared as the run names them, a ./ or a backslash aside)
    assert.equal(nodeArgs([{ ...node, file: "dist/test/a.test.js" }], ["./dist/test/a.test.js", "dist\\test\\b.test.js"], { read: () => "" }).length, 1);
    // (another run file with the same name: refused, naming both files)
    assert.throws(() => nodeArgs([at(node)], [file, same]), (err) => err.message.includes(`is also in ${same}`) && err.message.includes("full nested name"));
    // (a name with a quote, written JSON-escaped in the other file's source: still found)
    const quoted = { ...node, name: 'say "hi"', file: "dist/test/a.test.js" };
    const sources = { "dist/test/a.test.js": "", "dist/test/b.test.js": 'test("say \\"hi\\"", () => {});' };
    assert.throws(() => nodeArgs([quoted], Object.keys(sources), { read: (f) => sources[f] }), /is also in dist\/test\/b\.test\.js/);
    n++;
    // (the name only in the entry's own file, nested or not: fine)
    assert.equal(nodeArgs([at({ ...node, name: "outer inner flake" })], [file, other, same]).length, 1, "a full nested name no other file holds");
    n += 6;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
assert.deepEqual(nodeArgs([rust], ["dist/test/a.test.js"]), []);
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
    // (the run's files: the entry's and one other, which doesn't name the test)
    const runFiles = [node.file, "dist/test/unrelated.test.js"];
    mkdirSync(join(dir, "dist/test"), { recursive: true });
    writeFileSync(join(dir, node.file), "");
    writeFileSync(join(dir, runFiles[1]), `test("unrelated", () => {});`);
    const cli = (cmd, env = {}, files = cmd === "node" ? runFiles : []) => spawnSync(process.execPath, [script, cmd, ...files], { cwd: dir, encoding: "utf8", env: { ...process.env, SB_QUARANTINE: "on", SB_QUARANTINE_LIST: list, ...env } });
    assert.deepEqual(cli("node").stdout.split("\0"), [`--test-skip-pattern=^${node.name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`, ""]);
    assert.match(cli("node").stderr, /skipped here \(it runs nightly\): "ratchet \(a\) \[b\] \$x" \(#3600, until 2026-12-09\)/);
    assert.equal(cli("node", {}, [runFiles[1]]).stdout, "", "a run without the entry's file");
    // (a collision fails the step, naming it)
    writeFileSync(join(dir, runFiles[1]), `test(${JSON.stringify(node.name)}, () => {});`);
    const clash = cli("node");
    assert.equal(clash.status, 1);
    assert.equal(clash.stdout, "");
    assert.match(clash.stderr, /::error::a quarantined name would skip tests in other files too/);
    writeFileSync(join(dir, runFiles[1]), "");
    assert.deepEqual(cli("nextest").stdout.split("\0"), [...nextestArgs([rust]), ""]);
    assert.equal(cli("node", { SB_QUARANTINE: "off" }).stdout, "");
    assert.equal(cli("nextest", { SB_QUARANTINE: "off" }).stdout, "");
    // (an entry that expired in the past: reported, and the list still passes)
    writeFileSync(list, JSON.stringify([node, { ...rust, since: "2026-11-20", expires: "2026-11-25" }]));
    const checked = cli("check");
    assert.equal(checked.status, 0);
    assert.match(checked.stdout, /::warning::quarantine expired: rust "nmod::tests::fast_alloc" \(#3601, expired 2026-11-25\)/);
    writeFileSync(list, JSON.stringify([{ ...node, issue: 0 }]));
    for (const cmd of ["node", "nextest", "check"]) {
      const r = cli(cmd);
      assert.equal(r.status, 1, cmd);
      assert.equal(r.stdout, "", cmd);
      assert.match(r.stderr, /::error::the flake quarantine list is malformed/);
    }
    n += 13;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---- the workflow: every step that runs node --test or nextest reads the list (a failure stops the step: its own line,
// never in an && list or a process substitution) for exactly the files it runs, passes the skips, and turns them off in
// the long tier
{
  const ci = JSON.parse(execFileSync("bun", ["-e", "console.log(JSON.stringify(Bun.YAML.parse(await Bun.file(process.argv[1]).text())))", join(root, ".github/workflows/ci.yml")], { encoding: "utf8" }));
  const LONG_OFF = "${{ needs.changes.outputs.long == 'true' && 'off' || 'on' }}";
  const RUNS = /(^|\s)node --test\s|nextest run/;
  const steps = Object.entries(ci.jobs).flatMap(([job, j]) => (j.steps ?? []).filter((s) => RUNS.test(s.run ?? "")).map((st) => [job, st]));
  // (the jobs that run them today; a new one is checked the same way)
  for (const job of ["node-tests", "sprig", "checks", "windows-smoke", "engine-wasm", "engine-node", "engine-rust"]) assert.ok(steps.some(([j]) => j === job), job);
  for (const [job, st] of steps) {
    const lines = st.run.split("\n").map((l) => l.trim());
    const nextest = /nextest run/.test(st.run);
    assert.equal(st.env?.SB_QUARANTINE, LONG_OFF, `${job}: off in the long tier`);
    const load = lines.indexOf(nextest ? `node ../scripts/quarantine.mjs nextest > "$RUNNER_TEMP/quarantine"` : `node scripts/quarantine.mjs node "\${files[@]}" > "$RUNNER_TEMP/quarantine"`);
    const map = lines.indexOf(`mapfile -d '' skip < "$RUNNER_TEMP/quarantine"`);
    const runs = lines.map((l, i) => (RUNS.test(l) ? i : -1)).filter((i) => i >= 0);
    assert.equal(runs.length, 1, `${job}: one suite command in the step`);
    assert.ok(load >= 0 && map === load + 1 && runs[0] > map, `${job}: the list read on its own line, before the suites`);
    assert.match(lines[runs[0]], /"\$\{skip\[@\]\}"/, `${job}: the skips passed`);
    // (node: the very files the list was read for, and no others named on the command)
    if (!nextest) assert.match(lines[runs[0]], /"\$\{skip\[@\]\}" "\$\{files\[@\]\}"$/, `${job}: runs exactly the files read for`);
    if (!nextest) assert.ok(!lines.slice(load + 1).some((l) => /^files=|mapfile -d '' files/.test(l)), `${job}: the files aren't changed after the list is read`);
    // (and set before it: an empty files would read the list for nothing and run node --test's own discovery)
    if (!nextest) assert.ok(lines.slice(0, load).some((l) => /^files=\(\S|^mapfile -d '' files < /.test(l)), `${job}: the files are set before the list is read`);
    n += 7;
  }
}
console.log(`quarantine: ${n} checks pass`);
