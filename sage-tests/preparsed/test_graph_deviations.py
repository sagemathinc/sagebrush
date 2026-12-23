# Generated from ../test_graph_deviations.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_60 = Integer(60); _sage_const_4 = Integer(4); _sage_const_5 = Integer(5); _sage_const_9 = Integer(9); _sage_const_20 = Integer(20)# Where Sagebrush's answer is better than Sage 10.10's, or a refusal where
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
# the vertex None stays a vertex when a graph is reversed or oriented
def with_none(cls):
    g = cls([(_sage_const_0 ,_sage_const_1 ,_sage_const_5 ),(_sage_const_1 ,_sage_const_2 ,_sage_const_5 )])
    g.relabel({_sage_const_1 :None})
    return g


row(lambda: with_none(DiGraph).reverse().edges(sort=False))
row(lambda: DiGraph(with_none(Graph)).order())
# weights that depend on the direction: the path of least total, by every algorithm
def total(algorithm):
    g = Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_0 ,_sage_const_2 )])
    cost = {(_sage_const_2 ,_sage_const_0 ): _sage_const_9 , (_sage_const_0 ,_sage_const_2 ): _sage_const_1 , (_sage_const_2 ,_sage_const_1 ): _sage_const_1 , (_sage_const_1 ,_sage_const_0 ): _sage_const_1 , (_sage_const_1 ,_sage_const_2 ): _sage_const_9 , (_sage_const_0 ,_sage_const_1 ): _sage_const_9 }
    return g.shortest_path(_sage_const_2 , _sage_const_0 , weight_function=lambda e: cost[e[_sage_const_0 ],e[_sage_const_1 ]], algorithm=algorithm)


for a in ('Dijkstra_Bid', 'Dijkstra_NetworkX', 'Bellman-Ford_Boost'):
    row(lambda: total(a))
# a negative weight is refused by the Dijkstra algorithms
row(lambda: DiGraph([(_sage_const_0 ,_sage_const_1 ,_sage_const_2 ),(_sage_const_0 ,_sage_const_2 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_1 ,-_sage_const_3 )]).shortest_path(_sage_const_0 , _sage_const_1 , by_weight=True, algorithm='Dijkstra_NetworkX'))
# opposite edges made one, more than ten vertices: the later vertex's label
row(lambda: all(l == b for a, b, l in DiGraph([(a,b,a) for a in reversed(range(_sage_const_20 )) for b in range(_sage_const_20 ) if a != b]).to_undirected().edges(sort=True)))
# parallel edges out of opposite ones
row(lambda: Graph(DiGraph({_sage_const_0 :{_sage_const_1 :[_sage_const_3 ]},_sage_const_1 :{_sage_const_0 :[_sage_const_4 ]}})).size())