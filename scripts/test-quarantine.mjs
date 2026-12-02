// ci: checks.3 order=148
// The flake quarantine's list and wiring (scripts/quarantine.mjs, test/quarantine.json): a malformed entry is refused,
// one entry each way; the node arguments skip exactly the named test, a name with regex characters included, and its
// nested form, and nothing else; the nextest filter is exact; the long tier (SB_QUARANTINE=off) skips nothing; and every
// CI step that runs the node or rust suites reads the list, skips its tests, and turns it off in the long tier.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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

// ---- node: the arguments skip exactly the named test, alone and nested, and its look-alikes run
{
  const dir = mkdtempSync(join(tmpdir(), "sb-quarantine-"));
  try {
    const file = join(dir, "q.test.mjs");
    writeFileSync(file, `import test from "node:test";
test(${JSON.stringify(node.name)}, () => { throw new Error("the flake"); });
test(${JSON.stringify(node.name + " more")}, () => {});
test("x" + ${JSON.stringify(node.name)}, () => {});
test("outer", async (t) => { await t.test("inner flake", () => { throw new Error("nested"); }); await t.test("inner fine", () => {}); });
`);
    const run = (args) => {
      const r = spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...args, file], { encoding: "utf8" });
      return { status: r.status, ok: [...r.stdout.matchAll(/^\s*ok \d+ - (.*)$/gm)].map((m) => m[1]).sort() };
    };
    const off = run([]);
    assert.notEqual(off.status, 0, "unquarantined, the flake fails the run");
    const on = run(nodeArgs([node, { ...node, name: "inner flake" }]));
    assert.equal(on.status, 0, "quarantined, it passes");
    assert.deepEqual(on.ok, [`${node.name} more`, "inner fine", "outer", `x${node.name}`].sort(), "only the named tests are skipped");
    const full = run(nodeArgs([node, { ...node, name: "outer inner flake" }]));
    assert.equal(full.status, 0, "a nested test by its full name");
    n += 4;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
assert.deepEqual(nodeArgs([rust]), []);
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
    assert.deepEqual(cli("node").stdout.split("\0"), [...nodeArgs([node]), ""]);
    assert.match(cli("node").stderr, /skipped here \(it runs nightly\): "ratchet \(a\) \[b\] \$x" \(#3600, until 2026-12-09\)/);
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
    n += 9;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---- the workflow: every step running the node or rust suites reads the list (a failure stops the step: its own line,
// never in an && list or a process substitution), passes the skips, and turns them off in the long tier
{
  const ci = JSON.parse(execFileSync("bun", ["-e", "console.log(JSON.stringify(Bun.YAML.parse(await Bun.file(process.argv[1]).text())))", join(root, ".github/workflows/ci.yml")], { encoding: "utf8" }));
  const LONG_OFF = "${{ needs.changes.outputs.long == 'true' && 'off' || 'on' }}";
  const wired = { "node-tests": "node", sprig: "node", "engine-wasm": "node", "engine-node": "node", "engine-rust": "nextest" };
  for (const [job, cmd] of Object.entries(wired)) {
    const steps = ci.jobs[job].steps.filter((s) => /(^|\s)node --test\s|nextest run/.test(s.run ?? ""));
    assert.equal(steps.length, 1, `${job}: one step runs the suites`);
    const [st] = steps, lines = st.run.split("\n").map((l) => l.trim());
    assert.equal(st.env?.SB_QUARANTINE, LONG_OFF, `${job}: off in the long tier`);
    const load = lines.indexOf(`node ${job === "engine-rust" ? "../" : ""}scripts/quarantine.mjs ${cmd} > "$RUNNER_TEMP/quarantine"`);
    const map = lines.indexOf(`mapfile -d '' skip < "$RUNNER_TEMP/quarantine"`);
    const runs = lines.findIndex((l) => /(^|\s)node --test\s|nextest run/.test(l));
    assert.ok(load >= 0 && map === load + 1 && runs > map, `${job}: the list read on its own line, before the suites`);
    assert.match(lines[runs], /"\$\{skip\[@\]\}"/, `${job}: the skips passed`);
    n += 5;
  }
  // (every multi-file node --test step in ci.yml is one of these: a new one reads the list too)
  for (const [job, j] of Object.entries(ci.jobs)) {
    for (const st of j.steps ?? []) {
      if (/(^|\s)node --test\s[^\n]*"\$\{files\[@\]\}"/.test(st.run ?? "")) assert.ok(job in wired, `${job}: runs node suites without the quarantine`);
    }
  }
  n++;
}
console.log(`quarantine: ${n} checks pass`);
