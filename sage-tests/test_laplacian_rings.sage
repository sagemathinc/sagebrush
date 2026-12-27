# Laplacian matrices (normalized, signless, by indegree, over many rings), numbers of spanning trees with weights, and the
# forms in which a graph can be given. The answers are Sage 10.10's.
def T(n, f):
    try:
        print(n, repr(f()).replace('\n', ' '))
    except Exception as e:
        print(n, type(e).__name__)

def L(G, **k):
    M = G.laplacian_matrix(**k)
    return M.base_ring(), M.rows()

W = Graph([(0,1,1),(1,2,2),(0,2,3),(0,3,4)])
D = DiGraph([(0,1,2),(1,2,3),(2,0,5),(0,2,7)])
for n, k in enumerate([{}, {'weighted': True}, {'signless': True}, {'weighted': True, 'signless': True}, {'indegree': False}, {'indegree': False, 'weighted': True}, {'vertices': None}]):
    T(('graph', n), lambda: L(W, **k))
    T(('digraph', n), lambda: L(D, **k))
T('order', lambda: (L(W, vertices=[3,2,1,0]), L(W, vertices=(0,2,1,3), weighted=True)))
for v in ([0,1,2], [0,1,2,2], [0,1,2,9], 'abcd', 5): T(('vertices', v), lambda: W.laplacian_matrix(vertices=v))
T('loop', lambda: (L(Graph([(0,0),(0,1)], loops=True)), L(Graph([(0,0),(0,1)], loops=True), signless=True)))
T('multi', lambda: L(Graph([(0,1),(0,1),(1,2)], multiedges=True)))
T('default weight', lambda: L(Graph([(0,1),(1,2,5)]), weighted=True, default_weight=3))
T('no weight', lambda: L(Graph([(0,1),(1,2,5)]), weighted=True))
T('unknown', lambda: W.laplacian_matrix(bogus=1))
T('immutable', lambda: (W.laplacian_matrix(immutable=True).is_immutable(), W.laplacian_matrix().is_immutable()))
# normalized
for n, G in enumerate([W, graphs.PetersenGraph(), graphs.CompleteGraph(5), graphs.PathGraph(4), graphs.StarGraph(3), Graph(3), Graph([(0,1)])]):
    T(('normalized', n), lambda: L(G, normalized=True))
T('normalized digraph', lambda: (L(D, normalized=True), L(D, normalized=True, indegree=False)))
T('normalized weights', lambda: L(Graph([(0,1,4),(1,2,5)]), normalized=True, weighted=True))
for R in (GF(5), GF(7), GF(11), GF(2), QQ):
    for w in ((1,3), (4,5), (1,1), (2,2)):
        T(('ring', str(R), w), lambda: L(Graph([(0,1,R(w[0])),(1,2,R(w[1]))]), normalized=True, weighted=True))
K = QuadraticField(2, 'a'); a = K.gen()
T('field', lambda: [[int(round(float(x) * 10^9)) for x in r] for r in Graph([(0,1,K(1)),(1,2,2*a+2)]).laplacian_matrix(normalized=True, weighted=True).rows()])
T('field, no square', lambda: L(Graph([(0,1,a),(1,2,a)]), weighted=True))
T('trace', lambda: [sum(graphs.CycleGraph(n).laplacian_matrix(normalized=True).diagonal()) for n in (3, 4, 9)])
# a subclass with its own matrix
class Heavy(Graph):
    def weighted_adjacency_matrix(self, *args, **kwds):
        return 10 * Graph.weighted_adjacency_matrix(self, *args, **kwds)
T('subclass', lambda: L(Heavy([(0,1,1),(1,2,2)]), weighted=True))
# spanning trees
T('trees', lambda: [G.spanning_trees_count() for G in (graphs.CompleteGraph(7), graphs.PetersenGraph(), graphs.GridGraph([4,4]), graphs.CycleGraph(9), Graph(3), Graph(1), W)])
T('no vertex', lambda: Graph().spanning_trees_count())
T('weighted trees', lambda: Graph([(0,1,2),(1,2,3),(0,2,5)], weighted=True).spanning_trees_count())
T('rational trees', lambda: Graph([(0,1,1/2),(1,2,1/3),(0,2,5)], weighted=True).spanning_trees_count())
T('digraph trees', lambda: [D.spanning_trees_count(v) for v in (0, 1, 2, None)])
T('digraph root', lambda: D.spanning_trees_count(9))
# input
for n, f in enumerate([lambda: Graph([[1,2],[3,4]]), lambda: Graph([[1,2],[(1,2)]]), lambda: Graph([[0,1,2], lambda i, j: i+j == 2]), lambda: DiGraph([[0,1,2], lambda i, j: i < j]), lambda: Graph({0: {1: 'x'}}), lambda: Graph({0: [1,1]}), lambda: Graph(matrix(2, [0,3,3,0])), lambda: Graph(matrix(3, 1, [1,1,0])), lambda: DiGraph(matrix(2, [0,1,0,0])), lambda: Graph(5.0), lambda: Graph((1,2)), lambda: Graph(5, format='bogus'), lambda: Graph(matrix(2, [0,1,1,0]), format='rule'), lambda: Graph([vector([0,1]), vector([0,2])]), lambda: Graph([]), lambda: Graph('', format='graph6'), lambda: DiGraph(matrix(2, [0,2,1,0]), format='weighted_adjacency_matrix')]):
    T(('input', n), lambda: (f(), f().vertices(sort=False), f().edges(sort=True, key=str), f().allows_loops(), f().allows_multiple_edges(), f().weighted()))
# rules read once, a subclass's own matrix, roots, large moduli, sums and counts over the complex numbers
def answer(n,f):
    try: r=f()
    except Exception as e: r=type(e).__name__
    print(n,r)
answer(1,lambda: Graph([iter([0,1,2,3]),lambda u,v:u<v],immutable=True,loops=False).size())
class Heavy(Graph):
    def kirchhoff_matrix(self,*a,**k): return 5*super().kirchhoff_matrix(*a,**k)
answer(2,lambda: Heavy([(0,1)]).spanning_trees_count())
def g3():
    x=PolynomialRing(GF(13),'x').gen(); F=GF(169,'z',modulus=x*x+2); return DiGraph([(0,1,F(4))],weighted=True).laplacian_matrix(normalized=True)[0,1]
answer(3,g3)
answer(4,lambda: Graph([(0,1,Zmod(1000001)(1))],weighted=True).laplacian_matrix(normalized=True).rows())
def g5():
    b=CDF(2^60); G=Graph([(0,1,b),(0,3,CDF(1)),(0,2,-b)],weighted=True); return G.laplacian_matrix(normalized=True)[0,0], G.laplacian_matrix()[0,0]
answer(5,g5)
answer(6,lambda: Graph([(0,1,RDF(-1))],weighted=True).laplacian_matrix(normalized=True).rows())
answer('6RR',lambda: Graph([(0,1,RR(-1))],weighted=True).laplacian_matrix(normalized=True).rows())
answer(7,lambda: Graph([(0,1,GF(7)(4))],weighted=True).laplacian_matrix(base_ring=QQ).rows())
answer(8,lambda: DiGraph([(0,1,CDF(2^53)),(1,2,CDF(3)),(2,1,CDF(3))],weighted=True).spanning_trees_count(0))
answer(9,lambda: Graph([(0,1,CDF(float('inf')))],weighted=True).spanning_trees_count())
answer(10,lambda: Graph([(0,1,3)]).copy(weighted=True).spanning_trees_count())
answer(11,lambda: Graph(matrix([[0,1],[1,0]]),format='rule'))
