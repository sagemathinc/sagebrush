// Every example in the docstrings of Sagebrush's Sage library runs and
// prints what it says (lib/_pyjs_doctest.py), and the share of the public
// API with examples never goes down: test/doctest-coverage.json holds the
// counts reached so far (raise them when you add examples).
//
// The examples are also checked against real Sage, separately (Sage is an
// oracle): python3 scripts/doctest-oracle.py lib/<module>.py
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const cli = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8", maxBuffer: 1 << 26 });
const floor: Record<string, number> = JSON.parse(readFileSync(__dirname + "/../../test/doctest-coverage.json", "utf8"));
const modules = Object.keys(floor);

for (const m of modules) {
  test(`doctests of ${m}`, () => {
    let out: string;
    try {
      out = cli("-m", "_pyjs_doctest", m);
    } catch (e: any) {
      out = String(e.stdout ?? "") + String(e.stderr ?? "");
    }
    assert.match(out, new RegExp(`^${m}: \\d+ examples, 0 failed$`, "m"), out.slice(-4000));
  });
}

test("doctest coverage does not go down", () => {
  const out = cli("-m", "_pyjs_doctest", "--coverage", ...modules);
  for (const m of modules) {
    const r = new RegExp(`^${m}: (\\d+) of (\\d+) have examples`, "m").exec(out);
    assert.ok(r, `no coverage line for ${m}:\n${out}`);
    assert.ok(Number(r[1]) >= floor[m], `${m}: ${r[1]} of ${r[2]} functions have examples, fewer than the ${floor[m]} recorded in test/doctest-coverage.json`);
  }
});

// --optional= as Sage 10.10's: all runs every optional example, a list runs one whose features it names; an
// option the runner doesn't know is an error (exit 2), never ignored (the counts are sage -t's on the same file)
test("doctest --optional and unknown options", () => {
  const { mkdtempSync, writeFileSync, rmSync } = require("node:fs") as typeof import("node:fs");
  const { spawnSync } = require("node:child_process") as typeof import("node:child_process");
  const { join } = require("node:path") as typeof import("node:path");
  const { tmpdir } = require("node:os") as typeof import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "sagebrush-doctest-optional-"));
  try {
    writeFileSync(join(dir, "doctest_optional_case.py"), [
      "def check():",
      '    r"""',
      "    sage: print('actual-long')  # not long time",
      "    expected-long",
      "    sage: print('actual-opt')  # not optional - audit_feature",
      "    expected-opt",
      "    sage: print('skipped-opt')  # optional - audit_feature",
      "    expected",
      "    sage: print('lt')  # long time",
      "    expected",
      '    """',
      "",
    ].join("\n"));
    const run = (...args: string[]) =>
      spawnSync(process.execPath, [__dirname + "/../src/cli.js", "-m", "_pyjs_doctest", ...args, "doctest_optional_case"], { cwd: dir, encoding: "utf8" });
    const summary = (...args: string[]) => run(...args).stdout.trim().split("\n").at(-1);
    assert.equal(summary(), "doctest_optional_case: 2 examples, 2 failed");
    assert.equal(summary("--optional=all"), "doctest_optional_case: 3 examples, 3 failed");
    assert.equal(summary("--optional=sage,audit_feature"), "doctest_optional_case: 3 examples, 3 failed");
    assert.equal(summary("--optional=sage"), "doctest_optional_case: 2 examples, 2 failed");
    const bogus = run("--optionall=all");
    assert.equal(bogus.status, 2);
    assert.match(bogus.stderr, /unknown option --optionall=all/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
