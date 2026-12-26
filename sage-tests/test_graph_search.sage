# Sage 10.10. Check certificates when there can be several optimal solutions.
import sys
sys.tracebacklimit = int(0)
try:
    from sage.graphs.graph_coloring import edge_coloring
except ModuleNotFoundError:
    # The stand-alone Python package doesn't install the sage.* aliases.
    from _sage_graph import edge_coloring

def row(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__)

P = graphs.PetersenGraph()
C = graphs.ChvatalGraph()
K = graphs.CompleteGraph
T = graphs.PathGraph(5)
B = graphs.CompleteBipartiteGraph(3, 3)
L = graphs.ClawGraph()
H = graphs.HoffmanSingletonGraph()
J = graphs.KneserGraph(5, 2)
G = Graph()
G.add_vertices([0, 7, 3, "z", "a"])
G.delete_vertex(0)
row("order", lambda: (G.vertices(), T.vertices(degree=1)))
row("mixed", lambda: G.vertices(sort=True))
row("claw", lambda: (L.name(), L.edges(labels=False, sort=True)))
row("Moore", lambda: (H.name(), H.order(), H.size(), H.girth(), H.is_regular(7), sorted(H.neighbors(5))))
row("Kneser", lambda: (J.name(), J.vertices()[0], J.size(), len(J.edges()), J.is_isomorphic(P)))
row("Kneser-invalid", lambda: graphs.KneserGraph(3, 4))
row("Kneser-colours", lambda: [graphs.KneserGraph(6, k).chromatic_number() for k in [1, 2, 3]])
row("complement", lambda: (T.complement().name(), T.complement().is_isomorphic(graphs.HouseGraph()), T.complement().complement() == T))
row("union", lambda: ((P + T).order(), P.disjoint_union(T).vertices()[-1], (P + T).is_isomorphic(P.disjoint_union(T))))
row("copies", lambda: [g.size() for g in (2 * P + L).connected_components_subgraphs()])
row("nonpositive", lambda: 0 * T)
row("regular", lambda: (P.is_regular(), P.is_regular(2), L.is_regular(), Graph().is_regular(2)))
row("transitive", lambda: [g.is_vertex_transitive() for g in [P, C, T, Graph(), Graph(2)]])
row("girth", lambda: [g.girth() for g in [G, P, C, K(3), Graph([(0, 0)], loops=True)]])
row("planarity", lambda: [g.is_planar() for g in [P, B, K(5), graphs.CubeGraph(3), T]])
row("unlabelled", lambda: [len(list(graphs(n))) for n in range(6)])
row("filter", lambda: len(list(graphs(5, lambda g: g.size() <= 3))))
row("planar-count", lambda: len(list(graphs(6, property=lambda g: g.is_planar()))))
# Capture the host-dependent figure notice, checking graph display dispatch.
def displayed():
    class SilentGraph(Graph):
        def show(self, **options):
            pass
    from io import StringIO
    out = StringIO()
    old = sys.stdout
    try:
        sys.stdout = out
        show(SilentGraph(L, name="Claw graph"))
    finally:
        sys.stdout = old
    return "Claw graph" not in out.getvalue()
row("show", displayed)
row("dfs", lambda: list(P.depth_first_search(0)))
row("bfs", lambda: list(P.breadth_first_search(0, distance=1, report_distance=True)))
row("lex", lambda: (C.lex_BFS(), P.lex_BFS(initial_vertex=3, reverse=True)))
row("outside", lambda: list(T.breadth_first_search(100)))
row("absent-start", lambda: list(T.breadth_first_search(9)))
row("forbidden", lambda: list(T.depth_first_search(0, forbidden_vertices=[2])))
row("boundary", lambda: P.edge_boundary([0, 4], labels=False, sort=True))
row("connectivity", lambda: [g.edge_connectivity() for g in [P, G, L, B, K(5)]])
row("cut", lambda: T.edge_connectivity(vertices=True))
row("tree", lambda: T.min_spanning_tree())
row("product", lambda: cartesian_product([Set([1]), Set([2])]).random_element())
row("permutation", lambda: sorted(Permutations(range(6)).random_element()))
row("empty", lambda: (Graph().coloring(), Graph().chromatic_number(), edge_coloring(Graph())))
row("colours", lambda: P.coloring())
row("hex", lambda: sorted(C.coloring(hex_colors=True).items()))
row("loop", lambda: Graph([(0, 0)], loops=True).coloring())
row("rounds", lambda: edge_coloring(K(6)))
row("odd-rounds", lambda: edge_coloring(K(5)))
row("edge-hex", lambda: sorted(edge_coloring(L, hex_colors=True).items()))
row("class-two", lambda: edge_coloring(P, value_only=True))

def proper(g):
    groups = edge_coloring(g)
    edges = [tuple(sorted(e)) for group in groups for e in group]
    return (len(groups), sorted(edges) == list(g.edges(sort=True, labels=False)),
            all(len(set(v for e in group for v in e)) == 2 * len(group) for group in groups))

row("edge-colours", lambda: proper(C))
row("induced", lambda: (K(4).subgraph_search(L, induced=True) is None, K(4).subgraph_search(L).is_isomorphic(L)))
row("claw-search", lambda: P.subgraph_search(L, induced=True).is_isomorphic(L))
A = Graph([(0, 1, "a"), (0, 2, "b")])
row("restrict", lambda: (A.subgraph([0, 1, 8]).vertices(sort=True), A.subgraph(edges=[(0, 2)]).edges(sort=True), A.subgraph(edges=[(0, 1, "b")]).size()))
row("Hamiltonian", lambda: (C.hamiltonian_cycle().is_isomorphic(graphs.CycleGraph(12)), C.hamiltonian_cycle().name()))
row("non-Hamiltonian", lambda: P.hamiltonian_cycle())
row("singleton", lambda: Graph(1).hamiltonian_cycle())

def model(g, h):
    parts = g.minor(h)
    vertices = [v for part in parts.values() for v in part]
    return (set(parts) == set(h), len(set(vertices)) == len(vertices),
            all(part and g.subgraph(part).is_connected() for part in parts.values()),
            all(bool(g.edge_boundary(parts[u], parts[v])) for u, v in h.edges(labels=False)))

row("minor", lambda: (model(P, B), model(P, K(5))))
row("no-minor", lambda: T.minor(K(3)))
row("independence", lambda: [g.independent_set(value_only=True) for g in [P, C, T, Graph(4)]])
row("independent", lambda: (sorted(L.independent_set()), C.subgraph(C.independent_set()).size()))
row("matching", lambda: [g.matching(value_only=True) for g in [P, C, T, L, K(5)]])
row("label", lambda: Graph([(1, 2, "red")]).matching())
# A minimum cut need not isolate a vertex. A greedy matching can get stuck.
D = Graph([(0, 1), (1, 2), (2, 0), (3, 4), (4, 5), (5, 3), (2, 3)])
row("bridge", lambda: (D.edge_connectivity(), D.matching(value_only=True)))
row("augment", lambda: Graph([(0, 3), (0, 1), (2, 3)]).matching(value_only=True))
row("induced-minor", lambda: K(4).minor(graphs.PathGraph(3), induced=True))

# A sampled product element retains its parent and can reconnect a cut.
def product_edge():
    g = graphs.PathGraph(5)
    _, cut, parts = g.edge_connectivity(vertices=True)
    pairs = cartesian_product(parts)
    edge = pairs.random_element()
    g.delete_edges(cut)
    g.add_edges([edge])
    return edge.parent() is pairs, g.is_connected(), g.edge_connectivity()

def same_error():
    try:
        FiniteEnumeratedSet([]).an_element()
    except Exception as err:
        try:
            P.hamiltonian_cycle()
        except Exception as exc:
            return type(err).__name__, type(err) is type(exc)

row("product-edge", product_edge)
row("empty-errors", same_error)

M = Graph([(0, "x", 3)])
row("mixed-relabel", lambda: M.relabel({0: 1, "x": 2}, inplace=False).edges(sort=True))
row("mixed-tutte", lambda: M.tutte_polynomial())
W = Graph([(0, 1, 10), (0, 2, 2), (1, 2, 1)], weighted=True)
row("mst-weighted", lambda: sum(e[2] for e in W.min_spanning_tree()))
row("mst-function", lambda: sum(e[2] for e in W.min_spanning_tree(weight_function=lambda e: 12 - e[2])))
row("mst-invalid", lambda: Graph([(0, 1, "red")]).min_spanning_tree(by_weight=True))
row("mst-missing", lambda: Graph([(0, 1, 5), (0, 2), (1, 2, 2)], weighted=True).min_spanning_tree())
row("weighted-unions", lambda: [(W + W).laplacian_matrix()[0, 0], W.disjoint_union(W).laplacian_matrix()[0, 0],
                                (W + T).laplacian_matrix()[0, 0]])
row("cycle-weights", lambda: (W.hamiltonian_cycle().spanning_trees_count(), W.hamiltonian_cycle().edges(sort=True)))
row("copy-weights", lambda: (W.copy().spanning_trees_count(), W.relabel(inplace=False).spanning_trees_count()))
row("single-string", lambda: Graph([("foo", "a")]).subgraph("foo").vertices())
row("single-number", lambda: T.subgraph(1).vertices())
row("single-tuple", lambda: Graph([((1, 2), 3)]).subgraph((1, 2)).vertices())
row("reversed", lambda: T.subgraph(edges=[(1, 0)], edge_property=lambda e: e[0] < e[1]).size())

def selected_edges():
    seen = []
    W.subgraph(edges=[(1, 0, 10), (0, 1), (2, 0, 3)], edge_property=lambda e: seen.append(e) or True)
    return seen

def edgeless(n):
    calls = []
    result = list(graphs(n, property=lambda g: calls.append(g.size()) or g.size() == 0))
    return calls, [g.size() for g in result]

row("selected-edges", selected_edges)
row("prune", lambda: edgeless(4))
row("prune-large", lambda: edgeless(8))
row("prune-root", lambda: len(list(graphs(4, property=lambda g: g.size() == 1))))
F = Graph([("p", "z"), ("p", "a")])
row("mapped-bfs", lambda: list(F.breadth_first_search("p")))
row("mapped-dfs", lambda: list(F.depth_first_search("p")))
row("negative-depth", lambda: list(T.breadth_first_search(0, distance=-1)))
row("fractional-depth", lambda: list(T.breadth_first_search(0, distance=1.5)))
row("integral-depth", lambda: list(T.breadth_first_search(0, distance=1.0)))
row("repeat-start", lambda: list(T.breadth_first_search([0, 0])))
row("repeat-distances", lambda: list(T.breadth_first_search([4, 0, 4], report_distance=True)))
row("unused-edges", lambda: list(T.breadth_first_search(9, edges=True)))
row("unused-in-list", lambda: list(T.breadth_first_search([0, 9])))
row("mixed-union", lambda: T.disjoint_union(DiGraph([(0, 1), (1, 0)])).size())
row("complement-pos", lambda: graphs.CycleGraph(5).complement().get_pos())
F.set_pos({"p": (1, 2), "z": (0, 0), "a": (2, 0)})
row("custom-pos", lambda: F.complement().get_pos())
row("path-pos", lambda: (T.get_pos(), graphs.PathGraph(11).get_pos()[1], graphs.PathGraph(41).get_pos()[10]))
row("Moore-pos", lambda: (set(H.get_pos()) == set(H), set(H.get_pos().values()) == set(graphs.CycleGraph(50).get_pos().values())))
row("loop-pattern", lambda: T.subgraph_search(Graph([(0, 0)], loops=True)))
row("loop-host", lambda: Graph([(0, 0)], loops=True).subgraph_search(T))

# A partial map also has to be injective on the vertices it leaves alone.
G = Graph([(0, 1, 5), (1, 2, 7), (2, 3, 9)])
row("collision", lambda: G.relabel({0: 2}))
row("after-collision", lambda: (G.order(), G.edges(sort=True)))
row("collision-copy", lambda: G.relabel({0: 4, 1: 4}, inplace=False))
row("collision-sequence", lambda: G.relabel([0, 1, 1, 3]))
row("swap", lambda: G.relabel({0: 2, 2: 0}, inplace=False).edges(sort=True))

G = graphs.StarGraph(3)
G.relabel({1: 4})
row("relabel-bfs", lambda: list(G.breadth_first_search(0)))
row("relabel-dfs", lambda: (G.vertices(), list(G.depth_first_search(0))))
row("relabel-copy", lambda: list(G.relabel({2: 5}, inplace=False).breadth_first_search(0)))

# Mixed endpoints have no label ordering. Reversing the selector does not
# reverse the callback, but changing vertex slots can.
G = Graph([("root", 0)])
row("mixed-predicate", lambda: G.subgraph(edges=[(0, "root")], edge_property=lambda e: e[0] == 0).size())
R = Graph([(0, "root")])
row("mixed-reverse", lambda: (G == R, R.subgraph(edges=[(0, "root")], edge_property=lambda e: e[0] == "root").size()))
row("mixed-implicit", lambda: G.subgraph(edge_property=lambda e: e[0] == 0).size())
G = Graph([("root", 0), ("root", 1), (0, 1)])
row("mixed-mst", lambda: G.min_spanning_tree(weight_function=lambda e: 10 if e[0] == "root" else (2 if e[:2] == (0, 1) else 1)))

# Colourings that a search over renamed colours never finishes: bipartite graphs, regular graphs
# of odd order (one colour more than the degree), and graphs where only a search can tell.
def colouring(g):
    groups = edge_coloring(g)
    found = [frozenset(e[:2]) for group in groups for e in group]
    return (len(groups), len(found) == len(set(found)) == g.size(), all(g.has_edge(*e) for e in found),
            all(len(set(v for e in group for v in e[:2])) == 2 * len(group) for group in groups))

row("bipartite-edges", lambda: [colouring(graphs.CompleteBipartiteGraph(a, b)) for a, b in [(5, 7), (6, 8), (10, 12), (12, 12)]])
row("odd-edges", lambda: [colouring(g) for g in [K(9), graphs.KneserGraph(7, 2), graphs.KneserGraph(7, 3), graphs.CycleGraph(31)]])
row("even-edges", lambda: [colouring(g) for g in [K(20), graphs.CubeGraph(5), graphs.KneserGraph(6, 2), graphs.CompleteGraph(3).disjoint_union(K(4))]])
row("snark-edges", lambda: colouring(Graph([(i, (i + 1) % 5) for i in range(5)] + [(i, i + 5) for i in range(5)] + [(i + 5, (i + 2) % 5 + 5) for i in range(5)])))

def residues(n, p, s):
    return Graph([(i, j) for i in range(n) for j in range(i) if (i * i * j + i * j * j + 3 * i * j + i + j) % p < s])

def classes(g):
    groups = g.coloring()
    return (len(groups) == g.chromatic_number(), sorted(v for c in groups for v in c) == sorted(g), all(g.subgraph(c).size() == 0 for c in groups))

row("search-colours", lambda: [(g.order(), g.size(), g.chromatic_number(), classes(g)) for g in [residues(50, 101, 20), residues(40, 97, 30)]])
# One graph at a time: a loop may stop at the first.
row("unlabelled-order", lambda: [g.edges(sort=True, labels=False) for g in graphs(4)])
row("unlabelled-first", lambda: [next(graphs(n)).size() for n in [8, 9, 12]])
row("unlabelled-loop", lambda: sorted(next(g for g in graphs(8) if g.size() == 3).degree()))
row("unlabelled-count", lambda: len(list(graphs(7))))

# Too many edges within one part of a graph, or a search in one part beside others.
def tied(g, h, *ties):
    u = g.disjoint_union(h)
    u.add_edges([((0, a), (1, b)) for a, b in ties])
    return u

def less(n):
    g = graphs.CompleteGraph(n)
    g.delete_edge(0, 1)
    return g

row("parts-edges", lambda: [colouring(g) for g in [tied(K(9), K(2)), tied(tied(K(9), K(9)), K(2)), tied(K(10), K(2)), tied(P, graphs.CubeGraph(3)), tied(graphs.CycleGraph(5), graphs.CycleGraph(6))]])
row("tied-edges", lambda: [colouring(g) for g in [tied(less(9), K(2), (0, 0)), tied(less(9), less(9), (0, 0), (1, 1)), tied(less(10), less(10), (0, 0), (1, 1)), tied(less(8), less(8), (0, 0))]])
