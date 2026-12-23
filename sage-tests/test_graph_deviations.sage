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
# the vertex None stays a vertex when a graph is reversed or oriented
def with_none(cls):
    g = cls([(0,1,5),(1,2,5)])
    g.relabel({1:None})
    return g


row(lambda: with_none(DiGraph).reverse().edges(sort=False))
row(lambda: DiGraph(with_none(Graph)).order())
# weights that depend on the direction: the path of least total, by every algorithm
def total(algorithm):
    g = Graph([(0,1),(1,2),(0,2)])
    cost = {(2,0): 9, (0,2): 1, (2,1): 1, (1,0): 1, (1,2): 9, (0,1): 9}
    return g.shortest_path(2, 0, weight_function=lambda e: cost[e[0],e[1]], algorithm=algorithm)


for a in ('Dijkstra_Bid', 'Dijkstra_NetworkX', 'Bellman-Ford_Boost'):
    row(lambda: total(a))
# a negative weight is refused by the Dijkstra algorithms
row(lambda: DiGraph([(0,1,2),(0,2,1),(2,1,-3)]).shortest_path(0, 1, by_weight=True, algorithm='Dijkstra_NetworkX'))
# opposite edges made one, more than ten vertices: the later vertex's label
row(lambda: all(l == b for a, b, l in DiGraph([(a,b,a) for a in reversed(range(20)) for b in range(20) if a != b]).to_undirected().edges(sort=True)))
# parallel edges out of opposite ones
row(lambda: Graph(DiGraph({0:{1:[3]},1:{0:[4]}})).size())
