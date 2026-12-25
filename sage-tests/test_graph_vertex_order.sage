# the order of the vertices, and the default root of a digraph's spanning trees, after relabelling,
# copies, reversal and conversion, and of immutable graphs in every format, with and without multiple edges
def T(*k):
    f = k[-1]
    try:
        print(*k[:-1], f())
    except Exception as e:
        print(*k[:-1], type(e).__name__)
def trees(g):
    return g.spanning_trees_count(), [g.spanning_trees_count(r) for r in g]
def edges(g):
    return [e[:2] for e in g.edges(sort=False)]
# a relabelled graph, relabelled again
g = DiGraph([(0,1)]); g.relabel({0:1, 1:0}); h = g.relabel(inplace=False)
T('again', lambda: (h.edges(labels=False), h.spanning_trees_count()))
g = Graph([(0,1,'a'),(1,2,'b')]); g.relabel({0:2, 2:0}); T('graph', lambda: g.relabel(inplace=False).edges(sort=True))
# an immutable multigraph
d = DiGraph([[1,0],[(1,0),(1,0)]], multiedges=True, immutable=True)
T('multi', lambda: (d.spanning_trees_count(), d.spanning_trees_count(0), d.spanning_trees_count(1)))
V = [[1,0], [2,0,1], [5,0,11], ['a',1,0], [0,'a',1], [1,0,(0,1)], [3,2,1,0]]
for vs in V:
    n = len(vs); p = dict(zip(vs, vs[1:] + vs[:1])); q = dict(zip(vs, reversed(vs)))
    E = [(vs[i], vs[j]) for i in range(n) for j in range(n) if (i - j) % 3 == 1]
    for how, make in enumerate([lambda: DiGraph(E), lambda: DiGraph([vs, E], format='vertices_and_edges'),
                                lambda: DiGraph({v: [b for a, b in E if a == v] for v in vs})]):
        g = make()
        for k, r in enumerate((p, q)):
            g.relabel(r); h = g.relabel(inplace=False)
            T(vs, how, k, lambda: (list(g), edges(g), list(h), edges(h), trees(h)))
            T(vs, how, k, 'map', lambda: sorted(g.relabel(inplace=False, return_map=True)[1].items(), key=str))
            T(vs, how, k, 'copy', lambda: (list(g.copy()), list(g.reverse()), list(g.to_undirected())))
            T(vs, how, k, 'immutable', lambda: (list(g.relabel(inplace=False, immutable=True)), list(g.copy(immutable=True).relabel(r, inplace=False))))
            T(vs, how, k, 'undirected', lambda: edges(g.to_undirected().relabel(inplace=False)))
    for C in (Graph, DiGraph):
        for multi in (None, False, True):
            F = E + E[:1] if multi else E
            for how, make in enumerate([lambda: C(F, multiedges=multi, immutable=True),
                                        lambda: C([vs, F], multiedges=multi, immutable=True),
                                        lambda: C([vs, F], multiedges=multi, data_structure='static_sparse'),
                                        lambda: C([vs, lambda a, b: str(a) < str(b)], multiedges=multi, immutable=True),
                                        lambda: C([vs, F], multiedges=multi).copy(immutable=True)]):
                k = (C.__name__, vs, multi, how)
                T(*k, lambda: (list(make()), edges(make()), trees(make())))
                T(*k, 'made', lambda: (list(make().to_undirected()), list(make().to_directed()), list(make().copy(immutable=False)), list(make().relabel(inplace=False))))
                if C is DiGraph:
                    T(*k, 'reverse', lambda: (list(make().reverse()), trees(make().reverse()), list(make().copy(immutable=False).reverse(immutable=True))))
# a vertex None is a new one, added in its turn
for vs in ([None,0], [0,None], [None,'a',0]):
    for C in (Graph, DiGraph):
        for multi in (None, True):
            T(C.__name__, vs, multi, lambda: list(C([vs, [(vs[0], vs[1])]], multiedges=multi, immutable=True)))
            T(C.__name__, vs, multi, 'rule', lambda: list(C([vs, lambda a, b: str(a) < str(b)], multiedges=multi, immutable=True)))
