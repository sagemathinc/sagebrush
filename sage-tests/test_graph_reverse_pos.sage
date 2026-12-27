# The order of the vertices and edges of reversed and undirected digraphs, and the positions that go along
state = [7]
def rnd(k):
    state[0] = (state[0] * 48271) % 2147483647
    return int(state[0] % k)
names = [lambda i: i, lambda i: 'v%d' % i, lambda i: (i, 1), lambda i: 3 * i + 40]
for case in range(60):
    f = names[rnd(3)] if case % 4 else names[3]
    n = 1 + rnd(24)
    vs = [f(i) for i in range(n)]
    for i in range(n):
        j = rnd(n); vs[i], vs[j] = vs[j], vs[i]
    es = [(vs[rnd(n)], vs[rnd(n)], rnd(3)) for _ in range(rnd(40))]
    es = [e for e in es if e[0] != e[1]]
    D = DiGraph([vs, es], immutable=bool(rnd(2)))
    R = D.reverse(immutable=False)
    print(case, R.vertices(sort=False), R.edges(sort=False))
    R = D.reverse()
    print(R.is_immutable(), R.vertices(sort=False))
    print(D.to_undirected(immutable=False).vertices(sort=False))
P = {0: (0, 1), 1: (2, 3), 2: (4, 5)}
for G in [Graph({0: [1], 1: [2]}, pos=P), DiGraph({0: [1], 1: [2]}, pos=P)]:
    for H in [G.to_directed(), G.to_undirected()] + ([G.reverse()] if G.is_directed() else []):
        print(H.get_pos())
    G.add_vertex(9)
    for H in [G.to_directed(), G.to_undirected()] + ([G.reverse()] if G.is_directed() else []):
        H.delete_vertex(9); print(H.get_pos())
    G.delete_vertex(9)
    for H in [G.to_directed(), G.to_undirected()] + ([G.reverse()] if G.is_directed() else []):
        print(H.get_pos())
print([sorted(map(str, c)) for c in Graph({3: [1], 0: [2], 9: []}).connected_components()])
def fresh(T, ask):
    G = T({0: [1], 1: [2]}, pos=P); G.add_vertex(9)
    if ask: G.get_pos()
    return G
for T in [Graph, DiGraph]:
    for ask in [False, True]:
        for name, f in [('copy', lambda G: G.copy()), ('T(G)', lambda G: T(G)), ('Graph(G)', lambda G: Graph(G)), ('DiGraph(G)', lambda G: DiGraph(G)),
                        ('copy imm', lambda G: G.copy(immutable=True).copy(immutable=False)), ('weighted', lambda G: G.copy(weighted=True)),
                        ('format', lambda G: T(G, format=T.__name__)), ('multi', lambda G: T(G, multiedges=True)), ('loops', lambda G: T(G, loops=True)), ('pos', lambda G: T(G, pos={9: (1, 1)}))]:
            G = fresh(T, ask); H = f(G); H.delete_vertex(9)
            print(T.__name__, ask, name, '|', H.get_pos(), "|", G.get_pos())
