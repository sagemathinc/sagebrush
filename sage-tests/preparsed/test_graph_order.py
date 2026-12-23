# Generated from ../test_graph_order.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_10 = Integer(10); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_7 = Integer(7); _sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_9 = Integer(9); _sage_const_11 = Integer(11); _sage_const_12 = Integer(12); _sage_const_30 = Integer(30); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_40 = Integer(40); _sage_const_25 = Integer(25)# The order of a graph's vertices, seen in the answers that depend on it: the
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
d = DiGraph([(_sage_const_10 ,_sage_const_1 ,_sage_const_4 ),(_sage_const_1 ,_sage_const_10 ,_sage_const_7 )], weighted=True)
row(lambda: [Graph(d).edge_label(_sage_const_1 ,_sage_const_10 ), Graph(d).distance(_sage_const_1 ,_sage_const_10 ,by_weight=True), d.to_undirected().edge_label(_sage_const_1 ,_sage_const_10 )])
d = DiGraph([(_sage_const_0 ,_sage_const_1 ,_sage_const_4 ),(_sage_const_1 ,_sage_const_0 ,_sage_const_7 )], weighted=True)
d.relabel({_sage_const_0 :_sage_const_1 ,_sage_const_1 :_sage_const_0 })
row(lambda: [Graph(d).edge_label(_sage_const_0 ,_sage_const_1 ), Graph(d).distance(_sage_const_0 ,_sage_const_1 ,by_weight=True), d.to_undirected().edge_label(_sage_const_0 ,_sage_const_1 ), Graph(d.copy()).edge_label(_sage_const_0 ,_sage_const_1 )])
# every pair in both orders, and relabelled
small = [_sage_const_0 , _sage_const_1 , _sage_const_2 , _sage_const_9 , _sage_const_10 , _sage_const_11 , _sage_const_12 ]
for a, b in permutations(small + [-_sage_const_1 , _sage_const_30 , _sage_const_1 /_sage_const_2 ], int(_sage_const_2 )):
    row(lambda: kept(both([a, b])))
for a, b in permutations([_sage_const_0 , _sage_const_1 , _sage_const_9 , _sage_const_10 ], int(_sage_const_2 )):
    for p, q in permutations([_sage_const_0 , _sage_const_1 , _sage_const_9 , _sage_const_10 ], int(_sage_const_2 )):
        def relabelled():
            d = both([a, b])
            d.relabel({a: p, b: q})
            return [kept(d), kept(d.copy()), kept(both([a, b]).relabel({a: p, b: q}, inplace=False))]
        row(relabelled)
# triples and more
for vertices in list(permutations([_sage_const_0 , _sage_const_1 , _sage_const_2 ])) + list(permutations([_sage_const_1 , _sage_const_9 , _sage_const_10 ])) + list(permutations([-_sage_const_1 , _sage_const_0 , _sage_const_10 ])) + list(permutations(['a', 'b', 'c'])) + [(_sage_const_0 , 'a', _sage_const_1 ), ('a', _sage_const_0 , _sage_const_1 ), (_sage_const_3 , _sage_const_1 , _sage_const_2 , _sage_const_0 ), (_sage_const_12 , _sage_const_0 , _sage_const_11 , _sage_const_5 ), (_sage_const_4 , _sage_const_40 , _sage_const_3 , _sage_const_30 )]:
    row(lambda: kept(both(vertices)))
    row(lambda: kept(both(vertices).reverse()))
    row(lambda: kept(both(vertices).copy(immutable=True)) if len({type(v) for v in vertices}) == _sage_const_1  else None)
for n in (_sage_const_5 , _sage_const_10 , _sage_const_11 , _sage_const_25 ):
    vertices = [(_sage_const_7 *i + _sage_const_3 ) % n for i in range(n)]
    row(lambda: kept(both(vertices)))
    row(lambda: kept(both(list(reversed(vertices)))))


def after_deletion():
    d = both([_sage_const_1 , _sage_const_0 , _sage_const_2 ])
    d.delete_vertex(_sage_const_1 )
    d.add_edges([(_sage_const_5 , _sage_const_0 , 'x'), (_sage_const_0 , _sage_const_5 , 'y'), (_sage_const_1 , _sage_const_5 , 'z'), (_sage_const_5 , _sage_const_1 , 'w')])
    return kept(d)


row(after_deletion)
# relabel() numbers the vertices in that order


def numbered(g):
    g.relabel()
    return g.edges(sort=True, labels=False)


row(lambda: numbered(Graph([(_sage_const_10 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )])))
row(lambda: numbered(DiGraph([(_sage_const_10 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_30 )])))
row(lambda: numbered(Graph([(_sage_const_3 ,'a'),('a',_sage_const_0 ),(_sage_const_0 ,'b')])))
row(lambda: numbered(Graph(DiGraph([(_sage_const_11 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_12 ),(_sage_const_12 ,_sage_const_0 )]))))
row(lambda: numbered(Graph([(_sage_const_11 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_12 ),(_sage_const_12 ,_sage_const_0 )]).to_directed()))
# sort_vertices=False
g = Graph([(_sage_const_0 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 )])
g.relabel({_sage_const_0 :_sage_const_1 ,_sage_const_1 :_sage_const_0 ,_sage_const_2 :_sage_const_2 })
row(lambda: g.edges(sort=True, labels=False, sort_vertices=False))
row(lambda: Graph([(_sage_const_10 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_10 )]).edges(sort=True, labels=False, sort_vertices=False))