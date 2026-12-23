# Generated from ../test_graph_answers.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_5 = Integer(5); _sage_const_10 = Integer(10); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_6 = Integer(6); _sage_const_7 = Integer(7); _sage_const_8 = Integer(8); _sage_const_12 = Integer(12); _sage_const_11 = Integer(11); _sage_const_14 = Integer(14); _sage_const_9 = Integer(9)# Graphs: relabel, labels of multigraphs, None as a vertex, weights along a
# path, incidence matrices, hashes. The .out is Sage 10.10's.


def row(f):
    try:
        print(repr(f()))
    except Exception as e:
        print(type(e).__name__)


def relabelled(edges, *args):
    g = Graph(edges)
    g.relabel(*args)
    return g.edges(sort=True), g.degree()


# relabel: the vertices are numbered in the graph's order, integers sorted
row(lambda: Graph([(_sage_const_1 ,_sage_const_0 ),(_sage_const_0 ,_sage_const_2 )]).relabel(inplace=False).degree())
row(lambda: DiGraph([(_sage_const_1 ,_sage_const_0 ),(_sage_const_0 ,_sage_const_2 )]).relabel(inplace=False).in_degree())
row(lambda: relabelled([(_sage_const_1 ,_sage_const_0 ),(_sage_const_0 ,_sage_const_2 )]))
row(lambda: relabelled([(_sage_const_1 ,_sage_const_0 ),(_sage_const_0 ,_sage_const_2 )], {_sage_const_0 :_sage_const_5 }))
row(lambda: relabelled([(_sage_const_1 ,_sage_const_0 ),(_sage_const_0 ,_sage_const_2 )], [_sage_const_2 ,_sage_const_1 ,_sage_const_0 ]))
row(lambda: relabelled([('b','a'),('a','c')]))
row(lambda: relabelled([('b','a'),('a','c')], lambda v: v+'x'))
row(lambda: relabelled([('b','a'),('a','c')], ['x','y','z']))
# edges: the key is a function of what is returned; sort_vertices=False
g = Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_10 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_1 )])
row(lambda: g.edges(labels=False, sort=True, key=sum))
row(lambda: Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )]).edges(labels=False, sort=True, key=sum))
row(lambda: g.edges(sort=True, key=lambda e: e[_sage_const_2 ]))
row(lambda: Graph(_sage_const_2 ).vertices(key=lambda v: -v))
row(lambda: Graph(_sage_const_2 ).vertices(sort=True, key=lambda v: -v))
row(lambda: g.edges(key=lambda e: e))
row(lambda: [Graph(_sage_const_2 ).vertices(), g.edges()])
row(lambda: Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )]).edges(vertices=[_sage_const_1 ], labels=False, sort=True, sort_vertices=False))
row(lambda: Graph([(_sage_const_2 ,_sage_const_0 ),(_sage_const_1 ,_sage_const_0 ),(_sage_const_2 ,_sage_const_1 )]).edges(labels=False, sort=True, sort_vertices=False))
row(lambda: Graph([('b','a'),('c','a')]).edges(labels=False, sort=True, sort_vertices=False))
row(lambda: DiGraph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )]).edges(vertices=[_sage_const_1 ], labels=False, sort=True, sort_vertices=False))
# dictionaries
row(lambda: Graph({_sage_const_0 :{_sage_const_1 :_sage_const_2 }}, format='dict_of_lists').edges(sort=True))
row(lambda: Graph({_sage_const_0 :{_sage_const_1 :_sage_const_2 },_sage_const_1 :[_sage_const_2 ]}, format='dict_of_lists').edges(sort=True))
row(lambda: Graph({_sage_const_0 :{_sage_const_1 :_sage_const_2 },_sage_const_1 :[_sage_const_2 ]}))
row(lambda: Graph({_sage_const_0 :[_sage_const_1 ],_sage_const_1 :{_sage_const_2 :_sage_const_5 }}, format='dict_of_dicts'))
for D in ({_sage_const_0 :{_sage_const_1 :[_sage_const_3 ]}}, {_sage_const_0 :{_sage_const_1 :[_sage_const_3 ]},_sage_const_1 :{_sage_const_0 :[_sage_const_3 ]}}, {_sage_const_0 :{_sage_const_1 :[_sage_const_3 ]},_sage_const_1 :{_sage_const_0 :[_sage_const_4 ]}}, {_sage_const_1 :{_sage_const_0 :[_sage_const_4 ]},_sage_const_0 :{_sage_const_1 :[_sage_const_3 ]}}, {_sage_const_0 :{_sage_const_1 :[_sage_const_3 ],_sage_const_2 :_sage_const_5 }}, {_sage_const_0 :{_sage_const_1 :[[_sage_const_3 ]]}}):
    row(lambda: Graph(D))
    row(lambda: [Graph(D).edge_label(_sage_const_0 ,_sage_const_1 ), Graph(D).edges(sort=True), Graph(D).allows_multiple_edges()])
row(lambda: Graph({_sage_const_0 :{_sage_const_1 :[]},_sage_const_1 :{_sage_const_0 :[_sage_const_4 ]}}).size())
row(lambda: Graph({_sage_const_0 :{_sage_const_1 :[_sage_const_3 ]}}, multiedges=False).edge_label(_sage_const_0 ,_sage_const_1 ))
row(lambda: Graph({_sage_const_0 :{_sage_const_1 :[_sage_const_3 ]}}) == Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_3 )]))
row(lambda: [h.edge_label(_sage_const_0 ,_sage_const_1 ) for h in (Graph({_sage_const_0 :{_sage_const_1 :[_sage_const_3 ]}}).copy(), Graph(Graph({_sage_const_0 :{_sage_const_1 :[_sage_const_3 ]}})), DiGraph({_sage_const_0 :{_sage_const_1 :[_sage_const_3 ]}}).to_undirected(), Graph({_sage_const_0 :{_sage_const_1 :[_sage_const_3 ]}}).to_directed())])
row(lambda: DiGraph({_sage_const_0 :{_sage_const_1 :[_sage_const_3 ]}}).reverse().edge_label(_sage_const_1 ,_sage_const_0 ))
row(lambda: Graph({_sage_const_0 :{_sage_const_1 :[_sage_const_3 ]}}).minimum_outdegree_orientation())
C = dict(convert_empty_dict_labels_to_None=True)
row(lambda: [Graph({_sage_const_0 :{_sage_const_1 :{}}}, **C).edge_label(_sage_const_0 ,_sage_const_1 ), Graph({_sage_const_0 :{_sage_const_1 :{}}}).edge_label(_sage_const_0 ,_sage_const_1 ), DiGraph({_sage_const_0 :{_sage_const_1 :{}}}, **C).edge_label(_sage_const_0 ,_sage_const_1 )])
row(lambda: Graph({_sage_const_0 :{_sage_const_1 :_sage_const_0 ,_sage_const_2 :'',_sage_const_3 :[],_sage_const_4 :{_sage_const_5 :_sage_const_6 }}}, **C).edges(sort=True))
row(lambda: Graph([(_sage_const_0 ,_sage_const_1 ,{})], **C).edge_label(_sage_const_0 ,_sage_const_1 ))
row(lambda: [Graph({None:[_sage_const_1 ]}).order(), Graph({_sage_const_0 :[None]}).order(), Graph({_sage_const_0 :{None:_sage_const_3 }}).edges(sort=True)])
# weighted orientations; loops allowed; immutable graphs
G = Graph([(_sage_const_0 ,_sage_const_1 ,'x')])
row(lambda: G.minimum_outdegree_orientation(True, lambda e: _sage_const_1 ).size())
row(lambda: G.minimum_outdegree_orientation(False, lambda e: _sage_const_1 ).size())
row(lambda: G.minimum_outdegree_orientation(True))
row(lambda: [Graph([(_sage_const_0 ,_sage_const_1 )], immutable=i).minimum_outdegree_orientation(by_weight=b).is_immutable() for i in (True,False) for b in (True,False)])
row(lambda: Graph([(_sage_const_0 ,_sage_const_1 )], loops=True).minimum_outdegree_orientation())
row(lambda: Graph([(_sage_const_0 ,_sage_const_1 )], loops=True).minimum_outdegree_orientation(by_weight=True))


def key_then(new, **options):
    g = Graph(_sage_const_2 , immutable=True, **options)
    d = {g: _sage_const_1 }
    g.allow_loops(new)
    return g in d, g.allows_loops(), g == Graph(_sage_const_2 , immutable=True)


row(lambda: key_then(True))
row(lambda: key_then(False))
row(lambda: key_then(False, loops=True))


def h(label, **options):
    return hash(Graph([(_sage_const_0 ,_sage_const_1 ,label)], immutable=True, **options))


row(lambda: h([], weighted=True) == _sage_const_0 )
row(lambda: h([], hash_labels=True) == _sage_const_0 )
row(lambda: hash(Graph([(_sage_const_0 ,_sage_const_1 ,[])], weighted=True).copy(immutable=True)) == _sage_const_0 )
row(lambda: hash(Graph([(_sage_const_0 ,_sage_const_1 ,[])], hash_labels=True).copy(immutable=True)) == _sage_const_0 )
row(lambda: [h([]) == h(_sage_const_2 ), h([], weighted=True, hash_labels=False) == h(_sage_const_2 , weighted=True, hash_labels=False)])
row(lambda: [h(_sage_const_1 , weighted=True) == h(_sage_const_2 , weighted=True), h(_sage_const_1 , hash_labels=True) == h(_sage_const_2 , hash_labels=True), h(_sage_const_1 ) == h(_sage_const_2 )])
row(lambda: hash(Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_5 )], weighted=True, immutable=True)) == hash(Graph([(_sage_const_1 ,_sage_const_0 ,_sage_const_5 )], weighted=True, immutable=True)))
# the vertex None


def with_none(cls=Graph):
    g = cls([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )])
    g.relabel({_sage_const_1 :None})
    return g


row(lambda: [with_none().shortest_path(_sage_const_0 ,_sage_const_2 ), with_none().shortest_paths(_sage_const_0 )[_sage_const_2 ], with_none().distance(_sage_const_0 ,_sage_const_2 )])
row(lambda: [with_none().copy().order(), with_none() == with_none().copy(), with_none(DiGraph).copy(immutable=True).order()])
row(lambda: with_none().relabel({None:_sage_const_7 }, inplace=False).edges(sort=True))


def without():
    g = with_none()
    g.delete_vertex(None)
    return g.order(), g.size()


row(without)
# None as the end of an edge is a new vertex, the least that is free
for edges in ([(_sage_const_0 ,None)], [(None,_sage_const_0 )], [(_sage_const_0 ,None,_sage_const_3 )], [(_sage_const_1 ,None)], [(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,None)], [(None,None)], [('cat',None)], [((_sage_const_0 ,_sage_const_1 ),None)], ['ab'], ['cat']):
    row(lambda: Graph(edges).edges(sort=False))
    row(lambda: DiGraph(edges).edges(sort=False))
for args in ((_sage_const_0 ,None), (None,_sage_const_0 ), (None,None), (_sage_const_0 ,None,_sage_const_3 ), ('cat',None), ('ab',None), ('cat',None,'L'), ((_sage_const_0 ,_sage_const_1 ),None), ((_sage_const_0 ,_sage_const_1 ,_sage_const_5 ),None), ((_sage_const_0 ,_sage_const_1 ),None,'L'), ((_sage_const_0 ,_sage_const_1 ,_sage_const_2 ,_sage_const_3 ),), (_sage_const_0 ,)):
    def added():
        g = DiGraph([[_sage_const_0 ,_sage_const_1 ],[]])
        g.add_edge(*args)
        return g.order(), g.edges(sort=False)
    row(added)


def added_vertices():
    g = Graph(_sage_const_2 )
    return g.add_vertices([None,_sage_const_2 ,None]), g.add_vertices([_sage_const_7 ]), g.order()


row(added_vertices)
# a label given apart from a pair: the pair is one vertex
X = Graph([(_sage_const_0 ,_sage_const_1 ,'x')])
row(lambda: [X.has_edge((_sage_const_0 ,_sage_const_1 ), label='x'), X.has_edge((_sage_const_0 ,_sage_const_1 ), label='y'), X.has_edge((_sage_const_0 ,_sage_const_1 ,'x'), label='y'), X.has_edge((_sage_const_0 ,_sage_const_1 )), X.has_edge((_sage_const_0 ,_sage_const_1 ,'x')), X.has_edge((_sage_const_0 ,_sage_const_1 ,'y'))])


def deleted(*args, **options):
    g = Graph([(_sage_const_0 ,_sage_const_1 ,'x'),('c','a','t')])
    g.delete_edge(*args, **options)
    return g.size()


row(lambda: [deleted((_sage_const_0 ,_sage_const_1 ), label='y'), deleted((_sage_const_0 ,_sage_const_1 ), label='x'), deleted((_sage_const_0 ,_sage_const_1 )), deleted((_sage_const_0 ,_sage_const_1 ,'x')), deleted('cat')])
# two opposite edges made one: the label from the later vertex
for edges in ([(_sage_const_1 ,_sage_const_0 ,_sage_const_4 ),(_sage_const_0 ,_sage_const_1 ,_sage_const_7 )], [(_sage_const_0 ,_sage_const_1 ,_sage_const_7 ),(_sage_const_1 ,_sage_const_0 ,_sage_const_4 )], [(_sage_const_1 ,_sage_const_0 ,_sage_const_4 ),(_sage_const_0 ,_sage_const_1 ,_sage_const_7 ),(_sage_const_2 ,_sage_const_1 ,_sage_const_5 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_8 ),(_sage_const_3 ,_sage_const_0 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_3 ,_sage_const_2 )], [('b','a',_sage_const_4 ),('a','b',_sage_const_7 )], [('a','b',_sage_const_7 ),('b','a',_sage_const_4 )]):
    row(lambda: [Graph(DiGraph(edges, weighted=True)).edges(sort=True), DiGraph(edges).to_undirected().edges(sort=True)])
# De Bruijn digraphs: words with commas where a letter is longer
row(lambda: [(d.order(), d.size()) for d in (digraphs.DeBruijn(_sage_const_12 ,_sage_const_2 ), digraphs.DeBruijn(_sage_const_12 ,_sage_const_1 ), digraphs.DeBruijn(['a','ab','b'],_sage_const_2 ))])
row(lambda: digraphs.DeBruijn(_sage_const_11 ,_sage_const_2 ).has_edge('0,10','10,0','0'))
row(lambda: digraphs.DeBruijn(_sage_const_11 ,_sage_const_2 ).vertices(sort=True)[:_sage_const_14 ])
row(lambda: digraphs.DeBruijn(['a','bb'],_sage_const_2 ).edges(sort=True))
row(lambda: digraphs.DeBruijn([(_sage_const_1 ,_sage_const_2 ),'x'],_sage_const_2 ).vertices(sort=True))
row(lambda: digraphs.DeBruijn(['','a'],_sage_const_2 ).vertices(sort=True))
# incidence matrices: all columns oriented, or none


def incidence(columns, **options):
    return Graph(matrix(columns).transpose(), format='incidence_matrix', **options).edges(sort=True)


for columns in ([[_sage_const_1 ,_sage_const_1 ,_sage_const_0 ],[_sage_const_0 ,-_sage_const_1 ,_sage_const_1 ]], [[_sage_const_0 ,-_sage_const_1 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_1 ,_sage_const_0 ]], [[_sage_const_1 ,_sage_const_1 ,_sage_const_0 ],[_sage_const_0 ,_sage_const_2 ,_sage_const_0 ]], [[_sage_const_1 ,-_sage_const_1 ,_sage_const_0 ],[_sage_const_0 ,_sage_const_2 ,_sage_const_0 ]], [[_sage_const_0 ,_sage_const_2 ,_sage_const_0 ],[_sage_const_1 ,-_sage_const_1 ,_sage_const_0 ]], [[_sage_const_1 ,-_sage_const_1 ,_sage_const_0 ],[_sage_const_0 ,_sage_const_1 ,-_sage_const_1 ]], [[_sage_const_1 ,-_sage_const_1 ,_sage_const_0 ],[_sage_const_0 ,_sage_const_0 ,_sage_const_0 ]], [[_sage_const_2 ,_sage_const_1 ]], [[-_sage_const_1 ,_sage_const_2 ]], [[-_sage_const_2 ,_sage_const_0 ]], [[_sage_const_3 ,_sage_const_0 ]], [[_sage_const_1 /_sage_const_2 ,_sage_const_3 /_sage_const_2 ]]):
    row(lambda: incidence(columns))
row(lambda: incidence([[_sage_const_1 ,-_sage_const_1 ],[_sage_const_1 ,-_sage_const_1 ]], multiedges=False))
row(lambda: Graph(matrix([[_sage_const_1 ,_sage_const_0 ],[_sage_const_1 ,-_sage_const_1 ],[_sage_const_0 ,_sage_const_1 ]])))
# negative weights
D = DiGraph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 ),(_sage_const_0 ,_sage_const_2 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_1 ,-_sage_const_3 )])
row(lambda: DiGraph([(_sage_const_0 ,_sage_const_1 ,-_sage_const_1 )]).shortest_paths(_sage_const_0 , by_weight=True))
row(lambda: sorted(D.shortest_paths(_sage_const_0 , by_weight=True).items()))
row(lambda: sorted(D.shortest_paths(_sage_const_0 , weight_function=lambda e: e[_sage_const_2 ]).items()))
row(lambda: D.shortest_path(_sage_const_0 , _sage_const_1 , by_weight=True))
row(lambda: D.distance(_sage_const_0 , _sage_const_1 , by_weight=True))
row(lambda: DiGraph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 ),(_sage_const_1 ,_sage_const_0 ,-_sage_const_3 )]).shortest_paths(_sage_const_0 , by_weight=True))
row(lambda: Graph([(_sage_const_0 ,_sage_const_1 ,-_sage_const_1 )]).shortest_paths(_sage_const_0 , by_weight=True))
row(lambda: DiGraph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_3 ,-_sage_const_3 )]).distance(_sage_const_0 , _sage_const_1 , by_weight=True))
# weights as the path goes along the edges
f = lambda e: e[_sage_const_0 ]+_sage_const_1 
T = Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_0 ,_sage_const_2 )])
row(lambda: [Graph([(_sage_const_0 ,_sage_const_1 )]).distance(_sage_const_1 , _sage_const_0 , weight_function=f), Graph([(_sage_const_0 ,_sage_const_1 )]).distance(_sage_const_0 , _sage_const_1 , weight_function=f), T.distance(_sage_const_2 , _sage_const_0 , weight_function=f), T.shortest_path(_sage_const_2 , _sage_const_0 , weight_function=f)])
row(lambda: [T.distance(_sage_const_2 , _sage_const_0 , weight_function=f, check_weight=False), sorted(T.shortest_paths(_sage_const_2 , weight_function=f).items())])


def along(step):
    # every way through a grid, a step to a larger vertex costing step, else 1
    g = graphs.Grid2dGraph(_sage_const_3 , _sage_const_3 )
    g.relabel()
    cost = lambda e: step if e[_sage_const_0 ] < e[_sage_const_1 ] else _sage_const_1 
    return [[g.distance(u, v, weight_function=cost) for v in range(_sage_const_9 )] for u in range(_sage_const_9 )]


row(lambda: along(_sage_const_3 ))
# check_weight=False: only the edges that are met need a weight
W = Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_3 ,'x')])
w = lambda e: int(e[_sage_const_2 ])
row(lambda: [W.distance(_sage_const_0 , _sage_const_1 , weight_function=w, check_weight=False), W.shortest_path(_sage_const_0 , _sage_const_1 , weight_function=w, check_weight=False), W.distance(_sage_const_0 , _sage_const_1 , by_weight=True, check_weight=False)])
row(lambda: W.distance(_sage_const_0 , _sage_const_1 , weight_function=w))
row(lambda: W.distance(_sage_const_2 , _sage_const_3 , weight_function=w, check_weight=False))
row(lambda: W.distance(_sage_const_0 , _sage_const_1 , weight_function=lambda e: _sage_const_1 //_sage_const_0 ))
# from a vertex to itself
row(lambda: [G.distance(_sage_const_0 , _sage_const_0 , by_weight=True), G.shortest_path(_sage_const_0 , _sage_const_0 , by_weight=True), G.distance(_sage_const_0 , _sage_const_0 , weight_function=w), DiGraph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_0 ,-_sage_const_5 )]).distance(_sage_const_0 , _sage_const_0 , by_weight=True)])
row(lambda: G.distance(_sage_const_5 , _sage_const_5 , by_weight=True))
# each method's algorithms, and the cutoff
P = Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )])
for a in (None, 'BFS', 'BFS_Bid', 'Dijkstra', 'Dijkstra_Bid', 'Dijkstra_Boost', 'Dijkstra_NetworkX', 'Dijkstra_Bid_NetworkX', 'Bellman-Ford_Boost'):
    for b in (False, True):
        row(lambda: P.shortest_path(_sage_const_0 , _sage_const_2 , by_weight=b, algorithm=a))
        row(lambda: sorted(P.shortest_paths(_sage_const_0 , by_weight=b, algorithm=a, cutoff=_sage_const_1 ).items()))