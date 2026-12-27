# The orders in which a graph lists its vertices, neighbours and edges: names and integers mixed, more than 16 vertices,
# immutable graphs, a selection of vertices, parallel edges and loops.
def t(s, f):
    try: print(s, repr(f()))
    except Exception as e: print(s, type(e).__name__)
D = DiGraph([('s','a'), ('s','b'), ('a','t'), ('b','t')])
t('w1', lambda: ([v for v, d in zip(D.vertices(), D.in_degree()) if d == 0], D.vertices(), D.in_degree(), list(D)))
G = Graph([('b','a'),('c','a')]); t('w2', lambda: (G.vertices(), G.degree(), G.edges()))
g = Graph([(0,'a'),('a',1)], immutable=True); t('1', lambda: (list(g), g.degree(), g.to_dictionary()['a']))
t('2', lambda: list(Graph([('a',0)], immutable=True).edges(labels=False)))
t('3', lambda: list(Graph([(0,1),(1,2)]).edges(vertices=[2,0], labels=False)))
t('3b', lambda: list(DiGraph([(0,1),(1,2)]).edges(vertices=[1,0], labels=False)))
t('3c', lambda: list(Graph([(0,'a')]).edges(vertices=['a',0], labels=False)))
for F in (Graph, DiGraph):
    h = F(17); h.add_edges([(0,16),(0,1)]); t('4', lambda: (list(h.edges(labels=False, sort=False)), h.to_dictionary()[0], h.to_dictionary(edge_labels=True)[0], h.neighbors(0)))
t('5', lambda: list(Graph([(12,1),(1,30),(30,4)]).edges(labels=False, sort_vertices=False)))
k = Graph(); k.add_vertices(['x',None,'y']); t('6', lambda: k.vertices())
m = Graph([('z','a'),('a','b')]); t('7', lambda: (m.neighbors('a'), m.to_dictionary()['a']))
a, b = frozenset([1]), frozenset([2]); t('8', lambda: list(Graph([(a,b)]).edges(labels=False)))
t('b1', lambda: Graph([('a',0),('a','b')]).vertices(sort=True))
t('b2', lambda: list(Graph([(0,2),(0,1)]).edges(labels=False,sort=True,key=lambda e:e[0])))
t('b3', lambda: Graph([(12,1),(1,30),(30,4)]).edges_incident(labels=False))
t('b4', lambda: Graph([(0,1),(1,2)]).degree([0,1],labels=True))
t('b5', lambda: Graph([(1,2,3)]).to_dictionary(edge_labels=True,multiple_edges=True))
q = Graph([(0,1),(1,2)]); q.relabel({1:None}); t('b6', lambda: q.vertices(degree=2))
import itertools
def E(g,**k): return list(g.edges(labels=False,**k))
for F in (Graph, DiGraph):
    for D in ([(0,'a')],[('a',0)],[(0,'a'),('a',1)],[('b','a'),('c','a'),('c',3)],[(5,'x'),('x',2),(2,5)],[((1,2),'a'),(3,(1,2))]):
        g=F(D); V=g.vertices(); print(F.__name__,D,V,E(g),E(g,sort_vertices=False), [g.neighbors(v) for v in V])
        for r in (1,2,3):
            for S in itertools.permutations(V,int(r)): print('  ',S,E(g,vertices=list(S)), E(g,vertices=list(S),sort_vertices=False), g.edges_incident(list(S),labels=False), E(g.copy(immutable=True),vertices=list(S)))
import random; random.seed(int(11))
for it in range(28):
    F = Graph if it%2 else DiGraph; me = it%3==0
    n=random.choice([3,5,8,20]); pool=[0,1,2,3,'a','b',7,12,30,17,(1,2)] if it%5 else list(range(40))
    g=F(multiedges=me, loops=it%4==0)
    for k in range(int(n)):
        u,v=random.choice(pool),random.choice(pool)
        if u!=v or it%4==0: g.add_edge(u,v,k)
    if it%7==0 and g.order()>2: g.delete_vertex(g.vertices()[1]); g.add_vertex(5)
    print(it, g.vertices()); print(' d', g.to_dictionary()); print(' l', g.to_dictionary(edge_labels=True)); print(' m', g.to_dictionary(multiple_edges=True)); print(' ml', g.to_dictionary(edge_labels=True, multiple_edges=True)); print(' n', [g.neighbors(v) for v in g.vertices()]); print(' e', g.edges(), g.edges(vertices=g.vertices()[:3][::-1])); print(' i', g.edges_incident(g.vertices()[1:3]))
    h=g.copy(immutable=True); print(' I', h.vertices(), h.edges(), h.edges(vertices=h.vertices()[:3][::-1]), h.to_dictionary(edge_labels=True), [h.neighbors(v) for v in h.vertices()])
