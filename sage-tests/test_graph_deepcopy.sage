# deepcopy() adds the vertices again, in the order the graph lists them, to a graph with the usual room; copy() has room for just
# its own vertices. That decides the order of the vertices, the root that spanning_trees_count() takes and the label of an edge
# whose opposite edges differ. An unchanged immutable graph is its own copy.
import copy
from copy import deepcopy
D=DiGraph([(i,i+1) for i in range(9)]+[(9,11)]); H=deepcopy(D); print(D.spanning_trees_count(),H.spanning_trees_count(),H.spanning_trees_count(0))
D=DiGraph([(i,i+1,1) for i in range(9)]+[(9,11,3),(11,9,4)],weighted=True); G=Graph(deepcopy(D)); print(G.edge_label(9,11),G.distance(0,11,by_weight=True))
def go(n,P):
    r=[n,P.vertices(sort=False)]
    for f in (deepcopy,lambda G:G.copy(),lambda G:deepcopy(deepcopy(G)),lambda G:deepcopy(G).copy(),lambda G:deepcopy(G.copy())):
        Q=f(P); s=[Q.vertices(sort=False)]
        for x in (None,None,30,31,7,13,55): Q.add_vertex(x)
        s.append(Q.vertices(sort=False))
        r.append(s)
    print(r)
import random as R
R=R.Random(int(9))
for n in range(24):
    for im in (0,1):
        big=R.choice([12,16,24,45]); k=R.choice([3,8,9,10,11,14,19,20,21,22])
        L=[R.randrange(int(big)) for _ in range(k)]
        if n%4==1: L=sorted(set(L))
        if n%4==2: L=[x if x%5 else chr(97+x) for x in L]
        k=len(L); C=R.choice([Graph,DiGraph])
        if n%3: G=C([(L[i],L[(i*3+1)%k]) for i in range(k)],loops=True)
        else: G=C(); G.add_vertices(L)
        for _ in range(R.randrange(int(8))):
            if R.random()<0.6 and len(G)>1: G.delete_vertex(R.choice(G.vertices(sort=False)))
            else: G.add_vertex(R.choice([None,3,17,41,'q']))
        if im: G=G.copy(immutable=True); print(n,G.vertices(sort=False),deepcopy(G).vertices(sort=False)); G=G.copy(immutable=False)
        go(n,G)
G=Graph([(11,14,0),(11,9,3),(14,3,2),(3,9,0)],multiedges=True,immutable=True); print(G.vertices(sort=False), deepcopy(G).vertices(sort=False), G.edges(sort=False), deepcopy(G).edges(sort=False),G.copy().vertices(sort=False))
G=Graph([(11,14,0),(11,9,3),(14,3,2),(3,9,0)],immutable=True); print(G.vertices(sort=False), deepcopy(G).vertices(sort=False), G.edges(sort=False), deepcopy(G).edges(sort=False),G.copy().vertices(sort=False))
import copy
def T(n, f):
    try: r = repr(f())
    except Exception as e: r = type(e).__name__
    print(n, r)
for C in (Graph,DiGraph):
    G=C([(0,1,2),(0,1,7)],multiedges=True,weighted=True,immutable=True)
    for kw in (dict(),dict(immutable=True),dict(weighted=True),dict(weighted=True,immutable=True),dict(weighted=False),dict(weighted=False,immutable=True),dict(data_structure='static_sparse'),dict(sparse=True),dict(immutable=False),dict(hash_labels=True),dict(hash_labels=False),dict(hash_labels=None),dict(data_structure='sparse')): T((C.__name__,str(kw),"is"),lambda:(G.copy(**kw) is G,G.copy(**kw).is_immutable()))
    T((C.__name__,"copy is"),lambda:(copy.copy(G) is G,deepcopy(G) is G))
for f in ('weighted_adjacency_matrix','adjacency_matrix'):
  for A in (matrix([[0,1],[1,0]]),matrix([[0,1/2],[1/2,0]])):
    for C in (Graph,DiGraph):
      for w in (True,False,None): T((f,C.__name__,w),lambda:(lambda H:(H.is_immutable(),H.weighted()))(C(A,format=f,immutable=True).copy(weighted=w)))
