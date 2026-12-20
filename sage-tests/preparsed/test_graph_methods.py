# Generated from ../test_graph_methods.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_5 = Integer(5); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_12 = Integer(12); _sage_const_9 = Integer(9); _sage_const_7 = Integer(7); _sage_const_10 = Integer(10)# Sage 10.10. Compare orbits as sets and check non-unique certificates.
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