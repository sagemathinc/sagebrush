import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/graphs_algorithms.py: algorithms on graph and digraph objects.  The expected values follow by hand from
// the functions' documentation, or are found by brute force in the test.
const CLI = __dirname + "/../src/cli.js";
const run = (args: string[], input = "") => {
  const r = spawnSync(process.execPath, [CLI, ...args], { input, encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
const matlab = (...lines: string[]) => run(["--matlab"], lines.join("\n") + "\n");
// a value on one line: matrices as mat2str gives them, cells in braces
const SHOW = [
  "function r = show(x)",
  "  if iscell(x), r = ['{' strjoin(cellfun(@show, x(:)', 'UniformOutput', false), ' ') '}'];",
  "  elseif ischar(x), r = x; elseif isstring(x), r = ['s:' char(strjoin(x, ','))]; else, r = mat2str(full(x), 17); end",
  "end",
  "function say(varargin)",
  "  disp(strjoin(cellfun(@show, varargin, 'UniformOutput', false), ' | '))",
  "end",
];
const lines = (...pairs: [string, string][]) =>
  assert.equal(matlab(...pairs.map(p => p[0]), ...SHOW), pairs.map(p => p[1] + "\n").join(""));
const fails = (...pairs: [string, RegExp][]) => {
  const out = matlab(...pairs.map(p => `try, ${p[0]}; disp('no error'), catch e, disp(e.message), end`)).trimEnd().split("\n");
  assert.equal(out.length, pairs.length, out.join("\n"));
  pairs.forEach((p, k) => assert.match(out[k], p[1], p[0]));
};

test("graph algorithms: shortest paths and distances", () => {
  lines(
    ["G = digraph([1 1 2 3 3], [2 3 3 4 1], [7 2 1 4 3]); say(distances(G))", "[0 7 2 6;4 0 1 5;3 10 0 4;Inf Inf Inf 0]"],
    ["say(distances(G, [2 1], 4), distances(G, 'all', 1), distances(G, 1, 'Method', 'unweighted'))", "[5;6] | [0;4;3;Inf] | [0 1 1 2]"],
    ["[P, d, e] = shortestpath(G, 2, 4); say(P, d, e)", "[2 3 4] | 5 | [3 5]"],
    ["[P, d, e] = shortestpath(G, 4, 1); say(size(P), d, size(e))", "[0 0] | Inf | [0 0]"],
    // (of parallel edges the shortest; the edges are 12 12 23)
    ["[P, d, e] = shortestpath(graph([1 1 2], [2 2 3], [5 4 1]), 3, 1); say(P, d, e)", "[3 2 1] | 5 | [3 2]"],
    // (negative lengths; around 1 2 3 the length is exactly 0)
    ["N = digraph([1 2 3 1], [2 3 1 4], [3 -5 2 -1]); say(distances(N), shortestpath(N, 2, 4))", "[0 3 -2 -1;-3 0 -5 -4;2 5 0 1;Inf Inf Inf 0] | [2 3 1 4]"],
    ["A = digraph([1 1 2], [2 3 3], [4 1 -6]); [P, d] = shortestpath(A, 1, 3, 'Method', 'acyclic'); say(P, d)", "[1 2 3] | -2"],
    ["say(class(distances(digraph(1, 2, single(3)))))", "single"],
    ["K = digraph({'x' 'x' 'y'}, {'y' 'z' 'z'}, [1 9 1]); [P, d] = shortestpath(K, 'x', 'z'); say(P, d, shortestpath(K, \"x\", \"z\"))", "{x y z} | 2 | s:x,y,z"],
    ["[n, d] = nearest(graph([5 5 4 1], [3 4 1 2], [2 2 1 9]), 5, 3); say(n, d)", "[3;4;1] | [2;2;3]"],
    ["say(nearest(K, 'z', Inf, 'Direction', 'incoming'), nearest(K, 'z', 5))", "{y x} | {}"],
    ["[T, D, E] = shortestpathtree(K, 'x'); say(T.Edges.EndNodes, T.Edges.Weight, D, E)", "{x y y z} | [1;1] | [0 1 2] | [true;false;true]"],
    ["[T, D] = shortestpathtree(G, [1 2], 4, 'OutputForm', 'cell'); say(T, D)", "{[1 3 4] [2 3 4]} | [6 5]"],
    ["say(shortestpathtree(G, 2, 4, 'OutputForm', 'vector'), shortestpathtree(G, [1 2], 3, 'OutputForm', 'vector'))", "[NaN 0 2 3] | [3 3 0 NaN]"],
  );
});

test("graph algorithms: all paths, cycles and searches", () => {
  lines(
    ["G = graph([1 1 2 2 3], [2 3 3 4 4]); [p, e] = allpaths(G, 4, 1); say(p, e)", "{[4 2 1] [4 2 3 1] [4 3 1] [4 3 2 1]} | {[4 1] [4 3 2] [5 2] [5 3 1]}"],
    ["say(allpaths(G, 4, 1, 'MinPathLength', 3), allpaths(G, 4, 1, 'MaxNumPaths', 1, 'MaxPathLength', 2))", "{[4 2 3 1] [4 3 2 1]} | {[4 2 1]}"],
    ["[p, e] = allpaths(G, 2, 2); say(p, size(e{1}), isempty(allpaths(digraph(1, 2), 2, 1)))", "{2} | [1 0] | true"],
    ["[c, e] = allcycles(G); say(c, e)", "{[1 2 3] [1 2 4 3] [2 3 4]} | {[1 3 2] [1 4 5 2] [3 5 4]}"],
    // (a self-loop and two parallel edges are cycles; edges 11 12 12)
    ["[c, e] = allcycles(graph([1 1 1], [1 2 2])); say(c, e)", "{1 [1 2]} | {1 [2 3]}"],
    ["say(allcycles(digraph([1 2 2 3], [2 1 3 1]), 'MinCycleLength', 3), allcycles(G, 'MaxNumCycles', 0))", "{[1 2 3]} | {}"],
    ["say(size(allcycles(graph(ones(30), 'omitselfloops'), 'MaxNumCycles', 40)))", "[40 1]"],
    ["[c, e] = cyclebasis(G); say(c, e)", "{[1 2 3] [2 3 4]} | {[1 3 2] [3 5 4]}"],
    ["say(hascycles(graph([1 2], [2 3])), hascycles(graph([1 1], [2 2])), hascycles(digraph([1 2], [2 1])), hascycles(digraph([1 1], [2 2])))", "false | true | true | false"],
    ["say(isdag(digraph([1 2], [2 3])), isdag(digraph(1, 1)))", "true | false"],
    ["T = graph([1 1 2 3 5], [2 3 4 4 6]); say(bfsearch(T, 1), dfsearch(T, 1), dfsearch(T, 5, 'startnode', 'Restart', true))", "[1;2;3;4] | [1;2;4;3] | [5;1]"],
    ["[x, e] = dfsearch(T, 1, 'edgetonew'); say(x, e, dfsearch(T, 1, 'finishnode'))", "[1 2;2 4;4 3] | [1;3;4] | [3;4;2;1]"],
    ["D = digraph([1 1 2 3 3], [2 3 3 1 3]); say(bfsearch(D, 1, 'edgetodiscovered'), bfsearch(D, 1, 'edgetofinished'))", "[2 3;3 3] | [3 1]"],
    ["K = digraph({'p' 'q'}, {'q' 'r'}); [x, e] = bfsearch(K, 'q', 'edgetonew'); say(dfsearch(K, 'p'), x, e)", "{p q r} | {q r} | 2"],
  );
});

test("graph algorithms: components, orders, closures and trees", () => {
  lines(
    ["D = digraph([1 2 3 3 5 6], [2 1 1 4 6 5], [], 7); [b, s] = conncomp(D); say(b(1) == b(2), b(5) == b(6), max(b), sum(s), all(b(D.Edges.EndNodes(:,1)) <= b(D.Edges.EndNodes(:,2))))", "true | true | 5 | 7 | true"],
    ["[b, s] = conncomp(D, 'Type', 'weak'); say(b, s, conncomp(graph(1, 3), 'OutputForm', 'cell'))", "[1 1 1 1 2 2 3] | [4 2 1] | {[1 3] 2}"],
    ["C = condensation(D); say(numnodes(C), numedges(C), toposort(C, 'Order', 'stable'))", "5 | 2 | [1 2 3 4 5]"],
    // two triangles joined by the edge 34, and a node alone; edges 12 13 23 34 45 46 56
    ["G = graph([1 1 2 3 4 4 5], [2 3 3 4 5 6 6], [], 7); [b, c] = biconncomp(G); say(b, c, biconncomp(G, 'OutputForm', 'cell'))", "[3 3 3 2 1 1 1] | [3 4] | {[4 5 6] [3 4] [1 2 3]}"],
    ["[T, i] = bctree(G); say(i, T.Edges.EndNodes, T.Nodes.CutVertexIndex)", "[3 3 4 5 1 1 0] | [1 5;2 4;2 5;3 4] | [0;0;0;3;4]"],
    ["E = digraph([5 4 3 1], [4 1 1 2]); say(toposort(E), toposort(E, 'Order', 'stable'))", "[5 4 3 1 2] | [3 5 4 1 2]"],
    ["[n, H] = toposort(E); s = H.Edges.EndNodes; say(all(s(:,1) < s(:,2)))", "true"],
    ["say(adjacency(transclosure(digraph([1 2 3], [2 3 2], [], 4))))", "[0 1 1 0;0 1 1 0;0 1 1 0;0 0 0 0]"],
    ["H = transreduction(digraph([1 1 1 2 3], [2 3 4 4 4])); say(H.Edges.EndNodes)", "[1 2;1 3;2 4;3 4]"],
    ["H = transreduction(digraph([1 3 2 4 1], [3 2 4 1 2])); say(H.Edges.EndNodes)", "[1 2;2 3;3 4;4 1]"],
    ["S = graph([1 2 3 4 5], [2 3 4 1 6], [4 1 2 3 8]); S.Nodes.Name = {'a' 'b' 'c' 'd' 'e' 'f'}'; H = subgraph(S, {'d' 'a' 'c'}); say(H.Nodes.Name, H.Edges.EndNodes, H.Edges.Weight)", "{d a c} | {d d a c} | [3;2]"],
    ["H = subgraph(S, degree(S) == 1); say(H.Edges.Weight)", "8"],
    ["[T, p] = minspantree(S, 'Root', 'c'); say(T.Edges.Weight, p)", "[3;1;2] | [4 3 0 3 NaN NaN]"],
    ["[T, p] = minspantree(S, 'Method', 'sparse', 'Type', 'forest'); say(sum(T.Edges.Weight), p)", "14 | [0 3 4 1 0 5]"],
  );
});

test("graph algorithms: flow, matrices and isomorphism", () => {
  lines(
    // (0.1 + 0.2 comes out as the double nearest the sum)
    ["G = digraph([1 1 2 3], [2 3 4 4], [0.1 0.5 3 0.2]); [f, F, s, t] = maxflow(G, 1, 4); say(f == 0.1 + 0.2, F.Edges.EndNodes, F.Edges.Weight, s, t)", "true | [1 2;1 3;2 4;3 4] | [0.10000000000000001;0.20000000000000001;0.10000000000000001;0.20000000000000001] | [1;3] | [2;4]"],
    ["[f, F] = maxflow(graph([1 1 2 2], [2 2 3 3], [1 2 4 5]), 3, 1); say(f, F.Edges.EndNodes, F.Edges.Weight)", "3 | [2 1;3 2] | [3;3]"],
    ["say(maxflow(digraph([1 2], [2 3]), 3, 1), maxflow(digraph([1 2], [2 3], [Inf 6]), 1, 3, 'pushrelabel'))", "0 | 6"],
    ["A = adjacency(graph([1 1 2], [1 2 3], [5 6 0]), 'weighted'); say(issparse(A), nnz(A), A)", "true | 3 | [5 6 0;6 0 0;0 0 0]"],
    ["D = digraph([1 3], [2 2], [4 5]); say(adjacency(D), isequal(adjacency(D, [7 1i]), [0 7 0; 0 0 0; 0 1i 0]), class(adjacency(D, single([1 2]))))", "[0 1 0;0 0 0;0 1 0] | true | single"],
    ["U = graph([1 2 2], [2 3 4]); I = incidence(U); L = laplacian(U); say(I, isequal(L, I * I'), diag(L)')", "[-1 0 0;1 -1 -1;0 1 0;0 0 1] | true | [1 3 1 1]"],
    // (a path, its middle node first: the smallest permutation takes the ends in order)
    ["say(isomorphism(graph([1 2], [2 3]), graph([1 1], [2 3])), size(isomorphism(graph([1 2], [2 3]), graph([1 2 1], [2 3 3]))))", "[2;1;3] | [0 0]"],
    ["say(isisomorphic(digraph([1 2 3], [2 3 1]), digraph([1 2 3], [3 1 2])), isisomorphic(digraph([1 2 1], [2 3 3]), digraph([1 2 3], [2 3 1])))", "true | false"],
    // (all degrees 2: a hexagon, and two triangles)
    ["say(isisomorphic(graph(1:6, [2:6 1]), graph([1 2 3 4 5 6], [2 3 1 5 6 4])))", "false"],
    ["a = graph([1 1 2], [2 2 3]); a.Edges.C = {'r'; 'g'; 'b'}; b = graph([1 2 2], [2 3 3]); b.Edges.C = {'b'; 'g'; 'r'}; [p, e] = isomorphism(a, b, 'EdgeVariables', 'C'); say(p, e)", "[3;2;1] | [2;1;3]"],
    ["a = graph(1, 2); a.Nodes.V = [4; 6]; b = graph(1, 2); b.Nodes.V = [6; 4]; c = b; c.Nodes.V = [6; 5]; say(isomorphism(a, b), isomorphism(a, b, 'NodeVariables', 'V'), isisomorphic(a, c, 'NodeVariables', {'V'}))", "[1;2] | [2;1] | false"],
  );
});

test("graph algorithms: centrality", () => {
  lines(
    ["P = graph([1 2 3], [2 3 4]); say(centrality(P, 'degree'), centrality(P, 'betweenness'), centrality(P, 'degree', 'Importance', [1 2 4]))", "[1;2;2;1] | [0;2;2;0] | [1;3;6;4]"],
    // (one end: distances 1, 2, 3; and a graph in two parts: (A/(n-1))^2/C)
    ["say(centrality(P, 'closeness')', centrality(graph(1, 2, [], 5), 'closeness')')", "[0.16666666666666666 0.25 0.25 0.16666666666666666] | [0.0625 0.0625 0 0 0]"],
    ["D = digraph([1 2], [2 3]); say(centrality(D, 'incloseness', 'Cost', [1 3]), centrality(D, 'outdegree'), centrality(D, 'betweenness'))", "[0;0.25;0.14285714285714285] | [1;1;0] | [0;1;0]"],
    // (three equally long ways between 1 and 5: a third each)
    ["say(centrality(graph([1 1 1 2 3 4], [2 3 4 5 5 5]), 'betweenness'))", "[1.5;0.33333333333333331;0.33333333333333331;0.33333333333333331;1.5]"],
    // (a path's eigenvector: sin(k pi/(n+1)); parts by their share of the nodes)
    ["x = sin((1:4)' * pi / 5); say(max(abs(centrality(P, 'eigenvector') - x / sum(x))) < 1e-14)", "true"],
    ["say(max(abs(centrality(graph(1, 2, [], 4), 'eigenvector') - 1/4)) < 1e-15)", "true"],
    // (solved: r1 = r3 = a, r2 = 1 - 2a, a = 0.05 + 0.425 r2)
    ["r = centrality(graph([1 2], [2 3]), 'pagerank', 'Tolerance', 1e-12, 'MaxIterations', 1000); a = 0.475 / 1.85; say(max(abs(r - [a; 1 - 2 * a; a])) < 1e-11)", "true"],
    // (one step from 1/3 each: all nodes get 1/2/3, and from node 3, which has no successor, 1/2/3/3; 2 and 3 also 1/2/3)
    ["r = centrality(digraph([1 2], [2 3]), 'pagerank', 'FollowProbability', 0.5, 'MaxIterations', 1); say(max(abs(r - [4; 7; 7] / 18)) < 1e-15)", "true"],
    ["H = digraph([1 1 2], [3 4 3]); h = centrality(H, 'hubs', 'Tolerance', 1e-13, 'MaxIterations', 500); g = (1 + sqrt(5)) / 2; say(max(abs(h - [g; 1; 0; 0] / (g + 1))) < 1e-12)", "true"],
    ["a = centrality(H, 'authorities', 'Tolerance', 1e-13, 'MaxIterations', 500); say(max(abs(a - [0; 0; g; 1] / (g + 1))) < 1e-12)", "true"],
  );
});

test("graph algorithms: what is refused", () => {
  fails(
    ["distances(graph([1 2], [2 3], [1 -1]))", /negative edge weights/],
    ["distances(digraph([1 2], [2 1], [1 -2]))", /cycle of negative length/],
    ["distances(graph(1, 2, NaN))", /NaN/],
    ["distances(graph(1, 2, Inf))", /infinite edge weights are not supported/],
    ["distances(graph(1, 2), 'Method', 'mixed')", /undirected/],
    ["distances(graph(1, 2), 3)", /no node 3/],
    ["shortestpath(digraph([1 2], [2 1]), 1, 2, 'Method', 'acyclic')", /without cycles/],
    ["shortestpath(digraph('a', 'b'), 1, 'b')", /give one kind/],
    ["shortestpathtree(graph(1, 2), [1 2], [1 2])", /single node/],
    ["[T, D, E] = shortestpathtree(graph(1, 2), 1, 'OutputForm', 'vector')", /not supported/],
    ["dfsearch(graph(1, 2), 1, 'edges')", /no event/],
    ["toposort(digraph([1 2], [2 1]))", /cycle/],
    ["isdag(graph(1, 2))", /type 'graph'/],
    ["laplacian(graph([1 1], [2 2]))", /parallel/],
    ["incidence(digraph(1, 1))", /self-loops/],
    ["adjacency(graph([1 1], [2 2]))", /parallel edges is not supported/],
    ["adjacency(graph(1, 2), [1 2])", /weight for each edge/],
    ["conncomp(graph(1, 2), 'Type', 'weak')", /directed/],
    ["maxflow(graph(1, 2), 1, 1)", /different/],
    ["maxflow(graph(1, 2), 1, 2, 'augmentpath')", /directed/],
    ["maxflow(digraph([1 2], [2 1]), 1, 2, 'augmentpath')", /both directions/],
    ["subgraph(graph(1, 2), [1 1])", /different/],
    ["isomorphism(graph(1, 2), digraph(1, 2))", /two graphs or two digraphs/],
    ["centrality(graph(1, 2), 'hubs')", /not for a graph/],
    ["centrality(graph(1, 2), 'betweenness', 'Cost', 0)", /positive/],
    ["centrality(graph([1 1], [2 2]), 'betweenness')", /parallel edges is not supported/],
    ["allpaths(graph(1, 2), 1, 2, 'MaxNumPaths', 1.5)", /whole number/],
  );
});

test("graph algorithms: random small graphs against brute force", () => {
  assert.equal(run(["-c", `
import random, itertools
import _matlab as m, numpy as np
from _matlab_fn.graphs_graph import Graph, Digraph, _build
random.seed(7)
def ints(v): return [int(x) for x in m._arr(v).reshape(-1).tolist()]
def call(f, n, *a):
    r = m._B[f].call(n, list(a))
    return r[:n] if n > 1 else r
bad = []
for turn in range(120):
    n, cls = random.randint(2, 5), random.choice([Graph, Digraph])
    m_ = random.randint(1, 8)
    s, t = [np.array([random.randrange(n) for _ in range(m_)], dtype=np.int64) for _ in "st"]
    G = _build(cls, n, s, t, [("Weight", m._box(np.array([[float(random.randint(0, 5)) for _ in s]])))], [])[0]
    es, w = list(zip(G.s.tolist(), G.t.tolist())), ints(G.col("Weight"))
    arcs = [(a, b, x) for (a, b), x in zip(es, w)] + ([(b, a, x) for (a, b), x in zip(es, w)] if cls is Graph else [])
    INF = float("inf")
    d = [[0 if i == j else INF for j in range(n)] for i in range(n)]
    for a, b, x in arcs: d[a][b] = min(d[a][b], x)
    for k, i, j in itertools.product(range(n), repeat=3): d[i][j] = min(d[i][j], d[i][k] + d[k][j])
    if m._arr(call("distances", 1, G)).T.tolist() != d: bad.append(("distances", es, w))
    cut = min(sum(x for a, b, x in arcs if a in S and b not in S) for k in range(n) for c in itertools.combinations(range(2, n), k) for S in [{0} | set(c)])
    if call("maxflow", 1, G, 1.0, 2.0) != cut: bad.append(("maxflow", es, w))
    p = random.sample(range(n), n)
    H = _build(cls, n, np.array([p[a] for a, _ in es]), np.array([p[b] for _, b in es]), [], [])[0]
    pairs = lambda K, q: sorted(tuple(sorted((q[a], q[b]))) if cls is Graph else (q[a], q[b]) for a, b in zip(K.s.tolist(), K.t.tolist()))
    want = next(q for q in itertools.permutations(range(n)) if pairs(G, q) == pairs(H, range(n)))
    if [x - 1 for x in ints(call("isomorphism", 1, G, H))] != list(want): bad.append(("isomorphism", es, p))
    out = [[(b, e) for e, (a, b) in enumerate(es) if a == u] + [(a, e) for e, (a, b) in enumerate(es) if b == u != a and cls is Graph] for u in range(n)]
    cycles = []
    def go(path, used):
        for v, e in out[path[-1]]:
            if v == path[0] and e not in used:
                if cls is Digraph or len(path) == 1 or len(path) == 2 and used[0] < e or len(path) > 2 and path[1] < path[-1]: cycles.append((path, used + [e]))
            elif v > path[0] and v not in path: go(path + [v], used + [e])
    for k in range(n): go([k], [])
    c, e = call("allcycles", 2, G)
    if [([x - 1 for x in ints(a)], [x - 1 for x in ints(b)]) for a, b in zip(c.a, e.a)] != sorted(cycles): bad.append(("allcycles", es))
print(bad)
`]), "[]\n");
});

test("graph algorithms: large graphs", () => {
  lines(
    ["n = 20000; P = graph(1:n-1, 2:n); [~, d] = shortestpath(P, 1, n); [~, c] = biconncomp(P); [~, p] = minspantree(P); say(d, numel(c), p(n), numel(dfsearch(P, 1)))", "19999 | 19998 | 19999 | 20000"],
    ["C = digraph(1:n, [2:n 1]); say(max(conncomp(C)), numel(toposort(rmedge(C, n, 1))))", "1 | 20000"],
  );
});

test("shortestpathtree as a vector: the source, or the single target, is 0 also where no path reaches it", () => {
  lines(
    ["say(shortestpathtree(digraph(1, 2), 2, 1, 'OutputForm', 'vector'))", "[NaN 0]"],
    ["say(shortestpathtree(digraph([1 3], [2 4]), [3 4], 1, 'OutputForm', 'vector'))", "[0 NaN NaN NaN]"],
    ["say(shortestpathtree(digraph(1, 2), 1, 2, 'OutputForm', 'vector'))", "[0 1]"],
  );
});
