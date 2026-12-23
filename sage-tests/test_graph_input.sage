# Graph and DiGraph: input formats, loops, weights, immutability, shortest paths, generators (audits B282 and B163), as Sage 10.10.


def t(f):
    try:
        print(repr(f()))
    except Exception as e:
        print(type(e).__name__)


class V:
    def __repr__(self): return 'v'
def S(g): return (g.vertices(sort=False), [tuple(e) for e in g.edges(sort=True,key=str)], g.allows_loops(), g.allows_multiple_edges(), g.weighted(), g.name())

t(lambda: (DiGraph(Graph([(0,1)])).shortest_path(1,0)))
t(lambda: (Graph(matrix([[1]]), format='weighted_adjacency_matrix').edge_label(0,0)))
t(lambda: (Graph(matrix([[0,1],[1,0]]), format='seidel_adjacency_matrix').size()))
t(lambda: (Graph([[0,1],[(0,1),(1,2)]], format='vertices_and_edges').order()))
t(lambda: (Graph({0:[1],2:{3:4}}).edge_label(2,3)))
t(lambda: (Graph([(V(),V())]).size()))
t(lambda: (list(Graph([(0,1)]).edges(vertices=[2], sort=True))))
t(lambda: (Graph([(0,1,'x')]).has_edge(0,1,'y')))
t(lambda: (Graph(1,pos={0:(0,0)}).get_pos()))
t(lambda: (Graph([(0,1,'x')]) == Graph([(0,1,'y')])))
t(lambda: (Graph([(0,1)],weighted=True) == Graph([(0,1)],weighted=False)))
t(lambda: (Graph([(0,1,1/2)],weighted=True).laplacian_matrix().list()))
t(lambda: (DiGraph([(0,1)]).laplacian_matrix().list()))
t(lambda: graphs.WheelGraph(2).size())
t(lambda: graphs.GridGraph([]).order())
t(lambda: (digraphs.DeBruijn(1,0).order()))
t(lambda: (list(digraphs.DeBruijn(1,1,vertices='integers').vertices(sort=True))))
t(lambda: (Graph([(0,0)],loops=False).size()))
t(lambda: Graph(-1).order())
t(lambda: (Graph(1,format='bogus').order()))
t(lambda: (Graph([(0,1,2,3)]).size()))
t(lambda: (Graph([(None,1)]).size()))
t(lambda: Graph('A_').size())
t(lambda: (Graph([[0,1],lambda u,v: u!=v],format='rule').size()))
t(lambda: (repr(Graph([(0,1)],name=7))))
t(lambda: (Graph([(0,1)]).weighted_adjacency_matrix(sparse=True)))
t(lambda: (Graph(1).distance(0,1)))
t(lambda: (Graph([(0,1)]).distance(0,1,weight_function=lambda e: 2)))
t(lambda: (DiGraph([(0,1,-1)]).shortest_path(0,1,by_weight=True,algorithm='Bellman-Ford_Boost')))
t(lambda: Graph(1).shortest_paths(0))
t(lambda: (Graph([(0,1,1),(2,3,'x')]).distance(0,1,by_weight=True)))
t(lambda: (Graph([(0,1,GF(5)(2)),(1,2,1)]).distance(0,2,by_weight=True)))
t(lambda: (list(Graph([(1,2)]).vertices(sort=True,key=lambda v: -v))))
t(lambda: hash(Graph(1)))
t(lambda: (hash(Graph(1,immutable=True))==hash(Graph(1,immutable=True))))
t(lambda: (Graph([(0,1,2)], weighted=True).spanning_trees_count()))
t(lambda: (Graph([[0,1,2],[(0,1),(1,2)]], format="vertices_and_edges").spanning_trees_count()))
t(lambda: (graphs.GridGraph([2,2]).get_pos(), graphs.HouseGraph().get_pos()))
t(lambda: Graph().spanning_trees_count())
t(lambda: (Graph([(0,1)]).spanning_trees_count(root_vertex=0), DiGraph([(0,1)]).spanning_trees_count(root_vertex=0)))
t(lambda: (S(Graph([(0,1),(0,1)]))))
t(lambda: (S(Graph([(0,1),(1,0)]))))
t(lambda: (S(Graph([(0,1,'a'),(0,1,'b')]))))
t(lambda: (S(Graph([(0,1,'a'),(0,1,'b')],multiedges=False))))
t(lambda: (S(Graph([(0,1),(0,1)],multiedges=False))))
t(lambda: (S(DiGraph([(0,1),(1,0),(0,1)],multiedges=False))))
t(lambda: (S(DiGraph([(0,1),(1,0)]))))
t(lambda: (S(DiGraph([(0,1),(0,1)]))))
t(lambda: (S(Graph({0:[1],1:[0]}))))
t(lambda: (S(Graph({0:[1,1]},multiedges=False))))
t(lambda: (S(DiGraph({0:[1],1:[0]}))))
t(lambda: (S(Graph({0:{1:'a'},1:{0:'b'}}))))
t(lambda: (S(Graph({0:{1:['a','b']}},multiedges=False))))
t(lambda: S(Graph({0:{1:[]}})))
t(lambda: (S(Graph({0:{1:7},2:[3]}))))
t(lambda: (S(Graph({0:{1:7},2:()}))))
t(lambda: S(Graph({0:[0]})))
t(lambda: (S(Graph({0:[0]},loops=False))))
t(lambda: (S(Graph({0:{0:'a'}},loops=False))))
t(lambda: (S(Graph([(0,0)],loops=False))))
t(lambda: (S(Graph([(0,0)]))))
t(lambda: (S(DiGraph([(0,0)],loops=False))))
t(lambda: S(Graph(matrix([[1]]))))
t(lambda: (S(Graph(matrix([[0,2],[2,0]]),weighted=True))))
t(lambda: (S(Graph(matrix([[0,2],[2,0]]),multiedges=False))))
t(lambda: (S(Graph(matrix([[0,1],[1,0]]),weighted=True))))
t(lambda: (S(Graph(matrix([[0,-1],[-1,0]])))))
t(lambda: (S(Graph(matrix(QQ,[[0,1/2],[1/2,0]])))))
t(lambda: (S(Graph(matrix(QQ,[[0,1],[1,0]])))))
t(lambda: (S(DiGraph(matrix([[0,2],[0,0]]),weighted=True))))
t(lambda: (S(DiGraph(matrix([[0,1],[0,0]])))))
t(lambda: (S(DiGraph(matrix(QQ,[[0,1/2],[0,0]])))))
t(lambda: (S(DiGraph(matrix([[0,-1],[0,0]])))))
t(lambda: (S(Graph(matrix([[0,1],[0,0]])))))
t(lambda: (S(Graph(matrix([[0,1],[2,0]])))))
t(lambda: (S(Graph(matrix([[0,1,2]])))))
t(lambda: (S(Graph(matrix(GF(2),[[0,1],[1,0]])))))
t(lambda: (S(Graph(matrix(RR,[[0,1.5],[1.5,0]])))))
t(lambda: (S(Graph(matrix([[1]]),loops=False))))
t(lambda: (S(Graph(matrix(2,2,[0,1,1,0]),weighted=False))))
t(lambda: (S(Graph(matrix(0,0,[])))))
t(lambda: (S(Graph(matrix([[1]]), format='weighted_adjacency_matrix'))))
t(lambda: (S(Graph(matrix([[0,2],[2,0]]), format='weighted_adjacency_matrix'))))
t(lambda: (S(Graph(matrix([[0,2],[2,0]]), format='weighted_adjacency_matrix',weighted=False))))
t(lambda: (S(DiGraph(matrix([[0,2],[0,0]]), format='weighted_adjacency_matrix'))))
t(lambda: (S(Graph(matrix([[0,-1],[-1,0]]), format='adjacency_matrix'))))
t(lambda: (S(Graph(matrix([[0,2],[2,0]]), format='adjacency_matrix',weighted=True))))
t(lambda: (S(Graph(matrix([[1,0],[1,1],[0,1]]), format='incidence_matrix'))))
t(lambda: (S(Graph(matrix([[1,0],[1,1],[0,1]])))))
t(lambda: (S(Graph(matrix([[1,0],[-1,1],[0,-1]])))))
t(lambda: (S(Graph(matrix([[-1,0],[1,-1],[0,1]]),format='incidence_matrix'))))
t(lambda: (S(Graph(matrix([[2,0],[0,1]]), format='incidence_matrix'))))
t(lambda: (S(Graph(matrix([[2,1],[0,1]]), format='incidence_matrix'))))
t(lambda: (S(DiGraph(matrix([[-1,0],[1,-1],[0,1]]),format='incidence_matrix'))))
t(lambda: (S(DiGraph(matrix([[-1,0],[1,-1],[0,1]])))))
t(lambda: (S(DiGraph(matrix([[1,0],[1,1],[0,1]]),format='incidence_matrix'))))
t(lambda: (S(Graph(matrix([[1,1,1],[1,1,0]])))))
t(lambda: (S(Graph(matrix([[1],[1],[1]]), format='incidence_matrix'))))
t(lambda: (S(Graph(matrix([[0,1],[1,0]]), format='seidel_adjacency_matrix'))))
t(lambda: (S(Graph(matrix([[0,-1],[-1,0]]), format='seidel_adjacency_matrix'))))
t(lambda: (S(Graph(matrix([[0,2],[2,0]]), format='seidel_adjacency_matrix'))))
t(lambda: (S(Graph(matrix([[1,1],[1,0]]), format='seidel_adjacency_matrix'))))
t(lambda: (S(DiGraph(matrix([[0,-1],[-1,0]]), format='seidel_adjacency_matrix'))))
t(lambda: (S(Graph([[0,1],[(0,1),(1,2)]], format='vertices_and_edges'))))
t(lambda: (S(Graph([[0,1,2],[(0,1),(1,2)]]))))
t(lambda: (S(Graph([[0,1],[(0,1,'a')]]))))
t(lambda: (S(Graph([[0,1],[2,3]]))))
t(lambda: (S(Graph(([0,1],[(0,1)])))))
t(lambda: (S(Graph([(0,1),(2,3)]))))
t(lambda: (S(Graph([[0,1],[]]))))
t(lambda: (S(Graph([[0,1,2],[]]))))
t(lambda: (S(Graph([[0,1,2],[3,4,5]]))))
t(lambda: (S(Graph([[0,1],[1,2],[2,0]]))))
t(lambda: (S(Graph([range(3),[(0,1)]]))))
t(lambda: (S(DiGraph([[0,1,2],[(0,1),(1,2)]]))))
t(lambda: (S(Graph([[(0,1),(2,3)],[((0,1),(2,3))]]))))
t(lambda: (S(Graph([[],[]]))))
t(lambda: S(Graph([])))
t(lambda: (S(Graph([[0,1],[(0,1),(0,1)]]))))
t(lambda: (S(Graph([[0,1],[(0,1),(0,1)]],format='vertices_and_edges',multiedges=False))))
t(lambda: (S(Graph([[0,1],[(0,0)]],loops=False))))
t(lambda: (S(Graph([[0,1],lambda u,v: u!=v],format='rule'))))
t(lambda: (S(Graph([[0,1,2],lambda u,v: u<v]))))
t(lambda: (S(Graph([[0,1,2],lambda u,v: u<=v]))))
t(lambda: (S(DiGraph([[0,1,2],lambda u,v: u<=v]))))
t(lambda: (S(Graph([[0,1,2],lambda u,v: u<=v],loops=True))))
t(lambda: (S(Graph([[0,1,2],lambda u,v: u<=v],loops=False))))
t(lambda: (S(DiGraph([[0,1,2],lambda u,v: u<=v],loops=False))))
t(lambda: (S(Graph([GF(5),lambda u,v: u!=v and (u-v).is_square()]))))
t(lambda: (S(Graph([(0,1,2,3)]))))
t(lambda: (S(Graph([(0,)]))))
t(lambda: (S(Graph([0,1,2]))))
t(lambda: S(Graph(1.5)))
t(lambda: S(Graph(-1)))
t(lambda: S(Graph(True)))
t(lambda: S(Graph(QQ(3))))
t(lambda: (S(Graph(1,format='bogus'))))
t(lambda: (S(Graph(3,format='int'))))
t(lambda: (S(Graph(None,format='int'))))
t(lambda: (S(Graph({0:[1]},format='dict_of_lists'))))
t(lambda: (S(Graph({0:{1:2}},format='dict_of_dicts'))))
t(lambda: (S(Graph({0:[1]},format='dict_of_dicts'))))
t(lambda: (S(Graph([(0,1)],format='list_of_edges'))))
t(lambda: (S(Graph(((0,1),(1,2))))))
t(lambda: (S(Graph({(0,1),(1,2)}))))
t(lambda: (S(Graph(iter([(0,1)])))))
t(lambda: (S(Graph([(0,1)],data=[(2,3)]))))
t(lambda: S(Graph(bogus=1)))
t(lambda: (S(Graph([(0,1)],name=7))))
t(lambda: S(Graph(loops=True)))
t(lambda: (S(Graph(multiedges=False,loops=False))))
t(lambda: S(Graph('A_')))
t(lambda: S(Graph('IheA@GUAo')))
t(lambda: (S(Graph('A_',format='graph6'))))
t(lambda: S(DiGraph('CW')))
t(lambda: S(Graph('A_\nA?')))
t(lambda: S(Graph('A')))
t(lambda: S(Graph('A_A')))
t(lambda: S(Graph('A ')))
t(lambda: S(Graph('?')))
t(lambda: S(Graph('>>graph6<<A_')))
t(lambda: S(Graph('A~')))
t(lambda: S(DiGraph(':An')))
t(lambda: S(Graph('~?@'+'?'*350)))
t(lambda: (S(DiGraph(Graph([(0,1)])))))
t(lambda: (S(DiGraph(Graph([(0,1,'a'),(2,2)])))))
t(lambda: (S(Graph(DiGraph([(0,1),(1,0)])))))
t(lambda: (S(Graph(DiGraph([(0,1,'a'),(1,0,'b')])))))
t(lambda: (S(Graph(DiGraph([(0,1,'a'),(1,2,'b')])))))
t(lambda: (S(Graph(DiGraph([(0,1),(1,0)]),multiedges=False))))
t(lambda: (S(Graph(Graph([(0,1)],weighted=True,loops=True,name='z',pos={0:(0,0),1:(1,1)})))))
t(lambda: (Graph(Graph([(0,1)],pos={0:(0,0),1:(1,1)})).get_pos()))
t(lambda: (S(Graph(Graph([(0,1),(2,2)]),loops=False))))
t(lambda: (S(Graph(Graph([(0,1)]),name='q'))))
t(lambda: (S(Graph(Graph([(0,1)],weighted=True),weighted=False))))
t(lambda: (S(DiGraph(Graph([(0,1)],name='z')))))
t(lambda: (Graph(2,pos={0:(0,0)}).get_pos()))
t(lambda: (Graph(2,pos={0:(0,0),5:(1,1)}).get_pos()))
t(lambda: (DiGraph(1,pos={0:(0,0)}).get_pos()))
t(lambda: (Graph(1,pos={}).get_pos()))
t(lambda: (repr(Graph(loops=True)), repr(DiGraph(2,loops=True))))
t(lambda: (S(digraphs.DeBruijn(2,1)), repr(digraphs.DeBruijn(2,1))))
t(lambda: (S(Graph([(0,1)],weighted=True,loops=True).to_directed())))
t(lambda: (S(Graph({0:[0,1]}).relabel({0:5,1:6},inplace=False))))
t(lambda: (hash(Graph([(0,1)],immutable=True))==hash(Graph([(1,0)],immutable=True)), hash(Graph([(0,1,'a')],immutable=True))==hash(Graph([(0,1,'b')],immutable=True)), Graph([(0,1,'a')],immutable=True)==Graph([(0,1,'b')],immutable=True)))
t(lambda: (len({Graph([(0,1)],immutable=True),Graph([(0,1)],immutable=True)})))
t(lambda: hash(DiGraph(1)))
t(lambda: {Graph(1):2})
t(lambda: (hash(Graph([(0,1)],weighted=True,immutable=True))==hash(Graph([(0,1)],immutable=True))))
t(lambda: (Graph([(0,1,'x')]) == Graph([(0,1,'y')]), DiGraph([(0,1,'x')]) == DiGraph([(0,1,'y')])))
t(lambda: (Graph([(0,1,1)],weighted=True) == Graph([(0,1,2)],weighted=True), Graph([(0,1,1)],weighted=True) == Graph([(0,1,1)],weighted=True)))
t(lambda: (Graph([(0,1)],weighted=False) == Graph([(0,1)]), Graph(2,weighted=True)==Graph(2)))
t(lambda: (Graph(1,loops=True)==Graph(1), Graph(1,name='a')==Graph(1,name='b'), Graph([(0,1)])==DiGraph([(0,1)]), Graph()==0, Graph()!=Graph()))
t(lambda: (Graph([(0,1)],immutable=True)==Graph([(0,1)])))
t(lambda: (Graph([(0,1)],pos={0:(0,0),1:(0,1)})==Graph([(0,1)])))
t(lambda: (Graph([(0,1)]) == Graph([(int(0),float(1))]), Graph(2)==Graph(3), Graph(['a']) if False else 0))
t(lambda: (Graph([(0,1)]) < Graph([(0,1)])))
t(lambda: ([list(Graph([(0,1),(1,2),(2,3)]).edges(vertices=v, sort=True)) for v in ([2],[0],[0,1],[],[9],None)]))
t(lambda: (list(Graph([(0,1),(1,2),(2,3)]).edges(vertices=2, sort=True))))
t(lambda: ([list(DiGraph([(0,1),(1,2),(2,3)]).edges(vertices=v, sort=True)) for v in ([2],[0],[0,1],[],[9])]))
t(lambda: (list(Graph([(0,1),(1,2),(2,3)]).edges(sort=True,key=lambda e:-e[0]))))
t(lambda: (list(Graph([(0,1),(1,2),(2,3)]).edges(sort=False,key=lambda e:-e[0]))))
t(lambda: (list(Graph([(2,1),(1,0)]).edges(sort=True,labels=False,vertices=[1]))))
t(lambda: (list(Graph([(3,1,'b'),(1,0,'a')]).edge_iterator(vertices=[1]))))
t(lambda: (list(Graph([(3,1),(1,0)]).vertices(sort=True,degree=1)), Graph(3).vertices(sort=False,vertex_property=lambda v: v>0)))
t(lambda: (Graph([(3,1),(1,0)]).vertices(sort=False,key=lambda v:-v)))
t(lambda: (list(DiGraph([(0,1,'a')]).edges(sort=True,vertices=[0,0]))))
t(lambda: (Graph([(0,1,'x')]).has_edge((0,1,2,3))))
t(lambda: (Graph([(0,1,'x')]).has_edge((0,))))
t(lambda: (Graph([(0,1)]).has_edge(0,1,'x'), Graph([(0,1)]).has_edge([0],1)))
t(lambda: (Graph([(0,1,'x')]).edge_label(1,0), Graph([(0,1,'x')]).edge_label((0,1)) if False else 0))
t(lambda: (Graph(1).distance(1,0)))
t(lambda: (Graph(1).distance(5,5)))
t(lambda: (Graph(1).shortest_path(0,1), ))
t(lambda: (Graph(1).shortest_path(1,0)))
t(lambda: (Graph(1).shortest_path(1,1)))
t(lambda: (Graph(2).distance(0,1), Graph(2).shortest_path(0,1), Graph(2).distance(0,0), Graph(2).shortest_path(0,0)))
t(lambda: (Graph(2).distance(0,1,by_weight=True), Graph(2).shortest_path(0,1,by_weight=True), Graph(2).distance(0,0,by_weight=True), Graph(2).shortest_path(0,0,by_weight=True)))
t(lambda: (Graph([(0,1,-1)]).distance(0,1,by_weight=True)))
t(lambda: (Graph([(0,1,-1)]).shortest_path(0,1,by_weight=True)))
t(lambda: (DiGraph([(0,1,-1)]).shortest_path(0,1,by_weight=True), DiGraph([(0,1,-1)]).distance(0,1,by_weight=True)))
t(lambda: (DiGraph([(0,1,2),(0,2,1),(2,1,-3)]).distance(0,1,by_weight=True)))
t(lambda: (DiGraph([(0,1,2),(0,2,1),(2,1,-3)]).shortest_path(0,1,by_weight=True)))
t(lambda: (Graph([(0,1,'x')]).distance(0,1,by_weight=True)))
t(lambda: (Graph([(0,1,'x')]).shortest_path(0,1,by_weight=True)))
t(lambda: (Graph([(0,1,1),(2,3,'x')]).shortest_path(0,1,by_weight=True)))
t(lambda: (Graph([(0,1,1),(2,3,'x')]).shortest_path(0,1,by_weight=True,check_weight=False)))
t(lambda: (Graph([(0,1)]).shortest_path(0,1,weight_function=lambda e: 2), Graph([(0,1,5),(1,2,5),(0,2,20)]).distance(0,2,weight_function=lambda e: e[2])))
t(lambda: (Graph([(0,1,5),(1,2,5),(0,2,20)]).distance(0,2,by_weight=False,weight_function=lambda e: e[2])))
t(lambda: (Graph([(0,1,True)]).distance(0,1,by_weight=True)))
t(lambda: (Graph([(0,1,3),(0,2,1),(2,1,1)],weighted=True).distance(0,1), Graph([(0,1,3),(0,2,1),(2,1,1)],weighted=True).shortest_path(0,1)))
t(lambda: (Graph([(0,1,2^70)]).distance(0,1,by_weight=True)))
t(lambda: ([Graph([(0,1,1),(1,2,1)]).distance(0,2,by_weight=True,algorithm=a) for a in ['Dijkstra_Bid','Dijkstra_NetworkX','Bellman-Ford_Boost','BFS','BFS_Bid']]))
t(lambda: (Graph([(0,1,1),(1,2,1)]).distance(0,2,by_weight=True,algorithm='bogus')))
t(lambda: ([Graph([(0,1),(1,2),(2,3)]).distance(0,2,algorithm=a) for a in ['BFS','BFS_Bid','Dijkstra_Bid','Dijkstra_NetworkX','Bellman-Ford_Boost']]))
t(lambda: (Graph([(0,1,1),(1,2,1),(0,2,5)]).shortest_paths(0,by_weight=True), DiGraph([(0,1),(1,2)]).shortest_paths(1)))
t(lambda: Graph(1).shortest_paths(5))
t(lambda: ([(graphs.WheelGraph(n).order(),graphs.WheelGraph(n).size()) for n in range(1,7)]))
t(lambda: graphs.WheelGraph(0))
t(lambda: graphs.WheelGraph(-1))
t(lambda: ([graphs.WheelGraph(n).edges(sort=True,labels=False) for n in (1,2,3)]))
t(lambda: ([(graphs.CycleGraph(n).order(),graphs.CycleGraph(n).size()) for n in range(0,5)]))
t(lambda: graphs.CycleGraph(-1))
t(lambda: ([(graphs.PathGraph(n).order(),graphs.PathGraph(n).size()) for n in range(0,5)]))
t(lambda: graphs.PathGraph(-1))
t(lambda: ([(graphs.CompleteGraph(n).order(),graphs.CompleteGraph(n).size()) for n in range(0,5)]))
t(lambda: graphs.CompleteGraph(-1))
t(lambda: ([(graphs.StarGraph(n).order(),graphs.StarGraph(n).size()) for n in range(0,5)]))
t(lambda: (S(graphs.GridGraph([])), S(graphs.GridGraph([1])), S(graphs.GridGraph([3])), repr(graphs.GridGraph([2,3]))))
t(lambda: graphs.GridGraph([0]))
t(lambda: (graphs.GridGraph([2,-1])))
t(lambda: (graphs.Grid2dGraph(0,2)))
t(lambda: (S(graphs.Grid2dGraph(1,2)), graphs.Grid2dGraph(2,2).get_pos()))
t(lambda: (graphs.GridGraph([2,3]).get_pos(), graphs.GridGraph([3]).get_pos(), graphs.GridGraph([2,2,2]).get_pos()))
t(lambda: (S(digraphs.DeBruijn(2,1,vertices='bogus'))))
t(lambda: (S(digraphs.DeBruijn(2,-1))))
t(lambda: (S(digraphs.DeBruijn('ab',2)), S(digraphs.DeBruijn(['a','bb'],1))))
t(lambda: (S(digraphs.DeBruijn(11,1))))
t(lambda: S(digraphs.Circuit(-1)))
t(lambda: (graphs.HouseGraph().get_pos(), graphs.HouseXGraph().get_pos(), graphs.DiamondGraph().get_pos()))
t(lambda: (S(graphs.CompleteBipartiteGraph(0,2)), S(graphs.CompleteBipartiteGraph(1,1))))
t(lambda: (graphs.CompleteBipartiteGraph(-1,2)))
t(lambda: (graphs.RandomGNP(5,2)))
t(lambda: (graphs.RandomGNP(-1,0.5)))
t(lambda: ([graphs.RandomGNP(5,p).size() for p in (0,1)]))
t(lambda: (Graph([(0,1)]).name(7), Graph(0,name=None).name(), Graph(1,name='').name()))
t(lambda: (S(Graph({0:[1]},weighted=True)), S(Graph([(0,1,2)],weighted=True))))
t(lambda: (Graph([(0,1)],weighted=True).adjacency_matrix(), Graph([(0,1,2)],weighted=True).adjacency_matrix()))
t(lambda: (S(Graph(matrix(RR,[[0,1],[1,0]])))))
t(lambda: (S(Graph(matrix(RDF,[[0,1],[1,0]])))))
t(lambda: (S(Graph(matrix(SR,[[0,1],[1,0]])))))
t(lambda: (S(Graph(matrix(QQ,[[0,1/2],[1/2,0]]),weighted=False))))
t(lambda: (S(Graph(matrix([[0,-1],[-1,0]]),weighted=False))))
t(lambda: (S(DiGraph(matrix([[0,1],[0,0]]),weighted=True))))
t(lambda: (S(DiGraph(matrix(QQ,[[0,1],[0,0]])))))
t(lambda: (S(DiGraph(matrix(RR,[[0,1],[0,0]])))))
t(lambda: (S(DiGraph(matrix([[0,1],[-1,0]])))))
t(lambda: (S(DiGraph(matrix([[2]]),loops=False))))
t(lambda: (S(DiGraph(matrix([[0,1,0]])))))
t(lambda: (S(Graph(matrix([[1]]),format='weighted_adjacency_matrix',loops=False))))
t(lambda: (S(Graph(matrix([[0,1/2],[1/2,0]]),multiedges=False))))
t(lambda: (S(DiGraph(matrix([[0,2],[0,0]]),multiedges=False))))
t(lambda: (S(Graph(matrix([[1,0],[1,0]]),format='incidence_matrix'))))
t(lambda: (S(Graph(matrix([[2]]),format='incidence_matrix',loops=False))))
t(lambda: (S(Graph(matrix([[1,1],[1,1]]),format='incidence_matrix',multiedges=False))))
t(lambda: (S(DiGraph(matrix([[-1],[-1]]),format='incidence_matrix'))))
t(lambda: (S(DiGraph(matrix([[-2],[2]]),format='incidence_matrix'))))
t(lambda: (S(Graph(matrix([[3],[1]]),format='incidence_matrix'))))
t(lambda: (S(DiGraph(matrix([[0],[2]]),format='incidence_matrix'))))
t(lambda: (S(DiGraph(matrix([[0],[0]]),format='incidence_matrix'))))
t(lambda: (S(Graph(matrix(3,0,[])))))
t(lambda: (S(Graph(matrix([[-2],[2]]),format='incidence_matrix'))))
t(lambda: (S(Graph(matrix([[1],[-1]]),format='incidence_matrix'))))
t(lambda: (S(Graph(matrix([[-1],[-1]]),format='incidence_matrix'))))
t(lambda: (S(Graph({0:{1:['a'],2:'b'}}))))
t(lambda: (S(Graph({0:{1:'b',2:['a']}}))))
t(lambda: S(Graph({0:{1:{}}})))
t(lambda: (S(Graph({0:{1:{}}},convert_empty_dict_labels_to_None=False))))
t(lambda: (S(Graph({0:{1:'a'},1:{0:'b',2:'c'}}))))
t(lambda: S(Graph({0:1})))
t(lambda: S(Graph({0:'ab'})))
t(lambda: S(Graph({0:{1:None}})))
t(lambda: S(Graph({})))
t(lambda: (S(Graph({0:{1:'a'}},weighted=True))))
t(lambda: (S(Graph({0:{},1:{}}))))
t(lambda: (S(Graph({0:[],1:{}}))))
t(lambda: ([Graph([(0,1,2)],weighted=True) == Graph([(0,1,x)],weighted=True) for x in (1,2,None,'a')]))
t(lambda: ([Graph([(0,1,'a')],weighted=True) == Graph([(0,1,x)],weighted=True) for x in (1,2,None,'a')]))
t(lambda: ([Graph([(0,1,2),(1,2,3)],weighted=True) == Graph([(0,1,3),(1,2,2)],weighted=True)]))
t(lambda: graphs.CycleGraph(3).minimum_outdegree_orientation(use_edge_labels=True))
t(lambda: graphs.CycleGraph(3).minimum_outdegree_orientation(True))
t(lambda: graphs.CycleGraph(3).minimum_outdegree_orientation(by_weight=True).size())
t(lambda: (Graph([(0,1,'a')]).minimum_outdegree_orientation(by_weight=True).size()))
t(lambda: (Graph([(0,1,5),(1,2,5)]).minimum_outdegree_orientation(weight_function=lambda e:1).size()))
t(lambda: (Graph([(0,1,5),(1,2)]).minimum_outdegree_orientation(by_weight=True).edges(sort=True)))
t(lambda: (Graph().minimum_outdegree_orientation().order(), Graph(2).minimum_outdegree_orientation(by_weight=True).order()))
t(lambda: Graph({0:[0]}).minimum_outdegree_orientation())
t(lambda: (Graph([(0,1,-5),(1,2,2)]).minimum_outdegree_orientation(by_weight=True).edges(sort=True)))
t(lambda: (S(Graph([[(0,0),(0,1)],[(1,0),(1,1)]]))))
t(lambda: (S(Graph([((0,0),(0,1)),((1,0),(1,1))]))))
t(lambda: (S(Graph([[0,1],[[0,1]]]))))
t(lambda: (S(Graph([[0,1,2],((0,1),)]))))
t(lambda: (S(Graph([(0,1),[(0,1)]]))))
t(lambda: (S(Graph([[0,1],[(0,1),3]]))))
t(lambda: (S(Graph([[0,1],[(0,1,2),(1,2)]]))))
t(lambda: (S(Graph([[0],[(0,1)]]))))
t(lambda: (S(Graph([[0,1],[(0,1,2,3)]]))))
t(lambda: (S(Graph([{0,1},{1,2}]))))
t(lambda: (S(Graph(['ab','bc']))))
t(lambda: (S(Graph([[0,1],[(0,)]]))))
t(lambda: (S(DiGraph([[(0,0),(0,1)],[(1,0),(1,1)]]))))
t(lambda: (Graph(1,pos={0:(0,0),5:(1,1)}).get_pos()))
t(lambda: (Graph([(0,1)],{0:(0,0),1:(1,1)}).get_pos()))
t(lambda: (S(Graph([(None,None)]))))
t(lambda: S(Graph({None:[1]})))
t(lambda: (S(Graph([[None,1],[(None,1)]],format='vertices_and_edges'))))
t(lambda: ([Graph([(vs,ws)]).size() for vs,ws in [(frozenset([0]),frozenset([1])),(frozenset([0]),frozenset([0,1]))]]))
t(lambda: (Graph({0:[0,1],1:[2]}).tutte_polynomial()))
t(lambda: (Graph({0:[0]}).tutte_polynomial(), Graph(3).tutte_polynomial(), Graph().tutte_polynomial()))
t(lambda: (Graph([(1,'a'),('a',(2,3)),((2,3),1)]).tutte_polynomial()))
t(lambda: (Graph({0:[0]}).size(), Graph({0:[0]}).degree(), Graph({0:[0]}).adjacency_matrix(), Graph({0:[0]}).is_tree()))
t(lambda: (Graph().is_tree(), Graph(1).is_tree(), Graph().is_connected()))
t(lambda: (list(DiGraph([(0,1)]).edges(vertices=[1],sort=True)), Graph([(0,1)]).edges_incident([5])))
t(lambda: (Graph([(0,1)]).degree(5)))


def f():
    g=Graph(2,immutable=True)
    g.add_edge(0,1)
    return g.size()


t(f)


def f():
    g=Graph([(frozenset({0}),frozenset({1}))])
    return (g.size(),g.is_tree(),g.tutte_polynomial())


t(f)


def f():
    vs=[V() for i in range(4)]
    return Graph([(vs[a],vs[b]) for a,b in [(0,1),(0,2),(0,3),(1,2),(1,3)]]).tutte_polynomial()


t(f)


def f():
    g=Graph()
    g.add_edge(0,0)
    return S(g)


t(f)


def f():
    g=Graph(loops=True)
    g.add_edge(0,0)
    return (S(g),repr(g))


t(f)


def f():
    g=Graph(2)
    g.allow_loops(True)
    g.add_edge(0,0)
    g.allow_loops(False)
    return (S(g),g.has_loops())


t(f)


def f():
    g=Graph(2)
    g.add_edges([(0,0),(0,1)])
    return S(g)


t(f)


def f():
    g=Graph(2)
    g.add_edges([(0,1),(0,0)])
    return S(g)


t(f)


def f():
    g=DiGraph(2)
    g.add_edge(0,0)
    return S(g)


t(f)


def f():
    g=Graph(2,immutable=True)
    return g.add_vertex(3)


t(f)


def f():
    g=Graph([(0,1)],immutable=True)
    return g.delete_edge(0,1)


t(f)


def f():
    g=Graph([(0,1)],immutable=True)
    return g.delete_vertex(0)


t(f)


def f():
    g=Graph([(0,1)],immutable=True)
    return g.relabel()


t(f)


def f():
    g=Graph([(0,1)],immutable=True)
    return g.set_edge_label(0,1,2)


t(f)


def f():
    g=Graph([(0,1)],immutable=True)
    return (g.is_immutable(), g.copy().is_immutable(), g.copy(immutable=False).is_immutable(), Graph(g).is_immutable(), Graph(2).is_immutable(), Graph(2).copy(immutable=True).is_immutable(), copy(g).is_immutable(), copy(Graph(2)).is_immutable())


t(f)


def f():
    g=Graph([(0,1)],immutable=True)
    g.name('x')
    return g.name()


t(f)


def f():
    g=Graph([(0,1)],immutable=True)
    g.set_pos({0:(0,0),1:(1,1)})
    return g.get_pos()


t(f)


def f():
    g=Graph([(0,1)],immutable=True)
    return g.allow_loops(True)


t(f)


def f():
    g=Graph([(0,1)],immutable=True)
    return g.add_edges([(0,2)])


t(f)


def f():
    g=Graph([(0,1)],immutable=True)
    return g.add_vertices([4])


t(f)


def f():
    g=Graph([(0,1)],immutable=True)
    return g.delete_edges([(0,1)])


t(f)


def f():
    g=Graph([(0,1)],immutable=True)
    return g.delete_vertices([0])


t(f)


def f():
    g=Graph([(0,1)],immutable=True)
    h=g.relabel({0:1,1:0},inplace=False)
    return h.is_immutable()


t(f)


def f():
    g=Graph([(0,1)],immutable=True)
    return g.weighted(True)


t(f)


def f():
    g=Graph([(0,1)],immutable=True)
    return g.add_vertices([])


t(f)


def f():
    g=DiGraph([(0,1)],immutable=True)
    return (g.reverse().is_immutable(), g.to_undirected().is_immutable())


t(f)


def f():
    g=Graph([(0,1,'x')])
    return [g.has_edge(*a) for a in [(0,1),(0,1,'x'),(0,1,'y'),(0,1,None),(1,0,'x'),((0,1),),((0,1,'x'),),((0,1,'y'),),((0,1,None),),(5,6)]]


t(f)


def f():
    g=DiGraph([(0,1,'x')])
    return [g.has_edge(*a) for a in [(0,1),(1,0),(0,1,'y'),(0,1,'x'),((0,1,'y'),)]]


t(f)


def f():
    d=Graph([(0,1,3),(1,2,4)]).distance(0,2,by_weight=True)
    return (d,type(d).__name__)


t(f)


def f():
    d=Graph([(0,1,int(3))]).distance(0,1,by_weight=True)
    return (d,type(d).__name__)


t(f)


def f():
    d=Graph([(0,1)]).distance(0,1,by_weight=True)
    return (d,type(d).__name__)


t(f)


def f():
    g=Graph(1)
    g.name(7)
    return (g.name(),repr(g))


t(f)


def f():
    g=Graph(1)
    g.add_edge(None,0)
    return S(g)


t(f)


def f():
    g=Graph(1)
    return (g.add_vertex(None), g.add_vertex(7), g.add_vertex())


t(f)


def f():
    g=Graph(1)
    g.add_edge((0,1))
    g.add_edge((1,2,'z'))
    return S(g)


t(f)


def f():
    g=Graph(1)
    g.add_edge(0)
    return S(g)


t(f)


def f():
    g=Graph()
    g.add_edge([0],1)
    return S(g)


t(f)


def f():
    g=Graph([(0,1)])
    return (g.weighted(), g.weighted(True), g.weighted(), g==Graph([(0,1)]))


t(f)


def f():
    g=Graph(3)
    return g.add_edges([(0,1,2,3)])


t(f)


def f():
    V1=V()
    V2=V()
    g=Graph([(V1,V2),(V2,V1)])
    return (g.order(),g.size(),g.degree())


t(f)


def f():
    g=DiGraph([(0,1,2),(0,2,1),(2,1,-3)])
    return [g.shortest_path(0,1,by_weight=True,algorithm=a) for a in ['Bellman-Ford_Boost',None]]


t(f)


def f():
    g=DiGraph([(0,1,2),(0,2,1),(2,1,-3)])
    return g.shortest_path(0,1,algorithm='Bellman-Ford_Boost')


t(f)


def f():
    g=DiGraph([(0,1,1),(1,0,-3)])
    return g.shortest_path(0,1,by_weight=True,algorithm='Bellman-Ford_Boost')


t(f)


def f():
    g=Graph([(0,1,-1)])
    return g.shortest_path(0,1,by_weight=True,algorithm='Bellman-Ford_Boost')


t(f)


def f():
    g=DiGraph([(0,1,1)])
    return g.shortest_path(0,1,by_weight=True,algorithm='bogus')


t(f)


def f():
    g=DiGraph([(0,1,1)])
    return g.shortest_path(0,1,by_weight=True,algorithm='BFS')


t(f)


def f():
    g=DiGraph([(0,1,1)])
    return [g.shortest_path(0,1,by_weight=w,algorithm=a) for a,w in [('Dijkstra_Bid',True),('Dijkstra_NetworkX',True),('Dijkstra_Bid_NetworkX',True),('BFS',False),('BFS_Bid',False),('Dijkstra_Bid',False)]]


t(f)


def f():
    g=DiGraph([(0,1,1),(2,3,-1),(3,2,-1)])
    return g.shortest_path(0,1,by_weight=True,algorithm='Bellman-Ford_Boost')


t(f)


def f():
    g=DiGraph([(0,1,1),(2,3,-1)])
    return g.shortest_path(0,1,by_weight=True), g.distance(0,1,by_weight=True)


t(f)


def f():
    g=Graph([(0,1,1),(1,2,1)])
    return [g.shortest_paths(0,by_weight=True,algorithm=a) for a in ('Dijkstra_Boost','Dijkstra_NetworkX','Bellman-Ford_Boost')]


t(f)


def f():
    g=Graph([(0,1,1)])
    return g.shortest_paths(0,by_weight=True,algorithm='bogus')


t(f)


def f():
    g=Graph([(0,1,1)])
    return g.shortest_paths(0,by_weight=True,cutoff=1)


t(f)


def f():
    g=Graph([(0,1)])
    h=copy(g)
    h.add_edge(1,2)
    return (g.size(),h.size())


t(f)


def f():
    import copy as cp
    g=Graph([(0,1,[1])])
    h=cp.deepcopy(g)
    h.add_edge(1,2)
    return (g.size(),h.size())


t(f)


def f():
    g=Graph(1)
    g.set_pos({0:(0,0),5:(1,1)})
    return g.get_pos()


t(f)


def f():
    g=graphs.CycleGraph(3)
    g.relabel({0:1})
    return S(g)


t(f)


def f():
    g=graphs.CycleGraph(3)
    g.relabel(lambda v: v+10)
    return S(g)


t(f)


def f():
    g=graphs.CycleGraph(3)
    g.relabel([1,2])
    return S(g)


t(f)


def f():
    g=graphs.CycleGraph(3)
    g.relabel(['a','b','c'])
    return S(g)


t(f)


def f():
    g=graphs.CycleGraph(3)
    g.relabel({0:1,1:0})
    return S(g)


t(f)


def f():
    g=graphs.CycleGraph(3)
    g.relabel({9:1})
    return S(g)


t(f)


def f():
    g=Graph([(0,1)],weighted=True)
    return S(g.relabel({0:7},inplace=False))


t(f)


def f():
    g=Graph([(0,1,2)],weighted=True,loops=True)
    return S(g.copy()), S(g.to_undirected()), S(g.to_directed())


t(f)
