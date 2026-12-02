import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expectedPass, node, numeric, numpyParts, partOf, root } from "./conformance-numeric-run";

const packages = join(root, "scripts/optional-packages.mjs");

// (NumPy's ratchet runs in parts, test/conformance-numpy-{1,2}.test.ts)
test("scipy corpus expected-pass ratchet", t => {
  t.diagnostic(node([numeric, "scipy"]).split("\n").at(-1)!);
});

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

test("a part of the numeric ratchet checks its own programs: their regressions, gains and missing entries", () => {
  const dir = mkdtempSync(join(tmpdir(), "expected-pass-part-"));
  try {
    const file = join(dir, "expected-pass.json");
    const update = "the update command";
    writeFileSync(file, JSON.stringify(["test_a_pass.py", "test_a_removed.py", "test_b_pass.py", "test_b_removed.py"]));
    const inA = (name: string) => name.startsWith("test_a_");
    // (part a's rows: the other part's entries are neither missing nor regressions here)
    assert.equal(expectedPass(file, { "test_a_pass.py": true, "test_a_removed.py": true }, update, false, inA), "2/2 programs pass");
    assert.throws(() => expectedPass(file, { "test_a_pass.py": false, "test_a_new.py": true }, update, false, inA), {
      message: "1/2 programs pass\nMissing expected-pass programs: test_a_removed.py\nPass -> fail: test_a_pass.py\n" +
        "Fail -> pass: test_a_new.py\nAfter reviewing the gains, update the expected-pass list with the update command",
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("NumPy's ratchet parts cover every program once, each part has a test file, and none is empty", () => {
  const programs = readdirSync(join(root, "numpy-tests")).filter(name => /^test_.*\.py$/.test(name));
  const sizes = Array.from({ length: numpyParts }, (_, i) => programs.filter(name => partOf(name, numpyParts) === i + 1).length);
  assert.equal(sizes.reduce((a, b) => a + b, 0), programs.length);
  assert.ok(sizes.every(size => size > 0), String(sizes));
  for (let k = 1; k <= numpyParts + 1; k++) {
    assert.equal(existsSync(join(__dirname, `conformance-numpy-${k}.test.js`)), k <= numpyParts, `conformance-numpy-${k}.test.js`);
  }
  // (stable: a program's part depends on its name alone)
  assert.deepEqual([partOf("test_arith.py", 2), partOf("test_printoptions_limits.py", 2), partOf("test_zlib_stream.py", 2)], [2, 1, 2]);
});
