import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(__dirname, "../..");
const numeric = join(root, "scripts/numeric-corpus.mjs");
const packages = join(root, "scripts/optional-packages.mjs");
const { expectedPass } = require(numeric);

function node(args: string[]): string {
  const run = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8" });
  assert.ifError(run.error);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  return run.stdout.trim();
}

for (const name of ["numpy", "scipy"]) {
  test(`${name} corpus expected-pass ratchet`, t => {
    t.diagnostic(node([numeric, name]).split("\n").at(-1)!);
  });
}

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

test("a pandas program past its timeout fails by name, and the others still run", () => {
  const dir = mkdtempSync(join(tmpdir(), "pandas-timeout-"));
  try {
    // (a stand-in CLI: prints each program's .out, except that it hangs on one)
    const cli = join(dir, "cli.js");
    writeFileSync(cli, `const name = process.argv.at(-1);
if (name === "test_budget_map.py") setTimeout(() => {}, 600000);
else process.stdout.write(require("fs").readFileSync(name.replace(/\\.py$/, ".out"), "utf8"));
`);
    const run = spawnSync(process.execPath, [packages, "test", "--pkgset", join(dir, "unused.json"), "--cli", cli, "--timeout", "5", "pandas"],
      { cwd: root, encoding: "utf8" });
    assert.ifError(run.error);
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.match(run.stdout, /^test_budget_map\.py: TIMEOUT \(killed after 5 s\)$/m);
    assert.match(run.stderr, /^\d+\/\d+ programs pass\nPass -> fail: test_budget_map\.py$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the numeric ratchet reports gains, regressions and missing programs by name", () => {
  const dir = mkdtempSync(join(tmpdir(), "expected-pass-"));
  try {
    const file = join(dir, "expected-pass.json");
    const base = { "test_was_pass.py": true, "test_was_fail.py": false, "test_removed.py": true };
    const update = "the update command";
    assert.equal(expectedPass(file, base, update, true), "2/3 programs pass");
    assert.equal(expectedPass(file, base, update, false), "2/3 programs pass");
    assert.throws(() => expectedPass(file, { "test_was_pass.py": false, "test_was_fail.py": true }, update, false), {
      message: "1/2 programs pass\nMissing expected-pass programs: test_removed.py\nPass -> fail: test_was_pass.py\n" +
        "Fail -> pass: test_was_fail.py\nAfter reviewing the gains, update the expected-pass list with the update command",
    });
    assert.equal(expectedPass(file, base, update, false), "2/3 programs pass");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
