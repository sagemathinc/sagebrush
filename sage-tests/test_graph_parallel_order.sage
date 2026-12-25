# The order of parallel edges after copies and conversions: the graph lists the newest first, and adds them so to a copy.
import copy
def L(G): return [str(e[2]) for e in G.edges(sort=False) if (e[0], e[1]) == (0, 1)], [str(e[2]) for e in G.edges(sort=False) if (e[0], e[1]) == (1, 0)], [str(e[2]) for e in G.edges(sort=False) if (e[0], e[1]) == (2, 2)]
E = {'abc': [(0,1,'a'),(0,1,'b'),(0,1,'c'),(2,2,'x'),(2,2,'y')], 'Nab': [(0,1,None),(0,1,'a'),(0,1,'b'),(0,1,None),(2,2,'x'),(2,2,'y')], 'rev': [(1,0,'a'),(0,1,'b'),(1,0,'c'),(0,1,'d'),(2,2,'x'),(2,2,'y')], 'dup': [(0,1,'a'),(0,1,'b'),(0,1,'a'),(0,1,'c'),(1,0,'a'),(2,2,'x'),(2,2,'y'),(2,2,'x')]}
def add(G): G.add_edge(0,1,'z'); G.add_edge(2,2,'z'); return G
def dele(G): G.delete_edge(0,1,'a'); G.add_edge(0,1,'a'); return G
def dv(G): G.delete_vertex(5); return G
ops = {'copy': lambda G: G.copy(immutable=False), 'im': lambda G: G.copy(immutable=True), 'cc': copy.copy, 'G': Graph, 'D': DiGraph, 'Gm': lambda G: Graph(G, multiedges=True),
 'rel': lambda G: G.relabel({0:0,1:1,2:2,5:5}, inplace=False), 'relin': lambda G: (G.relabel({0:0,1:1,2:2,5:5}), G)[1], 'und': lambda G: G.to_undirected() if G.is_directed() else G, 'dir': lambda G: G if G.is_directed() else G.to_directed(),
 'add': add, 'del': dele, 'dv': dv, 's': lambda G: type(G)(G, multiedges=False)}
for W in (Graph, DiGraph):
    for e in ('Nab', 'rev', 'dup'):
        for a in ('copy', 'im', 'G', 'D', 'rel', 'und', 'del', 's'):
            for b in ('copy', 'im', 'Gm', 'D', 'rel', 'dir', 'dv'):
              for c in ('copy', 's', 'G', 'add'):
                try:
                    G = W(E[e], multiedges=True, loops=True); G.add_vertex(5)
                    for o in (a, b, c): G = ops[o](G)
                    print(W.__name__, e, a, b, c, *L(G))
                except Exception as x: print(W.__name__, e, a, b, c, type(x).__name__)
