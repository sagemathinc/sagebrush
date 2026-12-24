# Every way to make a graph from another, and two of them in a row: the order of parallel edges, whether it can be changed, and
# what depends on that order. An immutable graph is stored anew, or is itself where nothing changes.
D=DiGraph([(0,1,2),(0,1,7)],multiedges=True,immutable=True); R=D.reverse(); print((R.edge_label(1,0),R.to_dictionary(edge_labels=True)[1][0],Graph(R,multiedges=False).distance(0,1,by_weight=True)))
G=Graph([(0,1,2),(0,1,7)],multiedges=True,weighted=True,immutable=True); print(G.copy(weighted=True,immutable=True).edge_label(0,1), G.copy(weighted=True, immutable=True) is G or True)
import copy
def L(G):
    es = list(G.edges(sort=False)); d = {}
    for u, v, l in es: d.setdefault((u, v), []).append(str(l))
    return sorted(d.items(), key=str), list(G), G.is_immutable(), G.weighted()
E = [(0,1,'a'),(0,1,'b'),(0,1,'c'),(1,0,'d'),(1,0,'e'),(2,2,'x'),(2,2,'y'),(1,2,None),(1,2,'z'),(1,2,None)]
ops = {'copy': lambda G: G.copy(), 'mut': lambda G: G.copy(immutable=False), 'im': lambda G: G.copy(immutable=True), 'cw': lambda G: G.copy(weighted=True), 'cwi': lambda G: G.copy(weighted=True, immutable=True), 'cwf': lambda G: G.copy(weighted=False, immutable=False), 'chl': lambda G: G.copy(hash_labels=True), 'chi': lambda G: G.copy(hash_labels=False, immutable=True), 'cds': lambda G: G.copy(data_structure='static_sparse'), 'csp': lambda G: G.copy(data_structure='sparse'), 'cs1': lambda G: G.copy(sparse=True),
 'cwF': lambda G: G.copy(weighted=False), 'chF': lambda G: G.copy(hash_labels=False), 'chT': lambda G: G.copy(hash_labels=True, immutable=True), 'cp': copy.copy, 'dc': copy.deepcopy, 'Gi': lambda G: Graph(G, immutable=True), 'Di': lambda G: DiGraph(G, immutable=True), 'G': Graph, 'D': DiGraph, 'Gw': lambda G: type(G)(G, weighted=True), 'Gm': lambda G: type(G)(G, multiedges=True, immutable=True),
 'rev': lambda G: G.reverse() if G.is_directed() else G, 'revi': lambda G: G.reverse(immutable=True) if G.is_directed() else G, 'revm': lambda G: G.reverse(immutable=False) if G.is_directed() else G,
 'und': lambda G: G.to_undirected() if G.is_directed() else G.to_directed(), 'undi': lambda G: G.to_undirected(immutable=True) if G.is_directed() else G.to_directed(immutable=True), 'undm': lambda G: G.to_undirected(immutable=False) if G.is_directed() else G.to_directed(immutable=False),
 'rel': lambda G: G.relabel({0:1,1:0,2:2}, inplace=False), 'reli': lambda G: G.relabel(lambda v: v+3 if v < 3 else v-3, inplace=False, immutable=True), 'relm': lambda G: G.relabel(lambda v: v+3 if v < 3 else v-3, inplace=False, immutable=False), 'dir': lambda G: G.to_directed(), 'dirw': lambda G: G.to_directed(immutable=True)}
def t(tag, f):
    try: print(tag, f())
    except Exception as e: print(tag, type(e).__name__)
for W in (Graph, DiGraph):
    for im in (False, True):
        for w in ((None, True) if im else (None,)):
            for a in ops:
                for b in ('copy', 'mut', 'cw', 'cwF', 'dc', 'Gi', 'rev', 'revi', 'undi', 'reli'):
                    t((W.__name__, im, w, a, b), lambda: L(ops[b](ops[a](W(E, multiedges=True, loops=True, immutable=im, weighted=w)))))
# what depends on the order
    for a in ops:
        for im in (False, True):
            def f():
                G = ops[a](W([(0,1,2),(0,1,7),(1,0,3),(1,0,5),(1,2,4),(1,2,1)], multiedges=True, immutable=im, weighted=True))
                H = type(G)(G, multiedges=False) if W is Graph else Graph(G, multiedges=False)
                return G.edge_label(0,1), sorted(map(str, H.edges(sort=False))), G.to_dictionary(edge_labels=True, multiple_edges=True)
            t(('dep', W.__name__, im, a), f)
x = var('x')
for G in (Graph([(0,1,[1,2])]), Graph([('a',(1,2),x)]), DiGraph([((1,2),3,'p'),(3,'z',{1:2})])):
    H = copy.deepcopy(G); print(H == G, list(H), H.edges(sort=False), H.edges(sort=False)[0][2] is G.edges(sort=False)[0][2], H.to_dictionary(edge_labels=True))
H = copy.deepcopy([Graph(3), 1]); print(H)
