// Magma rows: the calls being made, as Magma lists them when a runtime error ends user functions (#1739).
// magma-tests/test_stdin_call_frames*.m pin the frames on stdin against Magma 2.18-5; these rows pin what a
// recorded transcript can't: the interactive prompt, and that the frames cost a function no nesting.
import { test, assert, WALL, CLI } from "./_shared";

test("at the interactive prompt, a function defined at an earlier prompt: its frame echoes the body's line", () => {
  // (each input is its own source there; Magma 2.18-5 echoes "return u div 0;", the line inside h)
  const { spawnSync } = require("node:child_process");
  const r = spawnSync(process.execPath, [CLI, "--magma", "-q", "-i"], {
    input: "h := function(u)\nreturn u div 0;\nend function;\nh(3);\nprint \"after\";\n", encoding: "utf8", timeout: WALL(60000),
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /h\(\n {4}u: 3\n\)\n>> return u div 0;\n {12}\^\nRuntime error in 'div': Division by zero\n/);
  assert.match(r.stdout, /after\n/);
});

test("a function's frames cost it no nesting: 88 ifs inside a function in a file run as before", () => {
  // (the frames come from the error's traceback, not a handler around the body, which took one more level)
  const { spawnSync } = require("node:child_process");
  const { mkdtempSync, writeFileSync, rmSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const dir = mkdtempSync(join(tmpdir(), "sb-frames-"));
  try {
    const file = join(dir, "deep.m");
    writeFileSync(file, "function f()\n" + "if true then\n".repeat(88) + "return 7;\n" + "end if;\n".repeat(88) + "end function;\nprint f();\n");
    const r = spawnSync(process.execPath, [CLI, "--magma", file], { encoding: "utf8", timeout: WALL(60000) });
    assert.equal(r.stdout, "7\n", r.stderr);
    assert.equal(r.status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
