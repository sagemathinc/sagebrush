// Magma rows: finite fields, number fields, elliptic curves and modular forms are imported when a program first uses one.
import { test, assert, WALL, CLI } from "./_shared";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

const python = (lines: string[]) => {
  const f = join(mkdtempSync(join(tmpdir(), "magma-start-")), "check.py");
  writeFileSync(f, lines.join("\n") + "\n");
  const r = spawnSync(process.execPath, [CLI, f], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trimEnd().split("\n");
};
const NAMES = ["import sys", "def loaded(): return [m for m in ('_sage_ff', '_sage_ffsub', '_sage_ffmat', '_sage_modular', '_sage_nf', '_magma_nf') if m in sys.modules]"];

test("Magma's start imports no finite field, number field, elliptic curve or modular form module, nor do integers, rationals and polynomials and their display", () => {
  assert.deepEqual(python([...NAMES, "import _magma as m", "print(loaded())",
    // (checks on values of other types import nothing either)
    "Z = m.IntegerRing(); P = m.PolynomialRing(m.RationalField()); x = P.gen()",
    "print(m.Type(3), m.Type(Z), m.Type(P), m.Type(m._seq([1, 2])))", "print(x**2 + m._div(1, 2))", "print(loaded())",
  ]), ["[]", "RngIntElt RngInt RngUPol SeqEnum", "P.1^2 + 1/2", "[]"]);
  // (and a session that shows one, as a program does)
  const r = spawnSync(process.execPath, [CLI, "--magma"], { encoding: "utf8", timeout: WALL(60000),
    input: "P<x> := PolynomialRing(Rationals()); x^2 + 1/2; f := x^3 - 2*x; f; Degree(f); [f, x];\n" });
  assert.equal(r.stdout, "x^2 + 1/2\nx^3 - 2*x\n3\n[\n    x^3 - 2*x,\n    x\n]\n");
});

test("each such module is imported at the first use of its own objects", () => {
  const first = (expr: string) => python([...NAMES, "import _magma as m", `print(m.Type(${expr}))`, "print(' '.join(loaded()))"]);
  assert.deepEqual(first("m.GF(7)"), ["FldFin", "_sage_ff"]);
  const [nf, nfModules] = first("m.QuadraticField(5)");
  assert.equal(nf, "FldQuad");
  assert.match(nfModules, /_sage_nf _magma_nf$/);
  assert.doesNotMatch(nfModules, /_sage_ff|_sage_modular/);
  const [ec, ecModules] = first("m.EllipticCurve([0, 0, 1, -1, 0])");
  assert.equal(ec, "CrvEll");
  assert.match(ecModules, /_sage_modular/);
  assert.doesNotMatch(ecModules, /_sage_nf/);
});

test("objects made by the modules themselves, imported before or after Magma's, have Magma's types", () => {
  const use = ["import _sage_ff, _sage_modular"];
  const start = ["import _magma as m"];
  const show = ["print(m.Type(_sage_ff.GF(7)(3)), m.Type(_sage_modular.EllipticCurve([0, 0, 1, -1, 0])))"];
  const want = ["FldFinElt CrvEll"];
  assert.deepEqual(python([...use, ...start, ...show]), want);
  assert.deepEqual(python([...start, ...use, ...show]), want);
});
