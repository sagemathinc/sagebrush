# A copy of a graph has places for just its own vertices, which decides the order of those added later,
# and with it an undirected edge's label and the default root of the spanning trees.
D=DiGraph([(i,i+1,1) for i in range(10)],weighted=True).copy(); D.delete_vertex(10); D.add_edges([(9,11,3),(11,9,4)]); G=Graph(D); print((G.edge_label(9,11),G.distance(0,11,by_weight=True)))
D=DiGraph([(i,i+1) for i in range(10)]).copy(); D.delete_vertex(10); D.add_edge(11,0); print(D.spanning_trees_count(), list(D))
# the constructors' graphs and their copies, edited: the vertices' order
src = {'edges': lambda n: Graph([(i, i+1) for i in range(n-1)]), 'int': lambda n: Graph(n), 'dict': lambda n: Graph({i: [(i+1) % n] for i in range(n)}),
 'lists': lambda n: DiGraph({i: [(i+1) % n] for i in range(n)}), 'cyc': lambda n: graphs.CycleGraph(n), 'path': lambda n: graphs.PathGraph(n),
 'comp': lambda n: graphs.CompleteGraph(n), 'circ': lambda n: digraphs.Circuit(n), 'mat': lambda n: Graph(identity_matrix(n)*0),
 'rule': lambda n: Graph([list(range(n)), lambda a, b: a+1 == b]), 've': lambda n: Graph([list(range(n)), []]), 'im': lambda n: Graph(n, immutable=True),
 'rand': lambda n: DiGraph(n, multiedges=True)}
for name, f in src.items():
    for n in (3, 9, 10, 11, 13, 20, 21):
        for c in (0, 1, 2, 3):
            try:
                G = f(n)
                if c == 0 and G.is_immutable(): continue
                if c == 1: G = G.copy(immutable=False)
                if c == 2: G = G.copy(immutable=False).copy()
                if c == 3: G = G.copy(immutable=False); G.add_vertex(n); G = G.copy()
                G.delete_vertex(n-1); G.add_vertices([n+3, n, 'q', n+12, 15, 30]); G.delete_vertices([0, 1])
                G.add_vertices([0, 40, 1])
                print(name, n, c, list(G))
            except Exception as e: print(name, n, c, type(e).__name__)
import copy
# every way to copy a graph, for numbers of vertices around the powers of two times ten
def t(s, f):
    try: print(s, f())
    except Exception as e: print(s, type(e).__name__)
def o(G): return list(G)
def mk(n, W=DiGraph):
    G = W(); G.add_vertices(range(n)); return G
ways = {'copy': lambda G: G.copy(), 'cc': lambda G: copy.copy(G), 'ctor': lambda G: type(G)(G), 'w': lambda G: G.copy(weighted=True),
 'data': lambda G: type(G)(G, format=type(G).__name__), 'im': lambda G: G.copy(immutable=True).copy(immutable=False),
 'und': lambda G: G.to_undirected() if G.is_directed() else G.to_directed(),
 'rel': lambda G: G.relabel(inplace=False), 'relid': lambda G: G.relabel(lambda x: x, inplace=False),
 'multi': lambda G: type(G)(G, multiedges=True)}
for W in (Graph, DiGraph):
  for n in (1, 5, 9, 10, 11, 12, 19, 20, 21, 25, 40, 41):
    for name, f in ways.items():
        def go(k):
            H = f(mk(n, W)); H.add_vertices(['q'])
            if k: H.delete_vertex(n-1)
            H.add_vertices([n+3, n, n+30, 15, 30, 60]); return o(H)[:12]
        t((W.__name__, n, name), lambda: go(0)); t((W.__name__, n, name, 'd'), lambda: go(1))
