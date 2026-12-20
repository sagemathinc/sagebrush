# Generated from ../test_graph_methods.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_5 = Integer(5); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_12 = Integer(12); _sage_const_9 = Integer(9); _sage_const_7 = Integer(7); _sage_const_10 = Integer(10); _sage_const_6 = Integer(6); _sage_const_0p25 = RealNumber('0.25'); _sage_const_2p0 = RealNumber('2.0'); _sage_const_8 = Integer(8); _sage_const_16 = Integer(16); _sage_const_17 = Integer(17); _sage_const_1p0 = RealNumber('1.0'); _sage_const_1e308 = RealNumber('1e308'); _sage_const_5e307 = RealNumber('5e307')# Sage 10.10. Compare orbits as sets and check non-unique certificates.
import sys
sys.tracebacklimit = int(_sage_const_0 )

def row(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__, str(e))

P = graphs.PetersenGraph()
Q = graphs.CubeGraph(_sage_const_3 )
B = graphs.CompleteBipartiteGraph(_sage_const_2 , _sage_const_3 )
K = graphs.CompleteGraph(_sage_const_5 )
C = graphs.CycleGraph(_sage_const_5 )
T = graphs.PathGraph(_sage_const_5 )
D = graphs.Grid2dGraph(_sage_const_2 , _sage_const_3 )
L = graphs.ClawGraph()
F = T + Graph(_sage_const_1 )
E = Graph()
S = Graph(_sage_const_1 )
A = graphs.PathGraph(_sage_const_2 )
sample = [E, S, A, F, L, T, C, B, D, Q, P, K]

row("hamiltonian", lambda: [g.is_hamiltonian() for g in sample])
row("connectivity", lambda: [g.vertex_connectivity() for g in sample])
row("threshold", lambda: [P.vertex_connectivity(k=k) for k in [_sage_const_1 , _sage_const_3 , _sage_const_4 ]])
row("invalid-k", lambda: C.vertex_connectivity(k=_sage_const_0 ))
row("complete-cut", lambda: K.vertex_connectivity(sets=True))

def separator():
    # Two cliques share a cut vertex. The minimum degree is three.
    g = Graph([(u, v) for i in [_sage_const_0 , _sage_const_3 ] for u in range(i, i+_sage_const_4 ) for v in range(u+_sage_const_1 , i+_sage_const_4 )])
    k, cut, sides = g.vertex_connectivity(sets=True)
    return k, cut, sorted(sorted(side) for side in sides)

row("separator", separator)

def action(g):
    group = g.automorphism_group()
    return group.order(), group.is_transitive(), sorted(sorted(part) for part in group.orbits())

row("actions", lambda: [action(g) for g in sample])
row("stabilizer", lambda: C.automorphism_group(partition=[[_sage_const_0 ], [_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 ]], return_group=False, order=True, orbits=True))
row("orbit", lambda: (T.automorphism_group().orbit(_sage_const_4 ), T.automorphism_group().degree()))
row("twins", lambda: graphs.CompleteGraph(_sage_const_12 ).automorphism_group().order())

def labelled():
    g = graphs.CycleGraph(_sage_const_4 )
    group = g.automorphism_group()
    g.set_edge_label(_sage_const_0 , _sage_const_1 , 'red')
    h = g.automorphism_group(edge_labels=True)
    return group.order(), g.automorphism_group().order(), h.order(), sorted(sorted(part) for part in h.orbits())

row("labels", labelled)
row("degrees", lambda: [g.degree_sequence() for g in [E, F, B, D]])
row("histogram", lambda: [g.degree_histogram() for g in [E, F, B, D]])
row("mean-degree", lambda: [g.average_degree() for g in [S, T, D, K]])
row("empty-degree", lambda: E.average_degree())
row("bipartite", lambda: [g.is_bipartite() for g in sample])
row("parts", lambda: [tuple(sorted(s) for s in g.bipartite_sets()) for g in [E, F, B, D]])
row("no-parts", lambda: C.bipartite_sets())

def odd_cycle():
    ok, cycle = P.is_bipartite(certificate=True)
    return ok, len(cycle) % _sage_const_2 , all(P.has_edge(u, v) for u, v in zip(cycle, cycle[_sage_const_1 :] + cycle[:_sage_const_1 ]))

row("odd-cycle", odd_cycle)
row("eulerian", lambda: [g.is_eulerian() for g in sample + [C + S, C + C]])
row("open-trail", lambda: [g.is_eulerian(path=True) for g in [C, F, L, D]])
row("forest", lambda: [g.is_forest() for g in sample])
row("forest-proof", lambda: (F.is_forest(certificate=True), len(C.is_forest(certificate=True, output='edge')[_sage_const_1 ])))
row("cycle", lambda: [g.is_cycle() for g in sample + [C+C]])
row("path", lambda: [g.is_path() for g in sample])
row("clique", lambda: [g.is_clique() for g in sample] + [T.is_clique([_sage_const_0 , _sage_const_1 ]), T.is_clique([_sage_const_0 , _sage_const_2 ])])
row("triangles", lambda: [g.is_triangle_free() for g in sample + [graphs.HouseGraph()]])
row("regular", lambda: [g.is_strongly_regular(parameters=True) for g in sample + [_sage_const_2  * graphs.CompleteGraph(_sage_const_3 )]])
row("perfect", lambda: [g.has_perfect_matching() for g in sample])
row("clique-number", lambda: [g.clique_number() for g in sample + [graphs.HouseGraph()]])
row("cover", lambda: [g.vertex_cover(value_only=True) for g in sample])

def valid_cover(g):
    cover = g.vertex_cover()
    return len(cover), all(u in cover or v in cover for u, v in g.edges(labels=False, sort=False))

row("cover-proof", lambda: [valid_cover(g) for g in [P, B, T]])
row("diameter", lambda: [g.diameter() for g in sample[_sage_const_1 :]])
row("radius", lambda: [g.radius() for g in sample[_sage_const_1 :]])
row("center", lambda: [g.center() for g in [E, T, F, D, L]])
row("periphery", lambda: [g.periphery() for g in [E, T, F, D, L]])
row("eccentricity", lambda: (T.eccentricity(), T.eccentricity(_sage_const_2 ), T.eccentricity([_sage_const_4 , _sage_const_2 , _sage_const_1 ]), D.eccentricity((_sage_const_0 ,_sage_const_1 ))))
row("labels-distance", lambda: sorted(T.eccentricity(with_labels=True).items()))
row("lengths", lambda: sorted(F.shortest_path_lengths(_sage_const_2 ).items()))
row("missing", lambda: T.shortest_path_lengths(_sage_const_9 ))
row("mean-distance", lambda: [g.average_distance() for g in [T, C, D, F, K]])
row("Wiener", lambda: [g.wiener_index() for g in [S, T, C, D, P, F]])
row("empty-diameter", lambda: E.diameter())
row("empty-radius", lambda: E.radius())
row("empty-Wiener", lambda: E.wiener_index())
row("singleton-mean", lambda: S.average_distance())
W = Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_3 ), (_sage_const_1 ,_sage_const_2 ,_sage_const_2 ), (_sage_const_0 ,_sage_const_2 ,_sage_const_7 )])
row("weights", lambda: (W.eccentricity(by_weight=True), W.average_distance(by_weight=True), W.diameter(by_weight=True)))
row("BFS", lambda: (T.diameter(algorithm='BFS'), sorted(T.shortest_path_lengths(_sage_const_2 , algorithm='BFS').items())))
row("weighted-BFS", lambda: W.shortest_path_lengths(_sage_const_0 , by_weight=True, algorithm='BFS'))
row("fixed-point", lambda: P.automorphism_group(partition=[[_sage_const_0 ], list(range(_sage_const_1 ,_sage_const_10 ))], return_group=False, order=True, orbits=True))
row("missing-label", lambda: Q.eccentricity("abc"))

def acts(g):
    group = g.automorphism_group()
    return (set(group.domain()) == set(g), len(list(group)),
            all(g.has_edge(p(u), p(v)) for p in group.gens() for u, v in g.edges(labels=False, sort=False)))

row("generators", lambda: [acts(g) for g in [P, D, B, Q]])
# Freeze the Sage 10.10 edges of graphs.RandomGNP(6, 0.5, seed=42).
R = Graph([(_sage_const_0 ,_sage_const_1 ), (_sage_const_1 ,_sage_const_5 ), (_sage_const_2 ,_sage_const_3 ), (_sage_const_2 ,_sage_const_4 ), (_sage_const_3 ,_sage_const_4 )])
row("seeded-edges", lambda: (R.degree_sequence(), R.is_hamiltonian(), R.vertex_connectivity(), action(R)))

def spanning_cycles():
    cut = Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_0 ),(_sage_const_0 ,_sage_const_3 ),(_sage_const_3 ,_sage_const_4 ),(_sage_const_4 ,_sage_const_0 )])
    return [g.is_hamiltonian() for g in [
        graphs.CompleteBipartiteGraph(_sage_const_9 ,_sage_const_10 ), graphs.CompleteBipartiteGraph(_sage_const_9 ,_sage_const_9 ),
        cut, C+C, graphs.Grid2dGraph(_sage_const_5 ,_sage_const_5 ), graphs.Grid2dGraph(_sage_const_4 ,_sage_const_5 ), graphs.CubeGraph(_sage_const_4 )]]

row("spanning-cycles", spanning_cycles)
row("loop-trail", lambda: Graph([(_sage_const_0 ,_sage_const_0 ),(_sage_const_1 ,_sage_const_2 )], loops=True).is_eulerian(path=True))
row("loop-components", lambda: Graph([(_sage_const_0 ,_sage_const_0 ),(_sage_const_1 ,_sage_const_1 )], loops=True).is_eulerian())
row("empty-k", lambda: [g.vertex_connectivity(k=k) for g in [E,S] for k in [_sage_const_1 ,_sage_const_2 ]])
row("cut-pair", lambda: T.vertex_connectivity(value_only=False))
row("disconnected-cut", lambda: F.vertex_connectivity(sets=True))
row("matrix-triangle", lambda: [g.is_triangle_free(algorithm='matrix', certificate=True) for g in [K,T]])
row("empty-clique", lambda: (E.is_clique(loops=True), K.is_clique([], loops=True),
                             Graph(loops=True).is_clique(loops=True)))

def loop_checks():
    g = Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )], loops=True)
    results = []
    for f in [g.clique_number, g.is_triangle_free, g.is_strongly_regular, g.vertex_cover,
              g.copy().clique_number, g.subgraph([_sage_const_0 ,_sage_const_1 ]).vertex_cover]:
        try:
            results.append(f())
        except ValueError:
            results.append("ValueError")
    return results

row("loop-permission", loop_checks)

def unavailable(f):
    # A missing optional backend may have a backend-specific exception.
    try:
        return f()
    except Exception as e:
        if type(e).__name__ in ("NotImplementedError", "AttributeError", "FeatureNotPresentError"):
            return "unavailable"
        raise

row("clique-selector", lambda: [unavailable(lambda: T.clique_number(algorithm=a))
                                for a in ['networkx','mcqd','unknown','MILP']])
row("group-selector", lambda: unavailable(lambda: T.automorphism_group(algorithm='bliss')))

def solver_refused():
    try:
        return C.is_hamiltonian(solver="unknown")
    except (ValueError, NotImplementedError):
        return "refused"

row("solver-selector", solver_refused)
row("order-only", lambda: T.automorphism_group(algorithm='sage', return_group=False, order=True))
row("orbits-only", lambda: sorted(sorted(p) for p in T.automorphism_group(return_group=False, orbits=True)))
row("incomplete-partition", lambda: T.automorphism_group(partition=[[_sage_const_0 ], [_sage_const_2 ,_sage_const_3 ,_sage_const_4 ]], return_group=False, order=True))
row("strong", lambda: [g.is_strongly_regular() for g in [K,T,C,P]])
row("cover-reductions", lambda: [P.vertex_cover(value_only=True, reduction_rules=b) for b in [False,True]])
row("matching-selector", lambda: [Q.has_perfect_matching(algorithm=a) for a in ['LP','LP_matching','Edmonds']])

def certificates():
    forest, vertices = C.is_forest(certificate=True)
    _, edges = C.is_forest(certificate=True, output='edge')
    free, triangle = K.is_triangle_free(certificate=True, algorithm='bitset')
    def cycle(g, vs):
        return len(set(vs)) == len(vs) and all(g.has_edge(u,v) for u,v in zip(vs,vs[_sage_const_1 :]+vs[:_sage_const_1 ]))
    return (forest, len(vertices), cycle(C, vertices),
            set((frozenset([u,v]), l) for u,v,l in edges) ==
            set((frozenset([u,v]), l) for u,v,l in C.edges(sort=False)),
            free, len(triangle), cycle(K, triangle))

row("certificates", certificates)

def preserves():
    g = graphs.CycleGraph(_sage_const_6 )
    g.set_edge_label(_sage_const_0 ,_sage_const_1 ,'blue')
    cells = [[_sage_const_0 ,_sage_const_1 ,_sage_const_2 ,_sage_const_5 ],[_sage_const_3 ,_sage_const_4 ]]
    labelled = g.automorphism_group(edge_labels=True)
    partitioned = g.automorphism_group(partition=cells)
    return (labelled.order(), partitioned.order(),
            all({p(v) for v in cell} == set(cell) for cell in cells for p in partitioned.gens()),
            all(g.edge_label(p(u),p(v)) == label for u,v,label in g.edges(sort=False) for p in labelled.gens()))

row("preserves", preserves)

row("singleton-ecc", lambda: (S.eccentricity(_sage_const_0 ), S.eccentricity([_sage_const_0 ]), S.eccentricity(by_weight=True),
                              S.eccentricity(_sage_const_0 , with_labels=True)))
row("empty-ecc", lambda: (E.eccentricity(_sage_const_0 ), E.eccentricity([_sage_const_0 ], with_labels=True), T.eccentricity([])))
row("repeat-ecc", lambda: (T.eccentricity([_sage_const_0 ,_sage_const_0 ]), T.eccentricity([_sage_const_1 ,_sage_const_0 ,_sage_const_1 ]),
                           T.eccentricity([_sage_const_0 ,_sage_const_0 ], with_labels=True)))
row("repeat-all", lambda: S.eccentricity([_sage_const_0 ,_sage_const_0 ]))
row("dist-dict", lambda: T.eccentricity([_sage_const_1 ,_sage_const_0 ,_sage_const_1 ], dist_dict={_sage_const_1 :{j:_sage_const_2 *j for j in T}, _sage_const_0 :{_sage_const_0 :_sage_const_0 }}))
row("weighted-extrema", lambda: (W.radius(by_weight=True), W.center(by_weight=True), W.periphery(by_weight=True)))
M = Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_0p25 )])
row("mixed-ecc", lambda: M.eccentricity(by_weight=True))
row("mixed-lengths", lambda: M.shortest_path_lengths(_sage_const_0 , by_weight=True))
row("mixed-dhv", lambda: (M.diameter(by_weight=True), M.eccentricity(algorithm='DHV', by_weight=True)))
row("mixed-integral", lambda: Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_2p0 )]).eccentricity(by_weight=True))
red = Graph([(_sage_const_0 ,_sage_const_1 ,'red')])
row("bad-weight", lambda: red.diameter(by_weight=True))
row("unchecked-weight", lambda: red.shortest_path_lengths(_sage_const_0 , by_weight=True, check_weight=False))
row("bad-function", lambda: T.diameter(weight_function=lambda e: e[_sage_const_2 ]+_sage_const_1 ))
neg = Graph([(_sage_const_0 ,_sage_const_1 ,-_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_3 )])
row("negative-cycle", lambda: neg.eccentricity(by_weight=True))
row("negative-sum", lambda: neg.wiener_index(by_weight=True))
fractions_graph = Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 /_sage_const_2 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_1 /_sage_const_3 )])
row("fractional-mean", lambda: (fractions_graph.wiener_index(by_weight=True),
                               fractions_graph.average_distance(by_weight=True)))
row("fractional-ecc", lambda: fractions_graph.eccentricity(by_weight=True))
row("integral-sum", lambda: Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 /_sage_const_2 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_2 )]).average_distance(by_weight=True))
row("dhv", lambda: graphs.PathGraph(_sage_const_3 ).diameter(algorithm='DHV'))
row("partial-dhv", lambda: T.eccentricity(_sage_const_0 , algorithm='DHV'))
row("custom-weight", lambda: (graphs.PathGraph(_sage_const_3 ).diameter(weight_function=lambda e:_sage_const_2 ),
                              W.radius(weight_function=lambda e:e[_sage_const_2 ]+_sage_const_1 ),
                              T.average_distance(weight_function=lambda e:_sage_const_1 /_sage_const_2 )))
row("custom-lengths", lambda: sorted(red.shortest_path_lengths(_sage_const_0 , weight_function=lambda e:len(e[_sage_const_2 ])).items()))
row("custom-bfs", lambda: T.shortest_path_lengths(_sage_const_0 , algorithm='BFS', weight_function=lambda e:_sage_const_2 ))

def exception_type(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__

row("real-first", lambda: exception_type(lambda: Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_0p25 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_2 )]).eccentricity(by_weight=True)))
row("float-first", lambda: Graph([(_sage_const_0 ,_sage_const_1 ,float(_sage_const_0p25 )),(_sage_const_1 ,_sage_const_2 ,_sage_const_2 )]).eccentricity(by_weight=True))
row("unit-first", lambda: Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_1 /_sage_const_2 )]).eccentricity(by_weight=True))
row("negative-dijkstra", lambda: exception_type(lambda: neg.shortest_path_lengths(_sage_const_0 , by_weight=True, algorithm='Dijkstra_Boost')))
row("negative-extrema", lambda: [exception_type(lambda: f(by_weight=True)) for f in [neg.diameter, neg.radius]])

path3 = graphs.PathGraph(_sage_const_3 )
numeric = path3.automorphism_group()
letters = Graph([('a','b'),('b','c')]).automorphism_group()
row("generator-images", lambda: (numeric.gens()[_sage_const_0 ].tuple(), letters.gen().domain(),
                                  sorted(letters.gen().dict().items())))
row("other-labels", lambda: (numeric.gens()[_sage_const_0 ] in letters, numeric.one() in letters,
                              letters.gen() in Graph([('b','c'),('b','a')]).automorphism_group()))
row("stabilizer-orders", lambda: (numeric.stabilizer(_sage_const_1 ).order(), numeric.stabilizer(_sage_const_0 ).order()))

def vertex_stabilizer():
    h = letters.stabilizer('b')
    return list(h.domain()), h.gen().tuple(), sorted(h.orbit('a')), h.stabilizer('c').order()

row("vertex-stabilizer", vertex_stabilizer)
row("unknown-point", lambda: letters.stabilizer('x'))

row("real-center", lambda: Graph([(_sage_const_0 ,_sage_const_1 ,RR(_sage_const_2 ))]).center(by_weight=True))
row("real-callback", lambda: path3.eccentricity(_sage_const_0 , weight_function=lambda e:RR(_sage_const_1 )))
mixed = Graph([('z','y'),('a','y',QQ(_sage_const_1 )/_sage_const_2 )])
row("first-edge", lambda: (mixed.center(by_weight=True), mixed.eccentricity(by_weight=True)))
row("numeric-order", lambda: Graph([(_sage_const_0 ,_sage_const_2 ),(_sage_const_0 ,_sage_const_1 ,_sage_const_1 /_sage_const_2 )]).eccentricity(by_weight=True))
row("bool-weight", lambda: Graph([(_sage_const_0 ,_sage_const_1 ,True),(_sage_const_1 ,_sage_const_2 ,True)]).center(by_weight=True))
row("bool-lengths", lambda: sorted(Graph([(_sage_const_0 ,_sage_const_1 ,False),(_sage_const_1 ,_sage_const_2 ,True)]).shortest_path_lengths(_sage_const_0 , by_weight=True).items()))

def int_conversion():
    # CPython has separate int and Integer types. In a runtime with one
    # integer type the existing mixed-ecc refusal must still hold.
    g = Graph([(_sage_const_0 ,_sage_const_1 ,int(_sage_const_1 )),(_sage_const_1 ,_sage_const_2 ,QQ(_sage_const_1 )/_sage_const_2 )])
    result = exception_type(lambda: g.eccentricity(by_weight=True))
    if type(int(_sage_const_1 )) is type(_sage_const_1 ):
        return result == "TypeError"
    return result == [_sage_const_1 ,_sage_const_1 ,_sage_const_1 ]

row("int-conversion", int_conversion)

cached = Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_4 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_5 )])
distances = {_sage_const_0 :{_sage_const_0 :_sage_const_0 ,_sage_const_1 :_sage_const_4 ,_sage_const_2 :_sage_const_9 }}
row("explicit-bfs", lambda: cached.eccentricity(_sage_const_0 , algorithm='BFS', dist_dict=distances))
row("weighted-bfs", lambda: cached.eccentricity(_sage_const_0 , algorithm='BFS', dist_dict=distances, by_weight=True))
row("explicit-dhv", lambda: cached.eccentricity(algorithm='DHV', dist_dict=distances))
row("repeat-disconnected", lambda: [Graph(_sage_const_2 ).eccentricity([_sage_const_0 ,_sage_const_1 ,_sage_const_1 ], algorithm=a) for a in [None,'BFS','DHV']])
row("repeat-labels", lambda: sorted(Graph(_sage_const_2 ).eccentricity([_sage_const_1 ,_sage_const_0 ,_sage_const_1 ], with_labels=True).items()))

loop_host = Graph([(_sage_const_0 ,_sage_const_1 )], loops=True)
row("loop-match", lambda: exception_type(lambda: loop_host.subgraph_search(Graph(_sage_const_1 )).clique_number()))
row("loop-relabel", lambda: exception_type(lambda: loop_host.relabel(inplace=False).clique_number()))
row("simple-tour", lambda: Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_0 ),(_sage_const_0 ,_sage_const_0 )], loops=True).hamiltonian_cycle().clique_number())

def tour_permissions():
    # With just the loop removed this five-cycle has density 7/10,
    # then 8/10 after adding a third chord.
    g = Graph(graphs.CycleGraph(_sage_const_5 ), loops=True)
    g.add_edges([(_sage_const_0 ,_sage_const_0 ), (_sage_const_0 ,_sage_const_2 ), (_sage_const_0 ,_sage_const_3 )])
    before = exception_type(lambda: g.hamiltonian_cycle().clique_number())
    g.add_edge(_sage_const_1 ,_sage_const_3 )
    return before, g.hamiltonian_cycle().clique_number()

row("tour-permissions", tour_permissions)

row("ifub", lambda: [g.diameter(algorithm='iFUB') for g in [path3, S, F, L]])
row("weighted-ifub", lambda: W.diameter(algorithm='iFUB', by_weight=True))
row("floyd", lambda: path3.eccentricity(algorithm='Floyd-Warshall-Python'))
row("weighted-floyd", lambda: mixed.eccentricity(algorithm='Floyd-Warshall-Python', by_weight=True))
row("floyd-relax", lambda: W.eccentricity(algorithm='Floyd-Warshall-Python', by_weight=True))
row("partial-floyd", lambda: path3.eccentricity(_sage_const_0 , algorithm='Floyd-Warshall-Python'))
row("cliques", lambda: path3.clique_number(cliques=[[_sage_const_0 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_2 ]]))
row("unused-cliques", lambda: path3.clique_number(cliques=[[_sage_const_0 ]]))

# Loop permission and edge weights travel independently.
wg = Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_5 )], loops=True, weighted=True)
plain = Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_7 )], weighted=True)
row("union-flags", lambda: [(g.laplacian_matrix()[_sage_const_0 ,_sage_const_0 ], exception_type(g.clique_number))
                            for g in (wg + plain, plain.disjoint_union(wg), wg + T)])
row("singleton-flags", lambda: (wg.subgraph(_sage_const_1 ).vertices(), exception_type(wg.subgraph(_sage_const_1 ).clique_number)))
row("selected-flags", lambda: wg.subgraph(edges=[(_sage_const_1 ,_sage_const_0 )], edge_property=lambda e: e[_sage_const_0 ] == _sage_const_0 ).spanning_trees_count())

def weighted_tours():
    g = Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_3 ),(_sage_const_2 ,_sage_const_0 ,_sage_const_4 )], loops=True, weighted=True)
    h = g.hamiltonian_cycle()
    g.add_edge(_sage_const_0 ,_sage_const_0 ,_sage_const_5 )
    k = g.hamiltonian_cycle()
    return h.spanning_trees_count(), exception_type(h.clique_number), k.spanning_trees_count(), k.clique_number()

row("weighted-tours", weighted_tours)

def tour_weights():
    g = Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_3 ,_sage_const_2 ),(_sage_const_3 ,_sage_const_4 ,_sage_const_2 ),(_sage_const_4 ,_sage_const_0 ,_sage_const_2 ),(_sage_const_0 ,_sage_const_2 ,_sage_const_2 ),(_sage_const_0 ,_sage_const_3 ,_sage_const_2 )], weighted=True)
    before = g.hamiltonian_cycle().laplacian_matrix()[_sage_const_0 ,_sage_const_0 ]
    g.add_edge(_sage_const_1 ,_sage_const_3 ,_sage_const_2 )
    return before, g.hamiltonian_cycle().laplacian_matrix()[_sage_const_0 ,_sage_const_0 ]

row("tour-weights", tour_weights)
row("generated-methods", lambda: sorted((g.size(), g.vertex_connectivity(), g.automorphism_group().order())
                                         for g in graphs(_sage_const_3 )))
row("filtered-methods", lambda: [g.automorphism_group().order() for g in graphs(_sage_const_4 , property=lambda g: g.size() == _sage_const_0 )])

# The same labelled vertices may be enumerated in a different order.
reordered = Graph([('b','c'),('b','a')]).automorphism_group()
row("label-product", lambda: (letters.gen() * reordered.gen()).is_one())
row("label-subgroup", lambda: sorted(letters.subgroup([letters.gen()]).orbit('a')))
row("label-stabilizers", lambda: [reordered.stabilizer(v).order() for v in ['a','b','c']])

def selector_calls(inplace):
    g = Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_3 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_7 ),(_sage_const_2 ,_sage_const_3 ,_sage_const_5 )], loops=True, weighted=True)
    calls = []
    h = g.subgraph(edges=[(_sage_const_1 ,_sage_const_0 ),(_sage_const_0 ,_sage_const_1 ,_sage_const_3 ),(_sage_const_2 ,_sage_const_1 ,_sage_const_8 )], inplace=inplace,
                   edge_property=lambda e: calls.append(e) or True)
    return calls, (g if inplace else h).edges(sort=True)

row("selector-calls", lambda: [selector_calls(b) for b in [False,True]])

def labelled_product():
    other = Graph([('b','c'),('c','a')]).automorphism_group()
    x, y = letters.gen(), other.gen()
    p = x * y
    return p.tuple(), p.parent().order(), exception_type(lambda: (y * x) * p)

row("product-parent", labelled_product)
row("point-labels", lambda: (letters.gen().cycle_string(),
                            Graph([((_sage_const_0 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_3 )),((_sage_const_0 ,_sage_const_3 ),(_sage_const_1 ,_sage_const_3 ))]).automorphism_group().gen().cycle_string()))

def labelled_actions():
    same_slots = Graph([('b','c'),('c','a')]).automorphism_group()
    return [(letters == h, letters.is_subgroup(h), letters.gen() in h, h.gen() in letters)
            for h in [same_slots, reordered, numeric]]

row("label-actions", labelled_actions)
row("missing-label-comparison", lambda: letters.gen() == numeric.gen())
row("generator-choice", lambda: graphs.CompleteGraph(_sage_const_3 ).automorphism_group().gen())

def mixed_distances(mid, end):
    g = Graph([(_sage_const_0 ,mid),(mid,end,_sage_const_1 /_sage_const_2 )])
    return (g.center(by_weight=True), g.shortest_path_lengths(_sage_const_0 , by_weight=True)[end],
            g.eccentricity(by_weight=True))

row("mapped-edges", lambda: [mixed_distances(_sage_const_10 ,_sage_const_1 ), mixed_distances(_sage_const_16 ,_sage_const_4 ), mixed_distances(_sage_const_9 ,_sage_const_1 )])

def sparse_neighbors():
    g = Graph(_sage_const_17 )
    g.add_edges([(_sage_const_0 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_16 ,_sage_const_1 /_sage_const_2 )])
    return g.shortest_path_lengths(_sage_const_0 , by_weight=True)[_sage_const_16 ]

row("sparse-neighbors", sparse_neighbors)

def merged_vertices():
    g = Graph([(_sage_const_0 ,_sage_const_1 )])
    result = exception_type(lambda: g.relabel({_sage_const_0 :_sage_const_0 ,_sage_const_1 :_sage_const_0 }))
    return result, g.chromatic_number(), exception_type(lambda: g.relabel({_sage_const_0 :_sage_const_1 }, inplace=False))

row("merged-vertices", merged_vertices)

def renamed_path():
    g = graphs.PathGraph(_sage_const_3 )
    g.relabel({_sage_const_0 :_sage_const_2 ,_sage_const_1 :_sage_const_0 ,_sage_const_2 :_sage_const_1 })
    return list(g), g.automorphism_group().gen().tuple()

row("renamed-path", renamed_path)
row("cross-membership", lambda: Graph([('a','c'),('c','b')]).automorphism_group().gen() in
    Graph([('a','b'),('b','c')]).automorphism_group())

def nan_vertex():
    g = Graph()
    g.add_vertex(float('nan'))
    return g.is_clique(), g.automorphism_group().order()

row("nan-vertex", nan_vertex)

def thirds(n):
    g = graphs.PathGraph(n)
    weight = lambda e: (QQ(_sage_const_1 )/_sage_const_3 )
    return g.average_distance(weight_function=weight), g.wiener_index(weight_function=weight)

row("thirds", lambda: [thirds(n) for n in [_sage_const_8 ,_sage_const_9 ,_sage_const_10 ]])
row("nan-center", lambda: Graph([(_sage_const_0 ,_sage_const_1 ,float('nan')),(_sage_const_1 ,_sage_const_2 ,_sage_const_1p0 )]).center(by_weight=True))
row("nan-detour", lambda: Graph([(_sage_const_0 ,_sage_const_1 ,float('nan')),(_sage_const_1 ,_sage_const_2 ,_sage_const_1p0 ),(_sage_const_2 ,_sage_const_0 ,_sage_const_3 )]).wiener_index(by_weight=True))
row("overflow-path", lambda: Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1e308 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_1e308 )]).average_distance(by_weight=True))
row("overflow-sum", lambda: Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_5e307 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_5e307 )]).average_distance(by_weight=True))
row("round-trip-loops", lambda: exception_type(lambda: loop_host.to_directed().to_undirected().clique_number()))
row("round-trip-weight", lambda: wg.to_directed().to_undirected().laplacian_matrix()[_sage_const_0 ,_sage_const_0 ])

def floyd_ecc(g):
    return g.eccentricity(by_weight=True, algorithm='Floyd-Warshall-Python')

row("floyd-loop", lambda: floyd_ecc(Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_0 ,_sage_const_2 )], loops=True)))
row("floyd-diagonal", lambda: floyd_ecc(Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_0 ,_sage_const_3 )], loops=True)))
row("floyd-bool", lambda: [floyd_ecc(Graph([(_sage_const_0 ,_sage_const_1 ,x),(_sage_const_1 ,_sage_const_2 ,False)])) for x in [False,True]])
row("weighted-repeat", lambda: [Graph(_sage_const_1 ).eccentricity([_sage_const_0 ,_sage_const_0 ], algorithm='DHV', by_weight=True,
                                                     with_labels=b) for b in [False,True]])
row("disconnected-ifub", lambda: Graph(_sage_const_2 ).average_distance(algorithm='iFUB'))

def disconnected_weight():
    g = Graph([(_sage_const_0 ,_sage_const_1 ,'bad')])
    g.add_vertex(_sage_const_2 )
    return g.average_distance(by_weight=True, algorithm='iFUB')

row("disconnected-weight", disconnected_weight)

# Combining relabel, slot traversal and the graph action.
def relabel_slots():
    g = graphs.PathGraph(_sage_const_3 )
    g.relabel({_sage_const_0 :_sage_const_2 , _sage_const_1 :_sage_const_0 , _sage_const_2 :_sage_const_1 })
    error = exception_type(lambda: g.relabel({_sage_const_2 :_sage_const_1 }))
    h = g.relabel({_sage_const_1 :_sage_const_4 }, inplace=False)
    return error, list(g.breadth_first_search(_sage_const_0 )), list(h.breadth_first_search(_sage_const_0 )), g.automorphism_group().gen()(_sage_const_2 )

row("relabel-slots", relabel_slots)

def induced_calls(inplace, edges):
    g = Graph([(_sage_const_2 ,_sage_const_3 ), (_sage_const_0 ,_sage_const_3 ), (_sage_const_1 ,_sage_const_2 )])
    seen = []
    g.subgraph(inplace=inplace, edges=edges, edge_property=lambda e: seen.append(e[:_sage_const_2 ]) or True)
    return seen

row("induced-calls", lambda: [induced_calls(b, edges) for b in [False, True]
                              for edges in [None, [(_sage_const_3 ,_sage_const_2 ), (_sage_const_3 ,_sage_const_0 ), (_sage_const_0 ,_sage_const_3 )]]])

def graph_parents():
    group = Graph([('a','b'), ('b','c'), ('c','a')]).automorphism_group()
    h = group.stabilizer('b')
    return (h == letters, letters == h, (h.one() * group.one()).parent() is group,
            (group.one() * h.one()).parent() is group, letters.gen()('a'), letters.gen()('abc'))

row("graph-parents", graph_parents)
row("tuple-point", lambda: Graph([((_sage_const_0 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_3 )),((_sage_const_0 ,_sage_const_3 ),(_sage_const_1 ,_sage_const_3 ))]).automorphism_group().gen()((_sage_const_0 ,_sage_const_1 )))

# Automorphism groups compare with an ordinary SymmetricGroup: membership,
# subgroup and hashing of equal permutations from different parents.
A = Graph([(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_3 )]).automorphism_group(); S = SymmetricGroup(_sage_const_3 )
p = A.gen(); q = S('(1,3)')
print(A.gen() in S, A.is_subgroup(S), p == q, len({p, q}))
print((p*S.one()).tuple(), (S.one()*p).tuple(), {p: _sage_const_1 }.get(q))
B = Graph([('a','b')]).automorphism_group()
try:
    B.gen() * SymmetricGroup(_sage_const_2 ).gen()
    print("product")
except Exception as e:
    print(type(e).__name__)