# The order of a graph's vertices, seen in the answers that depend on it: the
# label kept of two opposite edges, relabel()'s numbers, the ends of an edge.
# The .out is Sage 10.10's.
from itertools import permutations


def row(f):
    try:
        print(repr(f()))
    except Exception as e:
        print(type(e).__name__)


def kept(d):
    # of the edges a -> b and b -> a, labelled 'a' and 'b', which one is left
    return ' '.join(sorted('%s:%s' % ('-'.join(sorted((str(a), str(b)))), l) for a, b, l in Graph(d).edges(sort=False)))


def both(vertices):
    return DiGraph([(a, b, str(a)) for a in vertices for b in vertices if a != b])


# weights: a digraph of two opposite edges, as it is and relabelled
d = DiGraph([(10,1,4),(1,10,7)], weighted=True)
row(lambda: [Graph(d).edge_label(1,10), Graph(d).distance(1,10,by_weight=True), d.to_undirected().edge_label(1,10)])
d = DiGraph([(0,1,4),(1,0,7)], weighted=True)
d.relabel({0:1,1:0})
row(lambda: [Graph(d).edge_label(0,1), Graph(d).distance(0,1,by_weight=True), d.to_undirected().edge_label(0,1), Graph(d.copy()).edge_label(0,1)])
# every pair in both orders, and relabelled
small = [0, 1, 2, 9, 10, 11, 12]
for a, b in permutations(small + [-1, 30, 1/2], int(2)):
    row(lambda: kept(both([a, b])))
for a, b in permutations([0, 1, 9, 10], int(2)):
    for p, q in permutations([0, 1, 9, 10], int(2)):
        def relabelled():
            d = both([a, b])
            d.relabel({a: p, b: q})
            return [kept(d), kept(d.copy()), kept(both([a, b]).relabel({a: p, b: q}, inplace=False))]
        row(relabelled)
# triples and more
for vertices in list(permutations([0, 1, 2])) + list(permutations([1, 9, 10])) + list(permutations([-1, 0, 10])) + list(permutations(['a', 'b', 'c'])) + [(0, 'a', 1), ('a', 0, 1), (3, 1, 2, 0), (12, 0, 11, 5), (4, 40, 3, 30)]:
    row(lambda: kept(both(vertices)))
    row(lambda: kept(both(vertices).reverse()))
    row(lambda: kept(both(vertices).copy(immutable=True)) if len({type(v) for v in vertices}) == 1 else None)
for n in (5, 10, 11, 25):
    vertices = [(7*i + 3) % n for i in range(n)]
    row(lambda: kept(both(vertices)))
    row(lambda: kept(both(list(reversed(vertices)))))


def after_deletion():
    d = both([1, 0, 2])
    d.delete_vertex(1)
    d.add_edges([(5, 0, 'x'), (0, 5, 'y'), (1, 5, 'z'), (5, 1, 'w')])
    return kept(d)


row(after_deletion)
# relabel() numbers the vertices in that order


def numbered(g):
    g.relabel()
    return g.edges(sort=True, labels=False)


row(lambda: numbered(Graph([(10,1),(1,2)])))
row(lambda: numbered(DiGraph([(10,1),(1,2),(2,30)])))
row(lambda: numbered(Graph([(3,'a'),('a',0),(0,'b')])))
row(lambda: numbered(Graph(DiGraph([(11,1),(1,12),(12,0)]))))
row(lambda: numbered(Graph([(11,1),(1,12),(12,0)]).to_directed()))
# sort_vertices=False
g = Graph([(0,1),(1,2)])
g.relabel({0:1,1:0,2:2})
row(lambda: g.edges(sort=True, labels=False, sort_vertices=False))
row(lambda: Graph([(10,1),(1,2),(2,10)]).edges(sort=True, labels=False, sort_vertices=False))
