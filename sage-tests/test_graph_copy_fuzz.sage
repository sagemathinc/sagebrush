# Random edits of random graphs, copied and converted: the order of the vertices, the labels, the default root.
S = [int(12345)]
def rnd(n):
    S[0] = (S[0] * int(1103515245) + int(12345)) % int(2**31); return (S[0] >> int(8)) % int(n)
def vert():
    k = rnd(10)
    if k < 6: return rnd(14)
    if k < 8: return 8 + rnd(40)
    if k < 9: return 'abcdefgh'[rnd(8)]
    return (rnd(3), rnd(3))
def new():
    k = rnd(7); n = rnd(24) + 1; W = DiGraph if rnd(2) else Graph; m = bool(rnd(4) == 0)
    if k == 0: return W(n, multiedges=m, loops=True)
    if k == 1: return W([(i, i+1, i) for i in range(n)], multiedges=m, loops=True)
    if k == 2: return W({i: [(i+1) % n] for i in range(n)}, loops=True)
    if k == 3: return W([list(range(n))[::-1], [(0, i, i) for i in range(n)]], multiedges=m, loops=True)
    if k == 4: return W([(vert(), vert(), i) for i in range(n)], multiedges=m, loops=True)
    if k == 5: return W([(i, i+1, i) for i in range(n)], immutable=True, loops=True)
    return graphs.CycleGraph(n+3) if W is Graph else digraphs.Circuit(n+3)
def step(G):
    k = rnd(15)
    if k < 2: return G.copy(immutable=False)
    if k == 2: return G.copy(immutable=True) if rnd(3) == 0 else G.copy()
    if k == 3: return Graph(G) if rnd(2) else DiGraph(G)
    if k == 4: return G.relabel(inplace=False) if rnd(2) else G.relabel(lambda x: x, inplace=False)
    if k == 5: return G.to_undirected() if G.is_directed() else G.to_directed()
    if G.is_immutable(): return G.copy(immutable=False)
    if k in (6, 7, 8): G.delete_vertex(list(G)[rnd(G.order())])
    elif k in (9, 10): G.add_vertex(vert())
    elif k == 11: G.add_vertices([vert() for _ in range(5)])
    elif k == 12: G.delete_vertices(list(G)[:rnd(4)])
    else: G.add_edges([(vert(), vert(), 100 + rnd(9)) for _ in range(4)])
    return G
for t in range(400):
    log = []
    try:
        G = new()
        for _ in range(3 + rnd(9)): G = step(G)
        log = [list(G), sorted(map(str, G.edges(sort=False))) , sorted(map(str, Graph(G, multiedges=False).edges(sort=False)))]
        if G.is_directed(): log.append(G.spanning_trees_count())
    except Exception as e: log = [type(e).__name__]
    print(t, *log)
