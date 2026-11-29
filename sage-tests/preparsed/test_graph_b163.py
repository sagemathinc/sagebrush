# Generated from ../test_graph_b163.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_0 = Integer(0); _sage_const_3 = Integer(3); _sage_const_1 = Integer(1); _sage_const_80 = Integer(80); _sage_const_2p5 = RealNumber('2.5'); _sage_const_50 = Integer(50); _sage_const_5 = Integer(5); _sage_const_4 = Integer(4); _sage_const_10 = Integer(10); _sage_const_11 = Integer(11)# Graph regressions pinned to Sage 10.10.
def error_type(call):
    try:
        call()
    except Exception as exc:
        return type(exc).__name__

weights = [_sage_const_2 , _sage_const_0 , -_sage_const_3 , QQ(_sage_const_1 )/_sage_const_2 , _sage_const_2 **_sage_const_80 , float(_sage_const_2p5 )]
print("weighted trees", [Graph([(_sage_const_0 , _sage_const_1 , w)], weighted=True).spanning_trees_count() for w in weights])
print("unweighted labels", Graph([(_sage_const_0 , _sage_const_1 , _sage_const_0 )]).spanning_trees_count())
print("weighted triangle", Graph([(_sage_const_0 , 'a', QQ(_sage_const_1 )/_sage_const_2 ), (_sage_const_0 , _sage_const_1 , _sage_const_2 ), ('a', _sage_const_1 , -_sage_const_3 )],
                                 weighted=True).spanning_trees_count())
print("weighted loop", Graph([(_sage_const_0 , _sage_const_0 , _sage_const_50 ), (_sage_const_0 , _sage_const_1 , _sage_const_2 )], loops=True, weighted=True).spanning_trees_count())
print("weighted parents", [parent(Graph([(_sage_const_0 , _sage_const_1 , w)], weighted=True).spanning_trees_count()) == parent(w)
                           for w in (QQ(_sage_const_2 ), RR(_sage_const_2p5 ), RDF(_sage_const_2p5 ), GF(_sage_const_5 )(_sage_const_2 ), SR.var('z'))])
print("missing weight", error_type(lambda: Graph([(_sage_const_0 , _sage_const_1 )], weighted=True).spanning_trees_count()))

def orientation(G, **options):
    D = G.minimum_outdegree_orientation(**options)
    arcs = D.edges(sort=False)
    weight = options.get('weight_function', lambda e: _sage_const_1  if e[_sage_const_2 ] is None else e[_sage_const_2 ])
    maximum = max(sum(weight(e) for e in arcs if e[_sage_const_0 ] == v) for v in D)
    edges = sorted((min(u, v), max(u, v), label) for u, v, label in arcs)
    return maximum, set(D) == set(G), edges == list(G.edges(sort=True))

edges = [(_sage_const_0 , _sage_const_1 , _sage_const_1 ), (_sage_const_0 , _sage_const_2 , _sage_const_1 ), (_sage_const_0 , _sage_const_3 , _sage_const_1 ), (_sage_const_1 , _sage_const_2 , _sage_const_1 ), (_sage_const_1 , _sage_const_3 , _sage_const_5 )]
G = Graph(edges)
G.add_vertex(_sage_const_4 )
print("weighted orientation", orientation(G, by_weight=True))
print("callback orientation", orientation(G, weight_function=lambda e: QQ(e[_sage_const_2 ])/_sage_const_2 ))
print("legacy weighted orientation", orientation(G, use_edge_labels=True))
print("invalid orientation weight", error_type(lambda: Graph([(_sage_const_0 , _sage_const_1 , 'red')]).minimum_outdegree_orientation(by_weight=True)))
print("unchecked orientation weight", Graph([(_sage_const_0 , _sage_const_1 , '2')]).minimum_outdegree_orientation(
    by_weight=True, check_weight=False).size())

a, b = frozenset([_sage_const_0 ]), frozenset([_sage_const_1 ])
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
    return Graph([(labels[u], labels[v]) for u, v in [(_sage_const_0 , _sage_const_1 ), (_sage_const_0 , _sage_const_2 ), (_sage_const_0 , _sage_const_3 ), (_sage_const_1 , _sage_const_2 ), (_sage_const_1 , _sage_const_3 )]])

print("Tutte label collision", diamond([Vertex(i) for i in range(_sage_const_4 )]).tutte_polynomial())
print("Tutte distinct labels", diamond(range(_sage_const_4 )).tutte_polynomial())

G = Graph({_sage_const_0 : [_sage_const_1 , _sage_const_1 ], _sage_const_1 : [_sage_const_0 , _sage_const_0 ]})
print("parallel trees", Graph({_sage_const_0 : [_sage_const_1 , _sage_const_1 ]}).spanning_trees_count(),
      G.size(), G.spanning_trees_count(), G.is_tree(), G.tutte_polynomial())
G = Graph([(_sage_const_0 , _sage_const_1 , 'a'), (_sage_const_0 , _sage_const_1 , 'b'), (_sage_const_1 , _sage_const_2 , 'c')], multiedges=True)
H = G.copy()
H.delete_edge(_sage_const_1 , _sage_const_0 , 'a')
print("parallel copy and delete", G.edges(sort=True), H.edges(sort=True), H.spanning_trees_count())
print("parallel adjacency", G.adjacency_matrix().list())
M = matrix([[_sage_const_0 , _sage_const_2 ], [_sage_const_2 , _sage_const_0 ]])
print("parallel matrix input", Graph(M).size(), Graph(M).spanning_trees_count(), Graph(M, weighted=True).size())
print("parallel rejection", error_type(lambda: Graph({_sage_const_0 : [_sage_const_1 , _sage_const_1 ]}, multiedges=False)),
      error_type(lambda: Graph({_sage_const_0 : {_sage_const_1 : [_sage_const_2 , _sage_const_3 ]}}, weighted=True).spanning_trees_count()))

G = Graph([[_sage_const_0 , _sage_const_1 , _sage_const_2 ], [(_sage_const_0 , _sage_const_1 ), (_sage_const_1 , _sage_const_2 )]], format="vertices_and_edges")
print("explicit vertices and edges", G.vertices(sort=True), G.edges(sort=True, labels=False), G.spanning_trees_count())
H = DiGraph((['a', 'b', 'c'], [('a', 'b', _sage_const_4 )]), format="vertices_and_edges")
print("explicit isolated vertex", H.vertices(sort=True), H.edges(sort=True))

pos = {_sage_const_0 : (_sage_const_2 , _sage_const_3 )}
G = Graph(_sage_const_1 , pos=pos)
pos[_sage_const_0 ] = (_sage_const_4 , _sage_const_5 )
print("constructor positions", G.get_pos(), G.copy().get_pos(), DiGraph(_sage_const_1 , pos=pos).get_pos())

print("path positions", graphs.PathGraph(_sage_const_0 ).get_pos(), graphs.PathGraph(_sage_const_1 ).get_pos(), graphs.PathGraph(_sage_const_4 ).get_pos())
print("path layout boundary", graphs.PathGraph(_sage_const_10 ).get_pos()[_sage_const_1 ], graphs.PathGraph(_sage_const_11 ).get_pos()[_sage_const_1 ])
print("grid positions", graphs.GridGraph([_sage_const_2 , _sage_const_3 ]).get_pos())
print("grid dimensions", graphs.GridGraph([_sage_const_3 ]).get_pos(), graphs.GridGraph([_sage_const_2 , _sage_const_2 , _sage_const_2 ]).get_pos(),
      graphs.Grid2dGraph(_sage_const_3 , _sage_const_2 ).get_pos()[(_sage_const_2 , _sage_const_1 )])
print("cube positions", graphs.CubeGraph(_sage_const_3 ).get_pos())
print("house positions", graphs.HouseGraph().get_pos(), graphs.HouseXGraph().get_pos())
print("other named positions", graphs.DiamondGraph().get_pos(), graphs.ChvatalGraph().get_pos()[_sage_const_1 ])

print("empty spanning trees", [Graph(n).spanning_trees_count() for n in range(_sage_const_3 )])