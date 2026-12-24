# Graph regressions pinned to Sage 10.10.
def error_type(call):
    try:
        call()
    except Exception as exc:
        return type(exc).__name__

weights = [2, 0, -3, QQ(1)/2, 2^80, float(2.5)]
print("weighted trees", [Graph([(0, 1, w)], weighted=True).spanning_trees_count() for w in weights])
print("unweighted labels", Graph([(0, 1, 0)]).spanning_trees_count())
print("weighted triangle", Graph([(0, 'a', QQ(1)/2), (0, 1, 2), ('a', 1, -3)],
                                 weighted=True).spanning_trees_count())
print("weighted loop", Graph([(0, 0, 50), (0, 1, 2)], loops=True, weighted=True).spanning_trees_count())
print("weighted parents", [parent(Graph([(0, 1, w)], weighted=True).spanning_trees_count()) == parent(w)
                           for w in (QQ(2), RR(2.5), RDF(2.5), GF(5)(2), SR.var('z'))])
print("missing weight", error_type(lambda: Graph([(0, 1)], weighted=True).spanning_trees_count()))

def orientation(G, **options):
    D = G.minimum_outdegree_orientation(**options)
    arcs = D.edges(sort=False)
    weight = options.get('weight_function', lambda e: 1 if e[2] is None else e[2])
    maximum = max(sum(weight(e) for e in arcs if e[0] == v) for v in D)
    edges = sorted((min(u, v), max(u, v), label) for u, v, label in arcs)
    return maximum, set(D) == set(G), edges == list(G.edges(sort=True))

edges = [(0, 1, 1), (0, 2, 1), (0, 3, 1), (1, 2, 1), (1, 3, 5)]
G = Graph(edges)
G.add_vertex(4)
print("weighted orientation", orientation(G, by_weight=True))
print("callback orientation", orientation(G, weight_function=lambda e: QQ(e[2])/2))
print("legacy weighted orientation", orientation(G, use_edge_labels=True))
print("invalid orientation weight", error_type(lambda: Graph([(0, 1, 'red')]).minimum_outdegree_orientation(by_weight=True)))
print("unchecked orientation weight", Graph([(0, 1, '2')]).minimum_outdegree_orientation(
    by_weight=True, check_weight=False).size())

a, b = frozenset([0]), frozenset([1])
G = Graph([(b, a)])
print("incomparable vertices", G.size(), G.is_tree(), G.tutte_polynomial())

class Vertex:
    def __init__(self, i):
        self.i = i
    def __lt__(self, other):
        return self.i < other.i
    def __repr__(self):
        return 'v'

def diamond(labels):
    return Graph([(labels[u], labels[v]) for u, v in [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3)]])

print("Tutte label collision", diamond([Vertex(i) for i in range(4)]).tutte_polynomial())
print("Tutte distinct labels", diamond(range(4)).tutte_polynomial())

G = Graph({0: [1, 1], 1: [0, 0]})
print("parallel trees", Graph({0: [1, 1]}).spanning_trees_count(),
      G.size(), G.spanning_trees_count(), G.is_tree(), G.tutte_polynomial())
G = Graph([(0, 1, 'a'), (0, 1, 'b'), (1, 2, 'c')], multiedges=True)
H = G.copy()
H.delete_edge(1, 0, 'a')
print("parallel copy and delete", G.edges(sort=True), H.edges(sort=True), H.spanning_trees_count())
print("parallel adjacency", G.adjacency_matrix().list())
M = matrix([[0, 2], [2, 0]])
print("parallel matrix input", Graph(M).size(), Graph(M).spanning_trees_count(), Graph(M, weighted=True).size())
print("parallel rejection", error_type(lambda: Graph({0: [1, 1]}, multiedges=False)),
      error_type(lambda: Graph({0: {1: [2, 3]}}, weighted=True).spanning_trees_count()))

G = Graph([[0, 1, 2], [(0, 1), (1, 2)]], format="vertices_and_edges")
print("explicit vertices and edges", G.vertices(sort=True), G.edges(sort=True, labels=False), G.spanning_trees_count())
H = DiGraph((['a', 'b', 'c'], [('a', 'b', 4)]), format="vertices_and_edges")
print("explicit isolated vertex", H.vertices(sort=True), H.edges(sort=True))

pos = {0: (2, 3)}
G = Graph(1, pos=pos)
pos[0] = (4, 5)
print("constructor positions", G.get_pos(), G.copy().get_pos(), DiGraph(1, pos=pos).get_pos())

print("path positions", graphs.PathGraph(0).get_pos(), graphs.PathGraph(1).get_pos(), graphs.PathGraph(4).get_pos())
print("path layout boundary", graphs.PathGraph(10).get_pos()[1], graphs.PathGraph(11).get_pos()[1])
print("grid positions", graphs.GridGraph([2, 3]).get_pos())
print("grid dimensions", graphs.GridGraph([3]).get_pos(), graphs.GridGraph([2, 2, 2]).get_pos(),
      graphs.Grid2dGraph(3, 2).get_pos()[(2, 1)])
print("cube positions", graphs.CubeGraph(3).get_pos())
print("house positions", graphs.HouseGraph().get_pos(), graphs.HouseXGraph().get_pos())
print("other named positions", graphs.DiamondGraph().get_pos(), graphs.ChvatalGraph().get_pos()[1])

print("empty spanning trees", [Graph(n).spanning_trees_count() for n in range(3)])
