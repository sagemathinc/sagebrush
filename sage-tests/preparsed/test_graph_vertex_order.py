# Generated from ../test_graph_vertex_order.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_3 = Integer(3); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_5 = Integer(5); _sage_const_0 = Integer(0); _sage_const_12 = Integer(12); _sage_const_30 = Integer(30); _sage_const_4 = Integer(4); _sage_const_10 = Integer(10); _sage_const_9 = Integer(9); _sage_const_20 = Integer(20); _sage_const_1103515245 = Integer(1103515245); _sage_const_12345 = Integer(12345); _sage_const_31 = Integer(31); _sage_const_8 = Integer(8); _sage_const_25 = Integer(25); _sage_const_97 = Integer(97)# vertices(), list(G), degree(), edges() and to_dictionary() go through a graph in one order, so zip pairs them rightly.
A = Graph(); A.add_vertex('m'); A.add_vertex('c'); A.add_edge('c', 'a'); A.add_vertices(['b'])
B = Graph([('d', 'c'), ('c', 'b'), ('b', 'a')]); B.delete_vertex('c'); B.add_vertex('c')
C = Graph([(_sage_const_3 , _sage_const_1 ), (_sage_const_1 , _sage_const_2 ), (_sage_const_5 , _sage_const_3 )]); C.delete_vertex(_sage_const_1 ); C.add_edge(_sage_const_5 , _sage_const_1 )
Gs = [DiGraph([('s', 'a'), ('s', 'b'), ('a', 't'), ('b', 't')]), Graph([('b', 'a'), ('c', 'a')]), Graph([(_sage_const_3 , _sage_const_1 ), (_sage_const_1 , _sage_const_2 ), (_sage_const_5 , _sage_const_3 )]), graphs.PetersenGraph(), Graph({'z': ['y'], 'a': ['z']}),
      Graph([['q', 'b', 'a'], [('a', 'q')]], format='vertices_and_edges'), graphs.Grid2dGraph(_sage_const_2 , _sage_const_3 ), Graph([(-_sage_const_1 , _sage_const_2 ), (_sage_const_0 , -_sage_const_1 )]), Graph([('x1', 'x0'), ('x2', 'x1'), ('x10', 'x2')]), A, B, C,
      DiGraph({'k': ['m'], 'l': [], 'c': ['k']}), Graph([(_sage_const_12 , _sage_const_1 ), (_sage_const_1 , _sage_const_30 ), (_sage_const_30 , _sage_const_4 )]), Graph([('b', 'a', _sage_const_1 ), ('c', 'a', _sage_const_2 )], immutable=True), Graph()]
for g in Gs + [Gs[_sage_const_0 ].copy(), Gs[_sage_const_2 ].copy(), Gs[_sage_const_1 ].to_directed(), Gs[_sage_const_0 ].to_undirected()]:
    vs = g.vertices()
    print(vs, list(g) == vs, g.vertices(sort=False) == vs, g.vertices(sort=True))
    print("  ", g.degree(), g.degree(vs) == g.degree(), g.degree(labels=True), [v for v, d in zip(vs, g.degree()) if d == max(g.degree())])
    print("  ", g.edges(), g.edges(sort=True, labels=False), g.edges(sort=False, labels=False))
    print("  ", g.to_dictionary(), g.to_dictionary(edge_labels=True))
    if g.is_directed(): print("  ", g.in_degree(), g.out_degree(), [v for v, d in zip(vs, g.in_degree()) if d == _sage_const_0 ], g.in_degree(vs) == g.in_degree(), g.out_degree(labels=True))
print(Gs[_sage_const_1 ].vertices(key=lambda v: -ord(v), sort=True), Gs[_sage_const_3 ].vertices(degree=_sage_const_3 ) == list(range(_sage_const_10 )), Gs[_sage_const_1 ].vertices(vertex_property=lambda v: v != 'a'))
# the edges of vertices that can't be compared, and random graphs with integers and names mixed, some with a vertex deleted
for C in (Graph, DiGraph):
    for E in ([('cat', _sage_const_0 )], [(_sage_const_0 , 'cat')], [('cat', None)], [((_sage_const_0 , _sage_const_1 ), None)], [(_sage_const_9 , 'a')], [('a', _sage_const_20 )], [(-_sage_const_1 , 'a')], [((_sage_const_0 , _sage_const_1 ), 'a')], [('a', _sage_const_3 ), ('b', _sage_const_3 )]):
        g = C(E); print(C.__name__, E, g.vertices(), g.edges(labels=False), g.edges(labels=False, sort_vertices=False))
s = _sage_const_5 
def rnd(n):
    global s
    s = (s*_sage_const_1103515245  + _sage_const_12345 ) % _sage_const_2 **_sage_const_31 
    return (s >> _sage_const_8 ) % n
for k in range(_sage_const_25 ):
    n = _sage_const_2  + rnd(_sage_const_10 ); names = [[i, i + _sage_const_20 , 'v%d' % i, chr(_sage_const_97  + i)][rnd(_sage_const_4 )] if k % _sage_const_3  else i for i in range(n)]; E = []
    for _ in range(_sage_const_1  + rnd(_sage_const_2 *n)):
        i, j = rnd(n), rnd(n)
        if i != j and (names[i], names[j]) not in E and (names[j], names[i]) not in E: E.append((names[i], names[j]))
    for C in (Graph, DiGraph):
        g = C(E)
        if k % _sage_const_4  == _sage_const_1  and E: g.delete_vertex(g.vertices()[_sage_const_0 ]); g.add_vertex(_sage_const_3 )
        print(k, g.vertices(), g.degree(), g.edges(labels=False), g.to_dictionary(), [(u, list(w)) for u, w in g.to_dictionary(edge_labels=True).items()], g.relabel(inplace=False).edges(labels=False))
        if C is DiGraph: print("  ", g.in_degree(), g.out_degree())