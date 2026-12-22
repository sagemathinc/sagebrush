# Generated from ../test_graph_deviations.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_60 = Integer(60); _sage_const_4 = Integer(4); _sage_const_5 = Integer(5)# Where Sagebrush's answer is better than Sage 10.10's, or a refusal where
# Sage's answer isn't defined: see test_graph_deviations.deviations.md.


def row(f):
    try:
        print(repr(f()))
    except Exception as e:
        print(type(e).__name__)


# exact lengths
row(lambda: Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 /_sage_const_3 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_1 /_sage_const_3 )]).distance(_sage_const_0 ,_sage_const_2 ,by_weight=True))
row(lambda: Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 **_sage_const_60 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_1 /_sage_const_3 )]).distance(_sage_const_0 ,_sage_const_2 ,by_weight=True))
# no shortest path: a negative cycle; and weights that have no order
row(lambda: DiGraph([(_sage_const_0 ,_sage_const_1 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_0 ,-_sage_const_3 )]).distance(_sage_const_0 ,_sage_const_1 ,by_weight=True))
row(lambda: Graph([(_sage_const_0 ,_sage_const_1 ,float('nan')),(_sage_const_1 ,_sage_const_2 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_2 ,_sage_const_4 )]).distance(_sage_const_0 ,_sage_const_2 ,by_weight=True))
row(lambda: Graph([(_sage_const_0 ,_sage_const_1 ,GF(_sage_const_5 )(_sage_const_2 ))]).distance(_sage_const_0 ,_sage_const_1 ,by_weight=True))
# equal vertices are one vertex, and == is symmetric
row(lambda: Graph([(int(_sage_const_1 ),'a'),(float(_sage_const_1 ),'a')]).order())
row(lambda: [Graph([(_sage_const_0 ,_sage_const_1 ,None)],weighted=True) == Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 )],weighted=True), Graph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 )],weighted=True) == Graph([(_sage_const_0 ,_sage_const_1 ,None)],weighted=True)])
# a matrix that is no adjacency matrix of a graph
row(lambda: Graph(matrix([[_sage_const_0 ,_sage_const_1 ],[_sage_const_0 ,_sage_const_0 ]]),format='adjacency_matrix'))
# the 0-cube, and a loop in a dig6 string
row(lambda: graphs.CubeGraph(_sage_const_0 ).order())
row(lambda: DiGraph('A_').edges(sort=True))
# multigraphs are refused, not merged
row(lambda: Graph({_sage_const_0 :[_sage_const_1 ,_sage_const_1 ]}).size())
row(lambda: Graph(matrix([[_sage_const_0 ,_sage_const_2 ],[_sage_const_2 ,_sage_const_0 ]])))