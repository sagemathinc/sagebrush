import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// `import sage` in a Python program (src/runtime/modules.ts importModule, lib/_sage_python.py, lib/_sage_integers.py): Sage's
// names, Python's numbers for the person's own literals, and Sage's Integers from Sage's functions and methods
const cli = join(__dirname, "../src/cli.js");
const run = (args: string[], cwd?: string) => {
  const r = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", input: "", cwd });
  return { status: r.status, out: r.stdout, err: r.stderr };
};
const inFolder = (f: (dir: string) => void) => {
  const dir = mkdtempSync(join(tmpdir(), "py-sage-"));
  try {
    f(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test("a Python program that imports sage: exact quotients of what Sage gives, Python's own numbers as they were", () => inFolder((dir) => {
  writeFileSync(join(dir, "a.py"), `import json, struct
def own(): return (1/2, 7//2, 2**3, 2**-1, type(5).__name__, hasattr(5, "factor"))
before = own()
from sage.all import *
print(own() == before, before)
Z = matrix(ZZ, 2, 2, [2, 4, 6, 9]); d = Z.det(); e = Z[0, 1]
print(d/4, d//4, d**-1, e/3, Z.trace()/4, Z[0][1]/3, ~e, 1/e)
print(factor(2**67 - 1), Integer(12)/5, gcd(4, 6)/lcm(4, 6), sum(QQ(1)/n for n in range(1, 5)))
print(EllipticCurve([0, 0, 1, -1, 0]).conductor()/2, [n/2 for n in divisors(3)], factor(12)[0][0]/3)
print(json.dumps({"a": e, "b": [d]}), list(range(e)), [0]*e, "abcde"[e], {4: "x"}[e], struct.pack("<q", d), "%d %5d" % (e, e), f"{e:03d}")
print(int(e) == e, isinstance(e, int), hash(e) == hash(4), len([1, 2])/4)
`);
  assert.deepEqual(run(["a.py"], dir), { status: 0, err: "", out: `True (0.5, 3, 8, 0.5, 'int', False)
-3/2 -2 -1/6 4/3 11/4 4/3 1/4 1/4
193707721 * 761838257287 12/5 1/6 25/12
37/2 [1/2, 3/2] 2/3
{"a": 4, "b": [-6]} [0, 1, 2, 3] [0, 0, 0, 0] e x b'\\xfa\\xff\\xff\\xff\\xff\\xff\\xff\\xff' 4     4 004
True True True 0.5
` });
}));

test("Python's own numbers keep Python's functions, and get from Sage's what Sage gives them", () => inFolder((dir) => {
  writeFileSync(join(dir, "p.py"), `from sage.all import *
import math
import numpy as np
print(pow(2, -1), pow(2, 3, -5), pow(ZZ(2), -1), pow(ZZ(2), 3, -5), pow(ZZ(2), 3, 0), pow(ZZ(4), -1, 7), pow(3, ZZ(2), 7)/4)
try: pow(2, 3, 0)
except ValueError as e: print(e)
print(sage_eval('2')/3, sage_eval('pow(2, -1)'), hasattr(3, 'factor'), sage_eval('n/4', {'n': 2}), sage_eval('2', preparse=False)/3)
print(parent(1) is int, parent(ZZ(1)), sqrt(4).parent(), sqrt(ZZ(4)).parent(), sqrt(4)/3)
print(ZZ['s,t'](12).factor()[0][1]/3, factor(ZZ['s,t'](12))[0][1]/3, ZZ['s,t'](12).factor())
G = graphs.PathGraph(3)
print(factorial(3)/4, factorial(ZZ(3))/4, ZZ(3).nbits()/3, G.order()/2, G.size()/4, G.degree(0)/2, G.degree(), G.average_degree())
class N(int): pass
print([(z/vector(R, [1, 2]), (z/vector(R, [1, 2])).parent()) for z in (0, ZZ(0), N(0)) for R in (GF(7), QQ)][:3], ZZ(0)/vector(RR, [1, 2]))
try: ZZ(0)/vector(ZZ, [0, 0])
except IndexError as e: print("IndexError")
for i in (np.int64(1), np.uint8(1), np.bool_(True)):
    try: print(math.ldexp(1.5, i))
    except TypeError as e: print(e)
print(math.ldexp(1.5, ZZ(1)), math.ldexp(1.5, N(1)), math.ldexp(1.5, True))
`);
  assert.deepEqual(run(["p.py"], dir), { status: 0, err: "", out: `0.5 -2 1/2 3 8 2 1/2
pow() 3rd argument cannot be 0
2/3 1/2 False 1/2 0.6666666666666666
True Integer Ring Symbolic Ring Integer Ring 2/3
2/3 2/3 2^2 * 3
1.5 3/2 0.6666666666666666 1.5 0.5 0.5 [1, 2, 1] 4/3
[(0, Finite Field of size 7), (0, Rational Field), (0, Finite Field of size 7)] 0.000000000000000
IndexError
Expected an int as second argument to ldexp.
Expected an int as second argument to ldexp.
Expected an int as second argument to ldexp.
3.0 3.0 3.0
` });
}));

test("each way to import it, and a module sage of the person's own", () => inFolder((dir) => {
  writeFileSync(join(dir, "b.py"), `import sage
from sage import all as A
from sage.rings.integer import Integer
import sage.all
print(Integer(1)/3, A.factor(12), sage.all.ZZ(7)/2)
`);
  assert.deepEqual(run(["b.py"], dir), { status: 0, out: "1/3 2^2 * 3 7/2\n", err: "" });
  writeFileSync(join(dir, "sage.py"), "herb = 1\n");
  writeFileSync(join(dir, "c.py"), "import sage\nprint(sage.herb)\n");
  assert.deepEqual(run(["c.py"], dir), { status: 0, out: "1\n", err: "" });
  // (a folder without an __init__.py, and a module on a path added while running)
  rmSync(join(dir, "sage.py"));
  mkdirSync(join(dir, "vendor"));
  writeFileSync(join(dir, "vendor", "sage.py"), "answer = 73\n");
  writeFileSync(join(dir, "d.py"), "import sys\nsys.path.append('vendor')\nimport sage\nprint(sage.answer)\n");
  assert.deepEqual(run(["d.py"], dir), { status: 0, out: "73\n", err: "" });
  mkdirSync(join(dir, "sage"));
  writeFileSync(join(dir, "sage", "helper.py"), "answer = 42\n");
  writeFileSync(join(dir, "e.py"), "from sage.helper import answer\nprint(answer)\ntry: import sage.all\nexcept ImportError as e: print(e)\n");
  assert.deepEqual(run(["e.py"], dir), { status: 0, out: "42\nNo module named 'sage.all'\n", err: "" });
}));

// (a process for each session: the library is loaded once in one)
const session = (cells: [string, string][]): string[] => {
  const program = `const { notebookSession } = require(${JSON.stringify(join(__dirname, "../src/notebook-session.js"))});
(async () => { const msgs = [], out = []; const s = notebookSession((m) => msgs.push(m), { captureStreams: true }); await s.ready; let id = 0;
for (const [mode, code] of ${JSON.stringify(cells)}) { msgs.length = 0; await s.handle({ id: ++id, code, [mode]: true }); out.push(msgs.map((m) => m.text ?? "").join("").trim()); }
process.stdout.write(JSON.stringify(out)); process.exit(0); })();`;
  const r = spawnSync(process.execPath, ["-e", program], { encoding: "utf8", input: "" });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};

test("a notebook: Python's import first, then Sage cells; and a Sage cell first, where the import says whose numbers they are", () => {
  assert.deepEqual(session([["python", "from sage.all import *\nd = matrix(ZZ, 2, 2, [2, 4, 6, 9]).det()\nprint(d/4, 1/2)"], ["sage", "print(moebius.range(1, 5), d/4, 1/2, 2^3, (12).factor(), (48/175).prime_to_S_part([2, 5]), discrete_log(1, GF(7)(3)))"], ["python", "print(d/4, 1/2, moebius.range(1, 5))"]]),
    ["-3/2 0.5", "[1, -1, -1, 0] -3/2 1/2 8 2^2 * 3 3/7 0", "-3/2 0.5 [1, -1, -1, 0]"]);
  const note = "Whole numbers in this session are Python's, also those that Sage's functions give: 1/2 is 0.5. Write QQ(a)/b, or use a Sage cell.";
  assert.deepEqual(session([["sage", "print(1/2)"], ["python", "from sage.all import *\nprint(QQ(3)/4)"], ["python", "import sage.all"], ["sage", "from sage.all import *\nprint(3/4)"]]),
    ["1/2", "3/4\n" + note, "", "3/4"]);
  // (whichever way it is written)
  assert.deepEqual(session([["sage", "print(1/2)"], ["python", "x = 'import sage'"], ["python", "import math, sage.all as a\nprint(a.gcd(3, 6)/2)"]]), ["1/2", "", "1.5\n" + note]);
});

test("a notebook: a Sage cell adds Sage's names and keeps the person's", () => {
  const line = "print(gcd(3, 6)/2, lcm(4, 6)/5, xgcd(4, 6)[0]/4, divisors(6)[0]/4, euler_phi(5)/3, floor(5/2)/4)", exact = "3/2 12/5 1/2 1/4 4/3 1/2";
  assert.deepEqual(session([["python", "from sage.all import *\nn = 6; e = 0.1\ndef area(k): return n*k\n" + line], ["sage", "print(1/2, e*2, parent(1), pow(2, -1), factorial(3)/4)"],
    ["python", line + "\nprint(area(2), e*2)"], ["python", "from sage.all import *\n" + line]]),
    [exact, "1/2 0.2 Integer Ring 1/2 3/2", exact + "\n12 0.2", exact]);
  // (Python's own numbers in a Python cell, after a Sage cell too)
  const own = "print(pow(2, -1), pow(2, 3, -5), parent(1) is int, factorial(3)/4, sage_eval('2')/3, sage_eval('pow(2, -1)'))", python = "0.5 -2 True 1.5 2/3 1/2";
  assert.deepEqual(session([["python", "from sage.all import *\n" + own], ["sage", "print(1/2)"], ["python", own]]), [python, "1/2", python]);
  // (what the person has bound, by hand or by an import, before the first Sage cell)
  const names = "print(x, n, e*2)", math = "print(gcd(4, 6), floor(-2.5), e, gcd(3, 6)/2)";
  for (const first of ["", "from sage.all import *\n"]) {
    assert.deepEqual(session([["python", first + "x = 5; n = 6; e = 0.1\n" + names], ["sage", "plot(sin(1), (0, 1)); " + names], ["python", names]]), ["5 6 0.2", "5 6 0.2", "5 6 0.2"]);
    assert.deepEqual(session([["python", first + "from math import *\n" + math], ["sage", "print(1/2, factor(12))"], ["python", math]]),
      ["2 -3 2.718281828459045 1.5", "1/2 2^2 * 3", "2 -3 2.718281828459045 1.5"]);
  }
  assert.deepEqual(session([["python", "x = 5"], ["sage", "print(x, 1/2, gcd(4, 6), n(1/4))"], ["python", "print(x)"]]), ["", "5 1/2 2 0.250000000000000", "5"]);
  // (Magma's names aren't the person's)
  assert.deepEqual(session([["magma", "print 1+1;"], ["python", "n = 6"], ["sage", "print(PolynomialRing(QQ,'t').gen() + 1, ComplexField(100)(1, 2).real(), RealField(100)(1)/3, n, GF(5)(3)/2, EllipticCurve([0, 1]).torsion_order())"]]),
    ["2", "", "t + 1 1.0000000000000000000000000000 0.33333333333333333333333333333 6 4 6"]);
  // (a module's names only, and the person's functions of the same names)
  assert.deepEqual(session([["python", "import sage.all as a\ndef gcd(a, b): return 'mine'"], ["sage", "print(gcd(4, 6), lcm(4, 6)/5)"], ["python", "print(gcd(4, 6), lcm(4, 6)/5, a.gcd(4, 6)/4)"]]),
    ["", "mine 12/5", "mine 12/5 1/2"]);
});

test("a notebook: a function answers by the language it is written in, whichever cell calls it", () => {
  const define = (n: string) => `def ${n}(): return pow(10, -1)**2 == pow(10, -2), parent(1) is int, factorial(3)/4, sqrt(4).parent() is SR
${n}l = lambda: pow(2, -1)/4
class ${n.toUpperCase()}:
    def m(self): return pow(2, -1)/4
def ${n}c(): return list(map(pow, [10, 2], [-1, -1])), sorted([10, 5], key=lambda k: pow(k, -1)**2 == 1/100), [str(t) for t in map(parent, [1])]
def ${n}h(n):
    for i in range(n):
        if pow(10, -1)**2 != pow(10, -2): return "differ"
    return "equal"`;
  const show = (n: string) => `print(${n}(), ${n}l(), ${n.toUpperCase()}().m(), ${n}c(), ${n}h(3000))`;
  const python = `(False, True, 1.5, True) 0.125 0.125 ([0.1, 0.5], [10, 5], ["<class 'int'>"]) differ`, sage = "(True, False, 3/2, False) 1/8 1/8 ([1/10, 1/2], [5, 10], ['Integer Ring']) equal";
  assert.deepEqual(session([["python", "from sage.all import *\n" + define("p") + "\n" + show("p")], ["sage", define("s") + "\n" + show("s") + "\n" + show("p")], ["python", show("s") + "\n" + show("p")], ["sage", show("p") + "\n" + show("s")]]),
    [python, sage + "\n" + python, sage + "\n" + python, python + "\n" + sage]);
  // (a string that eval or exec runs is Python's, as in Sage; the person's own values under these names stay; an import's names)
  const own = `parent = {1: 0}
def tree(parent, pow=3): return parent[1] + pow
class T:
    parent = 7
    def sqrt(self, sqrt=4): return sqrt
def g():
    global pow
    pow = 5
print(tree({1: 5}), tree(parent=[1, 2]), [parent for parent in (1, 2)], T.parent, T().sqrt(), dict(sqrt=3))
g(); print(pow); del pow
print(pow(2, -1), eval('pow(2, -1)'), sage_eval('pow(2, -1)'))
from sage.all import sqrt as s, factorial, parent
print(s(4).parent(), factorial(3)/4, parent(1), eval('parent(1)'))
from math import *
print(sqrt(4), pow(2, -1))
def factorial(n): return 'mine'
print(factorial(3))`;
  assert.deepEqual(session([["python", "from sage.all import *"], ["sage", own]]), ["", `8 5 [1, 2] 7 4 {'sqrt': 3}\n5\n1/2 0.5 1/2\nInteger Ring 3/2 Integer Ring <class 'int'>\n2.0 0.5\nmine`]);
  // (the names read through the module, whoever calls)
  for (const [imported, m] of [["import sage.all as s", "s"], ["import sage.all", "sage.all"]]) {
    const body = `return ${m}.parent(1), ${m}.sqrt(4).parent(), ${m}.factorial(3).parent(), ${m}.sage_eval('pow(2, -1)'), ${m}.gcd(4, 6), list(map(${m}.parent, [1])), ${m}.sqrt(*[4], extend=True).parent()`;
    const inSage = "(Integer Ring, Integer Ring, Integer Ring, 1/2, 2, [Integer Ring], Integer Ring)", inPython = "(<class 'int'>, Symbolic Ring, 1/2, [<class 'int'>])";
    assert.deepEqual(session([["python", `${imported}\ndef p(): return ${m}.parent(1), ${m}.sqrt(4).parent(), ${m}.sage_eval('pow(2, -1)'), list(map(${m}.parent, [1]))`], ["sage", `def g(): ${body}\nprint(g(), p())`], ["python", "print(g(), p())"]]),
      ["", inSage + " " + inPython, inSage + " " + inPython]);
    assert.deepEqual(session([["python", imported], ["sage", `def g(): ${body}`], ["python", "print(g())"]]), ["", "", inSage]);
  }
  // (and pickle finds them)
  const kept = "import pickle\nprint([pickle.loads(pickle.dumps(f)) is f for f in (pow, sqrt, parent, factorial, sage_eval)], factorial(3).parent())";
  assert.deepEqual(session([["python", "from sage.all import *\n" + kept.replace(", factorial(3).parent()", "")], ["sage", kept]]), ["[True, True, True, True, True]", "[True, True, True, True, True] Integer Ring"]);
  // (one of Sage's Integers among the three decides a power modulo m)
  assert.deepEqual(session([["python", "from sage.all import *\nprint(pow(2, gcd(3, 6), -5), pow(2, 3, ZZ(-5)), pow(2, ZZ(-1), 5), pow(2, 3, -5), parent(pow(2, ZZ(3), 5)))"]]), ["3 3 3 -2 Integer Ring"]);
});
