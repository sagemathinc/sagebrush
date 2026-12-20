# Sage 10.10. Compare orbits as sets and check non-unique certificates.
import sys
sys.tracebacklimit = int(0)

def row(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__, str(e))

P = graphs.PetersenGraph()
Q = graphs.CubeGraph(3)
B = graphs.CompleteBipartiteGraph(2, 3)
K = graphs.CompleteGraph(5)
C = graphs.CycleGraph(5)
T = graphs.PathGraph(5)
D = graphs.Grid2dGraph(2, 3)
L = graphs.ClawGraph()
F = T + Graph(1)
E = Graph()
S = Graph(1)
A = graphs.PathGraph(2)
sample = [E, S, A, F, L, T, C, B, D, Q, P, K]

row("hamiltonian", lambda: [g.is_hamiltonian() for g in sample])
row("connectivity", lambda: [g.vertex_connectivity() for g in sample])
row("threshold", lambda: [P.vertex_connectivity(k=k) for k in [1, 3, 4]])
row("invalid-k", lambda: C.vertex_connectivity(k=0))
row("complete-cut", lambda: K.vertex_connectivity(sets=True))

def separator():
    # Two cliques share a cut vertex. The minimum degree is three.
    g = Graph([(u, v) for i in [0, 3] for u in range(i, i+4) for v in range(u+1, i+4)])
    k, cut, sides = g.vertex_connectivity(sets=True)
    return k, cut, sorted(sorted(side) for side in sides)

row("separator", separator)

def action(g):
    group = g.automorphism_group()
    return group.order(), group.is_transitive(), sorted(sorted(part) for part in group.orbits())

row("actions", lambda: [action(g) for g in sample])
row("stabilizer", lambda: C.automorphism_group(partition=[[0], [1,2,3,4]], return_group=False, order=True, orbits=True))
row("orbit", lambda: (T.automorphism_group().orbit(4), T.automorphism_group().degree()))
row("twins", lambda: graphs.CompleteGraph(12).automorphism_group().order())

def labelled():
    g = graphs.CycleGraph(4)
    group = g.automorphism_group()
    g.set_edge_label(0, 1, 'red')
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
    return ok, len(cycle) % 2, all(P.has_edge(u, v) for u, v in zip(cycle, cycle[1:] + cycle[:1]))

row("odd-cycle", odd_cycle)
row("eulerian", lambda: [g.is_eulerian() for g in sample + [C + S, C + C]])
row("open-trail", lambda: [g.is_eulerian(path=True) for g in [C, F, L, D]])
row("forest", lambda: [g.is_forest() for g in sample])
row("forest-proof", lambda: (F.is_forest(certificate=True), len(C.is_forest(certificate=True, output='edge')[1])))
row("cycle", lambda: [g.is_cycle() for g in sample + [C+C]])
row("path", lambda: [g.is_path() for g in sample])
row("clique", lambda: [g.is_clique() for g in sample] + [T.is_clique([0, 1]), T.is_clique([0, 2])])
row("triangles", lambda: [g.is_triangle_free() for g in sample + [graphs.HouseGraph()]])
row("regular", lambda: [g.is_strongly_regular(parameters=True) for g in sample + [2 * graphs.CompleteGraph(3)]])
row("perfect", lambda: [g.has_perfect_matching() for g in sample])
row("clique-number", lambda: [g.clique_number() for g in sample + [graphs.HouseGraph()]])
row("cover", lambda: [g.vertex_cover(value_only=True) for g in sample])

def valid_cover(g):
    cover = g.vertex_cover()
    return len(cover), all(u in cover or v in cover for u, v in g.edges(labels=False, sort=False))

row("cover-proof", lambda: [valid_cover(g) for g in [P, B, T]])
row("diameter", lambda: [g.diameter() for g in sample[1:]])
row("radius", lambda: [g.radius() for g in sample[1:]])
row("center", lambda: [g.center() for g in [E, T, F, D, L]])
row("periphery", lambda: [g.periphery() for g in [E, T, F, D, L]])
row("eccentricity", lambda: (T.eccentricity(), T.eccentricity(2), T.eccentricity([4, 2, 1]), D.eccentricity((0,1))))
row("labels-distance", lambda: sorted(T.eccentricity(with_labels=True).items()))
row("lengths", lambda: sorted(F.shortest_path_lengths(2).items()))
row("missing", lambda: T.shortest_path_lengths(9))
row("mean-distance", lambda: [g.average_distance() for g in [T, C, D, F, K]])
row("Wiener", lambda: [g.wiener_index() for g in [S, T, C, D, P, F]])
row("empty-diameter", lambda: E.diameter())
row("empty-radius", lambda: E.radius())
row("empty-Wiener", lambda: E.wiener_index())
row("singleton-mean", lambda: S.average_distance())
W = Graph([(0,1,3), (1,2,2), (0,2,7)])
row("weights", lambda: (W.eccentricity(by_weight=True), W.average_distance(by_weight=True), W.diameter(by_weight=True)))
row("BFS", lambda: (T.diameter(algorithm='BFS'), sorted(T.shortest_path_lengths(2, algorithm='BFS').items())))
row("weighted-BFS", lambda: W.shortest_path_lengths(0, by_weight=True, algorithm='BFS'))
row("fixed-point", lambda: P.automorphism_group(partition=[[0], list(range(1,10))], return_group=False, order=True, orbits=True))
row("missing-label", lambda: Q.eccentricity("abc"))

def acts(g):
    group = g.automorphism_group()
    return (set(group.domain()) == set(g), len(list(group)),
            all(g.has_edge(p(u), p(v)) for p in group.gens() for u, v in g.edges(labels=False, sort=False)))

row("generators", lambda: [acts(g) for g in [P, D, B, Q]])
# Freeze the Sage 10.10 edges of graphs.RandomGNP(6, 0.5, seed=42).
R = Graph([(0,1), (1,5), (2,3), (2,4), (3,4)])
row("seeded-edges", lambda: (R.degree_sequence(), R.is_hamiltonian(), R.vertex_connectivity(), action(R)))

def spanning_cycles():
    cut = Graph([(0,1),(1,2),(2,0),(0,3),(3,4),(4,0)])
    return [g.is_hamiltonian() for g in [
        graphs.CompleteBipartiteGraph(9,10), graphs.CompleteBipartiteGraph(9,9),
        cut, C+C, graphs.Grid2dGraph(5,5), graphs.Grid2dGraph(4,5), graphs.CubeGraph(4)]]

row("spanning-cycles", spanning_cycles)
row("loop-trail", lambda: Graph([(0,0),(1,2)], loops=True).is_eulerian(path=True))
row("loop-components", lambda: Graph([(0,0),(1,1)], loops=True).is_eulerian())
row("empty-k", lambda: [g.vertex_connectivity(k=k) for g in [E,S] for k in [1,2]])
row("cut-pair", lambda: T.vertex_connectivity(value_only=False))
row("disconnected-cut", lambda: F.vertex_connectivity(sets=True))
row("matrix-triangle", lambda: [g.is_triangle_free(algorithm='matrix', certificate=True) for g in [K,T]])
row("empty-clique", lambda: (E.is_clique(loops=True), K.is_clique([], loops=True),
                             Graph(loops=True).is_clique(loops=True)))

def loop_checks():
    g = Graph([(0,1),(1,2)], loops=True)
    results = []
    for f in [g.clique_number, g.is_triangle_free, g.is_strongly_regular, g.vertex_cover,
              g.copy().clique_number, g.subgraph([0,1]).vertex_cover]:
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
row("incomplete-partition", lambda: T.automorphism_group(partition=[[0], [2,3,4]], return_group=False, order=True))
row("strong", lambda: [g.is_strongly_regular() for g in [K,T,C,P]])
row("cover-reductions", lambda: [P.vertex_cover(value_only=True, reduction_rules=b) for b in [False,True]])
row("matching-selector", lambda: [Q.has_perfect_matching(algorithm=a) for a in ['LP','LP_matching','Edmonds']])

def certificates():
    forest, vertices = C.is_forest(certificate=True)
    _, edges = C.is_forest(certificate=True, output='edge')
    free, triangle = K.is_triangle_free(certificate=True, algorithm='bitset')
    def cycle(g, vs):
        return len(set(vs)) == len(vs) and all(g.has_edge(u,v) for u,v in zip(vs,vs[1:]+vs[:1]))
    return (forest, len(vertices), cycle(C, vertices),
            set((frozenset([u,v]), l) for u,v,l in edges) ==
            set((frozenset([u,v]), l) for u,v,l in C.edges(sort=False)),
            free, len(triangle), cycle(K, triangle))

row("certificates", certificates)

def preserves():
    g = graphs.CycleGraph(6)
    g.set_edge_label(0,1,'blue')
    cells = [[0,1,2,5],[3,4]]
    labelled = g.automorphism_group(edge_labels=True)
    partitioned = g.automorphism_group(partition=cells)
    return (labelled.order(), partitioned.order(),
            all({p(v) for v in cell} == set(cell) for cell in cells for p in partitioned.gens()),
            all(g.edge_label(p(u),p(v)) == label for u,v,label in g.edges(sort=False) for p in labelled.gens()))

row("preserves", preserves)

row("singleton-ecc", lambda: (S.eccentricity(0), S.eccentricity([0]), S.eccentricity(by_weight=True),
                              S.eccentricity(0, with_labels=True)))
row("empty-ecc", lambda: (E.eccentricity(0), E.eccentricity([0], with_labels=True), T.eccentricity([])))
row("repeat-ecc", lambda: (T.eccentricity([0,0]), T.eccentricity([1,0,1]),
                           T.eccentricity([0,0], with_labels=True)))
row("repeat-all", lambda: S.eccentricity([0,0]))
row("dist-dict", lambda: T.eccentricity([1,0,1], dist_dict={1:{j:2*j for j in T}, 0:{0:0}}))
row("weighted-extrema", lambda: (W.radius(by_weight=True), W.center(by_weight=True), W.periphery(by_weight=True)))
M = Graph([(0,1,2),(1,2,0.25)])
row("mixed-ecc", lambda: M.eccentricity(by_weight=True))
row("mixed-lengths", lambda: M.shortest_path_lengths(0, by_weight=True))
row("mixed-dhv", lambda: (M.diameter(by_weight=True), M.eccentricity(algorithm='DHV', by_weight=True)))
row("mixed-integral", lambda: Graph([(0,1,2),(1,2,2.0)]).eccentricity(by_weight=True))
red = Graph([(0,1,'red')])
row("bad-weight", lambda: red.diameter(by_weight=True))
row("unchecked-weight", lambda: red.shortest_path_lengths(0, by_weight=True, check_weight=False))
row("bad-function", lambda: T.diameter(weight_function=lambda e: e[2]+1))
neg = Graph([(0,1,-1),(1,2,3)])
row("negative-cycle", lambda: neg.eccentricity(by_weight=True))
row("negative-sum", lambda: neg.wiener_index(by_weight=True))
fractions_graph = Graph([(0,1,1/2),(1,2,1/3)])
row("fractional-mean", lambda: (fractions_graph.wiener_index(by_weight=True),
                               fractions_graph.average_distance(by_weight=True)))
row("fractional-ecc", lambda: fractions_graph.eccentricity(by_weight=True))
row("integral-sum", lambda: Graph([(0,1,1/2),(1,2,2)]).average_distance(by_weight=True))
row("dhv", lambda: graphs.PathGraph(3).diameter(algorithm='DHV'))
row("partial-dhv", lambda: T.eccentricity(0, algorithm='DHV'))
row("custom-weight", lambda: (graphs.PathGraph(3).diameter(weight_function=lambda e:2),
                              W.radius(weight_function=lambda e:e[2]+1),
                              T.average_distance(weight_function=lambda e:1/2)))
row("custom-lengths", lambda: sorted(red.shortest_path_lengths(0, weight_function=lambda e:len(e[2])).items()))
row("custom-bfs", lambda: T.shortest_path_lengths(0, algorithm='BFS', weight_function=lambda e:2))

def exception_type(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__

row("real-first", lambda: exception_type(lambda: Graph([(0,1,0.25),(1,2,2)]).eccentricity(by_weight=True)))
row("float-first", lambda: Graph([(0,1,float(0.25)),(1,2,2)]).eccentricity(by_weight=True))
row("unit-first", lambda: Graph([(0,1),(1,2,1/2)]).eccentricity(by_weight=True))
row("negative-dijkstra", lambda: exception_type(lambda: neg.shortest_path_lengths(0, by_weight=True, algorithm='Dijkstra_Boost')))
row("negative-extrema", lambda: [exception_type(lambda: f(by_weight=True)) for f in [neg.diameter, neg.radius]])
