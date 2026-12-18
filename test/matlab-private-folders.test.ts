import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// MATLAB's private functions (#12884): name.m in a private folder is seen by the code of the folder just above it (its
// functions and scripts) and by the folder's own files, after local functions and imports and before the current
// folder, the path and the built-ins, as MATLAB's function precedence order puts them.

const cli = join(__dirname, "..", "src", "cli.js");

function run(files: Record<string, string>, main: string): { status: number | null; stdout: string; stderr: string } {
  const dir = mkdtempSync(join(tmpdir(), "sb-priv-"));
  try {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(join(dir, name, ".."), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    writeFileSync(join(dir, "main.m"), main + "\n");
    return spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 600000 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const fnFile = (name: string, v: number) => `function r = ${name}(varargin)\n  r = ${v};\nend\n`;
const useMagic = "function r = g()\n  r = magic(3);\nend\n";
const out = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

function ok(files: Record<string, string>, main: string): string[] {
  const r = run(files, main);
  assert.equal(r.status, 0, r.stderr);
  return out(r.stdout);
}

test("a private function comes before a current-folder file of its name, in a function and in the program's own script", () => {
  // (master: 44 44, the current folder's magic.m; private/ was never looked in)
  const o = ok({ "private/magic.m": fnFile("magic", 33), "magic.m": fnFile("magic", 44), "g.m": useMagic }, "disp([g() magic(3)])");
  assert.deepEqual(o, ["33    33"]);
});

test("with no private folder, the current folder's file and then the built-in, as before", () => {
  assert.deepEqual(ok({ "magic.m": fnFile("magic", 44), "g.m": useMagic }, "disp([g() magic(3)])"), ["44    44"]);
  assert.deepEqual(ok({ "g.m": useMagic }, "disp(isequal(g(), magic(3)))\ndisp(size(g()))"), ["1", "3     3"]);
});

test("a private folder is seen only from the folder just above it: lib/private serves lib's files, not the program", () => {
  const files = {
    "lib/private/magic.m": fnFile("magic", 33),
    "lib/g2.m": "function r = g2()\n  r = magic(3);\nend\n",
  };
  assert.deepEqual(ok(files, "addpath lib\ndisp(g2())\ndisp(size(magic(3)))"), ["33", "3     3"]);
});

test("a private function's own calls see its private folder (nested private calls)", () => {
  const files = {
    "private/magic.m": "function r = magic(n)\n  r = helper() + 1;\nend\n",
    "private/helper.m": fnFile("helper", 32),
    "g.m": useMagic,
  };
  assert.deepEqual(ok(files, "disp(g())"), ["33"]);
});

test("a handle made beside a private folder keeps the private function, wherever it is called", () => {
  const files = {
    "lib/private/magic.m": fnFile("magic", 33),
    "lib/mk.m": "function h = mk()\n  h = @magic;\nend\n",
  };
  assert.deepEqual(ok(files, "addpath lib\nh = mk();\ndisp(h(3))\ndisp(size(magic(3)))"), ["33", "3     3"]);
});

test("a local function comes before a private one of its name", () => {
  const o = ok({ "private/magic.m": fnFile("magic", 33) }, "disp(magic(3))\nfunction r = magic(n)\n  r = 55;\nend");
  assert.deepEqual(o, ["55"]);
});

test("a script in a private folder is refused with a clear error, never passed over for the current folder's file", () => {
  const r = run({ "private/magic.m": "disp(1)\n", "magic.m": fnFile("magic", 44), "g.m": useMagic }, "disp(g())");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /a script or class file in a private folder is not supported in Sagebrush yet/);
});
