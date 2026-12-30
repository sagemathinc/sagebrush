# Weighted orientations with the least largest load, of random graphs that Sage orients in a few seconds at most: the
# number of edges and the least load, as Sage 10.10 prints them. (Slow before: 100 vertices took a minute.)
from random import Random

def load(n, E):
    o = Graph([list(range(n)), E]).minimum_outdegree_orientation(by_weight=True)
    out = [0] * n
    for u, v, w in o.edges(sort=False):
        out[u] += w
    assert sorted((min(u, v), max(u, v), w) for u, v, w in o.edges(sort=False)) == sorted((min(u, v), max(u, v), w) for u, v, w in E)
    return max(out)

for n, d, W in [(30,4,10), (30,6,1000), (50,4,1000), (50,6,10), (50,6,1000), (100,3,1000), (100,4,10), (100,5,10), (100,5,3), (200,4,10), (200,5,1000), (12,11,20), (15,8,1000)]:
    for s in range(3):
        R = Random(int(1000*n + 10*d + s))
        E = [(i, j, ZZ(R.randint(1, W))) for i in range(n) for j in range(i) if R.random() < d/(n-1)]
        print(n, d, W, s, len(E), load(n, E))
for seed, W in [(700, 1000), (702, 1000), (701, 10), (703, 10), (100, 1000)]:
    R = Random(int(seed))
    E = [(i, j, ZZ(R.randint(1, W))) for i in range(100) for j in range(i) if R.random() < 0.05]
    print(seed, W, len(E), load(100, E))
# (h vertices are joined to all others; slow for a while, too)
for key, n, h, p, W in [("v2",26,3,.1,3), ("w3",22,3,.1,3), ("r4",24,4,.1,30), ("t8",20,4,.15,100), ("h19",26,4,.1,100), ("h25",30,3,.1,3), ("h24",40,4,.05,1000), ("h30",30,3,.1,10), ("h7",20,4,.05,10)]:
    R = Random(key)
    E = [(i, j, ZZ(R.randint(1, W))) for i in range(n) for j in range(i) if j < h or R.random() < p]
    print(key, W, len(E), load(n, E))
