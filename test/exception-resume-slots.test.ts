import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

test("generator injection and AttributeError slot state match CPython", () => {
  const cases = join(__dirname, "../../test/exception_resume_slots_cases.py");
  const oracle = spawnSync("python3", ["-I", cases], { encoding: "utf8", timeout: 60000 });
  assert.equal(oracle.status, 0, oracle.stderr);
  assert.equal(oracle.stderr, "");
  const rows = oracle.stdout.trim().split("\n").map((line) => JSON.parse(line));
  assert.ok(rows.length > 30, "generator, dict, pickle and restoration controls ran");
  assert.deepEqual(rows[0], ["throw", ["KeyError", true]]);
  assert.deepEqual(rows.find(([label]) => label === "name deleted"),
    ["name deleted", [null, 7, { name: "payload" }, ["message"]]]);
  const head = spawnSync(process.execPath, [join(__dirname, "../src/cli.js"), cases], {
    encoding: "utf8", timeout: 120000,
  });
  assert.equal(head.status, 0, head.stderr);
  assert.equal(head.stderr, "");
  assert.equal(head.stdout, oracle.stdout);
});
