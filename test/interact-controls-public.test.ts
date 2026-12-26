// rewritten from public sources: Sage manual, sage.repl.ipython_kernel.interact,
// widgets_sagenb, widgets, and Sage 10.10 printed answers.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const cli = join(__dirname, "..", "src", "cli.js");
const root = join(__dirname, "..", "..");

function run(program: string) {
  const r = spawnSync(process.execPath, [cli, "--sage", join(root, program)], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return r;
}

test("Sage 10.10 widget values and parents", () => {
  const r = run("sage-tests/test_interact_values_public.sage");
  assert.equal(r.stderr, "");
  assert.equal(r.stdout, readFileSync(join(root, "sage-tests/test_interact_values_public.out"), "utf8"));
});

test("interact page descriptions, initial calls, two edits, and recovery", () => {
  const r = run("test/interact_controls_public.sage");
  assert.match(r.stderr + r.stdout, /ZeroDivisionError/);
  assert.match(r.stderr + r.stdout, /SyntaxError/);
  assert.match(r.stdout, /passed 230 control cases/);
  assert.match(r.stdout, /manual examples passed/);
  assert.match(r.stdout, /recovery and refusals passed/);
  assert.match(r.stdout, /shared controls passed/);
  assert.doesNotMatch(r.stderr + r.stdout, /AssertionError|Traceback|NameError/);
});
