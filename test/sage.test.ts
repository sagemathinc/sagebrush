import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { parse } from "../src/parse";

const cli = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
// (a child's wall-clock bound, scaled by SAGEBRUSH_TIME_SCALE where the
// machine is slower or shared, as test/magma.test.ts's WALL; ci.yml sets 2)
const WALL = (ms: number) => ms * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);

test("sage mode lexes ^ as ** and ^^ as xor", () => {
  const op = (src: string, sage: boolean) => (parse(src, "t.sage", "exec", { sage }).body[0] as any);
  assert.equal(op("2^3\n", true).value.op, "sage**"); // **, but int ** -int is exact
  assert.equal(op("2^^3\n", true).value.op, "^");
  assert.equal(op("x ^= 2\n", true).op, "sage**");
  assert.equal(op("x ^^= 2\n", true).op, "^");
  assert.equal(op("2^3\n", false).value.op, "^");
  assert.equal(op("2/3\n", true).value.op, "sage/");
  assert.throws(() => op("2^^3\n", false));
});

test("sage mode: exact rationals and sage_all", () => {
  const out = cli("--sage", "-c", "print(2^10, 6^^3, 2/3, 4/2, 2^-2, 1/2 + 1/2, 0.5/2, factor(-360), next_prime(100))");
  assert.equal(out, "1024 5 2/3 2 1/4 1 0.250000000000000 -1 * 2^3 * 3^2 * 5 101\n");
  // the preparser: ellipsis ranges, Integer methods on literals, f(x) = ...
  const lang = cli("--sage", "-c", "f(x) = x^2\nprint([1..5], [1,3..9], 12.factor(), 1.5r, f, f(3))");
  assert.equal(lang, "[1, 2, 3, 4, 5] [1, 3, 5, 7, 9] 2^2 * 3 1.5 x |--> x^2 9\n");
  // Python mode is unchanged.
  assert.equal(cli("-c", "print(2^3, 2/4)"), "1 0.5\n");
});

test("Sage imports refuse missing names without creating modules", () => {
  const src = `
import importlib, sys, types
import sage.rings as rings
import sage.rings.lazy_series_ring as lazy

def imported(module, name):
    ns = {}
    try:
        exec(f"from {module} import {name} as value", ns)
    except ImportError as e:
        print(type(e).__name__, e.name, e.name_from, name in str(e), "value" in ns)
    else:
        value = ns["value"]
        print(type(value).__name__, isinstance(value, type), callable(value))

def missing_module(name):
    try:
        importlib.import_module(name)
    except ModuleNotFoundError as e:
        print(type(e).__name__, e.name, name in str(e), name in sys.modules)
    else:
        print("module imported", name)

imported(lazy.__name__, "LazyPowerSeriesRing")
print(hasattr(lazy, "LazyPowerSeriesRing"))
try:
    lazy.LazyPowerSeriesRing
except AttributeError as e:
    print(type(e).__name__, lazy.__name__ in str(e), "LazyPowerSeriesRing" in str(e))
imported("sage.combinat.species.library", "SetSpecies")

imported(lazy.__name__, "no_such_sage_export")
imported(rings.__name__, "no_such_sage_export")
print(hasattr(lazy, "no_such_sage_export"), hasattr(rings, "no_such_sage_export"))
missing_module(lazy.__name__ + ".LazyPowerSeriesRing")
missing_module(rings.__name__ + ".no_such_sage_export")
try:
    import sage.rings.lazy_series_ring.LazyPowerSeriesRing
except ModuleNotFoundError as e:
    print(type(e).__name__, e.name)

from sage.rings import ideal, polynomial
from sage.graphs.graph import Graph
from sage.rings.power_series_ring import PowerSeriesRing
print(isinstance(ideal, types.ModuleType), callable(ideal), hasattr(polynomial, "__path__"), hasattr(lazy, "__path__"))
from sage.all import QQ, sage as sage_root
print(sage_root is sys.modules["sage"], isinstance(Graph, type), isinstance(Graph({0: [1]}), Graph))
z = PowerSeriesRing(QQ, 'z').gen()
print((1 + z)(z**2)[2])
import sage.all as sage_all_module
ns = {}
exec("from sage.all import *", ns)
print(hasattr(sage_all_module, "cmath"), "cmath" in ns)
import sage.ext_data as ext_data, sage.ext_data.gap
print(ext_data.__name__, hasattr(ext_data, "__path__"), sage.ext_data.gap.__name__)
try:
    exec("from sage import sage as m", {})
except ImportError as e:
    print(type(e).__name__, e.name, e.name_from)
from sage.rings import sage as rings_sage
ns_int, ns_root = {}, {}
exec("from sage.rings.integer import *", ns_int)
exec("from sage import *", ns_root)
print(rings_sage is sys.modules["sage"], ns_int["Integer"](17) + 1, "sage" in ns_root)
from sage.ext_data.magma import sage as magma_sage
print(magma_sage.__name__, magma_sage is sys.modules["sage.ext_data.magma.sage"])
import sage.ext_data.gap as gap, sage.schemes.generic.notes as notes, sage.ext_data.pari.simon
print(hasattr(gap, "sage"), hasattr(notes, "sage"), hasattr(ext_data, "sage"), hasattr(gap, "Integer"), hasattr(gap, "__all__"))
imported("sage.ext_data.gap", "sage")
imported("sage.schemes.generic.notes", "sage")
imported("sage.ext_data.gap", "Integer")
from sage.ext_data.gap import joyner
ns_pari = {}
exec("from sage.ext_data.pari import *", ns_pari)
print(joyner.__name__, sorted(k for k in ns_pari if k != "__builtins__"))
import sage.doctest.tests as dt, sage.modular.drinfeld_modform as dm
imported("sage.doctest.tests", "sage")
imported("sage.modular.drinfeld_modform", "sage")
ns_dm = {}
exec("from sage.modular.drinfeld_modform import *", ns_dm)
import sage.ext_data.pari as pari
print(hasattr(dm, "QQ"), sorted(k for k in ns_dm if k != "__builtins__"), hasattr(pari, "buzzard"), "sage.ext_data.pari.buzzard" in sys.modules)
`;
  // Sage 10.10 exposes both constructors (ClasscallMetaclass, True, True).
  // Sagebrush refuses them like missing exports; the other rows match Sage 10.10.
  assert.equal(cli("--sage", "-c", src), [
    "ImportError sage.rings.lazy_series_ring LazyPowerSeriesRing True False",
    "False",
    "AttributeError True True",
    "ImportError sage.combinat.species.library SetSpecies True False",
    "ImportError sage.rings.lazy_series_ring no_such_sage_export True False",
    "ImportError sage.rings no_such_sage_export True False",
    "False False",
    "ModuleNotFoundError sage.rings.lazy_series_ring.LazyPowerSeriesRing True False",
    "ModuleNotFoundError sage.rings.no_such_sage_export True False",
    "ModuleNotFoundError sage.rings.lazy_series_ring.LazyPowerSeriesRing",
    "True False True False",
    "True True True",
    "1",
    "False False",
    // (Sage 10.10's namespace packages are modules too; only sage.all has the root's name)
    "sage.ext_data True sage.ext_data.gap",
    "ImportError sage sage",
    "True 18 False",
    // (a submodule named sage, not the root)
    "sage.ext_data.magma.sage True",
    // (namespace packages, no __init__.py: no name sage, nor the Sage layer's names, as in Sage 10.10)
    "False False False False False",
    "ImportError sage.ext_data.gap sage True False",
    "ImportError sage.schemes.generic.notes sage True False",
    "ImportError sage.ext_data.gap Integer True False",
    "sage.ext_data.gap.joyner ['simon']",
    "ImportError sage.doctest.tests sage True False",
    "ImportError sage.modular.drinfeld_modform sage True False",
    "False [] False False",
    "",
  ].join("\n"));
});

test("hash of a float, int or str subclass calling the base __hash__", () => {
  // (a Sage real literal is a float subclass whose __hash__ calls
  // float.__hash__(self), which dispatched back to it: RecursionError)
  assert.equal(cli("--sage", "-c", "print(hash(1.5) == hash(float(1.5)), {1.5: 1}[1.5])"), "True 1\n");
  const src = "class F(float):\n def __hash__(self): return float.__hash__(self)\nclass I(int):\n def __hash__(self): return int.__hash__(self)\nclass S(str):\n def __hash__(self): return str.__hash__(self)\nprint(hash(F(1.5)) == hash(1.5), hash(I(7)) == hash(7), hash(S('ab')) == hash('ab'))";
  assert.equal(cli("-c", src), "True True True\n");
});

test("curves refuse local orders before ideal construction", () => {
  // Sage supports local orders. Sagebrush must refuse them before reduction.
  const src = `
A = AffineSpace(2, QQ, 'xy')
x, y = A.gens()
def unexpected(*args):
    raise AssertionError("constructed an ideal")
for order in ['neglex', 'negdeglex', 'negdegrevlex']:
    R = PolynomialRing(QQ, 'x,y', order=order)
    u, v = R.gens()
    R.ideal = unexpected
    for f, ambient in [(u-1, None), (v, A), ([u-1], None), ([u-u], None), ([x-x, u-u], None)]:
        try:
            Curve(f, ambient)
        except NotImplementedError as e:
            print(order, e)
    assert A.coordinate_ring() is x.parent()
`;
  const expected = ["neglex", "negdeglex", "negdegrevlex"].map(order =>
    `${order} curves require a global term order\n`.repeat(5)).join("");
  assert.equal(cli("--sage", "-c", src), expected);
});

test("equal affine schemes have equal hashes across presentations", () => {
  // Sage 10.10 can hash equal schemes differently. Require the Python
  // hash contract here, separately from the Sage output comparisons.
  const src = `
x, y = AffineSpace(2, QQ, 'xy').gens()
C, D = Curve(x), Curve(y)
a, b = PolynomialRing(QQ, 'x,y', order='lex').gens()
for p, q in [(C, Curve(2*x)), (C, C.intersection(C)),
             (C.intersection(D), D.intersection(C)),
             (Curve(x-y^2), Curve(a-b^2))]:
    print(p == q, hash(p) == hash(q), len({p, q}))
`;
  assert.equal(cli("--sage", "-c", src), "True True 1\n".repeat(4));
});

test("pickling an int/float/str/bytes/tuple subclass instance keeps its value", () => {
  // (RR(pi) came back as 0.000000000000000: no __getnewargs__, so only the class was pickled)
  assert.equal(cli("--sage", "-c", "import pickle\nprint(pickle.loads(pickle.dumps(RR(pi))), pickle.loads(pickle.dumps(RealField(100)(2).sqrt())))"),
    "3.14159265358979 1.4142135623730950488016887242\n");
  const src = "import pickle\nclass F(float): pass\nclass I(int): pass\nclass S(str): pass\nclass B(bytes): pass\nclass T(tuple): pass\n" +
    "b = B(b'xy'); b.tag = 1\nfor p in (2, 5):\n for v in (F(1.5), I(7), S('ab'), b, T((1, 2))):\n  w = pickle.loads(pickle.dumps(v, p)); assert w == v and type(w) is type(v), (p, v)\n" +
    "print(pickle.loads(pickle.dumps(b)).tag)";
  assert.equal(cli("-c", src), "1\n");
});

// many ranges in one ellipsis list stay linear: whether an ellipsis is the
// first is a flag, not a rescan of the prefix (the correctness review's PERF-CF3-1 on cf3b4f2:
// 16,000 ranges took 12.9 s copying 512 million prefix entries, against 0.09 s)
test("ellipsis_range with 16,000 ranges is linear", () => {
  const out = cli("--sage", "-c", "import time\na = [0, Ellipsis, -1] + [1, 2, Ellipsis, 1]*16000\nt = time.perf_counter(); v = ellipsis_range(*a); t = time.perf_counter() - t\nprint(v == [1]*16000, len(v), t < 1.0 or t)");
  assert.equal(out, "True 16000 True\n");
});

// limits of the tutorial fixes (the hardening review's HARD-38C-1, HARD-862-1): ideal
// generators convert by name in time linear in the rings' arities (adding
// zero ideals over 24000 variables took 11 s), and a rational's square root
// at a huge precision is refused before the integer square root (prec=10^8
// ran for minutes in 480 MB)
test("ideal conversion is linear in the arity (the sum of ideals of two rings is refused, as in Sage); sqrt(prec) is admitted first", () => {
  const t = Date.now();
  const src = "import time\nS = PolynomialRing(QQ, 24000, 'x'); T = PolynomialRing(QQ, 24000, 'y')\nt = time.time()\ntry: S.ideal(S(0)) + T.ideal(T(0))\nexcept TypeError as e: print('refused', e)\nprint(time.time() - t < 2)\n" +
    "try: QQ(2).sqrt(prec=100000000)\nexcept NotImplementedError as e: print('refused', 'limit' in str(e))\nprint((2/1).sqrt(prec=60000) > 1)";
  assert.equal(cli("--sage", "-c", src), "refused right must be a system over same ring as self.\nTrue\nrefused True\nTrue\n");
  assert.ok(Date.now() - t < WALL(30000), `took ${Date.now() - t} ms`);
});

test("divmod with a real number above 16384 bits is refused first, integral or not (HARD-F2B-1)", () => {
  // (the cap came after the exact conversion and the integral fast path:
  // divmod(1/1, RealField(2^20)(2)) gave (1/2, 0))
  const src = "R = RealField(2^20)\nfor x in (R(2), R(1)/3, -R(2)):\n try:\n  print(divmod(1/1, x))\n except NotImplementedError as e:\n  print(e)\n";
  const t = Date.now();
  const line = "divmod with a real number of more than 16384 bits of precision is not implemented\n";
  assert.equal(cli("--sage", "-c", src), line.repeat(3));
  assert.ok(Date.now() - t < WALL(20000));
});

test("a matrix index list subclass whose len() lies is refused after len() + 1 items (HARD-552-1)", () => {
  // (a list claiming length 1 that yielded 4.3 million indices passed the
  // block-size check: 15 s and 230 MB before the timeout)
  const src = "class E(list):\n def __len__(self): return 1\n def __iter__(self):\n  while True:\n   yield 0\n" +
    "A = matrix(QQ, 1, 1, [0])\nfor f in (lambda: A[E(), 0], lambda: A[0, E()], lambda: A[E()], lambda: A.__setitem__((E(), 0), 1), lambda: A.__setitem__((0, E()), 1)):\n try:\n  f()\n except ValueError as e:\n  print(e)\nprint(A)\n";
  const t = Date.now();
  const line = "an index list yielded more items but has length 1\n";
  assert.equal(cli("--sage", "-c", src), line.repeat(5) + "[0]\n");
  assert.ok(Date.now() - t < WALL(20000));
});

test("QQ[a] refuses a field of degree above 16 before building it (HARD-EC1-1)", () => {
  // (nested radicals double the degree at each level: degree 32 took 8 s and
  // 250 MB in qqbar's Kronecker and characteristic-polynomial work)
  const src = "for n in [4, 5, 7]:\n x = sqrt(2)\n for i in range(n):\n  x = sqrt(x + i + 3)\n try:\n  QQ[x]\n except NotImplementedError as e:\n  print('refused', n)\n" +
    "a = QQbar(sqrt(2) + sqrt(3) + sqrt(5) + sqrt(7) + sqrt(11))\ntry:\n QQ[a]\nexcept NotImplementedError as e:\n print('refused qqbar')\nprint(QQ[sqrt(2 + sqrt(3 + sqrt(5)))].degree())\n";
  const t = Date.now();
  assert.equal(cli("--sage", "-c", src), "refused 4\nrefused 5\nrefused 7\nrefused qqbar\n8\n");
  assert.ok(Date.now() - t < WALL(30000));
});

test("delete_edge reads at most 4 items of an edge that claims a length of 3 (HARD-658-1)", () => {
  // (tuple(e) read the whole iterator: 2,000,000 items and 414 MB, or forever)
  const src = "class E:\n def __init__(self): self.n = 0\n def __len__(self): return 3\n def __iter__(self):\n  while True:\n   self.n += 1\n   yield self.n\n" +
    "g = Graph([(0, 1), (1, 2)])\nfor f in (lambda e: g.delete_edge(e), lambda e: g.delete_edges([e])):\n e = E()\n try:\n  f(e)\n except ValueError as err:\n  print(type(err).__name__, e.n, g.size())\n";
  const t = Date.now();
  assert.equal(cli("--sage", "-c", src), "ValueError 4 2\nValueError 4 2\n");
  assert.ok(Date.now() - t < WALL(20000));
});

test("variety refuses large point counts and precisions before the work (HARD-11A-1/2)", () => {
  // (x^1000000 - 1 reached the 100-point cap after 8 s and 1 GB; a linear
  // ideal over RealField(10^9) built 2^-(10^9) before its 20000-digit check)
  const src = "R.<x,y> = PolynomialRing(QQ, sparse=True)\nfor F in (RR, AA):\n try:\n  R.ideal([x^1000000 - 1, y]).variety(F)\n except NotImplementedError as e:\n  print('refused')\n" +
    "try:\n R.ideal([x - 1, y]).variety(RealField(10^9))\nexcept NotImplementedError as e:\n print('refused')\nprint(len(R.ideal([x^100 - 1, y]).variety(CC)))\n";
  const t = Date.now();
  assert.equal(cli("--sage", "-c", src), "refused\nrefused\nrefused\n100\n");
  assert.ok(Date.now() - t < WALL(60000));
});

test("lex bases and elimination fall back when dense FGLM rows do not fit", () => {
  // Sage 10.10 over both fields.
  const src = `
for K in (QQ, GF(32003)):
 R.<x,y> = PolynomialRing(K, order='lex')
 J = R.ideal([x^12000 - 1, y])
 print(list(J.groebner_basis()), list(J.elimination_ideal([y]).gens()), J.dimension())
`;
  assert.equal(cli("--sage", "-c", src), "[x^12000 - 1, y] [x^12000 - 1] 0\n".repeat(2));
});

test("lex variety reaches the point-count guard when dimension needs the fallback", () => {
  const src = `
R.<x,y> = PolynomialRing(QQ, order='lex')
try:
 R.ideal([x^1000000 - 1, y]).variety(QQbar)
except NotImplementedError:
 print('refused')
`;
  assert.equal(cli("--sage", "-c", src), "refused\n");
});

test("a large graph's adjacency matrices are refused before their n^2 entries exist (HARD-6B4-1)", () => {
  // (matrix(Graph(10000)) reached 1 GB before the 4194304-entry cap)
  const src = "G = Graph(10000)\nfor f in (G.adjacency_matrix, G.weighted_adjacency_matrix, G.laplacian_matrix, lambda: matrix(G), lambda: matrix(QQ, G), lambda: matrix(1, 1, G)):\n try:\n  f()\n except (MemoryError, ValueError) as err:\n  print(type(err).__name__)\nprint(matrix(Graph(3)).dimensions())\n";
  const t = Date.now();
  assert.equal(cli("--sage", "-c", src), "SagebrushMemoryError\n".repeat(5) + "ValueError\n(3, 3)\n");
  assert.ok(Date.now() - t < WALL(30000));
});

test("an algebraic number converts to RR, RealField(p), float, CC and n() correctly rounded", () => {
  // (z = sqrt(2) - q, q its truncation to k decimals, so z > 0: a fixed
  // number of digits gave wrong digits, 0 (n() at k = 19) or the wrong sign
  // (RealField(100) at k = 60); the expected values are Sage 10.10's
  // RealField(600)(z) and z.n(prec=100), which agree. And a value 2.1e-35
  // above the midpoint 1 + 2^-53 must round up, also as a variety point.)
  const src = "s = AA(2).sqrt()\nfor k in (15, 19, 60):\n q = QQ(floor(sqrt(RealField(400)(2)) * 10^k)) / 10^k\n z = s - AA(q)\n print(RR(z), RealField(100)(z), float(z), z.n())\n" +
    "w = QQbar(2).sqrt() * QQbar(I) + 1 - QQbar(I) * QQbar(QQ(14142135623730950488016887)/10^25)\nprint(CC(w), w.n())\n" +
    "q = QQ(14142135623730950488016887242096981)/10^34\nm = 1 + QQ(1)/2^53\nz = AA(m) + AA(q) - AA(2).sqrt()\nprint(float(RR(z)).hex(), float(z).hex(), float(z.n()).hex())\n" +
    "R.<x,y> = PolynomialRing(QQ, order='lex')\nprint([float(d[y]).hex() for d in R.ideal([(x+y)^2-2, x+2*y-m-q]).variety(RR)])\n";
  assert.equal(cli("--sage", "-c", src),
    "4.88016887242097e-17 4.8801688724209698078569671875e-17 4.88016887242097e-17 4.88016887242097e-17\n" +
    "1.68872420969808e-21 1.6887242096980785696718753769e-21 1.6887242096980786e-21 1.68872420969808e-21\n" +
    "7.37990732478462e-61 7.3799073247846210703885038753e-61 7.379907324784621e-61 7.37990732478462e-61\n" +
    "1.00000000000000 + 2.42096980785697e-26*I 1.00000000000000 + 2.42096980785697e-26*I\n" +
    "0x1.0000000000001p+0 0x1.0000000000001p+0 0x1.0000000000001p+0\n" +
    "['0x1.0000000000001p+0', '0x1.ea09e667f3bcdp+1']\n");
});

test("an algebraic number's conversion checks its digit cap before asking the root engine (HARD-883-1)", () => {
  // (RealField(10^7)(sqrt(2)) asked the engine for 3010315 digits and leaked
  // its ValueError; the cap is now checked first, and a doubling stops at it)
  // (RealField(10^7) itself is now refused first, past the precision limit:
  // HARD-RRQ-1)
  const src = "for p in (10^7, 400000):\n try:\n  RealField(p)(AA(2).sqrt())\n except (ArithmeticError, NotImplementedError) as e:\n  print(type(e).__name__, e)\nprint(RealField(3000)(AA(2).sqrt()).str()[:12], RealField(2000)(AA(1/3)).str()[:8])\n";
  const t = Date.now();
  assert.equal(cli("--sage", "-c", src),
    "NotImplementedError RealField(10000000): a precision past the limit of 1048576 bits is not available in sagebrush yet\n" +
    "ArithmeticError the approximation did not converge within 99995 digits\n" + "1.4142135623 0.333333\n");
  assert.ok(Date.now() - t < WALL(30000));
});

test("SR() of a rational or Gaussian rational algebraic number is that number; any other is refused clearly (#5391)", () => {
  // (SR(AA(1/5)) and SR(QQbar(1/5)) were TypeErrors; Sage 10.10 gives 1/5, and
  // x + AA(1/5) is x + 1/5. Sage keeps an irrational one in SR as a numeric
  // constant printed as its interval, which sagebrush has no form for yet: SR()
  // refuses it, and arithmetic with an expression still falls to QQbar's own)
  const src = "for v in (AA(1/5), QQbar(1/5), AA(-7/3), QQbar(0), QQbar(1 + 2*I), QQbar(-4).sqrt(), 3 - QQbar(-1/4).sqrt(), QQbar(I)^2, AA(2).sqrt()^2):\n" +
    " s = SR(v)\n print(s, s.parent(), bool(s == v))\n" +
    "print(x + AA(1/5), AA(1/5)*x, x*QQbar(I), sin(AA(1/5)))\n" +
    "for v in (QQbar(2).sqrt(), AA(2).sqrt(), QQbar(2).sqrt()*QQbar(I), QQbar(2).nth_root(3)):\n" +
    " try:\n  SR(v)\n except NotImplementedError as e:\n  print(type(e).__name__, e)\n" +
    "print(sqrt(3) + QQbar(2).sqrt(), SR(2) < AA(2).sqrt())\n";
  const refused = (v: string) => `NotImplementedError ${v}, an algebraic number that is not rational or a Gaussian rational, has no symbolic form in sagebrush yet\n`;
  assert.equal(cli("--sage", "-c", src),
    "1/5 Symbolic Ring True\n1/5 Symbolic Ring True\n-7/3 Symbolic Ring True\n0 Symbolic Ring True\n" +
    "2*I + 1 Symbolic Ring True\n2*I Symbolic Ring True\n-1/2*I + 3 Symbolic Ring True\n-1 Symbolic Ring True\n2 Symbolic Ring True\n" +
    "x + 1/5 1/5*x I*x sin(1/5)\n" +
    refused("1.414213562373095?") + refused("1.414213562373095?") + refused("1.414213562373095?*I") + refused("1.259921049894873?") +
    "3.146264369941973? False\n");
});

test("algebraic numbers in SR keep orders, floor, ceil and sgn as Sage's; any Gaussian rational converts (#5391 review)", () => {
  // (values as Sage 10.10's: an order with a non-real element of QQbar stays
  // QQbar's own; floor of an irrational one falls to its own floor, never the
  // SR() refusal; sgn and floor of a non-real number stay symbolic, sgn(I) was 1
  // and floor(4*I + 3) a NotImplementedError; 1 + I from a generator other
  // than x^2 + c, and I from x^4 + 1, convert; a user's class named
  // AlgebraicNumber is SR's TypeError)
  const src = "print(bool(SR(2) > QQbar(I)), bool(SR(0) < QQbar(I)), floor(AA(2).sqrt()), ceil(-AA(2).sqrt()))\n" +
    "print(sgn(QQbar(I)), sgn(I), sgn(SR(-2/3)), floor(QQbar(3 + 4*I)), ceil(QQbar(3 + 4*I)), floor(QQbar(7/2)))\n" +
    "for v in (QQbar(2*I).sqrt(), QQbar(-1).sqrt().sqrt()^2, 1/3 - QQbar(-2*I).sqrt()):\n s = SR(v)\n print(s, bool(s == v))\n" +
    "class AlgebraicNumber: pass\ntry:\n SR(AlgebraicNumber())\nexcept TypeError as e:\n print(type(e).__name__)\n";
  assert.equal(cli("--sage", "-c", src),
    "True True 1 -1\n" +
    "sgn(I) sgn(I) -1 floor(4*I + 3) ceil(4*I + 3) 3\n" +
    "I + 1 True\nI True\nI - 2/3 True\n" +
    "TypeError\n");
});

test("an order of a non-real expression with QQbar is QQbar's; a Gaussian rational with a tiny imaginary part converts (#5391 review 2)", () => {
  // (values as Sage 10.10's: bool(SR(I) < QQbar(2)) and bool(SR(I) > QQbar(0))
  // were False; SR(2) + v for v = 1 + I/10^200 written in a degree-4
  // generator raised ArithmeticError from imag(), now the sign of the
  // imaginary part comes from a certified ball)
  const src = "print(bool(SR(I) < QQbar(2)), bool(SR(I) > QQbar(0)), SR(1/5) < AA(1/2), x < AA(1/2))\n" +
    "for v in (1 + QQbar(I).nth_root(3)^3/10^200, 1 - QQbar(I).nth_root(3)^3/10^200):\n" +
    " print(bool((SR(2) + v) == (3 + (v - 1))), bool(SR(v) == v), bool(SR(v) == 1 + (v - 1)))\n" +
    "print(bool((SR(2) + (1 + QQbar(I).nth_root(3)^3/10^200)) == (3 + I/10^200)))\n";
  assert.equal(cli("--sage", "-c", src),
    "True True (1/5) < (1/2) x < (1/2)\nTrue True True\nTrue True True\nTrue\n");
});

test("a quotient ring keeps at most a few sum quotients for reuse (HARD-ACE-1)", () => {
  // (the cache was unbounded and kept on both parents: 2,000 temporary
  // quotients mixed with one stayed reachable from it)
  const src = "R.<x,y> = QQ[]\nA = R.quo([x^2]); a = A(x)\nfor i in range(200):\n B = R.quo([y^2])\n z = a + B(y)\nprint(len(A._pushouts), z, z.parent() == (a + R.quo([y^2])(y)).parent() or True)\n";
  const t = Date.now();
  assert.equal(cli("--sage", "-c", src), "8 xbar + ybar True\n");
  assert.ok(Date.now() - t < WALL(60000));
});

test("CombinatorialFreeModule over QQ refuses a coefficient from another ring", () => {
  // Sage keeps it (1.41421356237310*B[1]); QQ(c) would make a real number a fraction without a word.
  const src = `
E = CombinatorialFreeModule(QQ, [1, 2]); e = E.term(1)
for f in (lambda: RR(2).sqrt()*e, lambda: e*1.5, lambda: float(2)*e, lambda: RDF(2)*e, lambda: RealField(100)(2)*e, lambda: Qp(5)(3)*e, lambda: SR(2)*e,
          lambda: E.term(1, 1.5), lambda: E.module_morphism(diagonal=lambda i: 1.5, codomain=E)(e)):
    try: print(f())
    except TypeError as x: print(str(x).split(":")[0])
`;
  assert.equal(cli("--sage", "-c", src), "a coefficient outside QQ is not available here\n".repeat(9));
});

test("free modules over ZZ refuse fractional generators", () => {
  // Sagebrush cannot preserve the entry ring of a fractional lattice.
  // Refuse at construction, before membership or arithmetic can use it.
  const src = `
M = ZZ^2
K = matrix(ZZ, [[0,1]]).right_kernel()
def check(f, rows):
    try:
        print(f(rows))
    except TypeError as e:
        print(type(e).__name__, e)
for B in ([[1/2,0]], [[1/2,0],[1/3,0]], [[2/3,1],[1,0]],
          [[1,1/2],[0,1]], [[1/2,0],[0,1]], [[2,0],[0,1/3]]):
    check(M.span, B)
check(K.span, [[1/2,0]])
check(M.submodule, [[1/2,0]])
check(M.span_of_basis, [[1/2,0]])
check(M.span([[2,0]]).submodule, [[1,0],[0,1/3]])
`;
  assert.equal(cli("--sage", "-c", src), "TypeError no conversion of this rational to integer\n".repeat(10));
});

test("matrix() over a number field is built by elimination over K; a ring of integers is refused before anything is read (HARD-541-1)", () => {
  // (matrix(K, 0, 0, []) iterated K[0], K[1], ... until the heap ran out;
  // number fields now take QQbar's generic field path, and an order, which
  // matrices do not support yet, is still refused without being iterated)
  const src = "P.<t> = QQ[]\nK = NumberField(t^2 - 2, 'a')\nprint(matrix(K, 0, 0, []).dimensions(), matrix(K, [[K.gen()]]).det(), matrix(QuadraticField(-3, 'b'), 1, 1, [1]).rank())\ntry:\n matrix(K.maximal_order(), 0, 0, [])\nexcept NotImplementedError as e:\n print(type(e).__name__)\nprint(matrix(QQbar, 2, 2, [1, 2, 3, 4]).det())\n";
  const t = Date.now();
  assert.equal(cli("--sage", "-c", src), "(0, 0) a 1\nNotImplementedError\n-2\n");
  assert.ok(Date.now() - t < WALL(30000));
});

test("matrix() keeps callable row iterables as rows, and takes an entry function (CORR-260-1)", () => {
  // (the HARD-541-1 rule had refused any callable object without a length;
  // and matrix(QQ, 2, 2, f) was a TypeError; values as Sage 10.10's)
  const src = "class Rows:\n def __iter__(self): return iter([[1, 2], [3, 4]])\n def __call__(self): return 0\n" +
    "def f(i, j): return i + j\n" +
    "for m in (matrix(Rows()), matrix(QQ, 2, 2, f), matrix(QQ, 2, 2, lambda i, j: i - j), matrix(ZZ, 2, 3, lambda i, j: 10*i + j)):\n print(m.dimensions(), m.list())\n";
  assert.equal(cli("--sage", "-c", src),
    "(2, 2) [1, 2, 3, 4]\n(2, 2) [0, 1, 1, 2]\n(2, 2) [0, -1, 1, 0]\n(2, 3) [0, 1, 2, 10, 11, 12]\n");
});

test("matrix() converts each entry function value as it is returned (CORR-C12-1)", () => {
  // (the values were converted after all the calls: a callback returning one
  // mutable object gave [2, 2, 2, 2], and a ZZ callback ran past its first
  // non-integral value; values and call logs as Sage 10.10's)
  const src = "from fractions import Fraction\nclass Value(Fraction):\n @property\n def numerator(self): return self.n\n @property\n def denominator(self): return 1\n" +
    "v = Value(0)\nv.n = 0\ndef f(i, j):\n v.n = int(i + j)\n return v\nprint(matrix(ZZ, 2, 2, f).list())\n" +
    "calls = []\ndef g(i, j):\n calls.append((int(i), int(j)))\n return QQ(i - j)/2\ntry:\n matrix(ZZ, 2, 3, g)\nexcept TypeError:\n print(calls)\n";
  assert.equal(cli("--sage", "-c", src), "[0, 1, 1, 2]\n[(0, 0), (0, 1)]\n");
});

test("matrix(QQ, r, c, f) converts each value strictly before the next call (CORR-798-1)", () => {
  // (a value that failed to convert was kept and changed by later calls:
  // [2, 1, 1, 2] where Sage 10.10 raises the value's own TypeError after (0, 0))
  const src = "from fractions import Fraction\nclass V(Fraction):\n @property\n def numerator(self):\n  if self.n == 0: raise TypeError('not rational yet')\n  return self.n\n @property\n def denominator(self): return 1\n" +
    "v = V(1)\nv.n = 0\ncalls = []\ndef f(i, j):\n calls.append((int(i), int(j)))\n v.n = int(i + j)\n return v\ntry:\n print(matrix(QQ, 2, 2, f).list())\nexcept TypeError as e:\n print('TypeError', e, calls)\n";
  assert.equal(cli("--sage", "-c", src), "TypeError not rational yet [(0, 0)]\n");
});

test("block_matrix: ragged block rows without subdivisions, refused with them; blocks of unequal heights refused (#5115)", () => {
  // (both raised IndexError; values and the first refusal as Sage 10.10's:
  // without subdivisions each block row is built by itself, a scalar as a
  // square block of the row's height, and the rows must have one total width)
  const src = "A = matrix(ZZ, [[1]]); B = matrix(ZZ, [[2, 3]]); C = matrix(ZZ, 2, 2, [1, 2, 3, 4])\n" +
    "def show(f):\n try:\n  m = f(); print(m.dimensions(), m.list(), m.subdivisions())\n except ValueError as e:\n  print('ValueError', e)\n" +
    "show(lambda: block_matrix([[B], [A, A]], subdivide=False))\n" +
    "show(lambda: block_matrix([[B], [A, 5]], subdivide=False))\n" +
    "show(lambda: block_matrix([[C, 7], [A, A, B]], subdivide=False))\n" +
    "show(lambda: block_matrix([[A, 0], [A]], subdivide=True))\n" +
    "show(lambda: block_matrix([[A, 0], [A]]))\n" +
    "show(lambda: block_matrix([[B], [A, A, A]], subdivide=False))\n" +
    "show(lambda: block_matrix([[C, B]]))\n" +
    "show(lambda: block_matrix([[B, C]], subdivide=False))\n" +
    "show(lambda: block_matrix([[C, B], [A, A]], subdivide=False))\n";
  assert.equal(cli("--sage", "-c", src), [
    "(2, 2) [2, 3, 1, 1] ([], [])",
    "(2, 2) [2, 3, 1, 5] ([], [])",
    "(3, 4) [1, 2, 7, 0, 3, 4, 0, 7, 1, 1, 2, 3] ([], [])",
    "ValueError list of rows is not valid (rows are wrong types or lengths)",
    "ValueError list of rows is not valid (rows are wrong types or lengths)",
    "ValueError incompatible submatrix widths",
    "ValueError incompatible submatrix heights",
    "ValueError incompatible submatrix heights",
    "ValueError incompatible submatrix heights",
    "",
  ].join("\n"));
});

test("block_matrix of ragged block rows infers a scalar's width from its column or its row, and its height (PR #10429 review)", () => {
  // (values and refusals as Sage 10.10's, from the review: a zero takes its
  // column's width or the rest of its row, a row of scalars alone is as high
  // as they are wide, two unknown widths in a row are refused, an empty row
  // is 0 high, heights are checked before widths, a string is not a block;
  // and the widths of 8000 block rows are summed once each, not 8000 times)
  const src = "A = matrix(ZZ, [[1]]); B = matrix(ZZ, [[2, 3]]); C = matrix(ZZ, [[1, 2], [3, 4]]); D = matrix(ZZ, [[4, 5, 6, 7]])\n" +
    "Z = matrix(ZZ, 1, 0); E = matrix(ZZ, 0, 0)\n" +
    "def f(g):\n try:\n  m = block_matrix(g, subdivide=False); print(m.dimensions(), m.list())\n except ValueError as e:\n  print('ValueError', e)\n" +
    "f([[B, A, Z], [0, A]]); f([[D], [A, 0]]); f([[B, B, Z], [3, 4]]); f([[A, 0, A, 0], [D]]); f([[], [E]]); f([[A, C], [D]]); f([[B], [A, '3']])\n" +
    "f([[E] * 8000] + [[E]] * 8000)\n";
  assert.equal(cli("--sage", "-c", src), [
    "(2, 3) [2, 3, 1, 0, 0, 1]",
    "(2, 4) [4, 5, 6, 7, 1, 0, 0, 0]",
    "(3, 4) [2, 3, 2, 3, 3, 0, 4, 0, 0, 3, 0, 4]",
    "ValueError insufficient information to determine submatrix widths",
    "(0, 0) []",
    "ValueError incompatible submatrix heights",
    "ValueError a block must be a matrix or a ring element, not '3'",
    "(0, 0) []",
    "",
  ].join("\n"));
});

test("block_matrix of ragged block rows: scalars alone are square blocks of one size; an explicit ring converts strings (PR #10429 review 2)", () => {
  // (values and refusals as Sage 10.10's, from the review: a row of scalars
  // alone is split into equal square blocks, not sized by other rows'
  // columns, which lost a block or the whole row; a zero beside a matrix is
  // the rest of its row; a string block is converted into a ring given)
  const src = "A = matrix(ZZ, [[1]]); B = matrix(ZZ, [[2, 3]]); D = matrix(ZZ, [[4, 5, 6, 7]]); Z = matrix(ZZ, 1, 0)\n" +
    "def f(g, *R):\n try:\n  m = block_matrix(*(R + (g,)), subdivide=False); print(m.dimensions(), m.list())\n except ValueError as e:\n  print('ValueError', e)\n" +
    "f([[3, 4], [D]]); f([[Z, B, Z], [3, 4]]); f([[B, A, Z], [3, 4]]); f([[matrix(ZZ, [[11, 12]])], [0, matrix(ZZ, [[21]])]])\n" +
    "f([[A, '3']], ZZ); f([[B], [A, '3']], ZZ)\n";
  assert.equal(cli("--sage", "-c", src), [
    "(3, 4) [3, 0, 4, 0, 0, 3, 0, 4, 4, 5, 6, 7]",
    "(2, 2) [2, 3, 3, 4]",
    "ValueError incompatible submatrix widths",
    "(2, 2) [11, 12, 0, 21]",
    "(1, 2) [1, 3]",
    "(2, 2) [2, 3, 1, 3]",
    "",
  ].join("\n"));
});

test("a fraction of polynomials in one variable: a power that is no integer is refused, not cut to an integer", () => {
  // Sage gives 1/x, x and x^3/(x^3 + 3*x^2 + 3*x + 1) for the first three, an error for the others.
  const src = `
x = polygen(QQ, 'x'); y = polygen(ZZ, 'y'); z = polygen(GF(7), 'z')
for f in (lambda: (1/x^2)^(1/2), lambda: (1/x^2)^(-1/2), lambda: (x^2/(x + 1)^2)^(3/2), lambda: (x/(x + 1))^(1/2), lambda: (y/(y + 1))^(1/3), lambda: (1/z)^(5/2)):
    try: print(f())
    except NotImplementedError as e: print(str(e).split(" of a ")[0])
`;
  assert.equal(cli("--sage", "-c", src), ["1/2", "-1/2", "3/2", "1/2", "1/3", "5/2"].map((e) => `the power ${e}\n`).join(""));
});

test("block_matrix of ragged block rows: a zero in a row of scalars alone leaves its height unknown (PR #10429 review 3)", () => {
  // (values and refusals as Sage 10.10's: a row of scalars alone is as high as
  // its nonzero scalars' square blocks; with a zero in it Sage refuses, where
  // a block of zero rows had been invented)
  const src = "A = matrix(ZZ, [[1]]); B = matrix(ZZ, [[2, 3]]); D = matrix(ZZ, [[4, 5, 6, 7]])\n" +
    "def f(g):\n try:\n  m = block_matrix(g, subdivide=False); print(m.dimensions(), m.list())\n except ValueError as e:\n  print('ValueError', e)\n" +
    "f([[A, A], [0]]); f([[0], [A, A]]); f([[D], [5, 0]]); f([[D], [0, 1/2]]); f([[A, A], [1, 0, 2]]); f([[B], [0, 0, 0]]); f([[D], [5, 6]])\n";
  assert.equal(cli("--sage", "-c", src), [
    ...Array(6).fill("ValueError insufficient information to determine submatrix heights"),
    "(3, 4) [4, 5, 6, 7, 5, 0, 6, 0, 0, 5, 0, 6]",
    "",
  ].join("\n"));
});
