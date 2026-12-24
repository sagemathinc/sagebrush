# vertices(), list(G), degree(), edges() and to_dictionary() go through a graph in one order, so zip pairs them rightly.
A = Graph(); A.add_vertex('m'); A.add_vertex('c'); A.add_edge('c', 'a'); A.add_vertices(['b'])
B = Graph([('d', 'c'), ('c', 'b'), ('b', 'a')]); B.delete_vertex('c'); B.add_vertex('c')
C = Graph([(3, 1), (1, 2), (5, 3)]); C.delete_vertex(1); C.add_edge(5, 1)
Gs = [DiGraph([('s', 'a'), ('s', 'b'), ('a', 't'), ('b', 't')]), Graph([('b', 'a'), ('c', 'a')]), Graph([(3, 1), (1, 2), (5, 3)]), graphs.PetersenGraph(), Graph({'z': ['y'], 'a': ['z']}),
      Graph([['q', 'b', 'a'], [('a', 'q')]], format='vertices_and_edges'), graphs.Grid2dGraph(2, 3), Graph([(-1, 2), (0, -1)]), Graph([('x1', 'x0'), ('x2', 'x1'), ('x10', 'x2')]), A, B, C,
      DiGraph({'k': ['m'], 'l': [], 'c': ['k']}), Graph([(12, 1), (1, 30), (30, 4)]), Graph([('b', 'a', 1), ('c', 'a', 2)], immutable=True), Graph()]
for g in Gs + [Gs[0].copy(), Gs[2].copy(), Gs[1].to_directed(), Gs[0].to_undirected()]:
    vs = g.vertices()
    print(vs, list(g) == vs, g.vertices(sort=False) == vs, g.vertices(sort=True))
    print("  ", g.degree(), g.degree(vs) == g.degree(), g.degree(labels=True), [v for v, d in zip(vs, g.degree()) if d == max(g.degree())])
    print("  ", g.edges(), g.edges(sort=True, labels=False), g.edges(sort=False, labels=False))
    print("  ", g.to_dictionary(), g.to_dictionary(edge_labels=True))
    if g.is_directed(): print("  ", g.in_degree(), g.out_degree(), [v for v, d in zip(vs, g.in_degree()) if d == 0], g.in_degree(vs) == g.in_degree(), g.out_degree(labels=True))
print(Gs[1].vertices(key=lambda v: -ord(v), sort=True), Gs[3].vertices(degree=3) == list(range(10)), Gs[1].vertices(vertex_property=lambda v: v != 'a'))
# the edges of vertices that can't be compared, and random graphs with integers and names mixed, some with a vertex deleted
for C in (Graph, DiGraph):
    for E in ([('cat', 0)], [(0, 'cat')], [('cat', None)], [((0, 1), None)], [(9, 'a')], [('a', 20)], [(-1, 'a')], [((0, 1), 'a')], [('a', 3), ('b', 3)]):
        g = C(E); print(C.__name__, E, g.vertices(), g.edges(labels=False), g.edges(labels=False, sort_vertices=False))
s = 5
def rnd(n):
    global s
    s = (s*1103515245 + 12345) % 2^31
    return (s >> 8) % n
for k in range(25):
    n = 2 + rnd(10); names = [[i, i + 20, 'v%d' % i, chr(97 + i)][rnd(4)] if k % 3 else i for i in range(n)]; E = []
    for _ in range(1 + rnd(2*n)):
        i, j = rnd(n), rnd(n)
        if i != j and (names[i], names[j]) not in E and (names[j], names[i]) not in E: E.append((names[i], names[j]))
    for C in (Graph, DiGraph):
        g = C(E)
        if k % 4 == 1 and E: g.delete_vertex(g.vertices()[0]); g.add_vertex(3)
        print(k, g.vertices(), g.degree(), g.edges(labels=False), g.to_dictionary(), [(u, list(w)) for u, w in g.to_dictionary(edge_labels=True).items()], g.relabel(inplace=False).edges(labels=False))
        if C is DiGraph: print("  ", g.in_degree(), g.out_degree())
