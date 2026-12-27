import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/graphs_graph.py: graph and digraph, their display, nodes and edges.  The expected values follow by hand
// from the functions' documentation.
const CLI = __dirname + "/../src/cli.js";
const run = (args: string[], input = "") => {
  const r = spawnSync(process.execPath, [CLI, ...args], { input, encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
const matlab = (...lines: string[]) => run(["--matlab"], lines.join("\n") + "\n");

test("graphs: the display of a graph, its edges and its nodes", () => {
  assert.equal(matlab("G = graph([4 1], [2 3], [0.5 12])", "G.Edges", "G.Nodes.Name = {'n' 'east' 's' 'w'}';", "G.Nodes.Open = [true; false; true; true];", "G.Nodes", "c = {G}", "E = digraph; E.Edges"), `
G = ${""}

  graph with properties:

    Edges: [2×2 table]
    Nodes: [4×0 table]


ans =

  2×2 table

    EndNodes    Weight
    ________    ______

     1    3       12  ${""}
     2    4      0.5  ${""}


ans =

  4×2 table

      Name      Open ${""}
    ________    _____

    {'n'   }    true ${""}
    {'east'}    false
    {'s'   }    true ${""}
    {'w'   }    true ${""}


c =

  1×1 cell array

    {1×1 graph}


ans =

  0×1 empty table

    EndNodes
    ________

`);
});

test("graphs: construction", () => {
  assert.equal(matlab(
    "p = @(G) disp([G.Edges.EndNodes G.Edges.Weight]);",
    "p(graph([0 2 0; 2 7 5; 0 5 0]))",
    "p(graph([1 2; 9 4], 'lower', 'omitselfloops'))",
    "p(graph(sparse([1 2 3], [2 1 3], [6 6 8])))",
    "p(digraph([0 3; 4 0]))",
    "p(digraph(2, [3 1 3], [1 2 3]))",
    "p(digraph([1 2 2], [1 2 1], 5, 'omitselfloops'))",
    "G = digraph(single([0 3; 4 0])); disp(class(G.Edges.Weight)); G = digraph([0 3; 4 0] > 3); disp(size(G.Edges))",
    "G = graph(1, 2, [], 6); disp([numnodes(G) numedges(G) size(G)])",
    // (names are numbered as the edges bring them)
    "G = digraph({'k' 'm'}, {'m' 'a'}); disp(strjoin(G.Nodes.Name', ' '))",
    "G = digraph('b', 'a', [], {'a' 'b'}); disp(findedge(G)); H = graph(G.Edges, G.Nodes); disp(findnode(H, 'b'))",
  ), `     1     2     2
     2     2     7
     2     3     5
     1     2     9
     1     2     6
     3     3     8
     1     2     3
     2     1     4
     2     1     2
     2     3     1
     2     3     3
     2     1     5
single
     1     1
     6     1     1     1
k m a
     2
     2
`);
});

test("graphs: degrees, neighbours and edges, with parallel edges and self-loops", () => {
  assert.equal(matlab(
    "G = graph([1 1 2 3 3], [2 2 3 3 1]);", // edges 12 12 13 23 33
    "disp(degree(G)'); disp(degree(G, [3 1; 1 2])); disp(neighbors(G, 3)'); [e, n] = outedges(G, 1); disp([e n]')",
    "disp(edgecount(G, 1:3, 3)'); disp(ismultigraph(G)); [i, m] = findedge(G, [3 2 1], [1 1 1]); disp([i m]')",
    "D = digraph([1 1 2 3 3], [2 2 1 1 3]);", // edges 12 12 21 31 33
    "disp(indegree(D)'); disp(outdegree(D)'); disp(successors(D, 1)); disp(predecessors(D, 3)); [e, n] = inedges(D, 1); disp([e n]')",
    "disp(edgecount(D, 2, 1)); [s, t] = findedge(D, [4 3]); disp([s t]); disp(D.numnodes)",
    "N = digraph({'u' 'v'}, {'v' 'u'}); disp(outdegree(N, 'u')); disp(successors(N, 'u')); disp(successors(N, 1)); [~, n] = outedges(N, 'v')",
    "disp(findnode(N, {'v' 'no'})'); disp(findnode(N, 9))",
  ), `     3     3     4
     4     3
     3     3
     1     2     3
     1     2     3
     2     2     3
     1     1     1
   1
     3     1     2     0
     1     2     2     3
     2     2     1
     2     1     2
     2
     3
     3     4
     2     3
     1
     3     1
     2     1
     3
     1
    {'v'}
     2

n =

  1×1 cell array

    {'u'}

     2     0
     0
`);
});

test("graphs: adding, removing, reversing, reordering and simplifying", () => {
  assert.equal(matlab(
    "p = @(G) disp([G.Edges.EndNodes G.Edges.Weight]);",
    "G = digraph([1 2 3], [2 3 1], [10 20 30]);",
    "p(addedge(G, 1, 4, 5)); p(rmnode(G, 1)); p(rmedge(G, 2)); p(rmedge(G, [2 1], [3 3]))",
    "p(flipedge(G)); p(flipedge(G, 1)); p(flipedge(G, 3, 1))",
    "[H, i] = reordernodes(G, [2 3 1]); p(H); disp(isequal(H.Edges.Weight, G.Edges.Weight(i))); p(G)",
    "M = graph([1 2 1 3], [2 1 3 3], [4 7 1 9]);", // 12:4 12:7 13:1 33:9
    "p(simplify(M)); p(simplify(M, 'max')); p(simplify(M, 'sum', 'keepselfloops')); [~, a, b] = simplify(M, 'keepselfloops'); disp(a'); disp(b')",
    "M.Edges.Cost = [1 2; 3 4; 5 6; 7 8]; S = simplify(M, 'mean', 'AggregationVariables', 'Cost'); disp(S.Edges.Cost)",
    "N = addnode(addedge(graph, {'x' 'y'}, {'y' 'z'}), 2); disp(strjoin(N.Nodes.Name', ' ')); N = rmnode(N, {'y' 'Node4'}); disp(strjoin(N.Nodes.Name', ' '))",
    "N = graph(1, 2); T = N.Nodes; T.Load = [3; 4]; N.Nodes = T; N = addnode(N, T(2, :)); disp(N.Nodes.Load'); G.Edges.Weight(2) = 0; p(G)",
    "H = G; H = rmedge(H, 1); disp([numedges(G) numedges(H)]); disp([isequal(G, H) isequal(G, addedge(H, 1, 2, 10))])",
  ), `     1     2    10
     1     4     5
     2     3    20
     3     1    30
     1     2    20
     1     2    10
     3     1    30
     1     2    10
     3     1    30
     1     3    30
     2     1    10
     3     2    20
     2     1    10
     2     3    20
     3     1    30
     1     2    10
     1     3    30
     2     3    20
     1     2    20
     2     3    30
     3     1    10
   1
     1     2    10
     2     3    20
     3     1    30
     1     2     4
     1     3     1
     1     2     7
     1     3     1
     1     2    11
     1     3     1
     3     3     9
     1     1     2     3
     2     1     1
     2     3
     5     6
x y z Node4 Node5
x z Node5
     3     4     4
     1     2    10
     2     3     0
     3     1    30
     3     2
   0   1
`);
});

test("graphs: what is no graph, node or edge, and what isn't settled, is refused", () => {
  const bad = [
    "graph([0 1; 2 0])", "graph(ones(2, 3))", "graph([1 2i; 2i 1])", "graph(uint8([0 1; 1 0]))", "graph([1 2 3], [1 2])", "digraph([0 1], [1 2])",
    "digraph([1 NaN], [1 2])", "digraph([1 Inf], [1 2])", "graph(1, 2, 3, 1)", "graph({'a'}, {'b'}, [], {'a' 'c'})", "graph(ones(2), {'a' 'a'})", "graph({''}, {'b'})",
    "graph(1, 2, [3 4])", "graph(1, 2, 3, 4, 5)", "degree(digraph(1, 2))", "indegree(graph(1, 2))", "degree(7)", "degree(graph(1, 2), 3)", "numnodes()",
    "neighbors(graph(1, 2), [1 2])", "findedge(graph(1, 2), 2)", "rmnode(graph(1, 2), 3)", "flipedge(digraph(1, 2), 2, 1)", "reordernodes(graph(1, 2), [1 1])",
    "addedge(graph(1, 2), 1, 2, 3)", "addedge(graph(1, 2, 3), 1, 2)", "addnode(graph(1, 2), 1.5)", "addnode(graph('a', 'b'), 'a')", "addedge(graph(1, 2), 'a', 'b')",
    "[H, i] = simplify(graph([1 1], [1 2]))", "simplify(graph([1 1], [2 2], [1 NaN]), 'min')", "[graph(1, 2) graph(1, 2)]", "graph(1, 2) + 1",
    "G = graph(1, 2); G.Edges.EndNodes(1) = 5;", "G = graph(1, 2); G.Nodes.Name = {'a' 'b'};", "G = graph(1, 2); G.Nodes.Name = {'a'; 'a'};", "G = graph(1, 2); G.Edges(1, :) = [];", "G = graph(1, 2); G.x = 1;",
  ];
  const out = matlab(...bad.map((c, k) => `try\n${c}\ndisp('NO ERROR ${k}')\ncatch e\nif isempty(e.message), disp('EMPTY ${k}'), end\nend`), "disp('done')");
  assert.equal(out, "done\n");
});

test("graphs: a table class of MATLAB mode's own is what Edges and Nodes are made with", () => {
  // (a stand-in for it, with the documented syntax only)
  assert.equal(run(["-c", [
    "import _matlab as m, _matlab_examples as e",
    "from _matlab_fn import _graphs_table as t",
    "class Own(t.Table):",
    "    __slots__ = ()",
    "    def delete(self, args):",
    "        r = t.Table.delete(self, args)",
    "        return Own(r.n, r.names, r.cols)",
    "    def copy(self):",
    "        return Own(self.n, self.names, self.cols)",
    "made = []",
    "def table(nargout, *a):",
    "    made.append(len(a))",
    "    names = [x.text() for x in a[-1].a] if type(a[-1]) is m.Cell else ['Var1']",
    "    cols = a[:len(names)]",
    "    return Own(m._dims(cols[0])[0], names, cols)",
    "m._B['table'] = m.Builtin(table, 'table')",
    "print(e.run(\"G = graph([1 2], [2 3], [5 6]); disp(size(G.Nodes)); G.Nodes.Name = {'a' 'b' 'c'}'; G.Edges.Weight(1) = 9; disp(G.Edges.Weight'); H = graph(G.Edges, G.Nodes); disp(isequal(G, H))\"), len(made) > 4)",
  ].join("\n")]), "     3     0\n     9     6\n   1\n True\n");
});

test("graphs: a large graph", () => {
  assert.equal(matlab("n = 100000; G = digraph([1:n n:-1:1], [2:n 1 n:-1:1]); disp(sum(outdegree(G))); H = simplify(G); disp(numedges(H)); H = addedge(H, 5, 1); disp(findedge(H, 5, 1)); disp(numedges(rmnode(H, 1)))"),
    "      200000\n      100000\n     5\n       99998\n");
});

test("graphs: variables with three dimensions keep their shape", () => {
  assert.equal(matlab(
    "G = graph([1 2], [2 3]); G.Nodes.X = reshape(1:12, [3 2 2]); H = reordernodes(G, 1:3); disp(size(H.Nodes.X)); disp(isequal(G, H))",
    "H = reordernodes(G, [3 1 2]); disp(isequal(H.Nodes.X, G.Nodes.X([3 1 2], :, :))); H = rmnode(G, 2); disp(isequal(H.Nodes.X, G.Nodes.X([1 3], :, :)))",
    "G.Edges.Y = reshape(1:8, [2 2 2]); H = rmedge(G, 1); disp(isequal(H.Edges.Y, G.Edges.Y(2, :, :))); H = subgraph(G, [2 3]); disp(size(H.Edges.Y)); disp(size(H.Nodes.X))"),
  "     3     2     2\n   1\n   1\n   1\n   1\n     1     2     2\n     2     2     2\n");
});

test("graphs: units and descriptions in the tables' Properties stay, and what a graph can't keep is refused", () => {
  assert.equal(matlab(
    "G = graph(1, 2, 3); G.Edges.Properties.VariableUnits = {'', 'km'}; say(G.Edges); G.Edges.Weight(1) = 4; say(G.Edges); say(addedge(G, 2, 3, 5).Edges)",
    "T = table([1 2; 2 3], [5; 6], 'VariableNames', {'EndNodes', 'Weight'}); T.Properties.VariableUnits = {'', 'mi'}; T.Properties.Description = 'roads';",
    "N = table({'a'; 'b'; 'c'}, 'VariableNames', {'Name'}); N.Properties.VariableUnits = {'town'}; G = digraph(T, N); say(G.Edges); disp(G.Edges.Properties.Description); say(G.Nodes)",
    "for H = {rmedge(G, 1), rmnode(G, 'a'), addnode(G, 'd'), flipedge(G), reordernodes(G, [2 1 3]), subgraph(G, {'b', 'c'}), simplify(G)}, say(H{1}.Edges); say(H{1}.Nodes); end",
    // (another variable: no unit of its own)
    "G.Edges.Lanes = [1; 2]; say(G.Edges); G.Edges.Properties.VariableUnits = {}; disp(isempty(G.Edges.Properties.VariableUnits)); disp(G.Edges.Properties.Description)",
    "try, G.Edges.Properties.RowNames = {'r'; 's'}; catch e, disp(e.message), end; disp(G.numedges)",
    "function say(t), disp(strjoin(t.Properties.VariableUnits, '/')), end"),
  "/km\n/km\n/km\n/mi\nroads\ntown\n" + "/mi\ntown\n".repeat(7) + "/mi/\n   1\nroads\n"
    + "Row names in the tables of a graph are not supported in Sagebrush: make them a variable, such as Name for the nodes.\n     2\n");
});

test("graphs: what a copy's tables say beside their variables is the copy's own", () => {
  const own = (made: string) => [`G = graph([1 1], [2 3]); G.Nodes.Properties.UserData = [1 2]; G.Edges.Properties.UserData = {[3 4]}; G.Nodes.W = [5; 6; 7]; ${made};`,
    "H.Nodes.Properties.UserData(1) = 9; H.Edges.Properties.UserData{1}(1) = 9; H.Nodes.W(1) = 9; T = G.Nodes; T.Properties.UserData(2) = 9;",
    "disp(G.Nodes.Properties.UserData), disp(G.Edges.Properties.UserData{1}), disp(G.Nodes.W'), disp(H.Nodes.Properties.UserData), disp(H.Edges.Properties.UserData{1})"];
  for (const made of ["H = G", "H = subgraph(G, 1:3)", "H = reordernodes(G, 1:3)"])
    assert.equal(matlab(...own(made)), "     1     2\n     3     4\n     5     6     7\n     9     2\n     9     4\n", made);
});
