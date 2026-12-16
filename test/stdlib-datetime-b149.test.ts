import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const cases = join(__dirname, "../../test/datetime_b149_cases.py");
// CPython 3.14.10 on glibc. Hash rows compare relationships within each process.
const pinned = readFileSync(cases.replace(/\.py$/, ".out"), "utf8");
const sections = pinned.trimEnd().split(/^\[([^\n]+)\]\n/m);
for (let i = 1; i < sections.length; i += 2) {
  const tz = sections[i];
  const want = sections[i + 1].trimEnd().split("\n");
  test(`datetime B149 under TZ=${tz}`, () => {
    const run = (cmd: string, args: string[]) => execFileSync(cmd, [...args, cases, tz], {
      encoding: "utf8", env: { ...process.env, LC_ALL: "C", TZ: tz }, timeout: 30000,
    }).trimEnd().split("\n");
    const reference = run("python3", []);
    assert.deepEqual(reference, want, "CPython output differs from the pinned rows");
    assert.deepEqual(run(process.execPath, [join(__dirname, "../src/cli.js")]), reference);
  });
}
