// Maps given by their graph, map< S -> T | [<s, t>, ...] >: the pairs are looked up by the keys sets use, where those are
// certain, and compared one by one otherwise.  The answers in this file are Magma 2.18-5's.
import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

function magma(lines: string[]) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("a map's graph: twice the elements take twice the comparisons, not four times", () => {
  const r = spawnSync(process.execPath, [CLI, "-c", [
    "import _magma as m",
    "calls = [0]",
    "def counted(f):",
    "    def g(*a, **k):",
    "        calls[0] += 1",
    "        return f(*a, **k)",
    "    return g",
    "m._eq, m._key = counted(m._eq), counted(m._key)",
    "def work(elements):",
    "    S = m._set(list(elements))",
    "    calls[0] = 0",
    "    f = m._map('map', S, m._ZZ, pairs=m._seq([m.MTuple((x, i)) for i, x in enumerate(elements)]))",
    "    assert [f(x) for x in elements] == list(range(len(elements)))",
    "    return calls[0]",
    "K = m.GF(289)",
    "k = [x for x in m._iter(K)]",
    "R = m._first(m.Integers(200))",
    "r = [x for x in m._iter(R)]",
    "for name, e in (('integers', list(range(200))), ('tuples', [m.MTuple((i, i + 1)) for i in range(200)]),",
    "                ('strings', [str(i) for i in range(200)]), ('field', k[:200]), ('residues', r)):",
    "    a, b = work(e[:100]), work(e)",
    "    print(name, b < 3 * a)",
  ].join("\n")], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "integers True\ntuples True\nstrings True\nfield True\nresidues True\n");
});

test("a map's graph over 3000 integers is made and applied to each of them", () => {
  assert.equal(magma([
    "f := map<{1..3000} -> Integers() | [<i,i^2> : i in [1..3000]]>;",
    "&+[f(i) : i in [1..3000]]; f(6/2);",
  ]), "9004500500\n9\n");
});

test("a map's graph: elements of another parent, two images, no image", () => {
  assert.equal(magma([
    "K := GF(9); S := {a : a in K}; f := map<S -> S | [<a,a^2> : a in S]>;",
    "f(K!1); f(1); f(GF(3)!2); f(2/1);",
    "R := Integers(12); S := {a : a in R}; f := map<S -> S | [<a,a^2> : a in S]>; f(R!5); f(17);",
    "G := Sym(4); S := {g : g in G}; f := map<S -> S | [<g,g^2> : g in S]>; f(Alt(4)!(1,2,3));",
    "f := map<{<1,\"a\">,<2,\"a\">} -> Integers() | [<<1,\"a\">,5>,<<2,\"a\">,6>]>; f(<2/2,\"a\">);",
    "f := map<{1,2} -> Integers() | [<1,5>,<1,5>,<2,6>]>;",
    "f := map<{K!1,K!2} -> Integers() | [<K!1,5>]>;",
    "f := map<{K!1,K!2} -> Integers() | [<1,5>,<4,6>]>;",
    "f := pmap<{1,2,3} -> Integers() | [<1,5>,<2,6>]>; f(3);",
  ]), [
    "1",
    "1",
    "1",
    "1",
    "1",
    "1",
    "(1, 3, 2)",
    "5",
    "",
    ">> f := map<{1,2} -> Integers() | [<1,5>,<1,5>,<2,6>]>;",
    "           ^",
    "Runtime error in map< ... >: More than one image is given for a single element ",
    "of the domain",
    "",
    "",
    ">> f := map<{K!1,K!2} -> Integers() | [<K!1,5>]>;",
    "           ^",
    "Runtime error in map< ... >: Not enough images given to constructor",
    "",
    "",
    ">> f := map<{K!1,K!2} -> Integers() | [<1,5>,<4,6>]>;",
    "           ^",
    "Runtime error in map< ... >: More than one image is given for a single element ",
    "of the domain",
    "",
    "",
    ">> f := pmap<{1,2,3} -> Integers() | [<1,5>,<2,6>]>; f(3);",
    "                                                      ^",
    "Runtime error in map application: Application of map failed",
    "",
  ].join("\n") + "\n");
});

test("a map's graph: a type isn't a string, and a set without a known order is a domain and a codomain", () => {
  assert.equal(magma([
    "V := VectorSpace(Rationals(),2); f := map<{1,3} -> {V.1,V.2} | [<1,V.2>,<3,V.1>]>; f(3);",
    "f := pmap<{V.1,V.2} -> Integers() | [<V.1,8>]>; f(V.1);",
    "M := MatrixAlgebra(GF(5),2); f := map<{1,2} -> {M!1,M!2} | [<1,M!2>,<2,M!1>]>; f(2) eq M!1;",
    "f := map<{\"MonStgElt\",\"a\"} -> Integers() | [<\"MonStgElt\",1>,<\"a\",2>]>; f(\"a\");",
    "f(Type(\"a\"));",
  ]), [
    "(1 0)",
    "8",
    "true",
    "2",
    "",
    ">> f(Type(\"a\"));",
    "    ^",
    "Runtime error in map application: Application of map failed",
    "",
  ].join("\n") + "\n");
});

test("a map's graph: a use makes one key, not those of the first element, of the domain or of the other pairs", () => {
  const r = spawnSync(process.execPath, [CLI, "-c", [
    "import _magma as m",
    "calls = [0]",
    "def counted(f):",
    "    def g(*a, **k):",
    "        calls[0] += 1",
    "        return f(*a, **k)",
    "    return g",
    "m._eq, m._key = counted(m._eq), counted(m._key)",
    "def pairs(*p): return m._seq([m.MTuple(q) for q in p])",
    "long, short = m._seq(list(range(5000))), m._seq([0])",
    "f = m._map('map', m._set([short, long]), m._ZZ, pairs=pairs((long, 2), (short, 1)))",
    "f(short); calls[0] = 0; print(f(short), calls[0] < 10)",
    "K = m.GF(5**4); S = m._set(list(m._iter(K))); one = K._magma_coerce(1)",
    "calls[0] = 0; f = m._map('pmap', S, S, pairs=pairs((one, one))); print(f(one) == one, calls[0] < 20)",
    "f = m._map('pmap', m._set(list(range(101))), m._ZZ, pairs=pairs(*[(i, i) for i in range(100)])); f(1); calls[0] = 0",
    "try: f(100)",
    "except m.MagmaError as e: print(e, calls[0] < 10)",
  ].join("\n")], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "1 True\nTrue True\nApplication of map failed True\n");
});
