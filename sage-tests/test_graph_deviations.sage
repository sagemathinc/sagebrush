# Where Sagebrush's answer is better than Sage 10.10's, or a refusal where
# Sage's answer isn't defined: see test_graph_deviations.deviations.md.


def row(f):
    try:
        print(repr(f()))
    except Exception as e:
        print(type(e).__name__)


# exact lengths
row(lambda: Graph([(0,1,1/3),(1,2,1/3)]).distance(0,2,by_weight=True))
row(lambda: Graph([(0,1,2^60),(1,2,1/3)]).distance(0,2,by_weight=True))
# no shortest path: a negative cycle; and weights that have no order
row(lambda: DiGraph([(0,1,1),(1,0,-3)]).distance(0,1,by_weight=True))
row(lambda: Graph([(0,1,float('nan')),(1,2,1),(0,2,4)]).distance(0,2,by_weight=True))
row(lambda: Graph([(0,1,GF(5)(2))]).distance(0,1,by_weight=True))
# equal vertices are one vertex, and == is symmetric
row(lambda: Graph([(int(1),'a'),(float(1),'a')]).order())
row(lambda: [Graph([(0,1,None)],weighted=True) == Graph([(0,1,2)],weighted=True), Graph([(0,1,2)],weighted=True) == Graph([(0,1,None)],weighted=True)])
# a matrix that is no adjacency matrix of a graph
row(lambda: Graph(matrix([[0,1],[0,0]]),format='adjacency_matrix'))
# the 0-cube, and a loop in a dig6 string
row(lambda: graphs.CubeGraph(0).order())
row(lambda: DiGraph('A_').edges(sort=True))
# multigraphs are refused, not merged
row(lambda: Graph({0:[1,1]}).size())
row(lambda: Graph(matrix([[0,2],[2,0]])))
