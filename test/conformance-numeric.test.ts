import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addGains, expectedPass, gainsFile, node, numeric, numpyParts, partOf, root } from "./conformance-numeric-run";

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

test("--write-expected refuses to drop a pinned program that now fails or is missing, and --allow-drop drops it", () => {
  const dir = mkdtempSync(join(tmpdir(), "expected-pass-write-"));
  try {
    const file = join(dir, "expected-pass.json");
    const update = "the update command";
    const pins = JSON.stringify(["test_kept.py", "test_regressed.py", "test_removed.py"], null, 2) + "\n";
    writeFileSync(file, pins);
    const rows = { "test_kept.py": true, "test_regressed.py": false, "test_gained.py": true };
    assert.throws(() => expectedPass(file, rows, update, true), {
      message: "2/3 programs pass\nPass -> fail (pin kept): test_regressed.py\n" +
        "Missing expected-pass programs (pin kept): test_removed.py\n" +
        "Nothing was written. After reviewing them, rerun with --allow-drop to drop these pins",
    });
    assert.equal(readFileSync(file, "utf8"), pins);
    assert.equal(expectedPass(file, rows, update, true, undefined, true), "2/3 programs pass; dropped: test_regressed.py, test_removed.py");
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), ["test_gained.py", "test_kept.py"]);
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
    // (a row of the other part's program, one the harness ran anyway, is neither counted nor a gain)
    assert.equal(expectedPass(file, { "test_a_pass.py": true, "test_a_removed.py": true, "test_b_new.py": true }, update, false, inA),
      "2/2 programs pass");
    assert.throws(() => expectedPass(file, { "test_a_pass.py": false, "test_a_new.py": true }, update, false, inA), {
      message: "1/2 programs pass\nMissing expected-pass programs: test_a_removed.py\nPass -> fail: test_a_pass.py\n" +
        "Fail -> pass: test_a_new.py\nAfter reviewing the gains, update the expected-pass list with the update command",
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (scipy part 2/2 on a copy of the harness with two programs: test_quad.py, part 2, and test_retest_quad.py, part 1,
// whose name contains the other's; a stand-in oracle passes the version check and a stand-in CLI runs each program
// under python3, so both pass. The part runs and reports test_quad.py only, not the other as a gain)
test("a part of the numeric ratchet runs and checks only its own programs, even one named inside another's", { timeout: 60_000 }, () => {
  assert.deepEqual([partOf("test_quad.py", 2), partOf("test_retest_quad.py", 2)], [2, 1]);
  const dir = mkdtempSync(join(tmpdir(), "numeric-part-"));
  try {
    for (const f of ["scripts/numeric-corpus.mjs", "scipy-tests/run.py"]) cpSync(join(root, f), join(dir, f));
    for (const f of ["test_quad.py", "test_retest_quad.py"]) writeFileSync(join(dir, "scipy-tests", f), `print(${JSON.stringify(f)})\n`);
    writeFileSync(join(dir, "scipy-tests/expected-pass.json"), JSON.stringify(["test_quad.py", "test_retest_quad.py"]));
    const cli = join(dir, "dist/src/cli.js");
    mkdirSync(join(dir, "dist/src"), { recursive: true });
    writeFileSync(cli, `const r = require("child_process").spawnSync("python3", [process.argv.at(-1)], { stdio: "inherit" });
process.exit(r.status ?? 1);
`);
    const oracle = join(dir, "python-oracle");
    writeFileSync(oracle, `#!/bin/sh\n[ "$1" = -c ] && exit 0\nexec python3 "$@"\n`, { mode: 0o755 });
    const run = spawnSync(process.execPath, [join(dir, "scripts/numeric-corpus.mjs"), "scipy", "--part", "2/2"],
      { cwd: dir, encoding: "utf8", timeout: 45_000, killSignal: "SIGKILL", env: { ...process.env, PYTHON_ORACLE: oracle } });
    assert.ifError(run.error);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /^scipy part 2\/2: 1\/1 programs pass$/m);
    assert.doesNotMatch(run.stdout, /test_retest_quad/);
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

// NUMERIC_CORPUS_GAINS=report (train runs of merged trees): a gain is reported and recorded, never failed; a regression or
// a missing program fails as ever, and gains still fail without the variable
test("report mode: a gain passes and is recorded; regressions and missing programs still fail", () => {
  const dir = mkdtempSync(join(tmpdir(), "expected-pass-gains-"));
  try {
    const file = join(dir, "expected-pass.json"), gains = join(dir, "gains", "scipy.json");
    const update = "the update command";
    writeFileSync(file, JSON.stringify(["test_kept.py", "test_removed.py", "test_was_pass.py"]));
    const ok = { "test_kept.py": true, "test_removed.py": true, "test_was_pass.py": true, "test_new.py": true, "test_off.py": false };
    assert.equal(expectedPass(file, ok, update, false, undefined, false, gains),
      "4/5 programs pass\nUnlisted pass (not failing): test_new.py");
    assert.deepEqual(JSON.parse(readFileSync(gains, "utf8")), ["test_new.py"]);
    // (the same rows without report mode: the gain fails, as before)
    assert.throws(() => expectedPass(file, ok, update, false), {
      message: "4/5 programs pass\nFail -> pass: test_new.py\nAfter reviewing the gains, update the expected-pass list with the update command",
    });
    // (a regression and a missing program fail in report mode too; the run's gain is still recorded)
    const bad = { "test_kept.py": true, "test_was_pass.py": false, "test_other.py": true };
    assert.throws(() => expectedPass(file, bad, update, false, undefined, false, gains), {
      message: "2/3 programs pass\nMissing expected-pass programs: test_removed.py\nPass -> fail: test_was_pass.py\n" +
        "Unlisted pass (not failing): test_other.py",
    });
    assert.deepEqual(JSON.parse(readFileSync(gains, "utf8")), ["test_new.py", "test_other.py"]);
    // (no gains: nothing reported, the file as it was)
    assert.equal(expectedPass(file, { "test_kept.py": true, "test_removed.py": true, "test_was_pass.py": true }, update, false, undefined, false, gains),
      "3/3 programs pass");
    assert.deepEqual(JSON.parse(readFileSync(gains, "utf8")), ["test_new.py", "test_other.py"]);
    // (the pinned list is never written in report mode)
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), ["test_kept.py", "test_removed.py", "test_was_pass.py"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("report mode: the parts of a corpus add to one gains file, a union, sorted and unique", () => {
  const dir = mkdtempSync(join(tmpdir(), "expected-pass-gains-parts-"));
  try {
    const file = join(dir, "expected-pass.json"), gains = join(dir, "numpy.json");
    const update = "the update command";
    writeFileSync(file, JSON.stringify(["test_a_pass.py", "test_b_pass.py"]));
    const inA = (name: string) => name.startsWith("test_a_"), inB = (name: string) => name.startsWith("test_b_");
    assert.match(expectedPass(file, { "test_a_pass.py": true, "test_a_z.py": true, "test_a_m.py": true }, update, false, inA, false, gains),
      /Unlisted pass \(not failing\): test_a_m\.py, test_a_z\.py$/);
    assert.match(expectedPass(file, { "test_b_pass.py": true, "test_b_new.py": true }, update, false, inB, false, gains),
      /Unlisted pass \(not failing\): test_b_new\.py$/);
    // (a part run again: nothing twice)
    expectedPass(file, { "test_a_pass.py": true, "test_a_z.py": true }, update, false, inA, false, gains);
    assert.deepEqual(JSON.parse(readFileSync(gains, "utf8")), ["test_a_m.py", "test_a_z.py", "test_b_new.py"]);
    assert.deepEqual(addGains(gains, ["test_a_m.py", "test_0.py"]), ["test_0.py", "test_a_m.py", "test_a_z.py", "test_b_new.py"]);
    assert.ok(!existsSync(`${gains}.lock`));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the gains mode: unset or empty fails gains; report names the corpus's file; anything else is refused", () => {
  assert.equal(gainsFile("numpy", {}), null);
  assert.equal(gainsFile("numpy", { NUMERIC_CORPUS_GAINS: "" }), null);
  assert.equal(gainsFile("scipy-long", { NUMERIC_CORPUS_GAINS: "report", NUMERIC_CORPUS_GAINS_DIR: "/g" }), "/g/scipy-long.json");
  assert.equal(gainsFile("scipy", { NUMERIC_CORPUS_GAINS: "report" }), join(root, "build/numeric-gains/scipy.json"));
  assert.throws(() => gainsFile("numpy", { NUMERIC_CORPUS_GAINS: "1" }), { message: 'NUMERIC_CORPUS_GAINS must be "report" or unset, not "1"' });
});

// (the CLI end to end, on a copy of the harness with a stand-in oracle and CLI, as the part test above: an unlisted
// passing program fails the run by default, and in report mode passes it, written to the gains directory's scipy.json)
test("the numeric corpus CLI in report mode: exit 0, the gain printed and recorded; by default exit 1", { timeout: 90_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "numeric-gains-cli-"));
  try {
    for (const f of ["scripts/numeric-corpus.mjs", "scipy-tests/run.py"]) cpSync(join(root, f), join(dir, f));
    for (const f of ["test_quad.py", "test_retest_quad.py"]) writeFileSync(join(dir, "scipy-tests", f), `print(${JSON.stringify(f)})\n`);
    writeFileSync(join(dir, "scipy-tests/expected-pass.json"), JSON.stringify(["test_quad.py"]));
    mkdirSync(join(dir, "dist/src"), { recursive: true });
    writeFileSync(join(dir, "dist/src/cli.js"), `const r = require("child_process").spawnSync("python3", [process.argv.at(-1)], { stdio: "inherit" });
process.exit(r.status ?? 1);
`);
    const oracle = join(dir, "python-oracle");
    writeFileSync(oracle, `#!/bin/sh\n[ "$1" = -c ] && exit 0\nexec python3 "$@"\n`, { mode: 0o755 });
    const run = (env: Record<string, string>) => spawnSync(process.execPath, [join(dir, "scripts/numeric-corpus.mjs"), "scipy"], {
      cwd: dir, encoding: "utf8", timeout: 40_000, killSignal: "SIGKILL",
      env: { ...process.env, NUMERIC_CORPUS_GAINS: "", NUMERIC_CORPUS_GAINS_DIR: "", PYTHON_ORACLE: oracle, ...env },
    });
    const strict = run({});
    assert.ifError(strict.error);
    assert.equal(strict.status, 1, strict.stdout + strict.stderr);
    assert.match(strict.stderr, /^Fail -> pass: test_retest_quad\.py$/m);
    const gainsDir = join(dir, "gains");
    const report = run({ NUMERIC_CORPUS_GAINS: "report", NUMERIC_CORPUS_GAINS_DIR: gainsDir });
    assert.equal(report.status, 0, report.stdout + report.stderr);
    assert.match(report.stdout, /^scipy: 2\/2 programs pass\nUnlisted pass \(not failing\): test_retest_quad\.py$/m);
    assert.deepEqual(JSON.parse(readFileSync(join(gainsDir, "scipy.json"), "utf8")), ["test_retest_quad.py"]);
    const typo = run({ NUMERIC_CORPUS_GAINS: "yes" });
    assert.equal(typo.status, 1);
    assert.match(typo.stderr, /NUMERIC_CORPUS_GAINS must be "report" or unset/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
