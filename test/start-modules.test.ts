// What Sage mode's and Magma mode's starts leave to the first use.  Magma mode's tests run in a 96 MiB heap that its
// own start nearly fills (scripts/heap-budget.mjs), so a module of some MB that a session may never need is imported
// where it is used: _graphics (about 5 MB of heap) came with both starts for sagebrush.figures alone.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const CLI = join(__dirname, "..", "src", "cli.js");

function run(args: string[], input?: string) {
  const r = spawnSync(process.execPath, [CLI, ...args], { input, encoding: "utf8", timeout: 120_000 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("a start imports no _graphics: Sage's library, Magma mode's, and the sagebrush package", () => {
  for (const m of ["sage_all", "_magma", "sagebrush"])
    assert.equal(run(["-c", `import sys, ${m}; print("_graphics" in sys.modules)`]), "False\n", m);
});

test("sagebrush.figures loads it at its first call, and says and sets the mode as before", () => {
  assert.equal(run(["-c", `
import sys, sagebrush
print(sagebrush.figures(), sagebrush.figures("PNG"), sagebrush.figures(), sagebrush.figures("reset"))
print("_graphics" in sys.modules, sys.modules["_graphics"].figure_mode())
try:
    sagebrush.figures("gif")
except ValueError as e:
    print(e)
`]), "auto png png auto\nTrue auto\nfigures: 'gif' is not a way to show figures: give 'auto', 'svg', 'png' or 'both'\n");
});
