import test from "node:test";
import assert from "node:assert/strict";

// Magma-mode rows (universe-cycles), kept out of test/magma.test.ts so that PRs adding rows don't edit one file (Magma rows
// go in a file of their area; once test/magma/ lands, under it)

test("notebook session: an error caught inside [ G | ... ] leaves no permutation group context behind (a later bare cycle is still Magma's error)", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  const cells: [string, boolean][] = [
    ["G := Sym(4); function bad() return [ G | (1,2), 1 div 0 ]; end function; " +
     "function badw() return [ G | exists(w){j : j in [5]} select 1 div 0 else 0 ]; end function; " +
     "function bare() return (1,2); end function;", true],
    ["for f in (bad, badw):\n    try:\n        f()\n    except Exception:\n        pass\n    try:\n        print(bare())\n    except Exception as e:\n        print('ERR', e)\n", false],
  ];
  for (let i = 0; i < cells.length; i++) await s.handle({ id: i + 1, code: cells[i][0], magma: cells[i][1] });
  const out = msgs.filter((m) => m.id === 2 && m.stream === "stdout").map((m) => m.text).join("");
  assert.equal((out.match(/ERR .*No permutation group context in which to create/g) || []).length, 2, out);
});


test("a lone permutation after a cycle, G!(1, 2)(y), is no commutator: an error, and the variable assigned keeps its value", () => {
  const { spawnSync } = require("node:child_process");
  const { join } = require("node:path");
  // (Magma 2.18-5 says bad syntax at the statement; either way a keeps (1, 4))
  const src = "G := Sym(4);\ny := G!(2,3);\na := G!(1,4);\na := G!(1,2)(y);\nprint a;\nprint G!(1,2)(y,y);\n";
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--magma"], { input: src, encoding: "utf8", timeout: 60000 * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Bad arguments to cycle or commutator construction\n\n\(1, 4\)\n\(1, 2\)\n$/, r.stdout);
});
