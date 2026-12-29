import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { matlabToPython } from "../src/matlab";

// MATLAB's units of measurement, lib/_matlab_fn/symbolic_units.py on lib/_units (design/units.md), and the symbolic
// values they are made of, symbolic_core.py.  The programs and their outputs are in test/units/: matlab_pages has the
// examples of MathWorks' pages, matlab_edges mistakes and refusals.
const CLI = join(__dirname, "../src/cli.js"), UNITS = join(__dirname, "../../test/units");
const run = (args: string[], input = "") => {
  const r = spawnSync(process.execPath, [CLI, ...args], { input, encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
const matlab = (code: string) => run(["--matlab"], code).replace(/\n\n+/g, "\n").trim();

test("every unit under MATLAB's names, through the common cases, unitConvert and temperatures", () => {
  assert.match(run([join(UNITS, "matlab.py")]), /^ok: 284 units, \d{3} pairs of the common cases, 15 temperatures\n$/);
});

test("complex arrays with units: every built-in as on the bare numbers, and random expressions with conjugates", () => {
  assert.match(run([join(UNITS, "matlab_complex.py")]), /^ok: (8[5-9]|9\d|\d{3,}) built-ins, 1750 values of expressions\n$/);
});

for (const [name, what] of [["pages", "the examples of MathWorks' pages"], ["edges", "mistakes, temperatures, equations with units, and refusals"],
  ["pipe", "a program: the pressure drop in a pipe"], ["dose", "a program: a dose per body weight"], ["energy", "a program: an energy bill"]])
  test(what, () => assert.equal(run(["--matlab", join(UNITS, `matlab_${name}.m`)]), readFileSync(join(UNITS, `matlab_${name}.out`), "utf8")));

test("plain numbers are drawn, compared and transposed as before symbolic values were there, also once units were used", () => {
  const program = readFileSync(join(UNITS, "matlab_plain.m"), "utf8"), out = readFileSync(join(UNITS, "matlab_plain.out"), "utf8");
  assert.equal(run(["--matlab"], program), out);
  assert.equal(run(["--matlab"], "u = symunit; 5*u.m; x = sym(1); double(x);\n" + program), out);
});

test("metres and seconds: a sum that stays, and an error that names both where one number is asked for", () => {
  assert.equal(matlab("u = symunit; d = 2*u.m + 3*u.s\ntry, separateUnits(d), catch e, disp(e.message), end\n"),
    "d =\n2*[m] + 3*[s]\nseparateUnits: the terms have different dimensions, [m] (length) and [s] (time).");
});

test("20 degrees Celsius is not joined with 300 kelvin unless told how", () => {
  assert.match(matlab("u = symunit; syms T\ntry, separateUnits(T*u.Celsius == 300*u.K), catch e, disp(e.message), end\n"), /scales with different zeros/);
  assert.equal(matlab("u = symunit; disp(unitConvert([20*u.Celsius; 68*u.Fahrenheit], u.K, Temperature='absolute'))\n"), "[(5863/20)*[K]]\n[(5863/20)*[K]]");
});

test("syms makes variables in a script, a function and a loop, and leaves other names alone", () => {
  assert.equal(matlab("function r = f(), syms p q real, r = p*q; end\nsyms x y\ndisp(x + y), disp(f())\nfor k = 1:2, syms z, disp(z^k), end\nsyms('w'), disp(class(w))\nsyms = 3; disp(syms)\n"),
    "x + y\np*q\nz\nz^2\nsym\n     3");
});

test("a program's own function or variable syms gets the words, from the program, a function around it, an earlier cell or a file", () => {
  const own = "function syms(varargin), fprintf('mine:%s\\n', sprintf(' %s', varargin{:})), end\n";
  assert.equal(matlab(own + "function f(), syms p q, end\nsyms a b\nsyms('c')\nf()\n"), "mine: a b\nmine: c\nmine: p q");
  assert.equal(matlab(own + "function r = a(), r = 7; end\nsyms a\ndisp(a)\n"), "mine: a\n     7");
  assert.equal(matlab("function f()\n  syms x y\n  function syms(varargin), disp(numel(varargin)), end\nend\nfunction r = g(), syms z, r = z^2; end\nf()\ndisp(g())\nsyms w, disp(class(w))\n"), "2\nz^2\nsym");
  assert.equal(matlab("syms = containers.Map({'a','b'}, {1, 2});\nsyms('a')\nsyms('b');\nfunction r = a(), r = 7; end\nfunction g(syms), syms('b'), disp(a()), end\ndisp(a())\ng(syms)\n"),
    "ans =\n     1\n     7\nans =\n     2\n     7");
  assert.equal(matlab("syms = 3; clear syms\nsyms x, disp(class(x))\n"), "sym");
  const map = ["syms = containers.Map({'a'}, {5});", "syms('a')"].map((c, k) => `exec(${JSON.stringify(matlabToPython(c, `m${k}`, { cell: true }))}, ns)`);
  assert.match(run(["-c", ["ns = globals()", ...map].join("\n")]), /^\s*ans =\s+5\s*$/);
  const cells = [own, "syms a b", "clear syms\nsyms x, disp(class(x))"].map((c, k) => `exec(${JSON.stringify(matlabToPython(c, `c${k}`, { cell: true }))}, ns)`);
  assert.equal(run(["-c", ["ns = globals()", ...cells.slice(0, 2)].join("\n")]), "mine: a b\n");
  assert.equal(run(["-c", ["ns = globals()", cells[2]].join("\n")]), "sym\n");
  const dir = mkdtempSync(join(tmpdir(), "own-syms-"));
  try {
    writeFileSync(join(dir, "syms.m"), own);
    writeFileSync(join(dir, "prog.m"), "syms a b real\nh()\nfunction h(), syms c, end\n");
    assert.equal(run(["--matlab", join(dir, "prog.m")]), "mine: a b real\nmine: c\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("nothing of it is loaded before the first use", () => {
  const loaded = (code: string) => run(["-c", [
    "import sys, _matlab as m, _matlab_examples as e", `e.run(${JSON.stringify(code)})`,
    "print([n for n in ('_units', '_sage_expr', '_matlab_fn.symbolic_core', '_matlab_fn.symbolic_units') if n in sys.modules])"].join("\n")]);
  assert.equal(loaded("x = 3; y = [1 2]*x', disp(sin(x))"), "[]\n");
  assert.equal(loaded("syms x, x^2"), "['_sage_expr', '_matlab_fn.symbolic_core']\n");
  assert.equal(loaded("u = symunit; 5*u.kg"), "['_units', '_sage_expr', '_matlab_fn.symbolic_core', '_matlab_fn.symbolic_units']\n");
});

test("a session's own units, unit systems and digits don't reach the next one", () => {
  const out = run(["-c", ["import _matlab_examples as e",
    "e.run(\"u = symunit; newUnit('smoot', 67*u.in); newUnitSystem('mine', [u.m u.s]); digits(5)\")",
    "print(e.run(\"u = symunit; try, u.smoot, catch q, disp(q.message), end, disp(numel(unitSystems)), disp(vpa(sym(1)/3))\"))"].join("\n")]);
  assert.match(out, /no unit 'smoot'[^\n]*\n     6\n0\.33333333333333333333333333333333\n/);
});
