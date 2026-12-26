# Sage 10.10. The graph algorithms on graphs with parallel edges, loops or no changes allowed.
import sys
sys.tracebacklimit = 0
def row(k, f):
    try:
        r = f()
    except Exception as e:
        r = type(e).__name__ + ": " + str(e).partition(".")[0]
    print(k, '=>', r)
M = Graph([(0,1,'a'),(0,1,'b'),(1,2,None),(2,3,None),(3,0,'c')], multiedges=True)
L = Graph([(0,0),(0,1),(1,2),(2,0)], loops=True)
I = Graph([(0,1),(1,2)], immutable=True)
row('sub', lambda: M.subgraph([0,1,2]).edges(sort=True))
row('sub label', lambda: M.subgraph(edges=[(0,1,'a')]).edges(sort=True))
row('sub pair', lambda: M.subgraph(edges=[(1,0)]).edges(sort=True))
row('sub predicate', lambda: M.subgraph(edge_property=lambda e: e[2] != 'a').edges(sort=True))
row('sum', lambda: (M+M).size())
row('union', lambda: M.disjoint_union(L).edges(labels=False, sort=True))
row('times', lambda: (2*L).edges(labels=False, sort=True))
row('regular', lambda: (M.is_regular(), L.is_regular()))
row('boundary', lambda: M.edge_boundary([0], sort=True))
row('depth first', lambda: sorted(M.depth_first_search(0)))
row('breadth first', lambda: sorted(M.breadth_first_search(0, report_distance=True)))
row('components', lambda: [H.size() for H in M.connected_components_subgraphs()])
def inplace():
    H = M.copy()
    return H.subgraph([0,1], inplace=True), H.edges(sort=True), H.allows_multiple_edges(), H.vertices()
row('in place', inplace)
row('immutable sub', lambda: I.subgraph([0,1]).edges())
row('immutable search', lambda: list(I.breadth_first_search(1))[0])
row('immutable girth', lambda: I.girth())
row('loop girth', lambda: L.girth())
row('loop complement', lambda: L.complement())
row('loop colouring', lambda: L.chromatic_number())
row('chromatic number', lambda: M.chromatic_number())
row('planar', lambda: M.is_planar())
row('complement', lambda: M.complement())
row('independent set', lambda: len(M.independent_set()))
row('colouring', lambda: sorted(sorted(c) for c in M.coloring()))
