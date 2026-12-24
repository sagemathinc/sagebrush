# Generated from ../test_graph_listing_order.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_17 = Integer(17); _sage_const_16 = Integer(16); _sage_const_12 = Integer(12); _sage_const_30 = Integer(30); _sage_const_4 = Integer(4); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_11 = Integer(11); _sage_const_28 = Integer(28); _sage_const_8 = Integer(8); _sage_const_20 = Integer(20); _sage_const_7 = Integer(7); _sage_const_40 = Integer(40)# The orders in which a graph lists its vertices, neighbours and edges: names and integers mixed, more than 16 vertices,
# immutable graphs, a selection of vertices, parallel edges and loops.
def t(s, f):
    try: print(s, repr(f()))
    except Exception as e: print(s, type(e).__name__)
D = DiGraph([('s','a'), ('s','b'), ('a','t'), ('b','t')])
t('w1', lambda: ([v for v, d in zip(D.vertices(), D.in_degree()) if d == _sage_const_0 ], D.vertices(), D.in_degree(), list(D)))
G = Graph([('b','a'),('c','a')]); t('w2', lambda: (G.vertices(), G.degree(), G.edges()))
g = Graph([(_sage_const_0 ,'a'),('a',_sage_const_1 )], immutable=True); t('1', lambda: (list(g), g.degree(), g.to_dictionary()['a']))
t('2', lambda: list(Graph([('a',_sage_const_0 )], immutable=True).edges(labels=False)))
t('3', lambda: list(Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )]).edges(vertices=[_sage_const_2 ,_sage_const_0 ], labels=False)))
t('3b', lambda: list(DiGraph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )]).edges(vertices=[_sage_const_1 ,_sage_const_0 ], labels=False)))
t('3c', lambda: list(Graph([(_sage_const_0 ,'a')]).edges(vertices=['a',_sage_const_0 ], labels=False)))
for F in (Graph, DiGraph):
    h = F(_sage_const_17 ); h.add_edges([(_sage_const_0 ,_sage_const_16 ),(_sage_const_0 ,_sage_const_1 )]); t('4', lambda: (list(h.edges(labels=False, sort=False)), h.to_dictionary()[_sage_const_0 ], h.to_dictionary(edge_labels=True)[_sage_const_0 ], h.neighbors(_sage_const_0 )))
t('5', lambda: list(Graph([(_sage_const_12 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_30 ),(_sage_const_30 ,_sage_const_4 )]).edges(labels=False, sort_vertices=False)))
k = Graph(); k.add_vertices(['x',None,'y']); t('6', lambda: k.vertices())
m = Graph([('z','a'),('a','b')]); t('7', lambda: (m.neighbors('a'), m.to_dictionary()['a']))
a, b = frozenset([_sage_const_1 ]), frozenset([_sage_const_2 ]); t('8', lambda: list(Graph([(a,b)]).edges(labels=False)))
t('b1', lambda: Graph([('a',_sage_const_0 ),('a','b')]).vertices(sort=True))
t('b2', lambda: list(Graph([(_sage_const_0 ,_sage_const_2 ),(_sage_const_0 ,_sage_const_1 )]).edges(labels=False,sort=True,key=lambda e:e[_sage_const_0 ])))
t('b3', lambda: Graph([(_sage_const_12 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_30 ),(_sage_const_30 ,_sage_const_4 )]).edges_incident(labels=False))
t('b4', lambda: Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )]).degree([_sage_const_0 ,_sage_const_1 ],labels=True))
t('b5', lambda: Graph([(_sage_const_1 ,_sage_const_2 ,_sage_const_3 )]).to_dictionary(edge_labels=True,multiple_edges=True))
q = Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )]); q.relabel({_sage_const_1 :None}); t('b6', lambda: q.vertices(degree=_sage_const_2 ))
import itertools
def E(g,**k): return list(g.edges(labels=False,**k))
for F in (Graph, DiGraph):
    for D in ([(_sage_const_0 ,'a')],[('a',_sage_const_0 )],[(_sage_const_0 ,'a'),('a',_sage_const_1 )],[('b','a'),('c','a'),('c',_sage_const_3 )],[(_sage_const_5 ,'x'),('x',_sage_const_2 ),(_sage_const_2 ,_sage_const_5 )],[((_sage_const_1 ,_sage_const_2 ),'a'),(_sage_const_3 ,(_sage_const_1 ,_sage_const_2 ))]):
        g=F(D); V=g.vertices(); print(F.__name__,D,V,E(g),E(g,sort_vertices=False), [g.neighbors(v) for v in V])
        for r in (_sage_const_1 ,_sage_const_2 ,_sage_const_3 ):
            for S in itertools.permutations(V,int(r)): print('  ',S,E(g,vertices=list(S)), E(g,vertices=list(S),sort_vertices=False), g.edges_incident(list(S),labels=False), E(g.copy(immutable=True),vertices=list(S)))
import random; random.seed(int(_sage_const_11 ))
for it in range(_sage_const_28 ):
    F = Graph if it%_sage_const_2  else DiGraph; me = it%_sage_const_3 ==_sage_const_0 
    n=random.choice([_sage_const_3 ,_sage_const_5 ,_sage_const_8 ,_sage_const_20 ]); pool=[_sage_const_0 ,_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,'a','b',_sage_const_7 ,_sage_const_12 ,_sage_const_30 ,_sage_const_17 ,(_sage_const_1 ,_sage_const_2 )] if it%_sage_const_5  else list(range(_sage_const_40 ))
    g=F(multiedges=me, loops=it%_sage_const_4 ==_sage_const_0 )
    for k in range(int(n)):
        u,v=random.choice(pool),random.choice(pool)
        if u!=v or it%_sage_const_4 ==_sage_const_0 : g.add_edge(u,v,k)
    if it%_sage_const_7 ==_sage_const_0  and g.order()>_sage_const_2 : g.delete_vertex(g.vertices()[_sage_const_1 ]); g.add_vertex(_sage_const_5 )
    print(it, g.vertices()); print(' d', g.to_dictionary()); print(' l', g.to_dictionary(edge_labels=True)); print(' m', g.to_dictionary(multiple_edges=True)); print(' ml', g.to_dictionary(edge_labels=True, multiple_edges=True)); print(' n', [g.neighbors(v) for v in g.vertices()]); print(' e', g.edges(), g.edges(vertices=g.vertices()[:_sage_const_3 ][::-_sage_const_1 ])); print(' i', g.edges_incident(g.vertices()[_sage_const_1 :_sage_const_3 ]))
    h=g.copy(immutable=True); print(' I', h.vertices(), h.edges(), h.edges(vertices=h.vertices()[:_sage_const_3 ][::-_sage_const_1 ]), h.to_dictionary(edge_labels=True), [h.neighbors(v) for v in h.vertices()])