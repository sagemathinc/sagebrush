# Graph regressions checked with Sage 10.10.
import sys
sys.tracebacklimit = int(0)

def T(name, fn):
    try:
        print(name, '::', fn())
    except Exception as e:
        print(name, '::', type(e).__name__, str(e))

def mixed_path(scale, last):
    g = DiGraph([(0,1,ZZ(2)**scale+1), (1,2,last), (2,1,RDF(0))])
    return g.shortest_path(0,2,by_weight=True)

T('01 mixed-weight path', lambda: mixed_path(53, 0))
T('01 rational-weight path', lambda: mixed_path(80, QQ(3)/8))

arcs = DiGraph([(0,1)])
T('02 directed Laplacian', lambda: (arcs.laplacian_matrix().list(), arcs.laplacian_matrix(indegree=False).list()))

weighted = Graph([(0,1,2)], weighted=True)
T('03 weighted Laplacian and trees', lambda: (weighted.laplacian_matrix().list(), weighted.spanning_trees_count(), weighted.laplacian_matrix(weighted=False).list()))
T('03 rational Laplacian', lambda: Graph([(0,1,QQ(1)/2)], weighted=True).laplacian_matrix().list())
T('03 missing Laplacian weight', lambda: Graph([(0,1)], weighted=True).laplacian_matrix())
T('03 default Laplacian weight', lambda: Graph([(0,1)], weighted=True).laplacian_matrix(default_weight=3).list())
def real_laplacian():
    m = Graph([(0,1,RDF(0.5))], weighted=True).laplacian_matrix()
    return m.base_ring(), m.list()
T('03 RDF weights', real_laplacian)

T('04 signless', lambda: Graph([(0,1)]).laplacian_matrix(signless=True).list())
def normalized(g, **kwds):
    m = g.laplacian_matrix(normalized=True, **kwds)
    return m[0,0], m[1,1], bool(m[1,0] == (sqrt(2)/2 if kwds.get('signless') else -sqrt(2)/2)), m[2,0]
T('04 normalized', lambda: normalized(graphs.PathGraph(3)))
T('04 normalized signless', lambda: normalized(graphs.PathGraph(3), signless=True))
T('04 signless loop contribution', lambda: Graph([(0,0),(0,1)], loops=True).laplacian_matrix(signless=True).list())
T('04 normalized zero indegree', lambda: arcs.laplacian_matrix(normalized=True).list())
def symbolic_laplacian():
    m = Graph([(0,1,sqrt(2))], weighted=True).laplacian_matrix(normalized=True)
    return m.base_ring(), [int(x) for x in m.list()]
T('04 normalized symbolic weight', symbolic_laplacian)
def finite_field_laplacian():
    field = GF(5)
    m = Graph([(0,1,field(4))], weighted=True).laplacian_matrix(normalized=True)
    return m.base_ring() == field, m.list()
T('04 normalized finite field', finite_field_laplacian)

def labeled_graph(label, **kwds):
    return Graph([(0,1,label)], **kwds)
T('06 numeric isomorphism', lambda: labeled_graph(1).is_isomorphic(labeled_graph(1.0), edge_labels=True))
T('06 dict isomorphism', lambda: labeled_graph({1:2,3:4}).is_isomorphic(labeled_graph({3:4,1:2}), edge_labels=True))
T('06 parallel labeled isomorphism', lambda: Graph([(0,1,'a'),(0,1,'b')], multiedges=True).is_isomorphic(
    Graph([(2,3,'b'),(2,3,'a')], multiedges=True), edge_labels=True))
T('06 differing labels', lambda: labeled_graph([1,2]).is_isomorphic(labeled_graph([2,1]), edge_labels=True))

T('07 graph equality', lambda: (labeled_graph('a') == labeled_graph('b'), labeled_graph(1,weighted=True) == labeled_graph(1.0,weighted=True), labeled_graph(1,weighted=True) == labeled_graph(1,weighted=False), Graph(loops=True) == Graph(), Graph(multiedges=True) == Graph()))
T('07 parallel weighted equality', lambda: Graph([(0,1,[1]),(0,1,[2])], multiedges=True, weighted=True) == Graph([(1,0,[2]),(1,0,[1])], multiedges=True, weighted=True))

T('08 graph to digraph', lambda: DiGraph(Graph([(0,1,'a'),(1,1,'b')], loops=True)).edges(sort=True))
T('08 parallel reverse arcs', lambda: DiGraph(
    Graph([(0,1,'a'),(0,1,'b'),(1,1,'c')], loops=True, multiedges=True)).edges(sort=True))

T('08 reject parallel conversion', lambda: DiGraph(
    Graph([(0,0,'a')], loops=True, multiedges=True), multiedges=False))

T('09 rectangular adjacency', lambda: (lambda g:(g.vertices(sort=True),g.edges(sort=True)))(DiGraph(matrix([[0,1,0]]), format='adjacency_matrix')))
T('09 wide weighted adjacency', lambda: (lambda g: (g.vertices(sort=True), g.edges(sort=True)))(
    DiGraph(matrix([[0,1,0]]), format='weighted_adjacency_matrix')))
T('09 wide adjacency counts', lambda: (lambda g: (g.vertices(sort=True), g.size()))(
    Graph(matrix([[0,2,3]]), format='adjacency_matrix')))
T('09 narrow adjacency', lambda: DiGraph(matrix([[0],[1]]), format='adjacency_matrix'))

edge_view = Graph()
edge_view.add_vertices([2,1,0])
edge_view.add_edges([(2,1),(1,0)])
T('13 edge filter', lambda: (edge_view.edges(vertices=[],sort=True), edge_view.edges(vertices=[2],sort=True)))
T('13 edge sort key', lambda: edge_view.edges(sort=True, labels=False, key=lambda e:-e[1]))
T('13 edge key stable order', lambda: Graph([(2,1,'a'),(2,1,'b')], multiedges=True).edges(
    sort=True, key=lambda e:0))
T('13 edge endpoint order', lambda: edge_view.edges(sort=True, sort_vertices=False))
T('13 directed edge filter', lambda: (arcs.edges(vertices=[1],sort=True), arcs.edges(vertices=[1],sort=True,ignore_direction=True)))

T('14 vertex degree and predicate', lambda: (Graph(1).vertices(sort=True,degree=1), Graph(1).vertices(sort=True,vertex_property=lambda v:False)))
T('14 combined vertex filters', lambda: graphs.PathGraph(4).vertices(sort=True,degree=1,vertex_property=lambda v:v!=0))
T('14 vertex sort key', lambda: Graph(3).vertices(sort=True,key=lambda v:-v))
T('14 reject unsorted key', lambda: Graph(3).vertices(sort=False,key=lambda v:v))

def relabel(g, perm, inplace):
    g.set_pos({0:(1,2),1:(2,3)})
    h = g.relabel(perm, inplace=inplace)
    h = g if inplace else h
    return h.vertices(sort=True), h.edges(sort=True), h.get_pos(), g.vertices(sort=True)
T('15 relabel collision', lambda: Graph(2).relabel({0:2,1:2},inplace=False))
T('15 partial relabel collision', lambda: Graph(2).relabel({0:1}))
T('15 partial relabel copy', lambda: relabel(weighted,{0:2},False))
T('15 relabel function', lambda: relabel(weighted,lambda v:v+2,True))
def relabel_parallel():
    d = DiGraph([(0,1,'a'),(0,1,'b')], multiedges=True)
    h = d.relabel({0:2}, inplace=False)
    h.delete_edge(2,1,'a')
    return d.edges(sort=True), h.edges(sort=True), h.in_degree(1)
T('15 relabel parallel copy', relabel_parallel)

def seeded(generator, args):
    set_random_seed(103)
    a = list(generator(*args, seed=int(2)).edges(sort=True))
    set_random_seed(567)
    b = list(generator(*args, seed=int(2)).edges(sort=True))
    return a == b
T('16 GNP repeatability', lambda: seeded(graphs.RandomGNP, (8,0.5)))
T('16 GNC repeatability', lambda: seeded(digraphs.RandomDirectedGNC, (8,)))

db = digraphs.DeBruijn(ZZ(11),ZZ(2))
T('17 multi-digit alphabet', lambda: (db.order(),db.size(),db.edges(vertices=['0,10'],sort=True)[:3]))
T('17 integer vertices', lambda: (lambda g:(g.vertices(sort=True),g.edges(sort=True)))(digraphs.DeBruijn(ZZ(2),ZZ(2),vertices='integers')))
T('17 Python integer string alphabet', lambda: digraphs.DeBruijn(int(1),ZZ(1)).vertices(sort=True))
T('17 empty word loops', lambda: digraphs.DeBruijn(ZZ(2),ZZ(0)).edges(sort=True))

T('18 small wheels', lambda: [(graphs.WheelGraph(i).order(),graphs.WheelGraph(i).size()) for i in range(5)])
