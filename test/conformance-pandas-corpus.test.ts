import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { node, root } from "./conformance-numeric-run";

// The pandas corpus's ratchet and its harness's own tests, apart from SciPy's (test/conformance-numeric.test.ts): together
// they were one file of 27 min on CI's slowest runners, and a file is the least a shard can take.
const packages = join(root, "scripts/optional-packages.mjs");

test("pandas corpus expected-pass ratchet", t => {
  const dir = mkdtempSync(join(tmpdir(), "pandas-conformance-"));
  try {
    const id = node([packages, "build", "--out", dir, "pandas"]);
    const set = join(dir, "pkgset", `${id}.json`);
    t.diagnostic(node([packages, "test", "--pkgset", set, "--cli", join(root, "dist/src/cli.js"), "pandas"]).split("\n").at(-1)!);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (bounded twice: node:test's timeout cannot interrupt a synchronous spawnSync, so the harness's run has its own)
test("a pandas program past its timeout fails by name, even one ignoring SIGTERM, and the others still run", { timeout: 60_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "pandas-timeout-"));
  try {
    // (a stand-in CLI: prints each program's .out, except that it hangs on one, ignoring SIGTERM)
    const cli = join(dir, "cli.js");
    writeFileSync(cli, `const name = process.argv.at(-1);
if (name === "test_budget_map.py") { process.on("SIGTERM", () => {}); setTimeout(() => {}, 60000); }
else process.stdout.write(require("fs").readFileSync(name.replace(/\\.py$/, ".out"), "utf8"));
`);
    const run = spawnSync(process.execPath, [packages, "test", "--pkgset", join(dir, "unused.json"), "--cli", cli, "--timeout", "2", "pandas"],
      { cwd: root, encoding: "utf8", timeout: 45_000, killSignal: "SIGKILL" });
    assert.ifError(run.error);
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.match(run.stdout, /^test_budget_map\.py: TIMEOUT \(killed after 2 s\)$/m);
    assert.match(run.stderr, /^\d+\/\d+ programs pass\nPass -> fail: test_budget_map\.py$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (the harness on a copy of the repository's pandas corpus, so that --write-expected writes the copy's expected-pass.json;
// a stand-in CLI prints each program's .out, except that it hangs on test_budget_map.py when hang is set)
function pandasUpdate(args: string[], hang: boolean, edit?: (pins: string[]) => string[]) {
  const dir = mkdtempSync(join(tmpdir(), "pandas-update-"));
  for (const f of ["scripts/optional-packages.mjs", "scripts/numeric-corpus.mjs", "optional/pandas"]) {
    cpSync(join(root, f), join(dir, f), { recursive: true });
  }
  const file = join(dir, "optional/pandas/tests/expected-pass.json");
  if (edit) writeFileSync(file, JSON.stringify(edit(JSON.parse(readFileSync(file, "utf8"))), null, 2) + "\n");
  const before = readFileSync(file, "utf8");
  const cli = join(dir, "cli.js");
  writeFileSync(cli, `const name = process.argv.at(-1);
if (${hang} && name === "test_budget_map.py") setTimeout(() => {}, 60000);
else process.stdout.write(require("fs").readFileSync(name.replace(/\\.py$/, ".out"), "utf8"));
`);
  try {
    const run = spawnSync(process.execPath, [join(dir, "scripts/optional-packages.mjs"), "test", "--pkgset", join(dir, "unused.json"), "--cli", cli, ...args],
      { cwd: dir, encoding: "utf8", timeout: 45_000, killSignal: "SIGKILL" });
    assert.ifError(run.error);
    return { run, before, after: JSON.parse(readFileSync(file, "utf8")) as string[] };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("--write-expected pandas refuses to drop a pin for a timeout, keeps it, and --allow-drop drops it", { timeout: 120_000 }, () => {
  const refused = pandasUpdate(["--write-expected", "pandas", "--timeout", "2"], true);
  assert.equal(refused.run.status, 1, refused.run.stdout + refused.run.stderr);
  assert.match(refused.run.stdout, /^test_budget_map\.py: TIMEOUT \(killed after 2 s\)$/m);
  assert.match(refused.run.stderr, /^Pass -> fail \(pin kept\): test_budget_map\.py\nNothing was written\./m);
  assert.equal(JSON.stringify(refused.after, null, 2) + "\n", refused.before);
  assert.ok(refused.after.includes("test_budget_map.py"));
  const dropped = pandasUpdate(["--timeout", "2", "--allow-drop", "--write-expected", "pandas"], true);
  assert.equal(dropped.run.status, 0, dropped.run.stdout + dropped.run.stderr);
  assert.match(dropped.run.stdout, /^pandas: \d+\/\d+ programs pass; dropped: test_budget_map\.py$/m);
  assert.deepEqual(dropped.after, JSON.parse(dropped.before).filter((name: string) => name !== "test_budget_map.py"));
});

test("--write-expected pandas takes --timeout in any order and adds the gains", { timeout: 60_000 }, () => {
  const { run, before, after } = pandasUpdate(["--write-expected", "pandas", "--timeout", "30"], false,
    pins => pins.filter(name => name !== "test_arith.py"));
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.ok(!JSON.parse(before).includes("test_arith.py"));
  assert.deepEqual(after, [...JSON.parse(before), "test_arith.py"].sort());
});
