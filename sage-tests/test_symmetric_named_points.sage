# The elements of a symmetric group in Sage's order, for points of any names.
def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)
for d in (['a', 'b', 'c'], [2, 1, 3], [3, 1, 2], [4, 7, 2], [1, 3, 2], ['b', 'a'], ['a', 'b', 'c', 'd'], [4, 3, 2, 1], [2, 5, 9, 11], [1/2, 3, 'x'], [7], [], 3, 4):
    G = SymmetricGroup(d)
    show(lambda: (G.list(), list(G) == G.list(), G.rank(), G.an_element()))
G = SymmetricGroup(['a', 'b', 'c', 'd', 'e'])
show(lambda: (G.list()[:12], G.list()[-7:], len(set(G))))
G = SymmetricGroup([5, 3, 1, 2, 4])
show(lambda: (G.list()[:12], G.list()[-7:], len(set(G))))
show(lambda: (Partitions().rank(Composition([4, 2])), Partitions().rank(Permutation([2, 1])), Partitions().rank([4, 2])))
