# Generated from ../test_graph_input.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_7 = Integer(7); _sage_const_5 = Integer(5); _sage_const_1p5 = RealNumber('1.5'); _sage_const_350 = Integer(350); _sage_const_6 = Integer(6); _sage_const_9 = Integer(9); _sage_const_20 = Integer(20); _sage_const_70 = Integer(70); _sage_const_11 = Integer(11); _sage_const_0p5 = RealNumber('0.5'); _sage_const_10 = Integer(10)# Graph and DiGraph: input formats, loops, weights, immutability, shortest paths, generators (audits B282 and B163), as Sage 10.10.


def t(f):
    try:
        print(repr(f()))
    except Exception as e:
        print(type(e).__name__)


class V:
    def __repr__(self): return 'v'
def S(g): return (g.vertices(sort=False), [tuple(e) for e in g.edges(sort=True,key=str)], g.allows_loops(), g.allows_multiple_edges(), g.weighted(), g.name())

t(lambda: (DiGraph(Graph([(_sage_const_0 ,_sage_const_1 )])).shortest_path(_sage_const_1 ,_sage_const_0 )))
t(lambda: (Graph(matrix([[_sage_const_1 ]]), format='weighted_adjacency_matrix').edge_label(_sage_const_0 ,_sage_const_0 )))
t(lambda: (Graph(matrix([[_sage_const_0 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_0 ]]), format='seidel_adjacency_matrix').size()))
t(lambda: (Graph([[_sage_const_0 ,_sage_const_1 ],[(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )]], format='vertices_and_edges').order()))
t(lambda: (Graph({_sage_const_0 :[_sage_const_1 ],_sage_const_2 :{_sage_const_3 :_sage_const_4 }}).edge_label(_sage_const_2 ,_sage_const_3 )))
t(lambda: (Graph([(V(),V())]).size()))
t(lambda: (list(Graph([(_sage_const_0 ,_sage_const_1 )]).edges(vertices=[_sage_const_2 ], sort=True))))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,'x')]).has_edge(_sage_const_0 ,_sage_const_1 ,'y')))
t(lambda: (Graph(_sage_const_1 ,pos={_sage_const_0 :(_sage_const_0 ,_sage_const_0 )}).get_pos()))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,'x')]) == Graph([(_sage_const_0 ,_sage_const_1 ,'y')])))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 )],weighted=True) == Graph([(_sage_const_0 ,_sage_const_1 )],weighted=False)))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 /_sage_const_2 )],weighted=True).laplacian_matrix().list()))
t(lambda: (DiGraph([(_sage_const_0 ,_sage_const_1 )]).laplacian_matrix().list()))
t(lambda: graphs.WheelGraph(_sage_const_2 ).size())
t(lambda: graphs.GridGraph([]).order())
t(lambda: (digraphs.DeBruijn(_sage_const_1 ,_sage_const_0 ).order()))
t(lambda: (list(digraphs.DeBruijn(_sage_const_1 ,_sage_const_1 ,vertices='integers').vertices(sort=True))))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_0 )],loops=False).size()))
t(lambda: Graph(-_sage_const_1 ).order())
t(lambda: (Graph(_sage_const_1 ,format='bogus').order()))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 ,_sage_const_3 )]).size()))
t(lambda: (Graph([(None,_sage_const_1 )]).size()))
t(lambda: Graph('A_').size())
t(lambda: (Graph([[_sage_const_0 ,_sage_const_1 ],lambda u,v: u!=v],format='rule').size()))
t(lambda: (repr(Graph([(_sage_const_0 ,_sage_const_1 )],name=_sage_const_7 ))))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 )]).weighted_adjacency_matrix(sparse=True)))
t(lambda: (Graph(_sage_const_1 ).distance(_sage_const_0 ,_sage_const_1 )))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 )]).distance(_sage_const_0 ,_sage_const_1 ,weight_function=lambda e: _sage_const_2 )))
t(lambda: (DiGraph([(_sage_const_0 ,_sage_const_1 ,-_sage_const_1 )]).shortest_path(_sage_const_0 ,_sage_const_1 ,by_weight=True,algorithm='Bellman-Ford_Boost')))
t(lambda: Graph(_sage_const_1 ).shortest_paths(_sage_const_0 ))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_3 ,'x')]).distance(_sage_const_0 ,_sage_const_1 ,by_weight=True)))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,GF(_sage_const_5 )(_sage_const_2 )),(_sage_const_1 ,_sage_const_2 ,_sage_const_1 )]).distance(_sage_const_0 ,_sage_const_2 ,by_weight=True)))
t(lambda: (list(Graph([(_sage_const_1 ,_sage_const_2 )]).vertices(sort=True,key=lambda v: -v))))
t(lambda: hash(Graph(_sage_const_1 )))
t(lambda: (hash(Graph(_sage_const_1 ,immutable=True))==hash(Graph(_sage_const_1 ,immutable=True))))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 )], weighted=True).spanning_trees_count()))
t(lambda: (Graph([[_sage_const_0 ,_sage_const_1 ,_sage_const_2 ],[(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )]], format="vertices_and_edges").spanning_trees_count()))
t(lambda: (graphs.GridGraph([_sage_const_2 ,_sage_const_2 ]).get_pos(), graphs.HouseGraph().get_pos()))
t(lambda: Graph().spanning_trees_count())
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 )]).spanning_trees_count(root_vertex=_sage_const_0 ), DiGraph([(_sage_const_0 ,_sage_const_1 )]).spanning_trees_count(root_vertex=_sage_const_0 )))
t(lambda: (S(Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_1 )]))))
t(lambda: (S(Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_0 )]))))
t(lambda: (S(Graph([(_sage_const_0 ,_sage_const_1 ,'a'),(_sage_const_0 ,_sage_const_1 ,'b')]))))
t(lambda: (S(Graph([(_sage_const_0 ,_sage_const_1 ,'a'),(_sage_const_0 ,_sage_const_1 ,'b')],multiedges=False))))
t(lambda: (S(Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_1 )],multiedges=False))))
t(lambda: (S(DiGraph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_0 ),(_sage_const_0 ,_sage_const_1 )],multiedges=False))))
t(lambda: (S(DiGraph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_0 )]))))
t(lambda: (S(DiGraph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_1 )]))))
t(lambda: (S(Graph({_sage_const_0 :[_sage_const_1 ],_sage_const_1 :[_sage_const_0 ]}))))
t(lambda: (S(Graph({_sage_const_0 :[_sage_const_1 ,_sage_const_1 ]},multiedges=False))))
t(lambda: (S(DiGraph({_sage_const_0 :[_sage_const_1 ],_sage_const_1 :[_sage_const_0 ]}))))
t(lambda: (S(Graph({_sage_const_0 :{_sage_const_1 :'a'},_sage_const_1 :{_sage_const_0 :'b'}}))))
t(lambda: (S(Graph({_sage_const_0 :{_sage_const_1 :['a','b']}},multiedges=False))))
t(lambda: S(Graph({_sage_const_0 :{_sage_const_1 :[]}})))
t(lambda: (S(Graph({_sage_const_0 :{_sage_const_1 :_sage_const_7 },_sage_const_2 :[_sage_const_3 ]}))))
t(lambda: (S(Graph({_sage_const_0 :{_sage_const_1 :_sage_const_7 },_sage_const_2 :()}))))
t(lambda: S(Graph({_sage_const_0 :[_sage_const_0 ]})))
t(lambda: (S(Graph({_sage_const_0 :[_sage_const_0 ]},loops=False))))
t(lambda: (S(Graph({_sage_const_0 :{_sage_const_0 :'a'}},loops=False))))
t(lambda: (S(Graph([(_sage_const_0 ,_sage_const_0 )],loops=False))))
t(lambda: (S(Graph([(_sage_const_0 ,_sage_const_0 )]))))
t(lambda: (S(DiGraph([(_sage_const_0 ,_sage_const_0 )],loops=False))))
t(lambda: S(Graph(matrix([[_sage_const_1 ]]))))
t(lambda: (S(Graph(matrix([[_sage_const_0 ,_sage_const_2 ],[_sage_const_2 ,_sage_const_0 ]]),weighted=True))))
t(lambda: (S(Graph(matrix([[_sage_const_0 ,_sage_const_2 ],[_sage_const_2 ,_sage_const_0 ]]),multiedges=False))))
t(lambda: (S(Graph(matrix([[_sage_const_0 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_0 ]]),weighted=True))))
t(lambda: (S(Graph(matrix([[_sage_const_0 ,-_sage_const_1 ],[-_sage_const_1 ,_sage_const_0 ]])))))
t(lambda: (S(Graph(matrix(QQ,[[_sage_const_0 ,_sage_const_1 /_sage_const_2 ],[_sage_const_1 /_sage_const_2 ,_sage_const_0 ]])))))
t(lambda: (S(Graph(matrix(QQ,[[_sage_const_0 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_0 ]])))))
t(lambda: (S(DiGraph(matrix([[_sage_const_0 ,_sage_const_2 ],[_sage_const_0 ,_sage_const_0 ]]),weighted=True))))
t(lambda: (S(DiGraph(matrix([[_sage_const_0 ,_sage_const_1 ],[_sage_const_0 ,_sage_const_0 ]])))))
t(lambda: (S(DiGraph(matrix(QQ,[[_sage_const_0 ,_sage_const_1 /_sage_const_2 ],[_sage_const_0 ,_sage_const_0 ]])))))
t(lambda: (S(DiGraph(matrix([[_sage_const_0 ,-_sage_const_1 ],[_sage_const_0 ,_sage_const_0 ]])))))
t(lambda: (S(Graph(matrix([[_sage_const_0 ,_sage_const_1 ],[_sage_const_0 ,_sage_const_0 ]])))))
t(lambda: (S(Graph(matrix([[_sage_const_0 ,_sage_const_1 ],[_sage_const_2 ,_sage_const_0 ]])))))
t(lambda: (S(Graph(matrix([[_sage_const_0 ,_sage_const_1 ,_sage_const_2 ]])))))
t(lambda: (S(Graph(matrix(GF(_sage_const_2 ),[[_sage_const_0 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_0 ]])))))
t(lambda: (S(Graph(matrix(RR,[[_sage_const_0 ,_sage_const_1p5 ],[_sage_const_1p5 ,_sage_const_0 ]])))))
t(lambda: (S(Graph(matrix([[_sage_const_1 ]]),loops=False))))
t(lambda: (S(Graph(matrix(_sage_const_2 ,_sage_const_2 ,[_sage_const_0 ,_sage_const_1 ,_sage_const_1 ,_sage_const_0 ]),weighted=False))))
t(lambda: (S(Graph(matrix(_sage_const_0 ,_sage_const_0 ,[])))))
t(lambda: (S(Graph(matrix([[_sage_const_1 ]]), format='weighted_adjacency_matrix'))))
t(lambda: (S(Graph(matrix([[_sage_const_0 ,_sage_const_2 ],[_sage_const_2 ,_sage_const_0 ]]), format='weighted_adjacency_matrix'))))
t(lambda: (S(Graph(matrix([[_sage_const_0 ,_sage_const_2 ],[_sage_const_2 ,_sage_const_0 ]]), format='weighted_adjacency_matrix',weighted=False))))
t(lambda: (S(DiGraph(matrix([[_sage_const_0 ,_sage_const_2 ],[_sage_const_0 ,_sage_const_0 ]]), format='weighted_adjacency_matrix'))))
t(lambda: (S(Graph(matrix([[_sage_const_0 ,-_sage_const_1 ],[-_sage_const_1 ,_sage_const_0 ]]), format='adjacency_matrix'))))
t(lambda: (S(Graph(matrix([[_sage_const_0 ,_sage_const_2 ],[_sage_const_2 ,_sage_const_0 ]]), format='adjacency_matrix',weighted=True))))
t(lambda: (S(Graph(matrix([[_sage_const_1 ,_sage_const_0 ],[_sage_const_1 ,_sage_const_1 ],[_sage_const_0 ,_sage_const_1 ]]), format='incidence_matrix'))))
t(lambda: (S(Graph(matrix([[_sage_const_1 ,_sage_const_0 ],[_sage_const_1 ,_sage_const_1 ],[_sage_const_0 ,_sage_const_1 ]])))))
t(lambda: (S(Graph(matrix([[_sage_const_1 ,_sage_const_0 ],[-_sage_const_1 ,_sage_const_1 ],[_sage_const_0 ,-_sage_const_1 ]])))))
t(lambda: (S(Graph(matrix([[-_sage_const_1 ,_sage_const_0 ],[_sage_const_1 ,-_sage_const_1 ],[_sage_const_0 ,_sage_const_1 ]]),format='incidence_matrix'))))
t(lambda: (S(Graph(matrix([[_sage_const_2 ,_sage_const_0 ],[_sage_const_0 ,_sage_const_1 ]]), format='incidence_matrix'))))
t(lambda: (S(Graph(matrix([[_sage_const_2 ,_sage_const_1 ],[_sage_const_0 ,_sage_const_1 ]]), format='incidence_matrix'))))
t(lambda: (S(DiGraph(matrix([[-_sage_const_1 ,_sage_const_0 ],[_sage_const_1 ,-_sage_const_1 ],[_sage_const_0 ,_sage_const_1 ]]),format='incidence_matrix'))))
t(lambda: (S(DiGraph(matrix([[-_sage_const_1 ,_sage_const_0 ],[_sage_const_1 ,-_sage_const_1 ],[_sage_const_0 ,_sage_const_1 ]])))))
t(lambda: (S(DiGraph(matrix([[_sage_const_1 ,_sage_const_0 ],[_sage_const_1 ,_sage_const_1 ],[_sage_const_0 ,_sage_const_1 ]]),format='incidence_matrix'))))
t(lambda: (S(Graph(matrix([[_sage_const_1 ,_sage_const_1 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_1 ,_sage_const_0 ]])))))
t(lambda: (S(Graph(matrix([[_sage_const_1 ],[_sage_const_1 ],[_sage_const_1 ]]), format='incidence_matrix'))))
t(lambda: (S(Graph(matrix([[_sage_const_0 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_0 ]]), format='seidel_adjacency_matrix'))))
t(lambda: (S(Graph(matrix([[_sage_const_0 ,-_sage_const_1 ],[-_sage_const_1 ,_sage_const_0 ]]), format='seidel_adjacency_matrix'))))
t(lambda: (S(Graph(matrix([[_sage_const_0 ,_sage_const_2 ],[_sage_const_2 ,_sage_const_0 ]]), format='seidel_adjacency_matrix'))))
t(lambda: (S(Graph(matrix([[_sage_const_1 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_0 ]]), format='seidel_adjacency_matrix'))))
t(lambda: (S(DiGraph(matrix([[_sage_const_0 ,-_sage_const_1 ],[-_sage_const_1 ,_sage_const_0 ]]), format='seidel_adjacency_matrix'))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ],[(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )]], format='vertices_and_edges'))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ,_sage_const_2 ],[(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )]]))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ],[(_sage_const_0 ,_sage_const_1 ,'a')]]))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ],[_sage_const_2 ,_sage_const_3 ]]))))
t(lambda: (S(Graph(([_sage_const_0 ,_sage_const_1 ],[(_sage_const_0 ,_sage_const_1 )])))))
t(lambda: (S(Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_3 )]))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ],[]]))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ,_sage_const_2 ],[]]))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ,_sage_const_2 ],[_sage_const_3 ,_sage_const_4 ,_sage_const_5 ]]))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_2 ],[_sage_const_2 ,_sage_const_0 ]]))))
t(lambda: (S(Graph([range(_sage_const_3 ),[(_sage_const_0 ,_sage_const_1 )]]))))
t(lambda: (S(DiGraph([[_sage_const_0 ,_sage_const_1 ,_sage_const_2 ],[(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )]]))))
t(lambda: (S(Graph([[(_sage_const_0 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_3 )],[((_sage_const_0 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_3 ))]]))))
t(lambda: (S(Graph([[],[]]))))
t(lambda: S(Graph([])))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ],[(_sage_const_0 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_1 )]]))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ],[(_sage_const_0 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_1 )]],format='vertices_and_edges',multiedges=False))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ],[(_sage_const_0 ,_sage_const_0 )]],loops=False))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ],lambda u,v: u!=v],format='rule'))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ,_sage_const_2 ],lambda u,v: u<v]))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ,_sage_const_2 ],lambda u,v: u<=v]))))
t(lambda: (S(DiGraph([[_sage_const_0 ,_sage_const_1 ,_sage_const_2 ],lambda u,v: u<=v]))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ,_sage_const_2 ],lambda u,v: u<=v],loops=True))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ,_sage_const_2 ],lambda u,v: u<=v],loops=False))))
t(lambda: (S(DiGraph([[_sage_const_0 ,_sage_const_1 ,_sage_const_2 ],lambda u,v: u<=v],loops=False))))
t(lambda: (S(Graph([GF(_sage_const_5 ),lambda u,v: u!=v and (u-v).is_square()]))))
t(lambda: (S(Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 ,_sage_const_3 )]))))
t(lambda: (S(Graph([(_sage_const_0 ,)]))))
t(lambda: (S(Graph([_sage_const_0 ,_sage_const_1 ,_sage_const_2 ]))))
t(lambda: S(Graph(_sage_const_1p5 )))
t(lambda: S(Graph(-_sage_const_1 )))
t(lambda: S(Graph(True)))
t(lambda: S(Graph(QQ(_sage_const_3 ))))
t(lambda: (S(Graph(_sage_const_1 ,format='bogus'))))
t(lambda: (S(Graph(_sage_const_3 ,format='int'))))
t(lambda: (S(Graph(None,format='int'))))
t(lambda: (S(Graph({_sage_const_0 :[_sage_const_1 ]},format='dict_of_lists'))))
t(lambda: (S(Graph({_sage_const_0 :{_sage_const_1 :_sage_const_2 }},format='dict_of_dicts'))))
t(lambda: (S(Graph({_sage_const_0 :[_sage_const_1 ]},format='dict_of_dicts'))))
t(lambda: (S(Graph([(_sage_const_0 ,_sage_const_1 )],format='list_of_edges'))))
t(lambda: (S(Graph(((_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ))))))
t(lambda: (S(Graph({(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )}))))
t(lambda: (S(Graph(iter([(_sage_const_0 ,_sage_const_1 )])))))
t(lambda: (S(Graph([(_sage_const_0 ,_sage_const_1 )],data=[(_sage_const_2 ,_sage_const_3 )]))))
t(lambda: S(Graph(bogus=_sage_const_1 )))
t(lambda: (S(Graph([(_sage_const_0 ,_sage_const_1 )],name=_sage_const_7 ))))
t(lambda: S(Graph(loops=True)))
t(lambda: (S(Graph(multiedges=False,loops=False))))
t(lambda: S(Graph('A_')))
t(lambda: S(Graph('IheA@GUAo')))
t(lambda: (S(Graph('A_',format='graph6'))))
t(lambda: S(DiGraph('CW')))
t(lambda: S(Graph('A_\nA?')))
t(lambda: S(Graph('A')))
t(lambda: S(Graph('A_A')))
t(lambda: S(Graph('A ')))
t(lambda: S(Graph('?')))
t(lambda: S(Graph('>>graph6<<A_')))
t(lambda: S(Graph('A~')))
t(lambda: S(DiGraph(':An')))
t(lambda: S(Graph('~?@'+'?'*_sage_const_350 )))
t(lambda: (S(DiGraph(Graph([(_sage_const_0 ,_sage_const_1 )])))))
t(lambda: (S(DiGraph(Graph([(_sage_const_0 ,_sage_const_1 ,'a'),(_sage_const_2 ,_sage_const_2 )])))))
t(lambda: (S(Graph(DiGraph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_0 )])))))
t(lambda: (S(Graph(DiGraph([(_sage_const_0 ,_sage_const_1 ,'a'),(_sage_const_1 ,_sage_const_0 ,'b')])))))
t(lambda: (S(Graph(DiGraph([(_sage_const_0 ,_sage_const_1 ,'a'),(_sage_const_1 ,_sage_const_2 ,'b')])))))
t(lambda: (S(Graph(DiGraph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_0 )]),multiedges=False))))
t(lambda: (S(Graph(Graph([(_sage_const_0 ,_sage_const_1 )],weighted=True,loops=True,name='z',pos={_sage_const_0 :(_sage_const_0 ,_sage_const_0 ),_sage_const_1 :(_sage_const_1 ,_sage_const_1 )})))))
t(lambda: (Graph(Graph([(_sage_const_0 ,_sage_const_1 )],pos={_sage_const_0 :(_sage_const_0 ,_sage_const_0 ),_sage_const_1 :(_sage_const_1 ,_sage_const_1 )})).get_pos()))
t(lambda: (S(Graph(Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_2 )]),loops=False))))
t(lambda: (S(Graph(Graph([(_sage_const_0 ,_sage_const_1 )]),name='q'))))
t(lambda: (S(Graph(Graph([(_sage_const_0 ,_sage_const_1 )],weighted=True),weighted=False))))
t(lambda: (S(DiGraph(Graph([(_sage_const_0 ,_sage_const_1 )],name='z')))))
t(lambda: (Graph(_sage_const_2 ,pos={_sage_const_0 :(_sage_const_0 ,_sage_const_0 )}).get_pos()))
t(lambda: (Graph(_sage_const_2 ,pos={_sage_const_0 :(_sage_const_0 ,_sage_const_0 ),_sage_const_5 :(_sage_const_1 ,_sage_const_1 )}).get_pos()))
t(lambda: (DiGraph(_sage_const_1 ,pos={_sage_const_0 :(_sage_const_0 ,_sage_const_0 )}).get_pos()))
t(lambda: (Graph(_sage_const_1 ,pos={}).get_pos()))
t(lambda: (repr(Graph(loops=True)), repr(DiGraph(_sage_const_2 ,loops=True))))
t(lambda: (S(digraphs.DeBruijn(_sage_const_2 ,_sage_const_1 )), repr(digraphs.DeBruijn(_sage_const_2 ,_sage_const_1 ))))
t(lambda: (S(Graph([(_sage_const_0 ,_sage_const_1 )],weighted=True,loops=True).to_directed())))
t(lambda: (S(Graph({_sage_const_0 :[_sage_const_0 ,_sage_const_1 ]}).relabel({_sage_const_0 :_sage_const_5 ,_sage_const_1 :_sage_const_6 },inplace=False))))
t(lambda: (hash(Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True))==hash(Graph([(_sage_const_1 ,_sage_const_0 )],immutable=True)), hash(Graph([(_sage_const_0 ,_sage_const_1 ,'a')],immutable=True))==hash(Graph([(_sage_const_0 ,_sage_const_1 ,'b')],immutable=True)), Graph([(_sage_const_0 ,_sage_const_1 ,'a')],immutable=True)==Graph([(_sage_const_0 ,_sage_const_1 ,'b')],immutable=True)))
t(lambda: (len({Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True),Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True)})))
t(lambda: hash(DiGraph(_sage_const_1 )))
t(lambda: {Graph(_sage_const_1 ):_sage_const_2 })
t(lambda: (hash(Graph([(_sage_const_0 ,_sage_const_1 )],weighted=True,immutable=True))==hash(Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True))))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,'x')]) == Graph([(_sage_const_0 ,_sage_const_1 ,'y')]), DiGraph([(_sage_const_0 ,_sage_const_1 ,'x')]) == DiGraph([(_sage_const_0 ,_sage_const_1 ,'y')])))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 )],weighted=True) == Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 )],weighted=True), Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 )],weighted=True) == Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 )],weighted=True)))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 )],weighted=False) == Graph([(_sage_const_0 ,_sage_const_1 )]), Graph(_sage_const_2 ,weighted=True)==Graph(_sage_const_2 )))
t(lambda: (Graph(_sage_const_1 ,loops=True)==Graph(_sage_const_1 ), Graph(_sage_const_1 ,name='a')==Graph(_sage_const_1 ,name='b'), Graph([(_sage_const_0 ,_sage_const_1 )])==DiGraph([(_sage_const_0 ,_sage_const_1 )]), Graph()==_sage_const_0 , Graph()!=Graph()))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True)==Graph([(_sage_const_0 ,_sage_const_1 )])))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 )],pos={_sage_const_0 :(_sage_const_0 ,_sage_const_0 ),_sage_const_1 :(_sage_const_0 ,_sage_const_1 )})==Graph([(_sage_const_0 ,_sage_const_1 )])))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 )]) == Graph([(int(_sage_const_0 ),float(_sage_const_1 ))]), Graph(_sage_const_2 )==Graph(_sage_const_3 ), Graph(['a']) if False else _sage_const_0 ))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 )]) < Graph([(_sage_const_0 ,_sage_const_1 )])))
t(lambda: ([list(Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_3 )]).edges(vertices=v, sort=True)) for v in ([_sage_const_2 ],[_sage_const_0 ],[_sage_const_0 ,_sage_const_1 ],[],[_sage_const_9 ],None)]))
t(lambda: (list(Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_3 )]).edges(vertices=_sage_const_2 , sort=True))))
t(lambda: ([list(DiGraph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_3 )]).edges(vertices=v, sort=True)) for v in ([_sage_const_2 ],[_sage_const_0 ],[_sage_const_0 ,_sage_const_1 ],[],[_sage_const_9 ])]))
t(lambda: (list(Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_3 )]).edges(sort=True,key=lambda e:-e[_sage_const_0 ]))))
t(lambda: (list(Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_3 )]).edges(sort=False,key=lambda e:-e[_sage_const_0 ]))))
t(lambda: (list(Graph([(_sage_const_2 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_0 )]).edges(sort=True,labels=False,vertices=[_sage_const_1 ]))))
t(lambda: (list(Graph([(_sage_const_3 ,_sage_const_1 ,'b'),(_sage_const_1 ,_sage_const_0 ,'a')]).edge_iterator(vertices=[_sage_const_1 ]))))
t(lambda: (list(Graph([(_sage_const_3 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_0 )]).vertices(sort=True,degree=_sage_const_1 )), Graph(_sage_const_3 ).vertices(sort=False,vertex_property=lambda v: v>_sage_const_0 )))
t(lambda: (Graph([(_sage_const_3 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_0 )]).vertices(sort=False,key=lambda v:-v)))
t(lambda: (list(DiGraph([(_sage_const_0 ,_sage_const_1 ,'a')]).edges(sort=True,vertices=[_sage_const_0 ,_sage_const_0 ]))))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,'x')]).has_edge((_sage_const_0 ,_sage_const_1 ,_sage_const_2 ,_sage_const_3 ))))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,'x')]).has_edge((_sage_const_0 ,))))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 )]).has_edge(_sage_const_0 ,_sage_const_1 ,'x'), Graph([(_sage_const_0 ,_sage_const_1 )]).has_edge([_sage_const_0 ],_sage_const_1 )))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,'x')]).edge_label(_sage_const_1 ,_sage_const_0 ), Graph([(_sage_const_0 ,_sage_const_1 ,'x')]).edge_label((_sage_const_0 ,_sage_const_1 )) if False else _sage_const_0 ))
t(lambda: (Graph(_sage_const_1 ).distance(_sage_const_1 ,_sage_const_0 )))
t(lambda: (Graph(_sage_const_1 ).distance(_sage_const_5 ,_sage_const_5 )))
t(lambda: (Graph(_sage_const_1 ).shortest_path(_sage_const_0 ,_sage_const_1 ), ))
t(lambda: (Graph(_sage_const_1 ).shortest_path(_sage_const_1 ,_sage_const_0 )))
t(lambda: (Graph(_sage_const_1 ).shortest_path(_sage_const_1 ,_sage_const_1 )))
t(lambda: (Graph(_sage_const_2 ).distance(_sage_const_0 ,_sage_const_1 ), Graph(_sage_const_2 ).shortest_path(_sage_const_0 ,_sage_const_1 ), Graph(_sage_const_2 ).distance(_sage_const_0 ,_sage_const_0 ), Graph(_sage_const_2 ).shortest_path(_sage_const_0 ,_sage_const_0 )))
t(lambda: (Graph(_sage_const_2 ).distance(_sage_const_0 ,_sage_const_1 ,by_weight=True), Graph(_sage_const_2 ).shortest_path(_sage_const_0 ,_sage_const_1 ,by_weight=True), Graph(_sage_const_2 ).distance(_sage_const_0 ,_sage_const_0 ,by_weight=True), Graph(_sage_const_2 ).shortest_path(_sage_const_0 ,_sage_const_0 ,by_weight=True)))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,-_sage_const_1 )]).distance(_sage_const_0 ,_sage_const_1 ,by_weight=True)))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,-_sage_const_1 )]).shortest_path(_sage_const_0 ,_sage_const_1 ,by_weight=True)))
t(lambda: (DiGraph([(_sage_const_0 ,_sage_const_1 ,-_sage_const_1 )]).shortest_path(_sage_const_0 ,_sage_const_1 ,by_weight=True), DiGraph([(_sage_const_0 ,_sage_const_1 ,-_sage_const_1 )]).distance(_sage_const_0 ,_sage_const_1 ,by_weight=True)))
t(lambda: (DiGraph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 ),(_sage_const_0 ,_sage_const_2 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_1 ,-_sage_const_3 )]).distance(_sage_const_0 ,_sage_const_1 ,by_weight=True)))
t(lambda: (DiGraph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 ),(_sage_const_0 ,_sage_const_2 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_1 ,-_sage_const_3 )]).shortest_path(_sage_const_0 ,_sage_const_1 ,by_weight=True)))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,'x')]).distance(_sage_const_0 ,_sage_const_1 ,by_weight=True)))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,'x')]).shortest_path(_sage_const_0 ,_sage_const_1 ,by_weight=True)))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_3 ,'x')]).shortest_path(_sage_const_0 ,_sage_const_1 ,by_weight=True)))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_3 ,'x')]).shortest_path(_sage_const_0 ,_sage_const_1 ,by_weight=True,check_weight=False)))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 )]).shortest_path(_sage_const_0 ,_sage_const_1 ,weight_function=lambda e: _sage_const_2 ), Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_5 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_5 ),(_sage_const_0 ,_sage_const_2 ,_sage_const_20 )]).distance(_sage_const_0 ,_sage_const_2 ,weight_function=lambda e: e[_sage_const_2 ])))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_5 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_5 ),(_sage_const_0 ,_sage_const_2 ,_sage_const_20 )]).distance(_sage_const_0 ,_sage_const_2 ,by_weight=False,weight_function=lambda e: e[_sage_const_2 ])))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,True)]).distance(_sage_const_0 ,_sage_const_1 ,by_weight=True)))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_3 ),(_sage_const_0 ,_sage_const_2 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_1 ,_sage_const_1 )],weighted=True).distance(_sage_const_0 ,_sage_const_1 ), Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_3 ),(_sage_const_0 ,_sage_const_2 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_1 ,_sage_const_1 )],weighted=True).shortest_path(_sage_const_0 ,_sage_const_1 )))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 **_sage_const_70 )]).distance(_sage_const_0 ,_sage_const_1 ,by_weight=True)))
t(lambda: ([Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_1 )]).distance(_sage_const_0 ,_sage_const_2 ,by_weight=True,algorithm=a) for a in ['Dijkstra_Bid','Dijkstra_NetworkX','Bellman-Ford_Boost','BFS','BFS_Bid']]))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_1 )]).distance(_sage_const_0 ,_sage_const_2 ,by_weight=True,algorithm='bogus')))
t(lambda: ([Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_3 )]).distance(_sage_const_0 ,_sage_const_2 ,algorithm=a) for a in ['BFS','BFS_Bid','Dijkstra_Bid','Dijkstra_NetworkX','Bellman-Ford_Boost']]))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_2 ,_sage_const_5 )]).shortest_paths(_sage_const_0 ,by_weight=True), DiGraph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )]).shortest_paths(_sage_const_1 )))
t(lambda: Graph(_sage_const_1 ).shortest_paths(_sage_const_5 ))
t(lambda: ([(graphs.WheelGraph(n).order(),graphs.WheelGraph(n).size()) for n in range(_sage_const_1 ,_sage_const_7 )]))
t(lambda: graphs.WheelGraph(_sage_const_0 ))
t(lambda: graphs.WheelGraph(-_sage_const_1 ))
t(lambda: ([graphs.WheelGraph(n).edges(sort=True,labels=False) for n in (_sage_const_1 ,_sage_const_2 ,_sage_const_3 )]))
t(lambda: ([(graphs.CycleGraph(n).order(),graphs.CycleGraph(n).size()) for n in range(_sage_const_0 ,_sage_const_5 )]))
t(lambda: graphs.CycleGraph(-_sage_const_1 ))
t(lambda: ([(graphs.PathGraph(n).order(),graphs.PathGraph(n).size()) for n in range(_sage_const_0 ,_sage_const_5 )]))
t(lambda: graphs.PathGraph(-_sage_const_1 ))
t(lambda: ([(graphs.CompleteGraph(n).order(),graphs.CompleteGraph(n).size()) for n in range(_sage_const_0 ,_sage_const_5 )]))
t(lambda: graphs.CompleteGraph(-_sage_const_1 ))
t(lambda: ([(graphs.StarGraph(n).order(),graphs.StarGraph(n).size()) for n in range(_sage_const_0 ,_sage_const_5 )]))
t(lambda: (S(graphs.GridGraph([])), S(graphs.GridGraph([_sage_const_1 ])), S(graphs.GridGraph([_sage_const_3 ])), repr(graphs.GridGraph([_sage_const_2 ,_sage_const_3 ]))))
t(lambda: graphs.GridGraph([_sage_const_0 ]))
t(lambda: (graphs.GridGraph([_sage_const_2 ,-_sage_const_1 ])))
t(lambda: (graphs.Grid2dGraph(_sage_const_0 ,_sage_const_2 )))
t(lambda: (S(graphs.Grid2dGraph(_sage_const_1 ,_sage_const_2 )), graphs.Grid2dGraph(_sage_const_2 ,_sage_const_2 ).get_pos()))
t(lambda: (graphs.GridGraph([_sage_const_2 ,_sage_const_3 ]).get_pos(), graphs.GridGraph([_sage_const_3 ]).get_pos(), graphs.GridGraph([_sage_const_2 ,_sage_const_2 ,_sage_const_2 ]).get_pos()))
t(lambda: (S(digraphs.DeBruijn(_sage_const_2 ,_sage_const_1 ,vertices='bogus'))))
t(lambda: (S(digraphs.DeBruijn(_sage_const_2 ,-_sage_const_1 ))))
t(lambda: (S(digraphs.DeBruijn('ab',_sage_const_2 )), S(digraphs.DeBruijn(['a','bb'],_sage_const_1 ))))
t(lambda: (S(digraphs.DeBruijn(_sage_const_11 ,_sage_const_1 ))))
t(lambda: S(digraphs.Circuit(-_sage_const_1 )))
t(lambda: (graphs.HouseGraph().get_pos(), graphs.HouseXGraph().get_pos(), graphs.DiamondGraph().get_pos()))
t(lambda: (S(graphs.CompleteBipartiteGraph(_sage_const_0 ,_sage_const_2 )), S(graphs.CompleteBipartiteGraph(_sage_const_1 ,_sage_const_1 ))))
t(lambda: (graphs.CompleteBipartiteGraph(-_sage_const_1 ,_sage_const_2 )))
t(lambda: (graphs.RandomGNP(_sage_const_5 ,_sage_const_2 )))
t(lambda: (graphs.RandomGNP(-_sage_const_1 ,_sage_const_0p5 )))
t(lambda: ([graphs.RandomGNP(_sage_const_5 ,p).size() for p in (_sage_const_0 ,_sage_const_1 )]))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 )]).name(_sage_const_7 ), Graph(_sage_const_0 ,name=None).name(), Graph(_sage_const_1 ,name='').name()))
t(lambda: (S(Graph({_sage_const_0 :[_sage_const_1 ]},weighted=True)), S(Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 )],weighted=True))))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 )],weighted=True).adjacency_matrix(), Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 )],weighted=True).adjacency_matrix()))
t(lambda: (S(Graph(matrix(RR,[[_sage_const_0 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_0 ]])))))
t(lambda: (S(Graph(matrix(RDF,[[_sage_const_0 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_0 ]])))))
t(lambda: (S(Graph(matrix(SR,[[_sage_const_0 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_0 ]])))))
t(lambda: (S(Graph(matrix(QQ,[[_sage_const_0 ,_sage_const_1 /_sage_const_2 ],[_sage_const_1 /_sage_const_2 ,_sage_const_0 ]]),weighted=False))))
t(lambda: (S(Graph(matrix([[_sage_const_0 ,-_sage_const_1 ],[-_sage_const_1 ,_sage_const_0 ]]),weighted=False))))
t(lambda: (S(DiGraph(matrix([[_sage_const_0 ,_sage_const_1 ],[_sage_const_0 ,_sage_const_0 ]]),weighted=True))))
t(lambda: (S(DiGraph(matrix(QQ,[[_sage_const_0 ,_sage_const_1 ],[_sage_const_0 ,_sage_const_0 ]])))))
t(lambda: (S(DiGraph(matrix(RR,[[_sage_const_0 ,_sage_const_1 ],[_sage_const_0 ,_sage_const_0 ]])))))
t(lambda: (S(DiGraph(matrix([[_sage_const_0 ,_sage_const_1 ],[-_sage_const_1 ,_sage_const_0 ]])))))
t(lambda: (S(DiGraph(matrix([[_sage_const_2 ]]),loops=False))))
t(lambda: (S(DiGraph(matrix([[_sage_const_0 ,_sage_const_1 ,_sage_const_0 ]])))))
t(lambda: (S(Graph(matrix([[_sage_const_1 ]]),format='weighted_adjacency_matrix',loops=False))))
t(lambda: (S(Graph(matrix([[_sage_const_0 ,_sage_const_1 /_sage_const_2 ],[_sage_const_1 /_sage_const_2 ,_sage_const_0 ]]),multiedges=False))))
t(lambda: (S(DiGraph(matrix([[_sage_const_0 ,_sage_const_2 ],[_sage_const_0 ,_sage_const_0 ]]),multiedges=False))))
t(lambda: (S(Graph(matrix([[_sage_const_1 ,_sage_const_0 ],[_sage_const_1 ,_sage_const_0 ]]),format='incidence_matrix'))))
t(lambda: (S(Graph(matrix([[_sage_const_2 ]]),format='incidence_matrix',loops=False))))
t(lambda: (S(Graph(matrix([[_sage_const_1 ,_sage_const_1 ],[_sage_const_1 ,_sage_const_1 ]]),format='incidence_matrix',multiedges=False))))
t(lambda: (S(DiGraph(matrix([[-_sage_const_1 ],[-_sage_const_1 ]]),format='incidence_matrix'))))
t(lambda: (S(DiGraph(matrix([[-_sage_const_2 ],[_sage_const_2 ]]),format='incidence_matrix'))))
t(lambda: (S(Graph(matrix([[_sage_const_3 ],[_sage_const_1 ]]),format='incidence_matrix'))))
t(lambda: (S(DiGraph(matrix([[_sage_const_0 ],[_sage_const_2 ]]),format='incidence_matrix'))))
t(lambda: (S(DiGraph(matrix([[_sage_const_0 ],[_sage_const_0 ]]),format='incidence_matrix'))))
t(lambda: (S(Graph(matrix(_sage_const_3 ,_sage_const_0 ,[])))))
t(lambda: (S(Graph(matrix([[-_sage_const_2 ],[_sage_const_2 ]]),format='incidence_matrix'))))
t(lambda: (S(Graph(matrix([[_sage_const_1 ],[-_sage_const_1 ]]),format='incidence_matrix'))))
t(lambda: (S(Graph(matrix([[-_sage_const_1 ],[-_sage_const_1 ]]),format='incidence_matrix'))))
t(lambda: (S(Graph({_sage_const_0 :{_sage_const_1 :['a'],_sage_const_2 :'b'}}))))
t(lambda: (S(Graph({_sage_const_0 :{_sage_const_1 :'b',_sage_const_2 :['a']}}))))
t(lambda: S(Graph({_sage_const_0 :{_sage_const_1 :{}}})))
t(lambda: (S(Graph({_sage_const_0 :{_sage_const_1 :{}}},convert_empty_dict_labels_to_None=False))))
t(lambda: (S(Graph({_sage_const_0 :{_sage_const_1 :'a'},_sage_const_1 :{_sage_const_0 :'b',_sage_const_2 :'c'}}))))
t(lambda: S(Graph({_sage_const_0 :_sage_const_1 })))
t(lambda: S(Graph({_sage_const_0 :'ab'})))
t(lambda: S(Graph({_sage_const_0 :{_sage_const_1 :None}})))
t(lambda: S(Graph({})))
t(lambda: (S(Graph({_sage_const_0 :{_sage_const_1 :'a'}},weighted=True))))
t(lambda: (S(Graph({_sage_const_0 :{},_sage_const_1 :{}}))))
t(lambda: (S(Graph({_sage_const_0 :[],_sage_const_1 :{}}))))
t(lambda: ([Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 )],weighted=True) == Graph([(_sage_const_0 ,_sage_const_1 ,x)],weighted=True) for x in (_sage_const_1 ,_sage_const_2 ,None,'a')]))
t(lambda: ([Graph([(_sage_const_0 ,_sage_const_1 ,'a')],weighted=True) == Graph([(_sage_const_0 ,_sage_const_1 ,x)],weighted=True) for x in (_sage_const_1 ,_sage_const_2 ,None,'a')]))
t(lambda: ([Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_3 )],weighted=True) == Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_3 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_2 )],weighted=True)]))
t(lambda: graphs.CycleGraph(_sage_const_3 ).minimum_outdegree_orientation(use_edge_labels=True))
t(lambda: graphs.CycleGraph(_sage_const_3 ).minimum_outdegree_orientation(True))
t(lambda: graphs.CycleGraph(_sage_const_3 ).minimum_outdegree_orientation(by_weight=True).size())
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,'a')]).minimum_outdegree_orientation(by_weight=True).size()))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_5 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_5 )]).minimum_outdegree_orientation(weight_function=lambda e:_sage_const_1 ).size()))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_5 ),(_sage_const_1 ,_sage_const_2 )]).minimum_outdegree_orientation(by_weight=True).edges(sort=True)))
t(lambda: (Graph().minimum_outdegree_orientation().order(), Graph(_sage_const_2 ).minimum_outdegree_orientation(by_weight=True).order()))
t(lambda: Graph({_sage_const_0 :[_sage_const_0 ]}).minimum_outdegree_orientation())
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 ,-_sage_const_5 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_2 )]).minimum_outdegree_orientation(by_weight=True).edges(sort=True)))
t(lambda: (S(Graph([[(_sage_const_0 ,_sage_const_0 ),(_sage_const_0 ,_sage_const_1 )],[(_sage_const_1 ,_sage_const_0 ),(_sage_const_1 ,_sage_const_1 )]]))))
t(lambda: (S(Graph([((_sage_const_0 ,_sage_const_0 ),(_sage_const_0 ,_sage_const_1 )),((_sage_const_1 ,_sage_const_0 ),(_sage_const_1 ,_sage_const_1 ))]))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ],[[_sage_const_0 ,_sage_const_1 ]]]))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ,_sage_const_2 ],((_sage_const_0 ,_sage_const_1 ),)]))))
t(lambda: (S(Graph([(_sage_const_0 ,_sage_const_1 ),[(_sage_const_0 ,_sage_const_1 )]]))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ],[(_sage_const_0 ,_sage_const_1 ),_sage_const_3 ]]))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ],[(_sage_const_0 ,_sage_const_1 ,_sage_const_2 ),(_sage_const_1 ,_sage_const_2 )]]))))
t(lambda: (S(Graph([[_sage_const_0 ],[(_sage_const_0 ,_sage_const_1 )]]))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ],[(_sage_const_0 ,_sage_const_1 ,_sage_const_2 ,_sage_const_3 )]]))))
t(lambda: (S(Graph([{_sage_const_0 ,_sage_const_1 },{_sage_const_1 ,_sage_const_2 }]))))
t(lambda: (S(Graph(['ab','bc']))))
t(lambda: (S(Graph([[_sage_const_0 ,_sage_const_1 ],[(_sage_const_0 ,)]]))))
t(lambda: (S(DiGraph([[(_sage_const_0 ,_sage_const_0 ),(_sage_const_0 ,_sage_const_1 )],[(_sage_const_1 ,_sage_const_0 ),(_sage_const_1 ,_sage_const_1 )]]))))
t(lambda: (Graph(_sage_const_1 ,pos={_sage_const_0 :(_sage_const_0 ,_sage_const_0 ),_sage_const_5 :(_sage_const_1 ,_sage_const_1 )}).get_pos()))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 )],{_sage_const_0 :(_sage_const_0 ,_sage_const_0 ),_sage_const_1 :(_sage_const_1 ,_sage_const_1 )}).get_pos()))
t(lambda: (S(Graph([(None,None)]))))
t(lambda: S(Graph({None:[_sage_const_1 ]})))
t(lambda: (S(Graph([[None,_sage_const_1 ],[(None,_sage_const_1 )]],format='vertices_and_edges'))))
t(lambda: ([Graph([(vs,ws)]).size() for vs,ws in [(frozenset([_sage_const_0 ]),frozenset([_sage_const_1 ])),(frozenset([_sage_const_0 ]),frozenset([_sage_const_0 ,_sage_const_1 ]))]]))
t(lambda: (Graph({_sage_const_0 :[_sage_const_0 ,_sage_const_1 ],_sage_const_1 :[_sage_const_2 ]}).tutte_polynomial()))
t(lambda: (Graph({_sage_const_0 :[_sage_const_0 ]}).tutte_polynomial(), Graph(_sage_const_3 ).tutte_polynomial(), Graph().tutte_polynomial()))
t(lambda: (Graph([(_sage_const_1 ,'a'),('a',(_sage_const_2 ,_sage_const_3 )),((_sage_const_2 ,_sage_const_3 ),_sage_const_1 )]).tutte_polynomial()))
t(lambda: (Graph({_sage_const_0 :[_sage_const_0 ]}).size(), Graph({_sage_const_0 :[_sage_const_0 ]}).degree(), Graph({_sage_const_0 :[_sage_const_0 ]}).adjacency_matrix(), Graph({_sage_const_0 :[_sage_const_0 ]}).is_tree()))
t(lambda: (Graph().is_tree(), Graph(_sage_const_1 ).is_tree(), Graph().is_connected()))
t(lambda: (list(DiGraph([(_sage_const_0 ,_sage_const_1 )]).edges(vertices=[_sage_const_1 ],sort=True)), Graph([(_sage_const_0 ,_sage_const_1 )]).edges_incident([_sage_const_5 ])))
t(lambda: (Graph([(_sage_const_0 ,_sage_const_1 )]).degree(_sage_const_5 )))


def f():
    g=Graph(_sage_const_2 ,immutable=True)
    g.add_edge(_sage_const_0 ,_sage_const_1 )
    return g.size()


t(f)


def f():
    g=Graph([(frozenset({_sage_const_0 }),frozenset({_sage_const_1 }))])
    return (g.size(),g.is_tree(),g.tutte_polynomial())


t(f)


def f():
    vs=[V() for i in range(_sage_const_4 )]
    return Graph([(vs[a],vs[b]) for a,b in [(_sage_const_0 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_2 ),(_sage_const_0 ,_sage_const_3 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_1 ,_sage_const_3 )]]).tutte_polynomial()


t(f)


def f():
    g=Graph()
    g.add_edge(_sage_const_0 ,_sage_const_0 )
    return S(g)


t(f)


def f():
    g=Graph(loops=True)
    g.add_edge(_sage_const_0 ,_sage_const_0 )
    return (S(g),repr(g))


t(f)


def f():
    g=Graph(_sage_const_2 )
    g.allow_loops(True)
    g.add_edge(_sage_const_0 ,_sage_const_0 )
    g.allow_loops(False)
    return (S(g),g.has_loops())


t(f)


def f():
    g=Graph(_sage_const_2 )
    g.add_edges([(_sage_const_0 ,_sage_const_0 ),(_sage_const_0 ,_sage_const_1 )])
    return S(g)


t(f)


def f():
    g=Graph(_sage_const_2 )
    g.add_edges([(_sage_const_0 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_0 )])
    return S(g)


t(f)


def f():
    g=DiGraph(_sage_const_2 )
    g.add_edge(_sage_const_0 ,_sage_const_0 )
    return S(g)


t(f)


def f():
    g=Graph(_sage_const_2 ,immutable=True)
    return g.add_vertex(_sage_const_3 )


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True)
    return g.delete_edge(_sage_const_0 ,_sage_const_1 )


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True)
    return g.delete_vertex(_sage_const_0 )


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True)
    return g.relabel()


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True)
    return g.set_edge_label(_sage_const_0 ,_sage_const_1 ,_sage_const_2 )


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True)
    return (g.is_immutable(), g.copy().is_immutable(), g.copy(immutable=False).is_immutable(), Graph(g).is_immutable(), Graph(_sage_const_2 ).is_immutable(), Graph(_sage_const_2 ).copy(immutable=True).is_immutable(), copy(g).is_immutable(), copy(Graph(_sage_const_2 )).is_immutable())


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True)
    g.name('x')
    return g.name()


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True)
    g.set_pos({_sage_const_0 :(_sage_const_0 ,_sage_const_0 ),_sage_const_1 :(_sage_const_1 ,_sage_const_1 )})
    return g.get_pos()


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True)
    return g.allow_loops(True)


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True)
    return g.add_edges([(_sage_const_0 ,_sage_const_2 )])


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True)
    return g.add_vertices([_sage_const_4 ])


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True)
    return g.delete_edges([(_sage_const_0 ,_sage_const_1 )])


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True)
    return g.delete_vertices([_sage_const_0 ])


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True)
    h=g.relabel({_sage_const_0 :_sage_const_1 ,_sage_const_1 :_sage_const_0 },inplace=False)
    return h.is_immutable()


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True)
    return g.weighted(True)


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 )],immutable=True)
    return g.add_vertices([])


t(f)


def f():
    g=DiGraph([(_sage_const_0 ,_sage_const_1 )],immutable=True)
    return (g.reverse().is_immutable(), g.to_undirected().is_immutable())


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 ,'x')])
    return [g.has_edge(*a) for a in [(_sage_const_0 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_1 ,'x'),(_sage_const_0 ,_sage_const_1 ,'y'),(_sage_const_0 ,_sage_const_1 ,None),(_sage_const_1 ,_sage_const_0 ,'x'),((_sage_const_0 ,_sage_const_1 ),),((_sage_const_0 ,_sage_const_1 ,'x'),),((_sage_const_0 ,_sage_const_1 ,'y'),),((_sage_const_0 ,_sage_const_1 ,None),),(_sage_const_5 ,_sage_const_6 )]]


t(f)


def f():
    g=DiGraph([(_sage_const_0 ,_sage_const_1 ,'x')])
    return [g.has_edge(*a) for a in [(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_0 ),(_sage_const_0 ,_sage_const_1 ,'y'),(_sage_const_0 ,_sage_const_1 ,'x'),((_sage_const_0 ,_sage_const_1 ,'y'),)]]


t(f)


def f():
    d=Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_3 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_4 )]).distance(_sage_const_0 ,_sage_const_2 ,by_weight=True)
    return (d,type(d).__name__)


t(f)


def f():
    d=Graph([(_sage_const_0 ,_sage_const_1 ,int(_sage_const_3 ))]).distance(_sage_const_0 ,_sage_const_1 ,by_weight=True)
    return (d,type(d).__name__)


t(f)


def f():
    d=Graph([(_sage_const_0 ,_sage_const_1 )]).distance(_sage_const_0 ,_sage_const_1 ,by_weight=True)
    return (d,type(d).__name__)


t(f)


def f():
    g=Graph(_sage_const_1 )
    g.name(_sage_const_7 )
    return (g.name(),repr(g))


t(f)


def f():
    g=Graph(_sage_const_1 )
    g.add_edge(None,_sage_const_0 )
    return S(g)


t(f)


def f():
    g=Graph(_sage_const_1 )
    return (g.add_vertex(None), g.add_vertex(_sage_const_7 ), g.add_vertex())


t(f)


def f():
    g=Graph(_sage_const_1 )
    g.add_edge((_sage_const_0 ,_sage_const_1 ))
    g.add_edge((_sage_const_1 ,_sage_const_2 ,'z'))
    return S(g)


t(f)


def f():
    g=Graph(_sage_const_1 )
    g.add_edge(_sage_const_0 )
    return S(g)


t(f)


def f():
    g=Graph()
    g.add_edge([_sage_const_0 ],_sage_const_1 )
    return S(g)


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 )])
    return (g.weighted(), g.weighted(True), g.weighted(), g==Graph([(_sage_const_0 ,_sage_const_1 )]))


t(f)


def f():
    g=Graph(_sage_const_3 )
    return g.add_edges([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 ,_sage_const_3 )])


t(f)


def f():
    V1=V()
    V2=V()
    g=Graph([(V1,V2),(V2,V1)])
    return (g.order(),g.size(),g.degree())


t(f)


def f():
    g=DiGraph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 ),(_sage_const_0 ,_sage_const_2 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_1 ,-_sage_const_3 )])
    return [g.shortest_path(_sage_const_0 ,_sage_const_1 ,by_weight=True,algorithm=a) for a in ['Bellman-Ford_Boost',None]]


t(f)


def f():
    g=DiGraph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 ),(_sage_const_0 ,_sage_const_2 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_1 ,-_sage_const_3 )])
    return g.shortest_path(_sage_const_0 ,_sage_const_1 ,algorithm='Bellman-Ford_Boost')


t(f)


def f():
    g=DiGraph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_0 ,-_sage_const_3 )])
    return g.shortest_path(_sage_const_0 ,_sage_const_1 ,by_weight=True,algorithm='Bellman-Ford_Boost')


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 ,-_sage_const_1 )])
    return g.shortest_path(_sage_const_0 ,_sage_const_1 ,by_weight=True,algorithm='Bellman-Ford_Boost')


t(f)


def f():
    g=DiGraph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 )])
    return g.shortest_path(_sage_const_0 ,_sage_const_1 ,by_weight=True,algorithm='bogus')


t(f)


def f():
    g=DiGraph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 )])
    return g.shortest_path(_sage_const_0 ,_sage_const_1 ,by_weight=True,algorithm='BFS')


t(f)


def f():
    g=DiGraph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 )])
    return [g.shortest_path(_sage_const_0 ,_sage_const_1 ,by_weight=w,algorithm=a) for a,w in [('Dijkstra_Bid',True),('Dijkstra_NetworkX',True),('Dijkstra_Bid_NetworkX',True),('BFS',False),('BFS_Bid',False),('Dijkstra_Bid',False)]]


t(f)


def f():
    g=DiGraph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_3 ,-_sage_const_1 ),(_sage_const_3 ,_sage_const_2 ,-_sage_const_1 )])
    return g.shortest_path(_sage_const_0 ,_sage_const_1 ,by_weight=True,algorithm='Bellman-Ford_Boost')


t(f)


def f():
    g=DiGraph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_3 ,-_sage_const_1 )])
    return g.shortest_path(_sage_const_0 ,_sage_const_1 ,by_weight=True), g.distance(_sage_const_0 ,_sage_const_1 ,by_weight=True)


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_1 )])
    return [g.shortest_paths(_sage_const_0 ,by_weight=True,algorithm=a) for a in ('Dijkstra_Boost','Dijkstra_NetworkX','Bellman-Ford_Boost')]


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 )])
    return g.shortest_paths(_sage_const_0 ,by_weight=True,algorithm='bogus')


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 )])
    return g.shortest_paths(_sage_const_0 ,by_weight=True,cutoff=_sage_const_1 )


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 )])
    h=copy(g)
    h.add_edge(_sage_const_1 ,_sage_const_2 )
    return (g.size(),h.size())


t(f)


def f():
    import copy as cp
    g=Graph([(_sage_const_0 ,_sage_const_1 ,[_sage_const_1 ])])
    h=cp.deepcopy(g)
    h.add_edge(_sage_const_1 ,_sage_const_2 )
    return (g.size(),h.size())


t(f)


def f():
    g=Graph(_sage_const_1 )
    g.set_pos({_sage_const_0 :(_sage_const_0 ,_sage_const_0 ),_sage_const_5 :(_sage_const_1 ,_sage_const_1 )})
    return g.get_pos()


t(f)


def f():
    g=graphs.CycleGraph(_sage_const_3 )
    g.relabel({_sage_const_0 :_sage_const_1 })
    return S(g)


t(f)


def f():
    g=graphs.CycleGraph(_sage_const_3 )
    g.relabel(lambda v: v+_sage_const_10 )
    return S(g)


t(f)


def f():
    g=graphs.CycleGraph(_sage_const_3 )
    g.relabel([_sage_const_1 ,_sage_const_2 ])
    return S(g)


t(f)


def f():
    g=graphs.CycleGraph(_sage_const_3 )
    g.relabel(['a','b','c'])
    return S(g)


t(f)


def f():
    g=graphs.CycleGraph(_sage_const_3 )
    g.relabel({_sage_const_0 :_sage_const_1 ,_sage_const_1 :_sage_const_0 })
    return S(g)


t(f)


def f():
    g=graphs.CycleGraph(_sage_const_3 )
    g.relabel({_sage_const_9 :_sage_const_1 })
    return S(g)


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 )],weighted=True)
    return S(g.relabel({_sage_const_0 :_sage_const_7 },inplace=False))


t(f)


def f():
    g=Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 )],weighted=True,loops=True)
    return S(g.copy()), S(g.to_undirected()), S(g.to_directed())


t(f)