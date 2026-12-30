// rewritten from public sources: Sage manual, sage.repl.ipython_kernel.interact,
// widgets_sagenb, widgets, and Sage 10.10 printed answers.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { interactNote } from "../src/kernel";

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

// (the .out files are ipywidgets 8.1.8's own answers)
test("ipywidgets' interact: starts and steps of its sliders, in Sage and in Python mode", () => {
  const want = readFileSync(join(root, "test/interact_widgets.out"), "utf8");
  assert.equal(run("test/interact_widgets.sage").stdout, want);
  const r = spawnSync(process.execPath, [cli, "-c", "exec(open('test/interact_widgets.sage').read())"], { encoding: "utf8", cwd: root });
  assert.equal(r.stdout, want, r.stderr);
});

test("a manual interact without a page says that nothing ran", () => {
  const button: Record<string, unknown> = { kind: "button", text: "Run Interact", value: 0 };
  const spec = { name: "f", controls: [{ name: "z", kind: "selector", value: 0, options: ["1", "2"] }, button] };
  assert.match(interactNote(spec), /ran once/);
  button.manual = true;
  assert.match(interactNote(spec), /Run Interact.*has not run/);
});
