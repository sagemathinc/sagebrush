// Magma rows: EchelonForm's transformation.
import { test, assert, WALL, CLI } from "./_shared";

test("EchelonForm's transformation it doesn't model is refused at the :=, never read by a later intrinsic; E, _ := keeps E", () => {
  const { spawnSync } = require("node:child_process");
  // (a zero 1 x 1 matrix over GF(2): its rows are dependent, so T isn't modelled; IsOne(T) must not answer false)
  const src = [
    "A := Matrix(GF(2), 1, 1, [0]);",
    "E, T := EchelonForm(A);",
    "print IsOne(T);",
    "E, _ := EchelonForm(A); print E;",
    '"continued";',
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  const out = r.stdout;
  assert.equal(r.signal, null, r.stderr);
  assert.match(out.replace(/\s+/g, " "), />> E, T := EchelonForm\(A\); \^ Runtime error in 'EchelonForm': EchelonForm's transformation of a matrix whose rows are dependent is not supported yet/, out);
  assert.ok(!/^(true|false)$/m.test(out), out);
  assert.match(out, /\[0\]\ncontinued\n$/, out);
});
