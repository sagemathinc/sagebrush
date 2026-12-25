# copy(weighted=...) of immutable (di)graphs: a digraph from dictionaries, lists of vertices and edges or matrices leaves
# open whether it is weighted, so that weighted=False is a change (and the copy mutable); deepcopy; to_dictionary's order.
import copy
F = [("lists", {0: [1, 2], 1: [2]}), ("dicts", {0: {1: 5}}), ("labels", {0: {1: [2, 7]}}), ("empty", {}), ("pair", [[0, 1], [(0, 1)]]), ("matrix", matrix([[0, 1], [1, 0]])),
     ("edges", [(0, 1)]), ("labelled", [(0, 1, 3)]), ("int", 3), ("rule", [[1, 2, 3], lambda a, b: a < b]), ("incidence", matrix([[-1], [1]]))]
O = [("itself", lambda D: D), ("copy", lambda D: D.copy()), ("mutable", lambda D: D.copy(immutable=False)), ("frozen", lambda D: D.copy(immutable=False).copy(immutable=True)),
     ("static", lambda D: D.copy(data_structure='static_sparse')), ("deep", copy.deepcopy), ("directed", lambda D: D.to_directed()), ("undirected", lambda D: D.to_undirected()),
     ("relabel", lambda D: D.relabel({0: 0}, inplace=False, immutable=True)), ("again", lambda D: type(D)(D, immutable=True)), ("False", lambda D: D.copy(weighted=False, immutable=True)),
     ("True", lambda D: D.copy(weighted=True, immutable=True)), ("hash", lambda D: D.copy(hash_labels=True, immutable=True))]
for C in (Graph, DiGraph):
    for w in ({}, dict(weighted=False), dict(weighted=True)):
        for m in ({}, dict(multiedges=True)):
            for name, d in F:
                for on, o in O:
                    r = []
                    for x in (False, True, None):
                        try:
                            H = o(C(d, immutable=True, **w, **m)).copy(weighted=x); r.append((H.is_immutable(), H.weighted(), H.edges(sort=False) if name == "labels" else H.size()))
                        except Exception as e: r.append(type(e).__name__)
                    print(C.__name__, w, m, name, on, r)
# deepcopy keeps what the user has set, positions in space, and a label that contains the graph
class Named(Graph):
    def __init__(self, n): Graph.__init__(self, graphs.CycleGraph(n)); self.n = n
print(copy.deepcopy(Named(4)).n)
for im in (False, True):
    G = Graph([(0, 1)]); G.set_pos({0: (0, 0, 1), 1: (1, 1, 1)}, dim=3); print(copy.deepcopy(G.copy(immutable=im)).get_pos(dim=3))
    L = []; G = Graph([(0, 1, L)], immutable=im); L.append(G); H = copy.deepcopy(G); print(H.edge_label(0, 1)[0] is H)
    for C in (Graph, DiGraph):
        G = C({0: {1: [2, 7]}, 1: {2: [3, 1]}}, multiedges=True, immutable=im); G.colour = ['red']; H = copy.deepcopy(G)
        print(H.colour, H.colour is G.colour, H == G, H.is_immutable(), H.edges(sort=False))
        if not im: H.add_edge(5, 2, 9); H.add_vertex(); H.delete_edge(0, 1); print(H.edges(sort=False), H.vertices(sort=False), G.edges(sort=False), copy.deepcopy(H).edges(sort=False))
        for d in ([(100, 3), (3, 50)], [('c', 'b'), ('c', 'a')], {5: [1, 30, 2], 30: [2, 40]}, [(9, 2), (2, 30), (2, 2), (2, 9)], {0: {4: [1, 2], 3: [3]}}):
            for g in (lambda G: G, copy.deepcopy, lambda G: G.reverse() if G.is_directed() else G.copy(immutable=True)):
                try: G = g(C(d, immutable=im, loops=True)); print(G.to_dictionary(), G.to_dictionary(edge_labels=True), G.to_dictionary(multiple_edges=True), G.to_dictionary(multiple_edges=True, edge_labels=True))
                except Exception as e: print(type(e).__name__)
