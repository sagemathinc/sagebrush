import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

function run(code: string, sage = false) {
  const cli = join(__dirname, "../src/cli.js");
  const program = "from sagebrush.tree import tree\nfrom fractions import Fraction as F\n" + code + "\nprint('passed')";
  const out = execFileSync(process.execPath, [cli, ...(sage ? ["--sage"] : []), "-c", program],
    { encoding: "utf8", timeout: 120000 });
  assert.equal(out.trim(), "passed");
}

test("levels, breadth first shells and parents in a recentered tree", () => {
  run(`
for p in [2,3,5]:
    T = tree(p, depth=3, center=(-1, F(1,p*p)))
    assert len(T.parent) == len(T.vertices) == len(T.edges)+1
    assert T.vertices[0] == T.root and T.parent[T.root] is None
    assert T.ball(0).vertices == [T.root]
    shells = [1,0,0,0]
    for u,v in T.edges:
        assert T.parent[v] == u and u in T.neighbors(v)
        path = T.path(T.root,v)
        assert path[-2:] == [u,v] and path == T.path(v,T.root)[::-1]
        d = T.distance(T.root,v)
        assert d+1 == len(path)
        shells[d] += 1
    assert shells == [1,p+1,p*(p+1),p*p*(p+1)]
    assert set(T.ball(1, center=T.root).vertices[1:]) == set(T.neighbors(T.root))
    assert T.vertex(1,F(-1,p)) == (1,F(p*p-1,p))
    assert T.vertex(2,F(1,p+1)) == (2,p*p-p+1)
    assert T.vertex(-2,F(1,p)) == (-2,0)
    assert T.lattice((-1,F(1,p*p))) == ((F(1,p),F(1,p*p)),(0,1))
`);
});

test("matrix action, projective scalars and rational ends", () => {
  run(`
T = tree(3, depth=2)
g = [[1,2],[0,3]]
h = [[0,1],[1,0]]
for u in T.vertices:
    w = T.act(g,u)
    assert w == T.act([[F(-1,3),F(-2,3)],[0,-1]],u)
    assert T.act(h,w) == T.act([[0,3],[1,2]],u)
    assert T.act([[3,-2],[0,1]],w) == u
    for v in T.vertices:
        assert T.distance(w, T.act(g,v)) == T.distance(u,v)
assert T.act_end(h,None) == 0 and T.act_end(h,0) is None
for end in (None,0,7,F(-4,9)):
    for m in (g,h):
        assert [T.act(m,v) for v in T.ray(end,5)] == T.ray(T.act_end(m,end),5,start=T.act(m,T.root))
assert T.ray(7,3) == [(0,0),(1,1),(2,7),(3,7)]
assert T.act([[3**50,0],[0,1]], (0,1)) == (50,0)
assert T.vertex(40,3**40-2) == (40,3**40-2)
`);
});

test("axis, fixed vertices and a fixed midpoint against minimum displacement", () => {
  run(`
for p in (2,3):
    T = tree(p, depth=3)
    for g in ([[1,0],[0,1]], [[0,p],[1,0]], [[1,F(1,p)],[0,1]],
              [[p,1],[0,1]], [[1,0],[0,p*p]], [[1,1],[p,1]]):
        steps = {v:T.distance(v,T.act(g,v)) for v in T.vertices}
        L = T.translation_length(g)
        assert T.fixed_vertices(g) == [v for v in steps if steps[v]==0]
        edge = T.fixed_edge(g)
        assert min(steps.values()) == (1 if edge else L)
        if edge:
            a,b = edge
            assert L==0 and T.distance(a,b)==1 and T.act(g,a)==b and T.act(g,b)==a
        line = T.axis(g)
        assert set(line) == {v for v in steps if L and steps[v]==L}
        for i in range(len(line)-L):
            assert T.act(g,line[i]) == line[i+L]
    d = [[p,0],[0,1]]
    assert T.axis(d) == [(i,0) for i in range(-3,4)]
    assert T.ball(0,center=(1,1)).axis(d)==[]
    assert T.ball(1,center=(1,1)).axis(d)==[(0,0)]
    assert T.ball(0,center=(3,1)).fixed_edge([[0,p],[1,0]]) == ((0,0),(1,0))
`);
});

test("Sage mode accepts matrices over QQ and rational offsets", () => {
  run(`
T = tree(3, depth=1)
m = matrix(QQ, [[1/3,0],[0,1]])
assert T.act(m,T.root) == (-1,0)
assert T.vertex(1,1/3) == (1,1/3)
assert T.axis(m) == [(1,0),(0,0),(-1,0)]
assert T.translation_length(m) == 1
`, true);
});

test("invalid trees, inexact inputs and singular maps are refused", () => {
  run(`
T = tree(10007)
for bad in [lambda:tree(1),lambda:tree(-3),lambda:tree(25),lambda:tree(10001),
            lambda:tree(2.5),lambda:T.ball(-1),lambda:T.vertex(1,0.5),
            lambda:T.ray(3,-1),lambda:T.act([[1,2],[3,6]],T.root),
            lambda:T.translation_length([[2.7,0],[0,1]])]:
    try:
        bad()
    except (TypeError,ValueError):
        continue
    raise AssertionError("invalid input accepted")
`);
});
