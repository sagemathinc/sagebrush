# Generated from ../test_graph_b103.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_53 = Integer(53); _sage_const_80 = Integer(80); _sage_const_3 = Integer(3); _sage_const_8 = Integer(8); _sage_const_0p5 = RealNumber('0.5'); _sage_const_5 = Integer(5); _sage_const_4 = Integer(4); _sage_const_1p0 = RealNumber('1.0'); _sage_const_103 = Integer(103); _sage_const_567 = Integer(567); _sage_const_11 = Integer(11)# Graph regressions checked with Sage 10.10.
import sys
sys.tracebacklimit = int(_sage_const_0 )

def T(name, fn):
    try:
        print(name, '::', fn())
    except Exception as e:
        print(name, '::', type(e).__name__, str(e))

def mixed_path(scale, last):
    g = DiGraph([(_sage_const_0 ,_sage_const_1 ,ZZ(_sage_const_2 )**scale+_sage_const_1 ), (_sage_const_1 ,_sage_const_2 ,last), (_sage_const_2 ,_sage_const_1 ,RDF(_sage_const_0 ))])
    return g.shortest_path(_sage_const_0 ,_sage_const_2 ,by_weight=True)

T('01 mixed-weight path', lambda: mixed_path(_sage_const_53 , _sage_const_0 ))
T('01 rational-weight path', lambda: mixed_path(_sage_const_80 , QQ(_sage_const_3 )/_sage_const_8 ))

arcs = DiGraph([(_sage_const_0 ,_sage_const_1 )])
T('02 directed Laplacian', lambda: (arcs.laplacian_matrix().list(), arcs.laplacian_matrix(indegree=False).list()))

weighted = Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 )], weighted=True)
T('03 weighted Laplacian and trees', lambda: (weighted.laplacian_matrix().list(), weighted.spanning_trees_count(), weighted.laplacian_matrix(weighted=False).list()))
T('03 rational Laplacian', lambda: Graph([(_sage_const_0 ,_sage_const_1 ,QQ(_sage_const_1 )/_sage_const_2 )], weighted=True).laplacian_matrix().list())
T('03 missing Laplacian weight', lambda: Graph([(_sage_const_0 ,_sage_const_1 )], weighted=True).laplacian_matrix())
T('03 default Laplacian weight', lambda: Graph([(_sage_const_0 ,_sage_const_1 )], weighted=True).laplacian_matrix(default_weight=_sage_const_3 ).list())
def real_laplacian():
    m = Graph([(_sage_const_0 ,_sage_const_1 ,RDF(_sage_const_0p5 ))], weighted=True).laplacian_matrix()
    return m.base_ring(), m.list()
T('03 RDF weights', real_laplacian)

T('04 signless', lambda: Graph([(_sage_const_0 ,_sage_const_1 )]).laplacian_matrix(signless=True).list())
def normalized(g, **kwds):
    m = g.laplacian_matrix(normalized=True, **kwds)
    return m[_sage_const_0 ,_sage_const_0 ], m[_sage_const_1 ,_sage_const_1 ], bool(m[_sage_const_1 ,_sage_const_0 ] == (sqrt(_sage_const_2 )/_sage_const_2  if kwds.get('signless') else -sqrt(_sage_const_2 )/_sage_const_2 )), m[_sage_const_2 ,_sage_const_0 ]
T('04 normalized', lambda: normalized(graphs.PathGraph(_sage_const_3 )))
T('04 normalized signless', lambda: normalized(graphs.PathGraph(_sage_const_3 ), signless=True))
T('04 signless loop contribution', lambda: Graph([(_sage_const_0 ,_sage_const_0 ),(_sage_const_0 ,_sage_const_1 )], loops=True).laplacian_matrix(signless=True).list())
T('04 normalized zero indegree', lambda: arcs.laplacian_matrix(normalized=True).list())
def symbolic_laplacian():
    m = Graph([(_sage_const_0 ,_sage_const_1 ,sqrt(_sage_const_2 ))], weighted=True).laplacian_matrix(normalized=True)
    return m.base_ring(), [int(x) for x in m.list()]
T('04 normalized symbolic weight', symbolic_laplacian)
def finite_field_laplacian():
    field = GF(_sage_const_5 )
    m = Graph([(_sage_const_0 ,_sage_const_1 ,field(_sage_const_4 ))], weighted=True).laplacian_matrix(normalized=True)
    return m.base_ring() == field, m.list()
T('04 normalized finite field', finite_field_laplacian)

def labeled_graph(label, **kwds):
    return Graph([(_sage_const_0 ,_sage_const_1 ,label)], **kwds)
T('06 numeric isomorphism', lambda: labeled_graph(_sage_const_1 ).is_isomorphic(labeled_graph(_sage_const_1p0 ), edge_labels=True))
T('06 dict isomorphism', lambda: labeled_graph({_sage_const_1 :_sage_const_2 ,_sage_const_3 :_sage_const_4 }).is_isomorphic(labeled_graph({_sage_const_3 :_sage_const_4 ,_sage_const_1 :_sage_const_2 }), edge_labels=True))
T('06 parallel labeled isomorphism', lambda: Graph([(_sage_const_0 ,_sage_const_1 ,'a'),(_sage_const_0 ,_sage_const_1 ,'b')], multiedges=True).is_isomorphic(
    Graph([(_sage_const_2 ,_sage_const_3 ,'b'),(_sage_const_2 ,_sage_const_3 ,'a')], multiedges=True), edge_labels=True))
T('06 differing labels', lambda: labeled_graph([_sage_const_1 ,_sage_const_2 ]).is_isomorphic(labeled_graph([_sage_const_2 ,_sage_const_1 ]), edge_labels=True))

T('07 graph equality', lambda: (labeled_graph('a') == labeled_graph('b'), labeled_graph(_sage_const_1 ,weighted=True) == labeled_graph(_sage_const_1p0 ,weighted=True), labeled_graph(_sage_const_1 ,weighted=True) == labeled_graph(_sage_const_1 ,weighted=False), Graph(loops=True) == Graph(), Graph(multiedges=True) == Graph()))
T('07 parallel weighted equality', lambda: Graph([(_sage_const_0 ,_sage_const_1 ,[_sage_const_1 ]),(_sage_const_0 ,_sage_const_1 ,[_sage_const_2 ])], multiedges=True, weighted=True) == Graph([(_sage_const_1 ,_sage_const_0 ,[_sage_const_2 ]),(_sage_const_1 ,_sage_const_0 ,[_sage_const_1 ])], multiedges=True, weighted=True))

T('08 graph to digraph', lambda: DiGraph(Graph([(_sage_const_0 ,_sage_const_1 ,'a'),(_sage_const_1 ,_sage_const_1 ,'b')], loops=True)).edges(sort=True))
T('08 parallel reverse arcs', lambda: DiGraph(
    Graph([(_sage_const_0 ,_sage_const_1 ,'a'),(_sage_const_0 ,_sage_const_1 ,'b'),(_sage_const_1 ,_sage_const_1 ,'c')], loops=True, multiedges=True)).edges(sort=True))

T('08 reject parallel conversion', lambda: DiGraph(
    Graph([(_sage_const_0 ,_sage_const_0 ,'a')], loops=True, multiedges=True), multiedges=False))

T('09 rectangular adjacency', lambda: (lambda g:(g.vertices(sort=True),g.edges(sort=True)))(DiGraph(matrix([[_sage_const_0 ,_sage_const_1 ,_sage_const_0 ]]), format='adjacency_matrix')))
T('09 wide weighted adjacency', lambda: (lambda g: (g.vertices(sort=True), g.edges(sort=True)))(
    DiGraph(matrix([[_sage_const_0 ,_sage_const_1 ,_sage_const_0 ]]), format='weighted_adjacency_matrix')))
T('09 wide adjacency counts', lambda: (lambda g: (g.vertices(sort=True), g.size()))(
    Graph(matrix([[_sage_const_0 ,_sage_const_2 ,_sage_const_3 ]]), format='adjacency_matrix')))
T('09 narrow adjacency', lambda: DiGraph(matrix([[_sage_const_0 ],[_sage_const_1 ]]), format='adjacency_matrix'))

edge_view = Graph()
edge_view.add_vertices([_sage_const_2 ,_sage_const_1 ,_sage_const_0 ])
edge_view.add_edges([(_sage_const_2 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_0 )])
T('13 edge filter', lambda: (edge_view.edges(vertices=[],sort=True), edge_view.edges(vertices=[_sage_const_2 ],sort=True)))
T('13 edge sort key', lambda: edge_view.edges(sort=True, labels=False, key=lambda e:-e[_sage_const_1 ]))
T('13 edge key stable order', lambda: Graph([(_sage_const_2 ,_sage_const_1 ,'a'),(_sage_const_2 ,_sage_const_1 ,'b')], multiedges=True).edges(
    sort=True, key=lambda e:_sage_const_0 ))
T('13 edge endpoint order', lambda: edge_view.edges(sort=True, sort_vertices=False))
T('13 directed edge filter', lambda: (arcs.edges(vertices=[_sage_const_1 ],sort=True), arcs.edges(vertices=[_sage_const_1 ],sort=True,ignore_direction=True)))

T('14 vertex degree and predicate', lambda: (Graph(_sage_const_1 ).vertices(sort=True,degree=_sage_const_1 ), Graph(_sage_const_1 ).vertices(sort=True,vertex_property=lambda v:False)))
T('14 combined vertex filters', lambda: graphs.PathGraph(_sage_const_4 ).vertices(sort=True,degree=_sage_const_1 ,vertex_property=lambda v:v!=_sage_const_0 ))
T('14 vertex sort key', lambda: Graph(_sage_const_3 ).vertices(sort=True,key=lambda v:-v))
T('14 reject unsorted key', lambda: Graph(_sage_const_3 ).vertices(sort=False,key=lambda v:v))

def relabel(g, perm, inplace):
    g.set_pos({_sage_const_0 :(_sage_const_1 ,_sage_const_2 ),_sage_const_1 :(_sage_const_2 ,_sage_const_3 )})
    h = g.relabel(perm, inplace=inplace)
    h = g if inplace else h
    return h.vertices(sort=True), h.edges(sort=True), h.get_pos(), g.vertices(sort=True)
T('15 relabel collision', lambda: Graph(_sage_const_2 ).relabel({_sage_const_0 :_sage_const_2 ,_sage_const_1 :_sage_const_2 },inplace=False))
T('15 partial relabel collision', lambda: Graph(_sage_const_2 ).relabel({_sage_const_0 :_sage_const_1 }))
T('15 partial relabel copy', lambda: relabel(weighted,{_sage_const_0 :_sage_const_2 },False))
T('15 relabel function', lambda: relabel(weighted,lambda v:v+_sage_const_2 ,True))
def relabel_parallel():
    d = DiGraph([(_sage_const_0 ,_sage_const_1 ,'a'),(_sage_const_0 ,_sage_const_1 ,'b')], multiedges=True)
    h = d.relabel({_sage_const_0 :_sage_const_2 }, inplace=False)
    h.delete_edge(_sage_const_2 ,_sage_const_1 ,'a')
    return d.edges(sort=True), h.edges(sort=True), h.in_degree(_sage_const_1 )
T('15 relabel parallel copy', relabel_parallel)

def seeded(generator, args):
    set_random_seed(_sage_const_103 )
    a = list(generator(*args, seed=int(_sage_const_2 )).edges(sort=True))
    set_random_seed(_sage_const_567 )
    b = list(generator(*args, seed=int(_sage_const_2 )).edges(sort=True))
    return a == b
T('16 GNP repeatability', lambda: seeded(graphs.RandomGNP, (_sage_const_8 ,_sage_const_0p5 )))
T('16 GNC repeatability', lambda: seeded(digraphs.RandomDirectedGNC, (_sage_const_8 ,)))

db = digraphs.DeBruijn(ZZ(_sage_const_11 ),ZZ(_sage_const_2 ))
T('17 multi-digit alphabet', lambda: (db.order(),db.size(),db.edges(vertices=['0,10'],sort=True)[:_sage_const_3 ]))
T('17 integer vertices', lambda: (lambda g:(g.vertices(sort=True),g.edges(sort=True)))(digraphs.DeBruijn(ZZ(_sage_const_2 ),ZZ(_sage_const_2 ),vertices='integers')))
T('17 Python integer string alphabet', lambda: digraphs.DeBruijn(int(_sage_const_1 ),ZZ(_sage_const_1 )).vertices(sort=True))
T('17 empty word loops', lambda: digraphs.DeBruijn(ZZ(_sage_const_2 ),ZZ(_sage_const_0 )).edges(sort=True))

T('18 small wheels', lambda: [(graphs.WheelGraph(i).order(),graphs.WheelGraph(i).size()) for i in range(_sage_const_5 )])