# Generated from ../test_graph_multi_search.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3)# Sage 10.10. The graph algorithms on graphs with parallel edges, loops or no changes allowed.
import sys
sys.tracebacklimit = _sage_const_0 
def row(k, f):
    try:
        r = f()
    except Exception as e:
        r = type(e).__name__ + ": " + str(e).partition(".")[_sage_const_0 ]
    print(k, '=>', r)
M = Graph([(_sage_const_0 ,_sage_const_1 ,'a'),(_sage_const_0 ,_sage_const_1 ,'b'),(_sage_const_1 ,_sage_const_2 ,None),(_sage_const_2 ,_sage_const_3 ,None),(_sage_const_3 ,_sage_const_0 ,'c')], multiedges=True)
L = Graph([(_sage_const_0 ,_sage_const_0 ),(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_0 )], loops=True)
I = Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )], immutable=True)
row('sub', lambda: M.subgraph([_sage_const_0 ,_sage_const_1 ,_sage_const_2 ]).edges(sort=True))
row('sub label', lambda: M.subgraph(edges=[(_sage_const_0 ,_sage_const_1 ,'a')]).edges(sort=True))
row('sub pair', lambda: M.subgraph(edges=[(_sage_const_1 ,_sage_const_0 )]).edges(sort=True))
row('sub predicate', lambda: M.subgraph(edge_property=lambda e: e[_sage_const_2 ] != 'a').edges(sort=True))
row('sum', lambda: (M+M).size())
row('union', lambda: M.disjoint_union(L).edges(labels=False, sort=True))
row('times', lambda: (_sage_const_2 *L).edges(labels=False, sort=True))
row('regular', lambda: (M.is_regular(), L.is_regular()))
row('boundary', lambda: M.edge_boundary([_sage_const_0 ], sort=True))
row('depth first', lambda: sorted(M.depth_first_search(_sage_const_0 )))
row('breadth first', lambda: sorted(M.breadth_first_search(_sage_const_0 , report_distance=True)))
row('components', lambda: [H.size() for H in M.connected_components_subgraphs()])
def inplace():
    H = M.copy()
    return H.subgraph([_sage_const_0 ,_sage_const_1 ], inplace=True), H.edges(sort=True), H.allows_multiple_edges(), H.vertices()
row('in place', inplace)
row('immutable sub', lambda: I.subgraph([_sage_const_0 ,_sage_const_1 ]).edges())
row('immutable search', lambda: list(I.breadth_first_search(_sage_const_1 ))[_sage_const_0 ])
row('immutable girth', lambda: I.girth())
row('loop girth', lambda: L.girth())
row('loop complement', lambda: L.complement())
row('loop colouring', lambda: L.chromatic_number())
row('chromatic number', lambda: M.chromatic_number())
row('planar', lambda: M.is_planar())
row('complement', lambda: M.complement())
row('independent set', lambda: len(M.independent_set()))
row('colouring', lambda: sorted(sorted(c) for c in M.coloring()))