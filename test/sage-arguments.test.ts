// What Sage mode makes of the arguments of some functions: an exponent or a weight that isn't an integer, bounds of
// random entries, colours outside [0, 1], and indices and dimensions on Euclidean spaces.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile, spawnSync } from "node:child_process";

/** Each row's expression in one session of Sage mode: its value's text, or the kind of its error. */
function answers(setup: string, rows: [string, string][]) {
  const dir = mkdtempSync(join(tmpdir(), "sage-arguments-"));
  try {
    const f = join(dir, "rows.sage");
    writeFileSync(f, `${setup}\nfor s in ${JSON.stringify(rows.map((r) => r[0]))}:\n    try: print(sage_eval(s, globals()))\n    except Exception as e: print(type(e).__name__)\n`);
    const r = spawnSync(process.execPath, [__dirname + "/../src/cli.js", f], { encoding: "utf8", timeout: 120000 });
    assert.equal(r.stderr, "");
    return r.stdout.trimEnd().split("\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const check = (setup: string, rows: [string, string][]) => {
  const got = answers(setup, rows);
  assert.deepEqual(rows.map(([s], i) => `${s} -> ${got[i]}`), rows.map(([s, w]) => `${s} -> ${w}`));
  assert.equal(got.length, rows.length);
};

test("coefficient(x, n): n is a number of any ring", () => check("x, y = var('x y')", [
  // (by hand: 3*x^2 + 1 has 3 at x^2, and (x + 1)^3 has 3; no term with x^2.5)
  ["(3*x^2 + 1).coefficient(x, 2.0)", "3"],
  ["(3*x^2 + 1).coefficient(x, RDF(2))", "3"],
  ["((x + 1)^3).coefficient(x, 2.0)", "3"],
  ["(1/x + x).coefficient(x, -1.0)", "1"],
  ["(3*x^(1/2)).coefficient(x, 0.5)", "3"],
  ["(3*x^2.5 + 1).coefficient(x, 2.5)", "3"],
  ["(sqrt(2)*x^2 + y).coefficient(x, 0.0)", "y"],
  ["(3*x^2 + 1).coefficient(x, 2.5)", "0"],
  ["(2*x^y).coefficient(x, 2.0)", "0"],
]));

test("sturm_bound(k) is ceil(k m/12) for every real weight k, m the index of the group", () => check("G = Gamma0(29)", [
  // (by hand: Gamma0(N) has the index 1, 3, 6, 12, 72 for N = 1, 2, 4, 11, 36, and 30 for 29; Sage 10.10 has the same)
  ["[Gamma0(N).sturm_bound(9/2) for N in [1, 2, 4, 11, 36]]", "[1, 2, 3, 5, 27]"],
  ["[Gamma0(N).sturm_bound(1/2) for N in [1, 2, 4, 11, 36]]", "[1, 1, 1, 1, 3]"],
  ["[Gamma0(N).sturm_bound(4) for N in [1, 2, 4, 11, 36]]", "[1, 1, 2, 4, 24]"],
  ["[G.sturm_bound(k) for k in [RR(3.2), RDF(0.4), AA(3).sqrt(), RIF(4), 4.1, -3, -1/2, 0]]", "[8, 1, 5, 10, 11, -7, -1, 0]"],
  ["parent(G.sturm_bound(9/2))", "Integer Ring"],
  ["G.sturm_bound('4.5')", "TypeError"],
  ["G.sturm_bound(I)", "TypeError"],
]));

test("random_vector's bounds go to the ring; hue takes each of its three numbers modulo 1", () => check("set_random_seed(0)", [
  ["sorted(set(random_vector(ZZ, 200, x=2, y=5)))", "[2, 3, 4]"],
  ["sorted(set(random_vector(ZZ, 200, 2, 5)))", "[2, 3, 4]"],
  ["sorted(set(random_vector(200, x=3)))", "[0, 1, 2]"],
  ["random_vector(ZZ, 0, 3)", "()"],
  ["all(2 <= a <= 3 for a in random_vector(RDF, 50, 2, 3))", "True"],
  ["{a.denominator() for a in random_vector(QQ, 50, num_bound=9, den_bound=1)}", "{1}"],
  ["max(random_vector(QQ, 200, num_bound=9, den_bound=1)) > 2", "True"],
  ["random_vector(ZZ, 3, y=4)", "TypeError"],
  // (by hand: 2 and 3 are 0 modulo 1, so white, or black for the value; 1 stays 1)
  ["hue(0, 2), hue(0, 3, 1), hue(0, 1, 2)", "((1.0, 1.0, 1.0), (1.0, 1.0, 1.0), (0.0, 0.0, 0.0))"],
  ["hue(0, 1.5), hue(0, -0.5), hue(0, 1, -0.25)", "((1.0, 0.5, 0.5), (1.0, 0.5, 0.5), (0.75, 0.0, 0.0))"],
  ["hue(0), hue(1), hue(1.25, 0.5, 0.75)", "((1.0, 0.0, 0.0), (1.0, 0.0, 0.0), (0.5625, 0.75, 0.375))"],
]));

const SPACES = `from sage.manifolds.operators import curl
E.<X,Y> = EuclideanSpace(); E3 = EuclideanSpace(3); E4 = EuclideanSpace(4); E0.<a,b> = EuclideanSpace(start_index=0)
pol.<r,ph> = E.polar_coordinates()
v = E.vector_field(X, Y); w = E3.vector_field(1, 2, 3); w4 = E4.vector_field(1, 2, 3, 4); g = E.metric()`;
test("Euclidean spaces: dimensions, coordinates and indices are checked", () => check(SPACES, [
  ["v.dot(w)", "ValueError"], ["v + w", "ValueError"], ["w.cross(v)", "ValueError"], ["g(v, w)", "ValueError"],
  ["v.dot(v).expr()", "X^2 + Y^2"],
  ["w4.cross(w4)", "ValueError"],
  ["curl(v)", "ValueError"], ["curl(w4)", "NotImplementedError"], ["curl(w).display()", "0"],
  // (dx^2 + dy^2 = dr^2 + r^2 dph^2)
  ["g[1, 1], g[1, 2], g[pol.frame(), 2, 2, pol]", "(1, 0, r^2)"],
  ["g[:].list()", "[1, 0, 0, 1]"],
  ["g[0, 1]", "IndexError"], ["g[1, 3]", "IndexError"], ["g[1]", "ValueError"], ["g[1, :]", "NotImplementedError"],
  ["v[1], v[2], v[:]", "(X, Y, [X, Y])"],
  ["v[0]", "IndexError"], ["v[3]", "IndexError"], ["v[-1]", "IndexError"], ["v[[0]]", "IndexError"], ["list(v)", "TypeError"],
  ["E0.vector_field(a, b)[0]", "a"], ["E0.vector_field(a, b)[2]", "IndexError"],
  ["EuclideanSpace(2.5)", "TypeError"], ["EuclideanSpace(6/2)", "Euclidean space E^3"],
  ["E((1, 2, 3))", "ValueError"], ["E((1,))", "ValueError"], ["E((1, 2)).coord()", "(1, 2)"],
]));

const CACHED = `@cached_function
def f(n, k=1): return (n, k)
@cached_function
def g(a, *args, y=5, **kw): return a
class A:
    @cached_method
    def w(self, u, v=2): return (u, v)
    @cached_method(key=lambda self, u, v, alg: (u, v))
    def z(self, u, v, alg='a'): return (u, v, alg)
    @cached_method(key=lambda self, n, **kw: n)
    def m(self, n, proof=True): return (n, proof)
    def key(self, n): return n
@cached_function(key=lambda n, **kw: n)
def o(n, proof=True): return (n, proof)
@cached_function(key=lambda n, *, proof=True: (n, proof))
def q(n, proof=True): return (n, proof)
@cached_function(key=lambda b, **kw: (b, kw['a']))
def r(a, b): return (a, b)
@cached_function
def h(a, b=2, *args, y=5): return (a, b, args, y)
p = A(); bk = cached_function(lambda n: n, key=p.key); kk = cached_function(lambda x: x, key=lambda *a, **kw: a)`;
test("cached functions: a default is used beside keyword arguments, and a key function gets positions", () => check(CACHED, [
  ["f(n=2), f(k=3, n=2)", "((2, 1), (2, 3))"],
  ["f.get_key(n=2) == f.get_key(2)", "True"],
  ["f(k=3)", "KeyError"],
  ["p.w(u=1), p.w(v=5, u=1), len(p.w.cache)", "((1, 2), (1, 5), 2)"],
  // (Sage 10.10: the default of a keyword-only parameter isn't used)
  ["g.get_key(1, y=6)", "((1, 6), ())"], ["g.get_key(a=1)", "KeyError"],
  ["kk(x=1), kk(x=2)", "(1, 2)"],
  // (a key function's options by name: **kw or keyword-only)
  ["o(2, proof=False), o(n=2), o(n=3)", "((2, False), (2, False), (3, True))"],
  ["q(2, proof=False), q(n=2), q(2, proof=False)", "((2, False), (2, True), (2, False))"],
  ["p.m(2, proof=False), p.m(n=2), p.m(n=3)", "((2, False), (2, False), (3, True))"],
  ["r(a=1, b=2), r(b=3, a=1)", "((1, 2), (1, 3))"],
  ["bk(n=1), bk(n=2), bk(2)", "(1, 2, 2)"],
  ["h(1, 2, 3)", "(1, 2, (3,), 5)"], ["h(1, y=3)", "KeyError"],
  ["p.z(1, 1, alg='b'), p.z(1, v=1, alg='c')", "((1, 1, 'b'), (1, 1, 'b'))"],
]));

test("complex numbers, conjugate transposes and base extensions", () => check("K.<i> = QuadraticField(-1); S = matrix(CDF, 2, 3, range(1, 7)); S.subdivide([1], [1, 2])", [
  ["N(complex(1, 2))", "1.00000000000000 + 2.00000000000000*I"],
  ["parent(N(complex(3, 0))), N(complex(1, 2), digits=3)", "(Complex Field with 53 bits of precision, 1.00 + 2.00*I)"],
  ["N(complex(1, 2), 100)", "TypeError"],
  ["+CC(0, 1), parent(+CC(2, 0)), +ComplexField(20)(1, 2)", "(1.00000000000000*I, Complex Field with 53 bits of precision, 1.0000 + 2.0000*I)"],
  ["matrix(QQ, [[1, 2], [3, 4]]).H.list()", "[1, 3, 2, 4]"],
  ["matrix(CDF, [[1 + I, 2 - I], [3*I, 4]]).conjugate_transpose().list()", "[1.0 - 1.0*I, -3.0*I, 2.0 + 1.0*I, 4.0]"],
  ["matrix(K, [[i, 2]]).H.list(), matrix(SR, [[I, 2]]).H.list()", "([-i, 2], [-I, 2])"],
  ["matrix(CDF, 0, 3).H.dimensions(), S.H.get_subdivisions()", "((3, 0), ([1, 2], [1]))"],
  ["matrix(GF(7), [[1, 2]]).H", "NotImplementedError"],
  ["ZZ['x'].base_extend(QQ)", "Univariate Polynomial Ring in x over Rational Field"],
  ["ZZ['x, y'].base_extend(QQ)", "Multivariate Polynomial Ring in x, y over Rational Field"],
  ["RR['x'].base_extend(CC)", "Univariate Polynomial Ring in x over Complex Field with 53 bits of precision"],
  ["GF(7)['x'].base_extend(GF(49, 'a'))", "Univariate Polynomial Ring in x over Finite Field in a of size 7^2"],
  ["K['x'].base_extend(QQbar)", "Univariate Polynomial Ring in x over Algebraic Field"],
  ["QQ['x'].base_extend(GF(7))", "TypeError"], ["QQ['x'].base_extend(ZZ)", "TypeError"], ["QQ['x'].base_extend(ZZ['t'])", "TypeError"],
]));

test("exit or quit alone leaves Sage's prompt, unless the name has another value", async () => {
  const at = (input: string) => new Promise((done) => {
    const p = execFile(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-i"], { encoding: "utf8", timeout: 60000 }, (e, out) => done([e?.code ?? 0, out.replaceAll("sage: ", "").trim().split("\n").at(-1)]));
    p.stdin!.end(input);
  });
  assert.deepEqual(await Promise.all([at("exit\n6*7\n"), at(" quit \n6*7\n"), at("quit = 5\nquit\n"), at("type = 3\nexit\n6*7\n")]), [[0, ""], [0, ""], [0, "5"], [0, ""]]);
});

test("the Console: exit alone ends a Sage session, and is a value in Python's", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  await s.handle({ id: 1, code: "exit", repl: true });
  await s.handle({ id: 2, code: "exit", repl: true, sage: true });
  await s.handle({ id: 3, code: "exit", sage: true });
  assert.deepEqual([1, 2, 3].map((id) => !!msgs.find((m) => m.id === id && m.done)?.exited), [false, true, false]);
});
