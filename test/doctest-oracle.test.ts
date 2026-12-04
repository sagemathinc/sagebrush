// The fixtures record doctest verdicts, stdout, stderr and exception types
// from CPython 3.14.10's DocTestRunner and Sage 10.10's `sage -t`.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

type Result = { got: string; error: string | null; ok: boolean };
type Case = {
  id: string;
  item: number;
  oracle: string;
  doc?: string;
  module?: string;
  results?: Result[];
  stderr?: string;
  parseError?: string;
};

type Observation = { module: string; got: string; err: string | null; ok: boolean };

const cli = join(__dirname, "../src/cli.js");
const { cases }: { cases: Case[] } = JSON.parse(readFileSync(join(__dirname, "../../test/doctest-oracle-cases.json"), "utf8"));
const modname = (row: Case) => `doctest_case_${row.id}`;

function run(cwd: string, args: string[]) {
  const result = spawnSync(process.execPath, [cli, "-m", "_pyjs_doctest", ...args], { cwd, encoding: "utf8" });
  assert.ifError(result.error);
  return result;
}

function observed(row: Observation): Result {
  const error = row.err?.match(/^([\w.]+)(?=[:\n])/)?.[1].split(".").at(-1) ?? null;
  assert.equal(error === null, row.err === null, row.err ?? "");
  const got = row.got && !row.got.endsWith("\n") ? row.got + "\n" : row.got;
  return { got, error, ok: row.ok };
}

for (const item of new Set(cases.map((row) => row.item))) {
  test(`doctest oracle B154 item ${item}`, () => {
    const selected = cases.filter((row) => row.item === item);
    const cwd = mkdtempSync(join(tmpdir(), "sagebrush-doctest-"));
    try {
      for (const row of selected) {
        const source = row.module ?? `def check():\n    ${JSON.stringify(row.doc)}\n`;
        writeFileSync(join(cwd, modname(row) + ".py"), source);
      }
      const examples = selected.filter((row) => row.parseError === undefined);
      const checked = run(cwd, ["--json", ...examples.map(modname)]);
      assert.equal(checked.status, 0, checked.stderr);
      assert.equal(checked.stderr, examples.map((row) => row.stderr).join(""));
      const results: Observation[] = checked.stdout.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
      assert.equal(results.length, examples.reduce((total, row) => total + row.results!.length, 0));
      for (const row of examples) {
        assert.deepEqual(results.filter((result) => result.module === modname(row)).map(observed), row.results, `${row.id} (${row.oracle})`);
      }
      for (const row of selected.filter((row) => row.parseError !== undefined)) {
        const rejected = run(cwd, ["--json", modname(row)]);
        assert.equal(rejected.status, 1, row.id);
        assert.match(rejected.stderr, new RegExp(`^${row.parseError}:`, "m"), row.id);
      }
      for (const row of examples.filter((row) => row.module !== undefined)) {
        const summary = run(cwd, [modname(row)]);
        const attempted = row.results!.length;
        const failed = row.results!.filter((result) => !result.ok).length;
        assert.equal(summary.status, failed ? 1 : 0, row.id);
        assert.ok(summary.stdout.endsWith(`${modname(row)}: ${attempted} examples, ${failed} failed\n`), summary.stdout);
      }
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
}
