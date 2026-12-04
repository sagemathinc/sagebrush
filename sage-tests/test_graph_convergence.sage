# Graph regression and compatibility witnesses pinned to Sage 10.10.
import sys
sys.tracebacklimit = 0


def case(label, operation):
    try:
        print(label, repr(operation()))
    except Exception as error:
        print(label, type(error).__name__)


def add_pair(kind, pair=(0, 1)):
    g = kind()
    g.add_edge(pair, label='red')
    return g.edge_label(0, 1)


def weighted_path(graph, target):
    return graph.distance(0, target, by_weight=True), graph.shortest_path(0, target, by_weight=True)


def negative_infinity_paths():
    g = DiGraph([(0, 1, float('-inf')), (1, 0, 0)])
    algorithm = 'Bellman-Ford_Boost'
    return (g.shortest_path_length(0, 1, by_weight=True, algorithm=algorithm),
            g.shortest_path(0, 1, by_weight=True, algorithm=algorithm),
            g.shortest_paths(0, by_weight=True, algorithm=algorithm))


def drop_loops(kind):
    g = kind(kind([(0, 0), (0, 1), (2, 2)], loops=True), loops=False)
    return g.order(), g.size(), g.allows_loops(), list(g.edges(sort=True))


def parallel(labels, vertices=(0, 1), kind=Graph):
    u, v = vertices
    return kind([(u, v, label) for label in labels], multiedges=True)


def label_orders(graph):
    return (graph.automorphism_group(edge_labels=True, order=True, return_group=False),
            graph.automorphism_group(edge_labels=False, order=True, return_group=False))


def edge_queries(graph):
    return (graph.has_edge((0, 1), label='blue'), graph.has_edge((0, 1), label='red'),
            graph.has_edge((0, 1, 'red')), graph.has_edge(0, 1, label='red'))


case('01 labelled pair', lambda: add_pair(Graph))
case('01 directed labelled pair', lambda: add_pair(DiGraph))
case('01 labelled range', lambda: add_pair(Graph, range(2)))
case('02 directed NaN spur', lambda: weighted_path(DiGraph([(0, 1, 1), (0, 2, float('nan'))]), 1))
case('02 undirected NaN spur', lambda: weighted_path(Graph([(0, 2, float('nan')), (0, 1, 1)]), 1))
case('02 NaN after target', lambda: weighted_path(DiGraph([(0, 1, 1), (1, 2, float('nan'))]), 1))
case('02 direct NaN target', lambda: weighted_path(DiGraph([(0, 1, 1), (0, 2, float('nan'))]), 2))
case('03 Bellman-Ford source cycle', negative_infinity_paths)
case('04 string labels', lambda: Graph({0: {1: 'abc'}}, multiedges=True))
case('04 tuple labels', lambda: DiGraph({0: {1: ('a', 'b')}}, multiedges=True))
case('04 list labels', lambda: list(Graph({0: {1: ['a', 'b']}}, multiedges=True).edges(sort=True)))
case('05 undirected copy loops', lambda: drop_loops(Graph))
case('05 directed copy loops', lambda: drop_loops(DiGraph))
case('06 weighted format conflict', lambda: Graph(matrix([[0, 2], [2, 0]]), format='weighted_adjacency_matrix', weighted=False))
case('06 directed format conflict', lambda: DiGraph(matrix([[0, 2], [0, 0]]), format='weighted_adjacency_matrix', weighted=False))
case('07 permits parallels', lambda: parallel([2]).weighted_adjacency_matrix().list())
case('07 directed default weight', lambda: parallel([None], kind=DiGraph).weighted_adjacency_matrix(default_weight=3, vertices=[1, 0]).list())
case('07 actual parallels', lambda: parallel([2, 3]).weighted_adjacency_matrix().list())
case('07 parallel loops', lambda: Graph([(0, 0, 2), (0, 0, 3)], loops=True, multiedges=True).weighted_adjacency_matrix().list())
case('08 reordered parallel labels', lambda: parallel(['a', 'b']).is_isomorphic(parallel(['b', 'a'], (2, 3)), edge_labels=True))
case('08 parallel label multiplicity', lambda: parallel(['a', 'a']).is_isomorphic(parallel(['a', 'b'], (2, 3)), edge_labels=True))
case('08 unhashable labels', lambda: parallel([{'a': 1, 'b': 2}, []]).is_isomorphic(parallel([[], {'b': 2, 'a': 1}], (2, 3)), edge_labels=True))
case('08 directed parallel labels', lambda: parallel(['a', 'b'], kind=DiGraph).is_isomorphic(parallel(['a', 'b'], (2, 3), kind=DiGraph), edge_labels=True))
case('09 deep edgeless coloring', lambda: Graph(5000).chromatic_number())
case('09 deep path coloring', lambda: graphs.PathGraph(5000).chromatic_number())
case('09 deep odd cycle coloring', lambda: graphs.CycleGraph(5001).chromatic_number())
case('10 distinct edge labels', lambda: label_orders(Graph([(0, 1, 'a'), (1, 2, 'b')])))
case('10 equal edge labels', lambda: label_orders(Graph([(0, 1, 'a'), (1, 2, 'a')])))
case('10 parallel labelled symmetry', lambda: label_orders(Graph([(0, 1, 'a'), (0, 1, 'b'), (1, 2, 'b'), (1, 2, 'a')], multiedges=True)))
case('11 combined edge arguments', lambda: edge_queries(Graph([(0, 1, 'red')])))
case('11 directed edge arguments', lambda: edge_queries(DiGraph([(0, 1, 'red')])))
case('11 unhashable vertex argument', lambda: Graph([(0, 1, 'red')]).has_edge([0, 1], label='red'))
case('12 immutable rename', lambda: Graph(1, name='old', immutable=True).name('new'))
case('12 immutable getter', lambda: DiGraph(1, name='old', immutable=True).name())
case('12 mutable rename', lambda: (lambda g: (g.name('new'), g.name()))(Graph(1, name='old')))


def add_with_none(kind, vertex_or_pair):
    g = kind()
    g.add_edge(vertex_or_pair, None, 'red')
    return list(g.edges(sort=True))


def bellman_ford_path(edges):
    g = DiGraph(edges)
    options = dict(by_weight=True, algorithm='Bellman-Ford_Boost')
    return g.shortest_path_length(0, 2, **options), g.shortest_path(0, 2, **options)


def nan_label_iso():
    g = Graph([(0, 1, float('nan'))])
    h = Graph([(2, 3, float('nan'))])
    return g.is_isomorphic(h, edge_labels=True), g.is_isomorphic(h)


case('R2-01 explicit None labelled pair', lambda: add_with_none(Graph, (1, 2)))
case('R2-01 directed explicit None labelled pair', lambda: add_with_none(DiGraph, (1, 2)))
case('R2-01 explicit None scalar endpoint', lambda: add_with_none(DiGraph, 1))
case('R2-02 intermediate NaN spur', lambda: weighted_path(Graph([(0, 1, 1), (1, 2, 1), (1, 3, float('nan'))]), 2))
case('R2-02 intermediate NaN spur with tail', lambda: weighted_path(Graph([(0, 1, 1), (1, 3, float('nan')), (1, 2, 1), (3, 4, 1)]), 2))
case('R2-03 Bellman-Ford direct NaN', lambda: bellman_ford_path([(0, 1, 1), (0, 2, float('nan'))]))
case('R2-03 Bellman-Ford alternate finite path', lambda: bellman_ford_path([(0, 1, 1), (0, 2, float('nan')), (1, 2, 2)]))
case('R2-04 separate NaN labels', nan_label_iso)


def add_triple_with_none(kind, edge):
    g = kind()
    g.add_edge(edge, None)
    return list(g.edges(sort=True))


def packed_vertex_in_edge_records():
    edge = ((1, 2, 'red'), None, None)
    g = DiGraph()
    g.add_edges([edge])
    return list(DiGraph([edge]).edges(sort=True)), list(g.edges(sort=True))


case('R3-02 packed triple with explicit None', lambda: add_triple_with_none(Graph, (1, 2, 'red')))
case('R3-02 directed packed list with explicit None', lambda: add_triple_with_none(DiGraph, [1, 2, 'red']))
case('R3-02 triple vertex in unlabelled edge records', packed_vertex_in_edge_records)
case('R3-03 NaN inside attached cycle', lambda: weighted_path(Graph([
    (0, 1, 1), (1, 2, 1), (1, 3, 1), (1, 4, 5), (3, 4, float('nan'))]), 2))
case('R3-03 NaN inside nested attached cycle', lambda: weighted_path(Graph([
    (0, 1, 1), (1, 2, 1), (1, 5, 2), (5, 3, 1), (5, 4, 5), (3, 4, float('nan'))]), 2))
