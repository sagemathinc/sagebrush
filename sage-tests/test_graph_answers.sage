# Graphs: relabel, labels of multigraphs, None as a vertex, weights along a
# path, incidence matrices, hashes. The .out is Sage 10.10's.


def row(f):
    try:
        print(repr(f()))
    except Exception as e:
        print(type(e).__name__)


def relabelled(edges, *args):
    g = Graph(edges)
    g.relabel(*args)
    return g.edges(sort=True), g.degree()


# relabel: the vertices are numbered in the graph's order, integers sorted
row(lambda: Graph([(1,0),(0,2)]).relabel(inplace=False).degree())
row(lambda: DiGraph([(1,0),(0,2)]).relabel(inplace=False).in_degree())
row(lambda: relabelled([(1,0),(0,2)]))
row(lambda: relabelled([(1,0),(0,2)], {0:5}))
row(lambda: relabelled([(1,0),(0,2)], [2,1,0]))
row(lambda: relabelled([('b','a'),('a','c')]))
row(lambda: relabelled([('b','a'),('a','c')], lambda v: v+'x'))
row(lambda: relabelled([('b','a'),('a','c')], ['x','y','z']))
# edges: the key is a function of what is returned; sort_vertices=False
g = Graph([(0,1,10),(1,2,1)])
row(lambda: g.edges(labels=False, sort=True, key=sum))
row(lambda: Graph([(0,1),(1,2)]).edges(labels=False, sort=True, key=sum))
row(lambda: g.edges(sort=True, key=lambda e: e[2]))
row(lambda: Graph(2).vertices(key=lambda v: -v))
row(lambda: Graph(2).vertices(sort=True, key=lambda v: -v))
row(lambda: g.edges(key=lambda e: e))
row(lambda: [Graph(2).vertices(), g.edges()])
row(lambda: Graph([(0,1),(1,2)]).edges(vertices=[1], labels=False, sort=True, sort_vertices=False))
row(lambda: Graph([(2,0),(1,0),(2,1)]).edges(labels=False, sort=True, sort_vertices=False))
row(lambda: Graph([('b','a'),('c','a')]).edges(labels=False, sort=True, sort_vertices=False))
row(lambda: DiGraph([(0,1),(1,2)]).edges(vertices=[1], labels=False, sort=True, sort_vertices=False))
# dictionaries
row(lambda: Graph({0:{1:2}}, format='dict_of_lists').edges(sort=True))
row(lambda: Graph({0:{1:2},1:[2]}, format='dict_of_lists').edges(sort=True))
row(lambda: Graph({0:{1:2},1:[2]}))
row(lambda: Graph({0:[1],1:{2:5}}, format='dict_of_dicts'))
for D in ({0:{1:[3]}}, {0:{1:[3]},1:{0:[3]}}, {0:{1:[3]},1:{0:[4]}}, {1:{0:[4]},0:{1:[3]}}, {0:{1:[3],2:5}}, {0:{1:[[3]]}}):
    row(lambda: Graph(D))
    row(lambda: [Graph(D).edge_label(0,1), Graph(D).edges(sort=True), Graph(D).allows_multiple_edges()])
row(lambda: Graph({0:{1:[]},1:{0:[4]}}).size())
row(lambda: Graph({0:{1:[3]}}, multiedges=False).edge_label(0,1))
row(lambda: Graph({0:{1:[3]}}) == Graph([(0,1,3)]))
row(lambda: [h.edge_label(0,1) for h in (Graph({0:{1:[3]}}).copy(), Graph(Graph({0:{1:[3]}})), DiGraph({0:{1:[3]}}).to_undirected(), Graph({0:{1:[3]}}).to_directed())])
row(lambda: DiGraph({0:{1:[3]}}).reverse().edge_label(1,0))
row(lambda: Graph({0:{1:[3]}}).minimum_outdegree_orientation())
C = dict(convert_empty_dict_labels_to_None=True)
row(lambda: [Graph({0:{1:{}}}, **C).edge_label(0,1), Graph({0:{1:{}}}).edge_label(0,1), DiGraph({0:{1:{}}}, **C).edge_label(0,1)])
row(lambda: Graph({0:{1:0,2:'',3:[],4:{5:6}}}, **C).edges(sort=True))
row(lambda: Graph([(0,1,{})], **C).edge_label(0,1))
row(lambda: [Graph({None:[1]}).order(), Graph({0:[None]}).order(), Graph({0:{None:3}}).edges(sort=True)])
# weighted orientations; loops allowed; immutable graphs
G = Graph([(0,1,'x')])
row(lambda: G.minimum_outdegree_orientation(True, lambda e: 1).size())
row(lambda: G.minimum_outdegree_orientation(False, lambda e: 1).size())
row(lambda: G.minimum_outdegree_orientation(True))
row(lambda: [Graph([(0,1)], immutable=i).minimum_outdegree_orientation(by_weight=b).is_immutable() for i in (True,False) for b in (True,False)])
row(lambda: Graph([(0,1)], loops=True).minimum_outdegree_orientation())
row(lambda: Graph([(0,1)], loops=True).minimum_outdegree_orientation(by_weight=True))


def key_then(new, **options):
    g = Graph(2, immutable=True, **options)
    d = {g: 1}
    g.allow_loops(new)
    return g in d, g.allows_loops(), g == Graph(2, immutable=True)


row(lambda: key_then(True))
row(lambda: key_then(False))
row(lambda: key_then(False, loops=True))


def h(label, **options):
    return hash(Graph([(0,1,label)], immutable=True, **options))


row(lambda: h([], weighted=True) == 0)
row(lambda: h([], hash_labels=True) == 0)
row(lambda: hash(Graph([(0,1,[])], weighted=True).copy(immutable=True)) == 0)
row(lambda: hash(Graph([(0,1,[])], hash_labels=True).copy(immutable=True)) == 0)
row(lambda: [h([]) == h(2), h([], weighted=True, hash_labels=False) == h(2, weighted=True, hash_labels=False)])
row(lambda: [h(1, weighted=True) == h(2, weighted=True), h(1, hash_labels=True) == h(2, hash_labels=True), h(1) == h(2)])
row(lambda: hash(Graph([(0,1,5)], weighted=True, immutable=True)) == hash(Graph([(1,0,5)], weighted=True, immutable=True)))
# the vertex None


def with_none(cls=Graph):
    g = cls([(0,1),(1,2)])
    g.relabel({1:None})
    return g


row(lambda: [with_none().shortest_path(0,2), with_none().shortest_paths(0)[2], with_none().distance(0,2)])
row(lambda: [with_none().copy().order(), with_none() == with_none().copy(), with_none(DiGraph).copy(immutable=True).order()])
row(lambda: with_none().relabel({None:7}, inplace=False).edges(sort=True))


def without():
    g = with_none()
    g.delete_vertex(None)
    return g.order(), g.size()


row(without)
# None as the end of an edge is a new vertex, the least that is free
for edges in ([(0,None)], [(None,0)], [(0,None,3)], [(1,None)], [(0,1),(1,None)], [(None,None)], [('cat',None)], [((0,1),None)], ['ab'], ['cat']):
    row(lambda: Graph(edges).edges(sort=False))
    row(lambda: DiGraph(edges).edges(sort=False))
for args in ((0,None), (None,0), (None,None), (0,None,3), ('cat',None), ('ab',None), ('cat',None,'L'), ((0,1),None), ((0,1,5),None), ((0,1),None,'L'), ((0,1,2,3),), (0,)):
    def added():
        g = DiGraph([[0,1],[]])
        g.add_edge(*args)
        return g.order(), g.edges(sort=False)
    row(added)


def added_vertices():
    g = Graph(2)
    return g.add_vertices([None,2,None]), g.add_vertices([7]), g.order()


row(added_vertices)
# a label given apart from a pair: the pair is one vertex
X = Graph([(0,1,'x')])
row(lambda: [X.has_edge((0,1), label='x'), X.has_edge((0,1), label='y'), X.has_edge((0,1,'x'), label='y'), X.has_edge((0,1)), X.has_edge((0,1,'x')), X.has_edge((0,1,'y'))])


def deleted(*args, **options):
    g = Graph([(0,1,'x'),('c','a','t')])
    g.delete_edge(*args, **options)
    return g.size()


row(lambda: [deleted((0,1), label='y'), deleted((0,1), label='x'), deleted((0,1)), deleted((0,1,'x')), deleted('cat')])
# two opposite edges made one: the label from the later vertex
for edges in ([(1,0,4),(0,1,7)], [(0,1,7),(1,0,4)], [(1,0,4),(0,1,7),(2,1,5),(1,2,8),(3,0,1),(0,3,2)], [('b','a',4),('a','b',7)], [('a','b',7),('b','a',4)]):
    row(lambda: [Graph(DiGraph(edges, weighted=True)).edges(sort=True), DiGraph(edges).to_undirected().edges(sort=True)])
# De Bruijn digraphs: words with commas where a letter is longer
row(lambda: [(d.order(), d.size()) for d in (digraphs.DeBruijn(12,2), digraphs.DeBruijn(12,1), digraphs.DeBruijn(['a','ab','b'],2))])
row(lambda: digraphs.DeBruijn(11,2).has_edge('0,10','10,0','0'))
row(lambda: digraphs.DeBruijn(11,2).vertices(sort=True)[:14])
row(lambda: digraphs.DeBruijn(['a','bb'],2).edges(sort=True))
row(lambda: digraphs.DeBruijn([(1,2),'x'],2).vertices(sort=True))
row(lambda: digraphs.DeBruijn(['','a'],2).vertices(sort=True))
# incidence matrices: all columns oriented, or none


def incidence(columns, **options):
    return Graph(matrix(columns).transpose(), format='incidence_matrix', **options).edges(sort=True)


for columns in ([[1,1,0],[0,-1,1]], [[0,-1,1],[1,1,0]], [[1,1,0],[0,2,0]], [[1,-1,0],[0,2,0]], [[0,2,0],[1,-1,0]], [[1,-1,0],[0,1,-1]], [[1,-1,0],[0,0,0]], [[2,1]], [[-1,2]], [[-2,0]], [[3,0]], [[1/2,3/2]]):
    row(lambda: incidence(columns))
row(lambda: incidence([[1,-1],[1,-1]], multiedges=False))
row(lambda: Graph(matrix([[1,0],[1,-1],[0,1]])))
# negative weights
D = DiGraph([(0,1,2),(0,2,1),(2,1,-3)])
row(lambda: DiGraph([(0,1,-1)]).shortest_paths(0, by_weight=True))
row(lambda: sorted(D.shortest_paths(0, by_weight=True).items()))
row(lambda: sorted(D.shortest_paths(0, weight_function=lambda e: e[2]).items()))
row(lambda: D.shortest_path(0, 1, by_weight=True))
row(lambda: D.distance(0, 1, by_weight=True))
row(lambda: DiGraph([(0,1,2),(1,0,-3)]).shortest_paths(0, by_weight=True))
row(lambda: Graph([(0,1,-1)]).shortest_paths(0, by_weight=True))
row(lambda: DiGraph([(0,1,2),(2,3,-3)]).distance(0, 1, by_weight=True))
# weights as the path goes along the edges
f = lambda e: e[0]+1
T = Graph([(0,1),(1,2),(0,2)])
row(lambda: [Graph([(0,1)]).distance(1, 0, weight_function=f), Graph([(0,1)]).distance(0, 1, weight_function=f), T.distance(2, 0, weight_function=f), T.shortest_path(2, 0, weight_function=f)])
row(lambda: [T.distance(2, 0, weight_function=f, check_weight=False), sorted(T.shortest_paths(2, weight_function=f).items())])


def along(step):
    # every way through a grid, a step to a larger vertex costing step, else 1
    g = graphs.Grid2dGraph(3, 3)
    g.relabel()
    cost = lambda e: step if e[0] < e[1] else 1
    return [[g.distance(u, v, weight_function=cost) for v in range(9)] for u in range(9)]


row(lambda: along(3))
# check_weight=False: only the edges that are met need a weight
W = Graph([(0,1,1),(2,3,'x')])
w = lambda e: int(e[2])
row(lambda: [W.distance(0, 1, weight_function=w, check_weight=False), W.shortest_path(0, 1, weight_function=w, check_weight=False), W.distance(0, 1, by_weight=True, check_weight=False)])
row(lambda: W.distance(0, 1, weight_function=w))
row(lambda: W.distance(2, 3, weight_function=w, check_weight=False))
row(lambda: W.distance(0, 1, weight_function=lambda e: 1//0))
# from a vertex to itself
row(lambda: [G.distance(0, 0, by_weight=True), G.shortest_path(0, 0, by_weight=True), G.distance(0, 0, weight_function=w), DiGraph([(0,1,1),(1,0,-5)]).distance(0, 0, by_weight=True)])
row(lambda: G.distance(5, 5, by_weight=True))
# each method's algorithms, and the cutoff
P = Graph([(0,1),(1,2)])
for a in (None, 'BFS', 'BFS_Bid', 'Dijkstra', 'Dijkstra_Bid', 'Dijkstra_Boost', 'Dijkstra_NetworkX', 'Dijkstra_Bid_NetworkX', 'Bellman-Ford_Boost'):
    for b in (False, True):
        row(lambda: P.shortest_path(0, 2, by_weight=b, algorithm=a))
        row(lambda: sorted(P.shortest_paths(0, by_weight=b, algorithm=a, cutoff=1).items()))
