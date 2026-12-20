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

path3 = graphs.PathGraph(3)
numeric = path3.automorphism_group()
letters = Graph([('a','b'),('b','c')]).automorphism_group()
row("generator-images", lambda: (numeric.gens()[0].tuple(), letters.gen().domain(),
                                  sorted(letters.gen().dict().items())))
row("other-labels", lambda: (numeric.gens()[0] in letters, numeric.one() in letters,
                              letters.gen() in Graph([('b','c'),('b','a')]).automorphism_group()))
row("stabilizer-orders", lambda: (numeric.stabilizer(1).order(), numeric.stabilizer(0).order()))

def vertex_stabilizer():
    h = letters.stabilizer('b')
    return list(h.domain()), h.gen().tuple(), sorted(h.orbit('a')), h.stabilizer('c').order()

row("vertex-stabilizer", vertex_stabilizer)
row("unknown-point", lambda: letters.stabilizer('x'))

row("real-center", lambda: Graph([(0,1,RR(2))]).center(by_weight=True))
row("real-callback", lambda: path3.eccentricity(0, weight_function=lambda e:RR(1)))
mixed = Graph([('z','y'),('a','y',QQ(1)/2)])
row("first-edge", lambda: (mixed.center(by_weight=True), mixed.eccentricity(by_weight=True)))
row("numeric-order", lambda: Graph([(0,2),(0,1,1/2)]).eccentricity(by_weight=True))
row("bool-weight", lambda: Graph([(0,1,True),(1,2,True)]).center(by_weight=True))
row("bool-lengths", lambda: sorted(Graph([(0,1,False),(1,2,True)]).shortest_path_lengths(0, by_weight=True).items()))

def int_conversion():
    # CPython has separate int and Integer types. In a runtime with one
    # integer type the existing mixed-ecc refusal must still hold.
    g = Graph([(0,1,int(1)),(1,2,QQ(1)/2)])
    result = exception_type(lambda: g.eccentricity(by_weight=True))
    if type(int(1)) is type(1):
        return result == "TypeError"
    return result == [1,1,1]

row("int-conversion", int_conversion)

cached = Graph([(0,1,4),(1,2,5)])
distances = {0:{0:0,1:4,2:9}}
row("explicit-bfs", lambda: cached.eccentricity(0, algorithm='BFS', dist_dict=distances))
row("weighted-bfs", lambda: cached.eccentricity(0, algorithm='BFS', dist_dict=distances, by_weight=True))
row("explicit-dhv", lambda: cached.eccentricity(algorithm='DHV', dist_dict=distances))
row("repeat-disconnected", lambda: [Graph(2).eccentricity([0,1,1], algorithm=a) for a in [None,'BFS','DHV']])
row("repeat-labels", lambda: sorted(Graph(2).eccentricity([1,0,1], with_labels=True).items()))

loop_host = Graph([(0,1)], loops=True)
row("loop-match", lambda: exception_type(lambda: loop_host.subgraph_search(Graph(1)).clique_number()))
row("loop-relabel", lambda: exception_type(lambda: loop_host.relabel(inplace=False).clique_number()))
row("simple-tour", lambda: Graph([(0,1),(1,2),(2,0),(0,0)], loops=True).hamiltonian_cycle().clique_number())

def tour_permissions():
    # With just the loop removed this five-cycle has density 7/10,
    # then 8/10 after adding a third chord.
    g = Graph(graphs.CycleGraph(5), loops=True)
    g.add_edges([(0,0), (0,2), (0,3)])
    before = exception_type(lambda: g.hamiltonian_cycle().clique_number())
    g.add_edge(1,3)
    return before, g.hamiltonian_cycle().clique_number()

row("tour-permissions", tour_permissions)

row("ifub", lambda: [g.diameter(algorithm='iFUB') for g in [path3, S, F, L]])
row("weighted-ifub", lambda: W.diameter(algorithm='iFUB', by_weight=True))
row("floyd", lambda: path3.eccentricity(algorithm='Floyd-Warshall-Python'))
row("weighted-floyd", lambda: mixed.eccentricity(algorithm='Floyd-Warshall-Python', by_weight=True))
row("floyd-relax", lambda: W.eccentricity(algorithm='Floyd-Warshall-Python', by_weight=True))
row("partial-floyd", lambda: path3.eccentricity(0, algorithm='Floyd-Warshall-Python'))
row("cliques", lambda: path3.clique_number(cliques=[[0,1],[1,2]]))
row("unused-cliques", lambda: path3.clique_number(cliques=[[0]]))

# Loop permission and edge weights travel independently.
wg = Graph([(0,1,5)], loops=True, weighted=True)
plain = Graph([(0,1,7)], weighted=True)
row("union-flags", lambda: [(g.laplacian_matrix()[0,0], exception_type(g.clique_number))
                            for g in (wg + plain, plain.disjoint_union(wg), wg + T)])
row("singleton-flags", lambda: (wg.subgraph(1).vertices(), exception_type(wg.subgraph(1).clique_number)))
row("selected-flags", lambda: wg.subgraph(edges=[(1,0)], edge_property=lambda e: e[0] == 0).spanning_trees_count())

def weighted_tours():
    g = Graph([(0,1,2),(1,2,3),(2,0,4)], loops=True, weighted=True)
    h = g.hamiltonian_cycle()
    g.add_edge(0,0,5)
    k = g.hamiltonian_cycle()
    return h.spanning_trees_count(), exception_type(h.clique_number), k.spanning_trees_count(), k.clique_number()

row("weighted-tours", weighted_tours)

def tour_weights():
    g = Graph([(0,1,2),(1,2,2),(2,3,2),(3,4,2),(4,0,2),(0,2,2),(0,3,2)], weighted=True)
    before = g.hamiltonian_cycle().laplacian_matrix()[0,0]
    g.add_edge(1,3,2)
    return before, g.hamiltonian_cycle().laplacian_matrix()[0,0]

row("tour-weights", tour_weights)
row("generated-methods", lambda: sorted((g.size(), g.vertex_connectivity(), g.automorphism_group().order())
                                         for g in graphs(3)))
row("filtered-methods", lambda: [g.automorphism_group().order() for g in graphs(4, property=lambda g: g.size() == 0)])

# The same labelled vertices may be enumerated in a different order.
reordered = Graph([('b','c'),('b','a')]).automorphism_group()
row("label-product", lambda: (letters.gen() * reordered.gen()).is_one())
row("label-subgroup", lambda: sorted(letters.subgroup([letters.gen()]).orbit('a')))
row("label-stabilizers", lambda: [reordered.stabilizer(v).order() for v in ['a','b','c']])

def selector_calls(inplace):
    g = Graph([(0,1,3),(1,2,7),(2,3,5)], loops=True, weighted=True)
    calls = []
    h = g.subgraph(edges=[(1,0),(0,1,3),(2,1,8)], inplace=inplace,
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
                            Graph([((0,1),(0,3)),((0,3),(1,3))]).automorphism_group().gen().cycle_string()))

def labelled_actions():
    same_slots = Graph([('b','c'),('c','a')]).automorphism_group()
    return [(letters == h, letters.is_subgroup(h), letters.gen() in h, h.gen() in letters)
            for h in [same_slots, reordered, numeric]]

row("label-actions", labelled_actions)
row("missing-label-comparison", lambda: letters.gen() == numeric.gen())
row("generator-choice", lambda: graphs.CompleteGraph(3).automorphism_group().gen())

def mixed_distances(mid, end):
    g = Graph([(0,mid),(mid,end,1/2)])
    return (g.center(by_weight=True), g.shortest_path_lengths(0, by_weight=True)[end],
            g.eccentricity(by_weight=True))

row("mapped-edges", lambda: [mixed_distances(10,1), mixed_distances(16,4), mixed_distances(9,1)])

def sparse_neighbors():
    g = Graph(17)
    g.add_edges([(0,1),(0,16,1/2)])
    return g.shortest_path_lengths(0, by_weight=True)[16]

row("sparse-neighbors", sparse_neighbors)

def merged_vertices():
    g = Graph([(0,1)])
    result = exception_type(lambda: g.relabel({0:0,1:0}))
    return result, g.chromatic_number(), exception_type(lambda: g.relabel({0:1}, inplace=False))

row("merged-vertices", merged_vertices)

def renamed_path():
    g = graphs.PathGraph(3)
    g.relabel({0:2,1:0,2:1})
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
    weight = lambda e: (QQ(1)/3)
    return g.average_distance(weight_function=weight), g.wiener_index(weight_function=weight)

row("thirds", lambda: [thirds(n) for n in [8,9,10]])
row("nan-center", lambda: Graph([(0,1,float('nan')),(1,2,1.0)]).center(by_weight=True))
row("nan-detour", lambda: Graph([(0,1,float('nan')),(1,2,1.0),(2,0,3)]).wiener_index(by_weight=True))
row("overflow-path", lambda: Graph([(0,1,1e308),(1,2,1e308)]).average_distance(by_weight=True))
row("overflow-sum", lambda: Graph([(0,1,5e307),(1,2,5e307)]).average_distance(by_weight=True))
row("round-trip-loops", lambda: exception_type(lambda: loop_host.to_directed().to_undirected().clique_number()))
row("round-trip-weight", lambda: wg.to_directed().to_undirected().laplacian_matrix()[0,0])

def floyd_ecc(g):
    return g.eccentricity(by_weight=True, algorithm='Floyd-Warshall-Python')

row("floyd-loop", lambda: floyd_ecc(Graph([(0,1,1),(0,0,2)], loops=True)))
row("floyd-diagonal", lambda: floyd_ecc(Graph([(0,1,1),(0,0,3)], loops=True)))
row("floyd-bool", lambda: [floyd_ecc(Graph([(0,1,x),(1,2,False)])) for x in [False,True]])
row("weighted-repeat", lambda: [Graph(1).eccentricity([0,0], algorithm='DHV', by_weight=True,
                                                     with_labels=b) for b in [False,True]])
row("disconnected-ifub", lambda: Graph(2).average_distance(algorithm='iFUB'))

def disconnected_weight():
    g = Graph([(0,1,'bad')])
    g.add_vertex(2)
    return g.average_distance(by_weight=True, algorithm='iFUB')

row("disconnected-weight", disconnected_weight)

# Combining relabel, slot traversal and the graph action.
def relabel_slots():
    g = graphs.PathGraph(3)
    g.relabel({0:2, 1:0, 2:1})
    error = exception_type(lambda: g.relabel({2:1}))
    h = g.relabel({1:4}, inplace=False)
    return error, list(g.breadth_first_search(0)), list(h.breadth_first_search(0)), g.automorphism_group().gen()(2)

row("relabel-slots", relabel_slots)

def induced_calls(inplace, edges):
    g = Graph([(2,3), (0,3), (1,2)])
    seen = []
    g.subgraph(inplace=inplace, edges=edges, edge_property=lambda e: seen.append(e[:2]) or True)
    return seen

row("induced-calls", lambda: [induced_calls(b, edges) for b in [False, True]
                              for edges in [None, [(3,2), (3,0), (0,3)]]])

def graph_parents():
    group = Graph([('a','b'), ('b','c'), ('c','a')]).automorphism_group()
    h = group.stabilizer('b')
    return (h == letters, letters == h, (h.one() * group.one()).parent() is group,
            (group.one() * h.one()).parent() is group, letters.gen()('a'), letters.gen()('abc'))

row("graph-parents", graph_parents)
row("tuple-point", lambda: Graph([((0,1),(0,3)),((0,3),(1,3))]).automorphism_group().gen()((0,1)))

# Automorphism groups compare with an ordinary SymmetricGroup: membership,
# subgroup and hashing of equal permutations from different parents.
A = Graph([(1,2),(2,3)]).automorphism_group(); S = SymmetricGroup(3)
p = A.gen(); q = S('(1,3)')
print(A.gen() in S, A.is_subgroup(S), p == q, len({p, q}))
print((p*S.one()).tuple(), (S.one()*p).tuple(), {p: 1}.get(q))
B = Graph([('a','b')]).automorphism_group()
try:
    B.gen() * SymmetricGroup(2).gen()
    print("product")
except Exception as e:
    print(type(e).__name__)
