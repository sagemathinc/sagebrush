import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Graphs in Sage mode. The expected answers are from the definitions, worked out by hand.
const sage = (lines: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", lines.join("\n")], { encoding: "utf8" }).trim().split("\n");

test("is_eulerian: a loop is an edge, and its vertex must be connected with the others that have one", () => {
  assert.deepEqual(sage([
    "def row(n, edges):",
    "    G = Graph([list(range(n)), edges], loops=True, multiedges=True)",
    "    print(G.is_eulerian(), G.is_eulerian(path=True))",
    "tri = [(0, 1), (1, 2), (2, 0)]",
    "row(4, tri + [(3, 3)])           # a loop apart",
    "row(3, [(0, 1), (2, 2)])",
    "row(2, [(0, 0), (1, 1)])",
    "row(3, [(0, 0)])                 # nothing but a loop, and vertices without an edge",
    "row(4, tri + [(1, 1), (1, 1)])   # loops on the way",
    "row(2, [(0, 1), (1, 1)])",
    "row(2, [(0, 1), (0, 1)])         # parallel edges",
    "row(2, [(0, 1), (0, 1), (0, 1)])",
    "row(4, [(0, 1), (0, 1), (2, 3), (2, 3)])",
    "row(5, tri)                      # vertices without an edge don't count",
    "row(3, [])",
    "row(0, [])",
    "row(4, [(0, 1), (0, 2), (0, 3)])",
  ]), ["False False", "False False", "False False", "True False", "True False", "False (0, 1)", "True False", "False (0, 1)",
    "False False", "True False", "True False", "True False", "False False"]);
});

test("distances of whole weights are whole numbers, however large", () => {
  assert.deepEqual(sage([
    "def row(edges):",
    "    G = Graph(edges)",
    "    print(G.eccentricity(by_weight=True), G.diameter(by_weight=True), G.radius(by_weight=True), G.center(by_weight=True), G.periphery(by_weight=True))",
    "    print(G.wiener_index(by_weight=True), G.average_distance(by_weight=True), G.shortest_path_lengths(0, by_weight=True), G.eccentricity(by_weight=True, algorithm='DHV'))",
    "row([(0, 1, 2^53), (1, 2, 1), (0, 2, 2^53 + 2)])",
    "row([(0, 1, 2), (1, 2, 1), (0, 2, 5)])",
    "row([(0, 1, float(2)), (1, 2, float(1)), (0, 2, float(5))])",
    "G = Graph([(0, 1, 2^1100), (1, 2, 1)])",
    "print(G.wiener_index(by_weight=True) == 2^1101 + 2, G.diameter(by_weight=True) == 2^1100 + 1, G.diameter(weight_function=lambda e: 3*e[2]) == 3*2^1100 + 3)",
    "G = Graph([(0, 1, 5/3), (1, 2, 22/7), (2, 3, 41/9), (3, 4, 17/8)])",
    "print(G.eccentricity(by_weight=True))",
    "print(Graph([(0, 1, QQ(2^53 + 1)), (1, 2, 1/2)]).wiener_index(by_weight=True))",
  ]), [
    "[9007199254740993, 9007199254740992, 9007199254740993] 9007199254740993 9007199254740992.0 [1] [0, 2]",
    "18014398509481986 6004799503160662 {0: 0, 1: 9007199254740992, 2: 9007199254740993} [9007199254740993, 9007199254740992.0, 9007199254740993]",
    "[3, 2, 3] 3.0 2.0 [1] [0, 2]",
    "6 2 {0: 0, 1: 2, 2: 3} [3.0, 2.0, 3.0]",
    "[3.0, 2.0, 3.0] 3.0 2.0 [1] [0, 2]",
    "6 2 {0: 0.0, 1: 2.0, 2: 3.0} [3.0, 2.0, 3.0]",
    "True True True",
    "[5791/504, 4951/504, 481/72, 590/63, 5791/504]",
    "18014398509481987",
  ]);
});

test("distances of whole numbers, fractions and floats together are neither cut nor turned into other fractions", () => {
  assert.deepEqual(sage([
    "def row(edges, u=0, **kw):",
    "    G, kw = Graph(edges), kw or {\"by_weight\": True}",
    "    B = dict(kw, algorithm='Dijkstra_Boost')",
    "    print(G.eccentricity(**kw), G.shortest_path_lengths(u, **kw), G.center(**kw), G.periphery(**kw), G.diameter(**B), G.radius(**B))",
    "row([(1, 2, 1/2), (0, 1, None), (0, 2, 1/2)])",
    "row([(0, 1, None), (1, 2, 0.25)], 2)",
    "row([(0, 1, None), (1, 2, sqrt(2))], 2)",
    "row([(0, 1, 2), (1, 2, 1/3)])",
    "row([(0, 1, None), (1, 2, 1/3)], weight_function=lambda e: 1 if e[2] is None else e[2])",
    "row([(0, 1, 2), (0, 2, 1/4), (0, 4, 1/3), (0, 5, 7/3), (1, 2, 1), (1, 3, 1), (1, 4, 2/3), (1, 5, 6/5), (2, 3, 3), (3, 4, 2), (3, 5, 1), (4, 5, 1)], 4)",
    "row([(0, 1, 1/1), (1, 2, sqrt(2))])",
    "row([(0, 1, 1/2), (1, 2, float(1/4))])",
    "row([(0, 1, None), (1, 2, 3)])",
    "row([(0, 1, None), (1, 2, float(3))])",
  ]), [
    "[1, 1, 1/2] {0: 0, 1: 1, 2: 1/2} [2] [0, 1] 1 1/2",
    "[1.25, 1.0, 1.25] {2: 0.0, 1: 0.25, 0: 1.25} [1] [0, 2] 1.25 1.0",
    "[2.414213562373095, 1.4142135623730951, 2.414213562373095] {2: 0.0, 1: 1.4142135623730951, 0: 2.414213562373095} [1] [0, 2] 2.414213562373095 1.4142135623730951",
    "[7/3, 2, 7/3] {0: 0, 1: 2, 2: 7/3} [1] [0, 2] 7/3 2",
    "[4/3, 1, 4/3] {0: 0, 1: 1, 2: 4/3} [1] [0, 2] 4/3 1",
    "[2, 6/5, 2, 2, 5/3, 19/12] {4: 0, 0: 1/3, 1: 2/3, 3: 5/3, 5: 1, 2: 7/12} [1] [0, 2, 3] 2 6/5",
    "[2.414213562373095, 1.4142135623730951, 2.414213562373095] {0: 0.0, 1: 1.0, 2: 2.414213562373095} [1] [0, 2] 2.414213562373095 1.4142135623730951",
    "[0.75, 0.5, 0.75] {0: 0.0, 1: 0.5, 2: 0.75} [1] [0, 2] 0.75 0.5",
    "[4, 3, 4] {0: 0, 1: 1, 2: 4} [1] [0, 2] 4 3",
    "[4, 3, 4] {0: 0, 1: 1, 2: 4} [1] [0, 2] 4 3",
  ]);
});
