# Generated from ../test_graph_search.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_5 = Integer(5); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_7 = Integer(7); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_6 = Integer(6); _sage_const_100 = Integer(100); _sage_const_9 = Integer(9); _sage_const_8 = Integer(8); _sage_const_12 = Integer(12); _sage_const_10 = Integer(10); _sage_const_1p5 = RealNumber('1.5'); _sage_const_1p0 = RealNumber('1.0'); _sage_const_11 = Integer(11); _sage_const_41 = Integer(41); _sage_const_50 = Integer(50); _sage_const_31 = Integer(31); _sage_const_20 = Integer(20); _sage_const_101 = Integer(101); _sage_const_40 = Integer(40); _sage_const_97 = Integer(97); _sage_const_30 = Integer(30)# Sage 10.10. Check certificates when there can be several optimal solutions.
import sys
sys.tracebacklimit = int(_sage_const_0 )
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
T = graphs.PathGraph(_sage_const_5 )
B = graphs.CompleteBipartiteGraph(_sage_const_3 , _sage_const_3 )
L = graphs.ClawGraph()
H = graphs.HoffmanSingletonGraph()
J = graphs.KneserGraph(_sage_const_5 , _sage_const_2 )
G = Graph()
G.add_vertices([_sage_const_0 , _sage_const_7 , _sage_const_3 , "z", "a"])
G.delete_vertex(_sage_const_0 )
row("order", lambda: (G.vertices(), T.vertices(degree=_sage_const_1 )))
row("mixed", lambda: G.vertices(sort=True))
row("claw", lambda: (L.name(), L.edges(labels=False, sort=True)))
row("Moore", lambda: (H.name(), H.order(), H.size(), H.girth(), H.is_regular(_sage_const_7 ), sorted(H.neighbors(_sage_const_5 ))))
row("Kneser", lambda: (J.name(), J.vertices()[_sage_const_0 ], J.size(), len(J.edges()), J.is_isomorphic(P)))
row("Kneser-invalid", lambda: graphs.KneserGraph(_sage_const_3 , _sage_const_4 ))
row("Kneser-colours", lambda: [graphs.KneserGraph(_sage_const_6 , k).chromatic_number() for k in [_sage_const_1 , _sage_const_2 , _sage_const_3 ]])
row("complement", lambda: (T.complement().name(), T.complement().is_isomorphic(graphs.HouseGraph()), T.complement().complement() == T))
row("union", lambda: ((P + T).order(), P.disjoint_union(T).vertices()[-_sage_const_1 ], (P + T).is_isomorphic(P.disjoint_union(T))))
row("copies", lambda: [g.size() for g in (_sage_const_2  * P + L).connected_components_subgraphs()])
row("nonpositive", lambda: _sage_const_0  * T)
row("regular", lambda: (P.is_regular(), P.is_regular(_sage_const_2 ), L.is_regular(), Graph().is_regular(_sage_const_2 )))
row("transitive", lambda: [g.is_vertex_transitive() for g in [P, C, T, Graph(), Graph(_sage_const_2 )]])
row("girth", lambda: [g.girth() for g in [G, P, C, K(_sage_const_3 ), Graph([(_sage_const_0 , _sage_const_0 )], loops=True)]])
row("planarity", lambda: [g.is_planar() for g in [P, B, K(_sage_const_5 ), graphs.CubeGraph(_sage_const_3 ), T]])
row("unlabelled", lambda: [len(list(graphs(n))) for n in range(_sage_const_6 )])
row("filter", lambda: len(list(graphs(_sage_const_5 , lambda g: g.size() <= _sage_const_3 ))))
row("planar-count", lambda: len(list(graphs(_sage_const_6 , property=lambda g: g.is_planar()))))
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
row("dfs", lambda: list(P.depth_first_search(_sage_const_0 )))
row("bfs", lambda: list(P.breadth_first_search(_sage_const_0 , distance=_sage_const_1 , report_distance=True)))
row("lex", lambda: (C.lex_BFS(), P.lex_BFS(initial_vertex=_sage_const_3 , reverse=True)))
row("outside", lambda: list(T.breadth_first_search(_sage_const_100 )))
row("absent-start", lambda: list(T.breadth_first_search(_sage_const_9 )))
row("forbidden", lambda: list(T.depth_first_search(_sage_const_0 , forbidden_vertices=[_sage_const_2 ])))
row("boundary", lambda: P.edge_boundary([_sage_const_0 , _sage_const_4 ], labels=False, sort=True))
row("connectivity", lambda: [g.edge_connectivity() for g in [P, G, L, B, K(_sage_const_5 )]])
row("cut", lambda: T.edge_connectivity(vertices=True))
row("tree", lambda: T.min_spanning_tree())
row("product", lambda: cartesian_product([Set([_sage_const_1 ]), Set([_sage_const_2 ])]).random_element())
row("permutation", lambda: sorted(Permutations(range(_sage_const_6 )).random_element()))
row("empty", lambda: (Graph().coloring(), Graph().chromatic_number(), edge_coloring(Graph())))
row("colours", lambda: P.coloring())
row("hex", lambda: sorted(C.coloring(hex_colors=True).items()))
row("loop", lambda: Graph([(_sage_const_0 , _sage_const_0 )], loops=True).coloring())
row("rounds", lambda: edge_coloring(K(_sage_const_6 )))
row("odd-rounds", lambda: edge_coloring(K(_sage_const_5 )))
row("edge-hex", lambda: sorted(edge_coloring(L, hex_colors=True).items()))
row("class-two", lambda: edge_coloring(P, value_only=True))

def proper(g):
    groups = edge_coloring(g)
    edges = [tuple(sorted(e)) for group in groups for e in group]
    return (len(groups), sorted(edges) == list(g.edges(sort=True, labels=False)),
            all(len(set(v for e in group for v in e)) == _sage_const_2  * len(group) for group in groups))

row("edge-colours", lambda: proper(C))
row("induced", lambda: (K(_sage_const_4 ).subgraph_search(L, induced=True) is None, K(_sage_const_4 ).subgraph_search(L).is_isomorphic(L)))
row("claw-search", lambda: P.subgraph_search(L, induced=True).is_isomorphic(L))
A = Graph([(_sage_const_0 , _sage_const_1 , "a"), (_sage_const_0 , _sage_const_2 , "b")])
row("restrict", lambda: (A.subgraph([_sage_const_0 , _sage_const_1 , _sage_const_8 ]).vertices(sort=True), A.subgraph(edges=[(_sage_const_0 , _sage_const_2 )]).edges(sort=True), A.subgraph(edges=[(_sage_const_0 , _sage_const_1 , "b")]).size()))
row("Hamiltonian", lambda: (C.hamiltonian_cycle().is_isomorphic(graphs.CycleGraph(_sage_const_12 )), C.hamiltonian_cycle().name()))
row("non-Hamiltonian", lambda: P.hamiltonian_cycle())
row("singleton", lambda: Graph(_sage_const_1 ).hamiltonian_cycle())

def model(g, h):
    parts = g.minor(h)
    vertices = [v for part in parts.values() for v in part]
    return (set(parts) == set(h), len(set(vertices)) == len(vertices),
            all(part and g.subgraph(part).is_connected() for part in parts.values()),
            all(bool(g.edge_boundary(parts[u], parts[v])) for u, v in h.edges(labels=False)))

row("minor", lambda: (model(P, B), model(P, K(_sage_const_5 ))))
row("no-minor", lambda: T.minor(K(_sage_const_3 )))
row("independence", lambda: [g.independent_set(value_only=True) for g in [P, C, T, Graph(_sage_const_4 )]])
row("independent", lambda: (sorted(L.independent_set()), C.subgraph(C.independent_set()).size()))
row("matching", lambda: [g.matching(value_only=True) for g in [P, C, T, L, K(_sage_const_5 )]])
row("label", lambda: Graph([(_sage_const_1 , _sage_const_2 , "red")]).matching())
# A minimum cut need not isolate a vertex. A greedy matching can get stuck.
D = Graph([(_sage_const_0 , _sage_const_1 ), (_sage_const_1 , _sage_const_2 ), (_sage_const_2 , _sage_const_0 ), (_sage_const_3 , _sage_const_4 ), (_sage_const_4 , _sage_const_5 ), (_sage_const_5 , _sage_const_3 ), (_sage_const_2 , _sage_const_3 )])
row("bridge", lambda: (D.edge_connectivity(), D.matching(value_only=True)))
row("augment", lambda: Graph([(_sage_const_0 , _sage_const_3 ), (_sage_const_0 , _sage_const_1 ), (_sage_const_2 , _sage_const_3 )]).matching(value_only=True))
row("induced-minor", lambda: K(_sage_const_4 ).minor(graphs.PathGraph(_sage_const_3 ), induced=True))

# A sampled product element retains its parent and can reconnect a cut.
def product_edge():
    g = graphs.PathGraph(_sage_const_5 )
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

M = Graph([(_sage_const_0 , "x", _sage_const_3 )])
row("mixed-relabel", lambda: M.relabel({_sage_const_0 : _sage_const_1 , "x": _sage_const_2 }, inplace=False).edges(sort=True))
row("mixed-tutte", lambda: M.tutte_polynomial())
W = Graph([(_sage_const_0 , _sage_const_1 , _sage_const_10 ), (_sage_const_0 , _sage_const_2 , _sage_const_2 ), (_sage_const_1 , _sage_const_2 , _sage_const_1 )], weighted=True)
row("mst-weighted", lambda: sum(e[_sage_const_2 ] for e in W.min_spanning_tree()))
row("mst-function", lambda: sum(e[_sage_const_2 ] for e in W.min_spanning_tree(weight_function=lambda e: _sage_const_12  - e[_sage_const_2 ])))
row("mst-invalid", lambda: Graph([(_sage_const_0 , _sage_const_1 , "red")]).min_spanning_tree(by_weight=True))
row("mst-missing", lambda: Graph([(_sage_const_0 , _sage_const_1 , _sage_const_5 ), (_sage_const_0 , _sage_const_2 ), (_sage_const_1 , _sage_const_2 , _sage_const_2 )], weighted=True).min_spanning_tree())
row("weighted-unions", lambda: [(W + W).laplacian_matrix()[_sage_const_0 , _sage_const_0 ], W.disjoint_union(W).laplacian_matrix()[_sage_const_0 , _sage_const_0 ],
                                (W + T).laplacian_matrix()[_sage_const_0 , _sage_const_0 ]])
row("cycle-weights", lambda: (W.hamiltonian_cycle().spanning_trees_count(), W.hamiltonian_cycle().edges(sort=True)))
row("copy-weights", lambda: (W.copy().spanning_trees_count(), W.relabel(inplace=False).spanning_trees_count()))
row("single-string", lambda: Graph([("foo", "a")]).subgraph("foo").vertices())
row("single-number", lambda: T.subgraph(_sage_const_1 ).vertices())
row("single-tuple", lambda: Graph([((_sage_const_1 , _sage_const_2 ), _sage_const_3 )]).subgraph((_sage_const_1 , _sage_const_2 )).vertices())
row("reversed", lambda: T.subgraph(edges=[(_sage_const_1 , _sage_const_0 )], edge_property=lambda e: e[_sage_const_0 ] < e[_sage_const_1 ]).size())

def selected_edges():
    seen = []
    W.subgraph(edges=[(_sage_const_1 , _sage_const_0 , _sage_const_10 ), (_sage_const_0 , _sage_const_1 ), (_sage_const_2 , _sage_const_0 , _sage_const_3 )], edge_property=lambda e: seen.append(e) or True)
    return seen

def edgeless(n):
    calls = []
    result = list(graphs(n, property=lambda g: calls.append(g.size()) or g.size() == _sage_const_0 ))
    return calls, [g.size() for g in result]

row("selected-edges", selected_edges)
row("prune", lambda: edgeless(_sage_const_4 ))
row("prune-large", lambda: edgeless(_sage_const_8 ))
row("prune-root", lambda: len(list(graphs(_sage_const_4 , property=lambda g: g.size() == _sage_const_1 ))))
F = Graph([("p", "z"), ("p", "a")])
row("mapped-bfs", lambda: list(F.breadth_first_search("p")))
row("mapped-dfs", lambda: list(F.depth_first_search("p")))
row("negative-depth", lambda: list(T.breadth_first_search(_sage_const_0 , distance=-_sage_const_1 )))
row("fractional-depth", lambda: list(T.breadth_first_search(_sage_const_0 , distance=_sage_const_1p5 )))
row("integral-depth", lambda: list(T.breadth_first_search(_sage_const_0 , distance=_sage_const_1p0 )))
row("repeat-start", lambda: list(T.breadth_first_search([_sage_const_0 , _sage_const_0 ])))
row("repeat-distances", lambda: list(T.breadth_first_search([_sage_const_4 , _sage_const_0 , _sage_const_4 ], report_distance=True)))
row("unused-edges", lambda: list(T.breadth_first_search(_sage_const_9 , edges=True)))
row("unused-in-list", lambda: list(T.breadth_first_search([_sage_const_0 , _sage_const_9 ])))
row("mixed-union", lambda: T.disjoint_union(DiGraph([(_sage_const_0 , _sage_const_1 ), (_sage_const_1 , _sage_const_0 )])).size())
row("complement-pos", lambda: graphs.CycleGraph(_sage_const_5 ).complement().get_pos())
F.set_pos({"p": (_sage_const_1 , _sage_const_2 ), "z": (_sage_const_0 , _sage_const_0 ), "a": (_sage_const_2 , _sage_const_0 )})
row("custom-pos", lambda: F.complement().get_pos())
row("path-pos", lambda: (T.get_pos(), graphs.PathGraph(_sage_const_11 ).get_pos()[_sage_const_1 ], graphs.PathGraph(_sage_const_41 ).get_pos()[_sage_const_10 ]))
row("Moore-pos", lambda: (set(H.get_pos()) == set(H), set(H.get_pos().values()) == set(graphs.CycleGraph(_sage_const_50 ).get_pos().values())))
row("loop-pattern", lambda: T.subgraph_search(Graph([(_sage_const_0 , _sage_const_0 )], loops=True)))
row("loop-host", lambda: Graph([(_sage_const_0 , _sage_const_0 )], loops=True).subgraph_search(T))

# A partial map also has to be injective on the vertices it leaves alone.
G = Graph([(_sage_const_0 , _sage_const_1 , _sage_const_5 ), (_sage_const_1 , _sage_const_2 , _sage_const_7 ), (_sage_const_2 , _sage_const_3 , _sage_const_9 )])
row("collision", lambda: G.relabel({_sage_const_0 : _sage_const_2 }))
row("after-collision", lambda: (G.order(), G.edges(sort=True)))
row("collision-copy", lambda: G.relabel({_sage_const_0 : _sage_const_4 , _sage_const_1 : _sage_const_4 }, inplace=False))
row("collision-sequence", lambda: G.relabel([_sage_const_0 , _sage_const_1 , _sage_const_1 , _sage_const_3 ]))
row("swap", lambda: G.relabel({_sage_const_0 : _sage_const_2 , _sage_const_2 : _sage_const_0 }, inplace=False).edges(sort=True))

G = graphs.StarGraph(_sage_const_3 )
G.relabel({_sage_const_1 : _sage_const_4 })
row("relabel-bfs", lambda: list(G.breadth_first_search(_sage_const_0 )))
row("relabel-dfs", lambda: (G.vertices(), list(G.depth_first_search(_sage_const_0 ))))
row("relabel-copy", lambda: list(G.relabel({_sage_const_2 : _sage_const_5 }, inplace=False).breadth_first_search(_sage_const_0 )))

# Mixed endpoints have no label ordering. Reversing the selector does not
# reverse the callback, but changing vertex slots can.
G = Graph([("root", _sage_const_0 )])
row("mixed-predicate", lambda: G.subgraph(edges=[(_sage_const_0 , "root")], edge_property=lambda e: e[_sage_const_0 ] == _sage_const_0 ).size())
R = Graph([(_sage_const_0 , "root")])
row("mixed-reverse", lambda: (G == R, R.subgraph(edges=[(_sage_const_0 , "root")], edge_property=lambda e: e[_sage_const_0 ] == "root").size()))
row("mixed-implicit", lambda: G.subgraph(edge_property=lambda e: e[_sage_const_0 ] == _sage_const_0 ).size())
G = Graph([("root", _sage_const_0 ), ("root", _sage_const_1 ), (_sage_const_0 , _sage_const_1 )])
row("mixed-mst", lambda: G.min_spanning_tree(weight_function=lambda e: _sage_const_10  if e[_sage_const_0 ] == "root" else (_sage_const_2  if e[:_sage_const_2 ] == (_sage_const_0 , _sage_const_1 ) else _sage_const_1 )))

# Colourings that a search over renamed colours never finishes: bipartite graphs, regular graphs
# of odd order (one colour more than the degree), and graphs where only a search can tell.
def colouring(g):
    groups = edge_coloring(g)
    found = [frozenset(e[:_sage_const_2 ]) for group in groups for e in group]
    return (len(groups), len(found) == len(set(found)) == g.size(), all(g.has_edge(*e) for e in found),
            all(len(set(v for e in group for v in e[:_sage_const_2 ])) == _sage_const_2  * len(group) for group in groups))

row("bipartite-edges", lambda: [colouring(graphs.CompleteBipartiteGraph(a, b)) for a, b in [(_sage_const_5 , _sage_const_7 ), (_sage_const_6 , _sage_const_8 ), (_sage_const_10 , _sage_const_12 ), (_sage_const_12 , _sage_const_12 )]])
row("odd-edges", lambda: [colouring(g) for g in [K(_sage_const_9 ), graphs.KneserGraph(_sage_const_7 , _sage_const_2 ), graphs.KneserGraph(_sage_const_7 , _sage_const_3 ), graphs.CycleGraph(_sage_const_31 )]])
row("even-edges", lambda: [colouring(g) for g in [K(_sage_const_20 ), graphs.CubeGraph(_sage_const_5 ), graphs.KneserGraph(_sage_const_6 , _sage_const_2 ), graphs.CompleteGraph(_sage_const_3 ).disjoint_union(K(_sage_const_4 ))]])
row("snark-edges", lambda: colouring(Graph([(i, (i + _sage_const_1 ) % _sage_const_5 ) for i in range(_sage_const_5 )] + [(i, i + _sage_const_5 ) for i in range(_sage_const_5 )] + [(i + _sage_const_5 , (i + _sage_const_2 ) % _sage_const_5  + _sage_const_5 ) for i in range(_sage_const_5 )])))

def residues(n, p, s):
    return Graph([(i, j) for i in range(n) for j in range(i) if (i * i * j + i * j * j + _sage_const_3  * i * j + i + j) % p < s])

def classes(g):
    groups = g.coloring()
    return (len(groups) == g.chromatic_number(), sorted(v for c in groups for v in c) == sorted(g), all(g.subgraph(c).size() == _sage_const_0  for c in groups))

row("search-colours", lambda: [(g.order(), g.size(), g.chromatic_number(), classes(g)) for g in [residues(_sage_const_50 , _sage_const_101 , _sage_const_20 ), residues(_sage_const_40 , _sage_const_97 , _sage_const_30 )]])
# One graph at a time: a loop may stop at the first.
row("unlabelled-order", lambda: [g.edges(sort=True, labels=False) for g in graphs(_sage_const_4 )])
row("unlabelled-first", lambda: [next(graphs(n)).size() for n in [_sage_const_8 , _sage_const_9 , _sage_const_12 ]])
row("unlabelled-loop", lambda: sorted(next(g for g in graphs(_sage_const_8 ) if g.size() == _sage_const_3 ).degree()))
row("unlabelled-count", lambda: len(list(graphs(_sage_const_7 ))))

# Too many edges within one part of a graph, or a search in one part beside others.
def tied(g, h, *ties):
    u = g.disjoint_union(h)
    u.add_edges([((_sage_const_0 , a), (_sage_const_1 , b)) for a, b in ties])
    return u

def less(n):
    g = graphs.CompleteGraph(n)
    g.delete_edge(_sage_const_0 , _sage_const_1 )
    return g

row("parts-edges", lambda: [colouring(g) for g in [tied(K(_sage_const_9 ), K(_sage_const_2 )), tied(tied(K(_sage_const_9 ), K(_sage_const_9 )), K(_sage_const_2 )), tied(K(_sage_const_10 ), K(_sage_const_2 )), tied(P, graphs.CubeGraph(_sage_const_3 )), tied(graphs.CycleGraph(_sage_const_5 ), graphs.CycleGraph(_sage_const_6 ))]])
row("tied-edges", lambda: [colouring(g) for g in [tied(less(_sage_const_9 ), K(_sage_const_2 ), (_sage_const_0 , _sage_const_0 )), tied(less(_sage_const_9 ), less(_sage_const_9 ), (_sage_const_0 , _sage_const_0 ), (_sage_const_1 , _sage_const_1 )), tied(less(_sage_const_10 ), less(_sage_const_10 ), (_sage_const_0 , _sage_const_0 ), (_sage_const_1 , _sage_const_1 )), tied(less(_sage_const_8 ), less(_sage_const_8 ), (_sage_const_0 , _sage_const_0 ))]])